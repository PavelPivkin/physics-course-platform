import { achievementById } from "../../src/data/achievements.ts";
import { avatarItemById } from "../../src/data/avatarCatalog.ts";
import { graphNodeById } from "../../src/data/intensiveGraph.ts";
import { getQuestion, publishedQuestions } from "./bank-cache.mjs";
import { earnedAfterBattle } from "../../src/lib/achievements/rules.ts";
import { GRADER_VERSION, gradeQuestion, instantiateQuestion } from "../../src/lib/assessment/grading.ts";
import { correctText, publicQuestion } from "../../src/lib/battle/answers.ts";
import {
  availableTopics,
  battleReward,
  matchStatus,
  nextAction,
  offerTopics,
  otherSide,
  pickRoundQuestions,
  rankForWins,
  roundStarter,
  TURN_TTL_HOURS,
  winsToNextRank,
  EXTRA_ROUND_NO,
  NETWORK_GRACE_MS,
  QUESTIONS_PER_ROUND,
  TOPIC_CHOICES,
} from "../../src/lib/battle/rules.ts";
import { grantReward } from "../../src/lib/gamification/economy.ts";
import { withTransaction } from "./db.mjs";
import { ledgerDelta } from "./game.mjs";
import { ApiError, loadState, orderPair, saveState, syncGraphAndLeague } from "./service.mjs";
import { escapeMarkdown, siteLink } from "./bot-text.mjs";

/**
 * «Борьба умов»: пошаговая асинхронная дуэль 1×1.
 *
 * Сервер — единственный судья: он хранит состав раундов, проверяет ответы, считает время и
 * решает исход. Пакет раунда для клиента не содержит правильных ответов; вердикт приходит
 * после каждого ответа. Просроченные ответы и сроки хода обрабатываются лениво: при любом
 * обращении к матчу (`advance`) и по таймеру планировщика (`expireBattles`).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COL = { a: "challenger", b: "opponent" };
const SIDES = ["a", "b"];

const idOf = (battle, side) => battle[`${COL[side]}_id`];
const sideOf = (battle, userId) => (battle.challenger_id === userId ? "a" : "b");
const correctOf = (round, side) => round[`${COL[side]}_correct`];
const isDone = (round, side) => correctOf(round, side) !== null && correctOf(round, side) !== undefined;
const plusHours = (date, hours) => new Date(date.getTime() + hours * 3_600_000);
const topicTitle = (node) => graphNodeById.get(node)?.title ?? node;

const progressOf = (round) => ({
  no: round.round_no,
  kind: round.kind,
  topicChosen: Boolean(round.topic),
  done: { a: isDone(round, "a"), b: isDone(round, "b") },
});

const currentRoundOf = (rounds) => rounds.find((round) => !(isDone(round, "a") && isDone(round, "b"))) ?? null;

function scoresOf(rounds) {
  return rounds
    .filter((round) => isDone(round, "a") && isDone(round, "b"))
    .map((round) => ({ no: round.round_no, kind: round.kind, a: correctOf(round, "a"), b: correctOf(round, "b") }));
}

function actionFor(ctx, side) {
  const current = currentRoundOf(ctx.rounds);
  if (ctx.battle.status !== "open") return "result";
  if (!current) return "wait";
  return nextAction(side, false, progressOf(current));
}

const isUuid = (value) => UUID.test(String(value ?? ""));

/* ---------- Загрузка и блокировка ---------- */

async function lockBattle(client, battleId, userId) {
  if (!isUuid(battleId)) throw new ApiError(400, "Некорректный матч");
  const { rows } = await client.query("SELECT * FROM battles WHERE id = $1 FOR UPDATE", [battleId]);
  const battle = rows[0];
  if (!battle || (battle.challenger_id !== userId && battle.opponent_id !== userId)) throw new ApiError(404, "Матч не найден");
  return battle;
}

async function loadContext(client, battleId) {
  const battle = (await client.query("SELECT * FROM battles WHERE id = $1", [battleId])).rows[0];
  const rounds = (await client.query("SELECT * FROM battle_rounds WHERE battle_id = $1 ORDER BY round_no", [battleId])).rows;
  const answers = (await client.query("SELECT * FROM battle_answers WHERE battle_id = $1 ORDER BY round_no, q_index", [battleId])).rows;
  return { battle, rounds, answers };
}

/* ---------- Раунды ---------- */

function usedInRounds(rounds) {
  const questionIds = [];
  const nodes = [];
  for (const round of rounds) {
    if (round.topic) nodes.push(round.topic);
    for (const item of round.questions ?? []) questionIds.push(item.questionId);
  }
  return { questionIds, nodes };
}

/** Создаёт следующий раунд. Возвращает `false`, если банк не позволяет составить раунд. */
async function createRound(client, ctx, roundNo, kind) {
  const used = usedInRounds(ctx.rounds);
  const pools = availableTopics(publishedQuestions(), used.questionIds, used.nodes);
  if (!pools.length) return false;
  let row;
  if (kind === "extra") {
    const pool = pools[Math.floor(Math.random() * pools.length)];
    row = {
      topic: pool.node,
      choices: [],
      questions: pickRoundQuestions(pool),
    };
  } else {
    row = { topic: null, choices: offerTopics(pools), questions: null };
  }
  const inserted = await client.query(
    `INSERT INTO battle_rounds (battle_id, round_no, kind, topic, choices, questions)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [ctx.battle.id, roundNo, kind, row.topic, row.choices, row.questions ? JSON.stringify(row.questions) : null],
  );
  ctx.rounds.push(inserted.rows[0]);
  return true;
}

/* ---------- Завершение матча и награды ---------- */

async function peopleNames(client, ids) {
  const { rows } = await client.query("SELECT id, display_name FROM users WHERE id = ANY($1::uuid[])", [ids]);
  return new Map(rows.map((row) => [row.id, row.display_name]));
}

async function applyReward(client, ctx, side, outcome, now) {
  const battle = ctx.battle;
  const userId = idOf(battle, side);
  const empty = { lumens: 0, impulse: 0, achievements: [] };
  if (outcome.reason === "forfeit") return empty;

  const result = outcome.winnerSide === null ? "draw" : outcome.winnerSide === side ? "win" : "loss";
  const roundCorrect = ctx.rounds.map((round) => correctOf(round, side)).filter((count) => count !== null && count !== undefined);
  const correctTotal = roundCorrect.reduce((sum, count) => sum + count, 0);
  const money = battleReward(result, correctTotal, outcome.reason);

  const wins = await client.query(
    "SELECT count(*)::int AS wins FROM battles WHERE winner_id = $1 AND status = 'finished' AND reason <> 'forfeit'",
    [userId],
  );
  const have = await client.query("SELECT achievement_id FROM user_achievements WHERE user_id = $1", [userId]);
  const earned = earnedAfterBattle(
    { won: result === "win", reason: outcome.reason, totalWins: wins.rows[0].wins, roundCorrect },
    have.rows.map((row) => row.achievement_id),
  );

  const loaded = await loadState(client, userId, { lock: true });
  const granted = grantReward(loaded.state, { lumens: money.lumens, impulse: money.impulse, achievements: earned, reason: "battle" }, now);
  for (const row of ledgerDelta(loaded.state, granted.state)) {
    await client.query(
      "INSERT INTO economy_ledger (user_id, event_id, currency, amount, reason) VALUES ($1, $2, $3, $4, 'battle')",
      [userId, `battle:${battle.id}`, row.currency, row.amount],
    );
  }
  await saveState(client, userId, granted.state);
  await syncGraphAndLeague(client, userId, granted.state, now);
  for (const id of earned) {
    await client.query(
      "INSERT INTO user_achievements (user_id, achievement_id, battle_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
      [userId, id, battle.id],
    );
  }
  return { ...money, achievements: earned };
}

function battleMatchLink(config, battleId, label) {
  return siteLink(config, `/battle/play/?id=${encodeURIComponent(battleId)}`, label);
}

/** Закрывает матч: фиксирует исход, начисляет награды, уведомляет игроков (кроме инициатора действия). */
async function finish(client, ctx, outcome, now, { actorId, notify, config }) {
  const battle = ctx.battle;
  const expired = outcome.status === "expired";
  const winnerId = outcome.winnerSide ? idOf(battle, outcome.winnerSide) : null;
  await client.query(
    `UPDATE battles SET status = $2, winner_id = $3, reason = $4, finished_at = $5, updated_at = $5 WHERE id = $1`,
    [battle.id, outcome.status, winnerId, expired ? null : outcome.reason, now],
  );
  battle.status = outcome.status;
  battle.winner_id = winnerId;
  battle.reason = expired ? null : outcome.reason;

  if (expired) {
    await client.query("UPDATE battles SET challenger_seen = true, opponent_seen = true WHERE id = $1", [battle.id]);
  } else {
    for (const side of SIDES) {
      const reward = await applyReward(client, ctx, side, outcome, now);
      battle[`${COL[side]}_reward`] = reward;
      await client.query(`UPDATE battles SET ${COL[side]}_reward = $2 WHERE id = $1`, [battle.id, JSON.stringify(reward)]);
    }
  }
  if (!notify) return;
  const names = await peopleNames(client, [battle.challenger_id, battle.opponent_id]);
  for (const side of SIDES) {
    const userId = idOf(battle, side);
    if (userId === actorId) continue;
    const opponent = escapeMarkdown(names.get(idOf(battle, otherSide(side))) ?? "Соперник");
    const match = battleMatchLink(config, battle.id, "матч");
    let text;
    if (expired) text = `Борьба умов с ${opponent} закончилась: время на ход вышло у обоих. Открой ${match}.`;
    else if (outcome.reason === "forfeit") {
      text = outcome.winnerSide === side
        ? `Борьба умов: ${opponent} не успел сделать ход, победа за тобой. Открой ${match}.`
        : `Борьба умов с ${opponent} закончилась: на ход было 24 часа. В следующий раз успеешь. Открой ${match}.`;
    } else if (outcome.winnerSide === null) text = `Борьба умов с ${opponent} закончилась вничью. Посмотри ${battleMatchLink(config, battle.id, "разбор и награды")}.`;
    else text = outcome.winnerSide === side
      ? `Борьба умов: ты победил ${opponent}! ${battleMatchLink(config, battle.id, "Забери награду")}.`
      : `Борьба умов с ${opponent} закончилась. Посмотри ${battleMatchLink(config, battle.id, "разбор")}: реванш за тобой.`;
    await notify(userId, text);
  }
}

/**
 * Приводит матч в актуальное состояние: закрывает просроченные ответы, считает раунды, создаёт
 * следующий раунд или завершает матч, применяет срок хода. Вызывается внутри транзакции под блокировкой.
 */
export async function advance(client, battleId, now, { actorId = null, notify = null, config = null } = {}) {
  const ctx = await loadContext(client, battleId);
  const { battle, rounds, answers } = ctx;
  if (battle.status !== "open") return ctx;
  const before = { a: actionFor(ctx, "a"), b: actionFor(ctx, "b") };
  let moved = false;

  for (const row of answers) {
    if (row.answered_at) continue;
    const openedMs = new Date(row.opened_at).getTime();
    if (now.getTime() <= openedMs + row.limit_sec * 1000 + NETWORK_GRACE_MS) continue;
    const at = new Date(openedMs + row.limit_sec * 1000);
    await client.query(
      `UPDATE battle_answers SET answered_at = $5, correct = false, timed_out = true
        WHERE battle_id = $1 AND round_no = $2 AND user_id = $3 AND q_index = $4`,
      [battle.id, row.round_no, row.user_id, row.q_index, at],
    );
    row.answered_at = at;
    row.correct = false;
    row.timed_out = true;
  }

  for (const round of rounds) {
    if (!round.questions) continue;
    for (const side of SIDES) {
      if (isDone(round, side)) continue;
      const mine = answers.filter((row) => row.round_no === round.round_no && row.user_id === idOf(battle, side) && row.answered_at);
      if (mine.length < round.questions.length) continue;
      const count = mine.filter((row) => row.correct).length;
      await client.query(`UPDATE battle_rounds SET ${COL[side]}_correct = $3 WHERE battle_id = $1 AND round_no = $2`, [battle.id, round.round_no, count]);
      round[`${COL[side]}_correct`] = count;
      moved = true;
    }
  }

  const status = matchStatus(scoresOf(rounds));
  const hooks = { actorId, notify, config };
  if (status.phase === "finished") {
    await finish(client, ctx, { status: "finished", winnerSide: status.winner === "draw" ? null : status.winner, reason: status.reason }, now, hooks);
    return ctx;
  }
  if (!currentRoundOf(rounds)) {
    const kind = status.phase === "extraRound" ? "extra" : "normal";
    const created = await createRound(client, ctx, status.nextRound, kind);
    if (!created) {
      // Банку не хватает тем: заканчиваем по счёту раундов, а при равенстве — ничья.
      const winnerSide = status.winsA === status.winsB ? null : status.winsA > status.winsB ? "a" : "b";
      await finish(client, ctx, { status: "finished", winnerSide, reason: winnerSide ? "score" : "draw" }, now, hooks);
      return ctx;
    }
    moved = true;
  }

  if (moved) {
    const deadline = plusHours(now, TURN_TTL_HOURS);
    await client.query("UPDATE battles SET turn_deadline_at = $2, updated_at = $3 WHERE id = $1", [battle.id, deadline, now]);
    battle.turn_deadline_at = deadline;
  } else if (now.getTime() > new Date(battle.turn_deadline_at).getTime()) {
    const pending = SIDES.filter((side) => ["pick", "play"].includes(actionFor(ctx, side)));
    if (pending.length === 1) {
      await finish(client, ctx, { status: "finished", winnerSide: otherSide(pending[0]), reason: "forfeit" }, now, hooks);
      return ctx;
    }
    if (pending.length === 2) {
      await finish(client, ctx, { status: "expired", winnerSide: null, reason: null }, now, hooks);
      return ctx;
    }
  }

  if (notify) {
    const names = await peopleNames(client, [battle.challenger_id, battle.opponent_id]);
    for (const side of SIDES) {
      const userId = idOf(battle, side);
      const action = actionFor(ctx, side);
      if (userId === actorId || before[side] === action || !["pick", "play"].includes(action)) continue;
      const opponent = escapeMarkdown(names.get(idOf(battle, otherSide(side))) ?? "Соперник");
      const turn = battleMatchLink(config, battle.id, "сделать ход");
      await notify(userId, action === "pick"
        ? `Борьба умов: ${opponent} ждёт, пока ты выберешь тему раунда. На ход — ${TURN_TTL_HOURS} часа. Можно ${turn}.`
        : `Борьба умов: ${opponent} сыграл свой раунд. Твой ход, на него — ${TURN_TTL_HOURS} часа. Можно ${turn}.`);
    }
  }
  return ctx;
}

/* ---------- Представление ---------- */

async function loadPeople(client, ids) {
  const { rows } = await client.query(
    `SELECT u.id, u.display_name, ps.state->'avatar' AS avatar,
            (SELECT count(*)::int FROM battles b
              WHERE b.winner_id = u.id AND b.status = 'finished' AND b.reason <> 'forfeit') AS wins
       FROM users u LEFT JOIN player_state ps ON ps.user_id = u.id
      WHERE u.id = ANY($1::uuid[])`,
    [ids],
  );
  return new Map(rows.map((row) => [row.id, { id: row.id, name: row.display_name, avatar: row.avatar ?? null, rank: rankForWins(row.wins) }]));
}

function summarize(ctx, userId, people) {
  const { battle, rounds } = ctx;
  const side = sideOf(battle, userId);
  const status = matchStatus(scoresOf(rounds));
  const mineWins = side === "a" ? status.winsA : status.winsB;
  const theirWins = side === "a" ? status.winsB : status.winsA;
  const finished = battle.status !== "open";
  let winner = null;
  if (battle.status === "finished") winner = battle.winner_id === userId ? "me" : battle.winner_id ? "them" : "draw";
  return {
    id: battle.id,
    status: battle.status,
    opponent: people.get(idOf(battle, otherSide(side))) ?? { id: idOf(battle, otherSide(side)), name: "Соперник", avatar: null, rank: 0 },
    nextAction: finished ? "result" : actionFor(ctx, side),
    score: { me: mineWins, them: theirWins },
    completedRounds: status.completed,
    winner,
    reason: battle.reason ?? null,
    turnDeadlineAt: finished ? null : new Date(battle.turn_deadline_at).toISOString(),
    resultUnseen: battle.status === "finished" && !battle[`${COL[side]}_seen`],
  };
}

function questionOf(item) {
  const question = getQuestion(item.questionId);
  return question ? instantiateQuestion(question, item.instanceId) : null;
}

function verdictOf(question, row) {
  return {
    correct: Boolean(row?.correct),
    timedOut: Boolean(row?.timed_out),
    correctText: question ? correctText(question) : "",
    explanation: question?.explanation ?? "",
  };
}

function rewardView(raw) {
  if (!raw) return null;
  return {
    lumens: raw.lumens ?? 0,
    impulse: raw.impulse ?? 0,
    achievements: (raw.achievements ?? [])
      .map((id) => achievementById.get(id))
      .filter(Boolean)
      .map((item) => ({
        id: item.id,
        title: item.title,
        description: item.description,
        icon: item.icon,
        items: item.rewardItemIds
          .map((itemId) => avatarItemById.get(itemId))
          .filter(Boolean)
          .map((avatarItem) => ({ id: avatarItem.id, name: avatarItem.name, slot: avatarItem.slot })),
      })),
  };
}

function roundViews(ctx, userId) {
  const side = sideOf(ctx.battle, userId);
  const them = otherSide(side);
  return ctx.rounds.map((round) => {
    const mineDone = isDone(round, side);
    const view = {
      no: round.round_no,
      kind: round.kind,
      topic: round.topic,
      topicTitle: round.topic ? topicTitle(round.topic) : null,
      starter: roundStarter(round.round_no) === side ? "me" : "them",
      myCorrect: mineDone ? correctOf(round, side) : null,
      theirCorrect: mineDone ? (isDone(round, them) ? correctOf(round, them) : null) : null,
    };
    if (mineDone && round.questions) {
      const rows = ctx.answers.filter((row) => row.round_no === round.round_no && row.user_id === userId);
      view.mine = round.questions.map((item, index) => {
        const question = questionOf(item);
        const row = rows.find((candidate) => candidate.q_index === index);
        return {
          ...verdictOf(question, row),
          index,
          prompt: question?.prompt ?? "",
          skill: question?.skill ?? "",
          response: row?.response === null || row?.response === undefined ? null : String(row.response),
        };
      });
      if (isDone(round, them)) {
        const theirRows = ctx.answers.filter((row) => row.round_no === round.round_no && row.user_id === idOf(ctx.battle, them));
        view.theirResults = round.questions.map((_, index) => Boolean(theirRows.find((row) => row.q_index === index)?.correct));
      }
    }
    if (!round.topic && roundStarter(round.round_no) === side && round.kind === "normal") {
      view.choices = round.choices.map((node) => ({ node, title: topicTitle(node) }));
    }
    return view;
  });
}

function stateView(ctx, userId, people, now) {
  const summary = summarize(ctx, userId, people);
  const side = sideOf(ctx.battle, userId);
  const current = currentRoundOf(ctx.rounds);
  return {
    ...summary,
    rounds: roundViews(ctx, userId),
    currentRound: ctx.battle.status === "open" ? current?.round_no ?? null : null,
    serverNow: now.toISOString(),
    reward: summary.resultUnseen ? rewardView(ctx.battle[`${COL[side]}_reward`]) : null,
  };
}

/* ---------- API ---------- */

export async function battleStats(pool, userId) {
  const { rows } = await pool.query(
    "SELECT count(*)::int AS wins FROM battles WHERE winner_id = $1 AND status = 'finished' AND reason <> 'forfeit'",
    [userId],
  );
  const wins = rows[0].wins;
  return { wins, rank: rankForWins(wins), toNext: winsToNextRank(wins) };
}

export async function listBattles(pool, userId, { now = new Date(), notify = null, config = null } = {}) {
  const open = await pool.query(
    "SELECT id FROM battles WHERE (challenger_id = $1 OR opponent_id = $1) AND status = 'open' AND turn_deadline_at < $2",
    [userId, now],
  );
  // Просроченные ходы закрываем при открытии списка, чтобы игрок не видел «живой» матч с истёкшим сроком.
  for (const row of open.rows) await withTransaction(pool, async (client) => {
    await lockBattle(client, row.id, userId);
    await advance(client, row.id, now, { actorId: userId, notify, config });
  });
  const { rows } = await pool.query(
    `SELECT id FROM battles WHERE challenger_id = $1 OR opponent_id = $1
      ORDER BY (status = 'open') DESC, updated_at DESC LIMIT 30`,
    [userId],
  );
  const battles = [];
  const client = await pool.connect();
  try {
    for (const row of rows) {
      const ctx = await loadContext(client, row.id);
      const people = await loadPeople(client, [ctx.battle.challenger_id, ctx.battle.opponent_id]);
      battles.push(summarize(ctx, userId, people));
    }
  } finally {
    client.release();
  }
  return { battles, stats: await battleStats(pool, userId) };
}

export async function createBattle(pool, userId, friendId, { now = new Date() } = {}) {
  if (!isUuid(friendId) || friendId === userId) throw new ApiError(400, "Некорректный друг");
  return withTransaction(pool, async (client) => {
    const [a, b] = orderPair(userId, friendId);
    const friend = await client.query("SELECT 1 FROM friendships WHERE user_a = $1 AND user_b = $2", [a, b]);
    if (!friend.rowCount) throw new ApiError(403, "Бросить вызов можно только другу");
    // Блокируем пару, чтобы два одновременных вызова не создали два матча.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`battle:${a}:${b}`]);
    const open = await client.query(
      `SELECT 1 FROM battles WHERE status = 'open'
         AND ((challenger_id = $1 AND opponent_id = $2) OR (challenger_id = $2 AND opponent_id = $1))`,
      [userId, friendId],
    );
    if (open.rowCount) throw new ApiError(409, "С этим другом уже идёт матч: доиграйте его");
    const pools = availableTopics(publishedQuestions());
    if (pools.length < TOPIC_CHOICES) throw new ApiError(409, "В банке пока мало тем для Борьбы умов");
    const inserted = await client.query(
      "INSERT INTO battles (challenger_id, opponent_id, turn_deadline_at) VALUES ($1, $2, $3) RETURNING id",
      [userId, friendId, plusHours(now, TURN_TTL_HOURS)],
    );
    const ctx = await loadContext(client, inserted.rows[0].id);
    await createRound(client, ctx, 1, "normal");
    return { id: ctx.battle.id };
  });
}

/** Состояние матча для игрока (раунды, выбор темы, разбор, награда). */
export async function getBattle(pool, userId, battleId, { now = new Date(), notify = null, config = null } = {}) {
  return withTransaction(pool, async (client) => {
    await lockBattle(client, battleId, userId);
    const ctx = await advance(client, battleId, now, { actorId: userId, notify, config });
    const people = await loadPeople(client, [ctx.battle.challenger_id, ctx.battle.opponent_id]);
    return stateView(ctx, userId, people, now);
  });
}

function requireTurn(ctx, userId, roundNo, expected) {
  const side = sideOf(ctx.battle, userId);
  if (ctx.battle.status !== "open") throw new ApiError(409, "Матч уже завершён");
  const current = currentRoundOf(ctx.rounds);
  if (!current || current.round_no !== Number(roundNo)) throw new ApiError(409, "Этот раунд сейчас не играется");
  if (actionFor(ctx, side) !== expected) throw new ApiError(409, expected === "pick" ? "Сейчас не ваш выбор темы" : "Сейчас не ваш ход");
  return { current, side };
}

export async function pickTopic(pool, userId, battleId, roundNo, node, { now = new Date(), notify = null, config = null } = {}) {
  return withTransaction(pool, async (client) => {
    await lockBattle(client, battleId, userId);
    const ctx = await advance(client, battleId, now, { actorId: userId, notify, config });
    const { current } = requireTurn(ctx, userId, roundNo, "pick");
    if (!current.choices.includes(node)) throw new ApiError(400, "Такой темы нет среди предложенных");
    const used = usedInRounds(ctx.rounds);
    const pool_ = availableTopics(publishedQuestions(), used.questionIds, used.nodes).find((item) => item.node === node);
    if (!pool_) throw new ApiError(409, "Тема больше недоступна");
    await client.query("UPDATE battle_rounds SET topic = $3, questions = $4 WHERE battle_id = $1 AND round_no = $2", [
      battleId,
      current.round_no,
      node,
      JSON.stringify(pickRoundQuestions(pool_)),
    ]);
    await client.query("UPDATE battles SET updated_at = $2 WHERE id = $1", [battleId, now]);
    return { ok: true };
  });
}

/** Весь пакет раунда: клиент загружает его до начала и показывает вопросы без ожиданий. */
export async function getRoundPackage(pool, userId, battleId, roundNo, { now = new Date(), notify = null, config = null } = {}) {
  return withTransaction(pool, async (client) => {
    await lockBattle(client, battleId, userId);
    const ctx = await advance(client, battleId, now, { actorId: userId, notify, config });
    const { current } = requireTurn(ctx, userId, roundNo, "play");
    const rows = ctx.answers.filter((row) => row.round_no === current.round_no && row.user_id === userId);
    const questions = [];
    const progress = [];
    current.questions.forEach((item, index) => {
      const source = getQuestion(item.questionId);
      const publicItem = source ? publicQuestion(source, index, item.instanceId) : null;
      if (!publicItem) throw new ApiError(500, "Вопрос раунда недоступен");
      questions.push(publicItem);
      const row = rows.find((candidate) => candidate.q_index === index);
      if (!row) progress.push({ index, status: "new" });
      else if (row.answered_at) progress.push({ index, status: "done", verdict: verdictOf(questionOf(item), row) });
      else progress.push({ index, status: "open", deadlineAt: new Date(new Date(row.opened_at).getTime() + row.limit_sec * 1000).toISOString() });
    });
    return {
      battleId,
      round: current.round_no,
      kind: current.kind,
      topic: current.topic,
      topicTitle: topicTitle(current.topic),
      questions,
      progress,
      serverNow: now.toISOString(),
    };
  });
}

function questionIndex(round, index) {
  const number = Number(index);
  if (!Number.isInteger(number) || number < 0 || number >= (round.questions?.length ?? 0)) throw new ApiError(400, "Некорректный вопрос");
  return number;
}

function previousResolved(ctx, round, userId, index) {
  if (index === 0) return true;
  return ctx.answers.some((row) => row.round_no === round.round_no && row.user_id === userId && row.q_index === index - 1 && row.answered_at);
}

/** Запускает таймер вопроса: время фиксируется на сервере один раз. */
export async function openQuestion(pool, userId, battleId, roundNo, index, { now = new Date(), notify = null, config = null } = {}) {
  return withTransaction(pool, async (client) => {
    await lockBattle(client, battleId, userId);
    const ctx = await advance(client, battleId, now, { actorId: userId, notify, config });
    const { current } = requireTurn(ctx, userId, roundNo, "play");
    const q = questionIndex(current, index);
    if (!previousResolved(ctx, current, userId, q)) throw new ApiError(409, "Сначала ответьте на предыдущий вопрос");
    const existing = ctx.answers.find((row) => row.round_no === current.round_no && row.user_id === userId && row.q_index === q);
    if (existing?.answered_at) throw new ApiError(409, "На этот вопрос уже отвечено");
    if (existing) {
      return { deadlineAt: new Date(new Date(existing.opened_at).getTime() + existing.limit_sec * 1000).toISOString(), serverNow: now.toISOString() };
    }
    const item = current.questions[q];
    const source = getQuestion(item.questionId);
    const limit = (source ? publicQuestion(source, q, item.instanceId) : null)?.limitSec ?? 30;
    await client.query(
      "INSERT INTO battle_answers (battle_id, round_no, user_id, q_index, limit_sec, opened_at) VALUES ($1, $2, $3, $4, $5, $6)",
      [battleId, current.round_no, userId, q, limit, now],
    );
    return { deadlineAt: new Date(now.getTime() + limit * 1000).toISOString(), serverNow: now.toISOString() };
  });
}

/** Принимает ответ, проверяет его на сервере и сразу возвращает вердикт. */
export async function answerQuestion(pool, userId, battleId, roundNo, index, response, { now = new Date(), notify = null, config = null } = {}) {
  return withTransaction(pool, async (client) => {
    await lockBattle(client, battleId, userId);
    // Сначала «ленивое» закрытие просроченных ответов, в том числе моего собственного.
    let ctx = await advance(client, battleId, now, { actorId: userId, notify, config });
    const { current } = requireTurn(ctx, userId, roundNo, "play");
    const q = questionIndex(current, index);
    const row = ctx.answers.find((item) => item.round_no === current.round_no && item.user_id === userId && item.q_index === q);
    if (!row) throw new ApiError(409, "Вопрос ещё не открыт");
    const item = current.questions[q];
    const question = questionOf(item);
    if (row.answered_at) {
      if (row.timed_out) return { verdict: verdictOf(question, row), roundComplete: isDone(current, sideOf(ctx.battle, userId)) };
      throw new ApiError(409, "Ответ уже принят");
    }

    const given = typeof response === "string" || typeof response === "number" ? String(response).slice(0, 40) : "";
    const graded = given ? gradeQuestion(getQuestion(item.questionId), given, item.instanceId) : null;
    const correct = Boolean(graded?.correct);
    // Пустой ответ в конце времени — это «время вышло», а не осознанный пропуск.
    const elapsedMs = now.getTime() - new Date(row.opened_at).getTime();
    const timedOut = !given && elapsedMs >= row.limit_sec * 1000 - 1500;
    await client.query(
      `UPDATE battle_answers SET answered_at = $5, response = $6::jsonb, correct = $7, timed_out = $8
        WHERE battle_id = $1 AND round_no = $2 AND user_id = $3 AND q_index = $4`,
      [battleId, current.round_no, userId, q, now, JSON.stringify(given), correct, timedOut],
    );
    const source = getQuestion(item.questionId);
    await client.query(
      `INSERT INTO skill_attempts (
         user_id, question_id, skill, source, correct, verified,
         question_revision, instance_id, session_id, context, response,
         score, max_score, first_try, hints_used, timed_out, skipped,
         duration_ms, time_limit_sec, grader_version
       ) VALUES (
         $1::uuid, $2::text, $3, 'battle', $4, true,
         $5, $6, $7, 'battle', $8::jsonb,
         $9, 1,
         NOT EXISTS (SELECT 1 FROM skill_attempts WHERE user_id = $1::uuid AND question_id = $2::text),
         0, $14, $10,
         $11, $12, $13
       )`,
      [
        userId, item.questionId, source?.skill ?? "", correct,
        source?.revision ?? 1, item.instanceId, battleId, JSON.stringify(given),
        correct ? 1 : 0, !given && !timedOut,
        Math.max(0, elapsedMs), row.limit_sec, GRADER_VERSION, timedOut,
      ],
    );

    ctx = await advance(client, battleId, now, { actorId: userId, notify, config });
    const updated = ctx.rounds.find((round) => round.round_no === current.round_no);
    return {
      verdict: { correct, timedOut, correctText: question ? correctText(question) : "", explanation: question?.explanation ?? "" },
      roundComplete: Boolean(updated && isDone(updated, sideOf(ctx.battle, userId))),
    };
  });
}

/** Игрок увидел экран результата: награды больше не показываются. */
export async function markBattleSeen(pool, userId, battleId) {
  return withTransaction(pool, async (client) => {
    const battle = await lockBattle(client, battleId, userId);
    await client.query(`UPDATE battles SET ${COL[sideOf(battle, userId)]}_seen = true WHERE id = $1`, [battleId]);
    if (battle.status === "finished") {
      await client.query("UPDATE user_achievements SET shown_at = now() WHERE user_id = $1 AND battle_id = $2 AND shown_at IS NULL", [userId, battleId]);
    }
    return { ok: true };
  });
}

/* ---------- Планировщик ---------- */

/** Закрывает матчи с истёкшим сроком хода: техническая победа или «время вышло» у обоих. */
export async function expireBattles(pool, { now = new Date(), notify = null, config = null } = {}) {
  const due = await pool.query("SELECT id, challenger_id FROM battles WHERE status = 'open' AND turn_deadline_at < $1", [now]);
  let closed = 0;
  for (const row of due.rows) {
    await withTransaction(pool, async (client) => {
      await client.query("SELECT 1 FROM battles WHERE id = $1 FOR UPDATE", [row.id]);
      const ctx = await advance(client, row.id, now, { notify, config });
      if (ctx.battle.status !== "open") closed += 1;
    });
  }
  return closed;
}

/** Кому и по какому матчу напомнить: срок хода истекает в ближайшие `withinHours` часов. */
export async function battleDueSoon(pool, { now = new Date(), withinHours = 6 } = {}) {
  const soon = plusHours(now, withinHours);
  const { rows } = await pool.query(
    "SELECT id FROM battles WHERE status = 'open' AND turn_deadline_at > $1 AND turn_deadline_at <= $2",
    [now, soon],
  );
  const result = [];
  const client = await pool.connect();
  try {
    for (const row of rows) {
      const ctx = await loadContext(client, row.id);
      const names = await peopleNames(client, [ctx.battle.challenger_id, ctx.battle.opponent_id]);
      for (const side of SIDES) {
        if (!["pick", "play"].includes(actionFor(ctx, side))) continue;
        result.push({
          battleId: row.id,
          userId: idOf(ctx.battle, side),
          opponent: names.get(idOf(ctx.battle, otherSide(side))) ?? "Соперник",
          deadlineAt: new Date(ctx.battle.turn_deadline_at),
        });
      }
    }
  } finally {
    client.release();
  }
  return result;
}

export { QUESTIONS_PER_ROUND, EXTRA_ROUND_NO };
