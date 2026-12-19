import { avatarItems, defaultAvatar } from "../../src/data/avatarCatalog.ts";
import { getBankCache, getQuestion } from "./bank-cache.mjs";
import { instantiateQuestion, optionIdOf } from "../../src/lib/assessment/grading.ts";
import { dateKey, isoWeekKey } from "../../src/lib/gamification/dates.ts";
import { createInitialState, normalizeState } from "../../src/lib/gamification/economy.ts";
import { answerQuestion, createBattle, getBattle, getRoundPackage, openQuestion, pickTopic } from "./battles.mjs";
import { withTransaction } from "./db.mjs";
import { createDuel, submitDuel, ApiError } from "./service.mjs";
import { pickLeagueGroup } from "./logic.mjs";
import { randomFriendCode, randomToken } from "./tokens.mjs";

/**
 * Тестовые «друзья» для ручной проверки в одиночку (DEV_BOTS=true).
 * Это обычные пользователи в базе с telegram_user_id вида `dev-bot-N`: им не отправляются сообщения,
 * а в дуэлях за них отвечает сервер. В боевом режиме модуль не используется.
 */

export const DEV_ID_PREFIX = "dev-bot-";

const PEOPLE = [
  { name: "Маша", accuracy: 0.8, streak: 12, impulse: 640, avatar: { headShape: "head-oval", hairStyle: "hair-long", hairColor: "hc-pink", eyes: "eyes-happy", mouth: "mouth-grin", outfit: "outfit-sweater", background: "bg-sunset", skinTone: "skin-1" } },
  { name: "Ваня", accuracy: 0.55, streak: 3, impulse: 210, avatar: { headShape: "head-square", hairStyle: "hair-spiky", hairColor: "hc-blue", eyes: "eyes-spiral", mouth: "mouth-zigzag", outfit: "outfit-labcoat", skinTone: "skin-3" } },
  { name: "Артём", accuracy: 0.65, streak: 0, impulse: 95, avatar: { headShape: "head-round", hairStyle: "hair-buzz", hairColor: "hc-black", eyes: "eyes-tired", mouth: "mouth-smirk", eyewear: "eyewear-square", outfit: "outfit-flannel", background: "bg-shack", skinTone: "skin-5" } },
  { name: "Соня", accuracy: 0.9, streak: 27, impulse: 910, avatar: { headShape: "head-pear", hairStyle: "hair-bun", hairColor: "hc-mint", eyes: "eyes-bright", face: "face-freckles", headwear: "hat-headband", outfit: "outfit-vest", background: "bg-night", skinTone: "skin-2" } },
  { name: "Лёша", accuracy: 0.4, streak: 1, impulse: 30, avatar: { headShape: "head-round", hairStyle: "hair-part", hairColor: "hc-red", eyes: "eyes-wide", mouth: "mouth-open", headwear: "hat-cap", outfit: "outfit-tee", skinTone: "skin-4" } },
];

const ownedAvatar = (avatar) => {
  const clean = { ...defaultAvatar };
  for (const [slot, id] of Object.entries(avatar)) {
    if (avatarItems.some((item) => item.id === id && item.slot === slot)) clean[slot] = id;
  }
  return clean;
};

async function upsertLeagueRow(client, userId, tier, impulse, now) {
  const weekKey = isoWeekKey(dateKey(now));
  const existing = await client.query("SELECT 1 FROM weekly_leagues WHERE week_key = $1 AND user_id = $2", [weekKey, userId]);
  if (existing.rowCount) {
    await client.query("UPDATE weekly_leagues SET impulse = $3 WHERE week_key = $1 AND user_id = $2", [weekKey, userId, impulse]);
    return;
  }
  const sizes = await client.query(
    "SELECT group_no, count(*)::int AS size FROM weekly_leagues WHERE week_key = $1 AND tier = $2 GROUP BY group_no ORDER BY group_no",
    [weekKey, tier],
  );
  const groupNo = pickLeagueGroup(new Map(sizes.rows.map((row) => [row.group_no, row.size])));
  await client.query("INSERT INTO weekly_leagues (week_key, user_id, tier, group_no, impulse) VALUES ($1, $2, $3, $4, $5)", [weekKey, userId, tier, groupNo, impulse]);
}

/** Создаёт тестовых ботов (если их ещё нет) и обновляет их Импульс в лиге текущей недели. */
export async function ensureDevBots(pool, now = new Date()) {
  return withTransaction(pool, async (client) => {
    const ids = [];
    for (const [index, person] of PEOPLE.entries()) {
      const providerId = `${DEV_ID_PREFIX}${index + 1}`;
      const found = await client.query("SELECT id FROM users WHERE telegram_user_id = $1", [providerId]);
      let id = found.rows[0]?.id;
      if (!id) {
        for (let attempt = 0; attempt < 5 && !id; attempt += 1) {
          const inserted = await client.query(
            `INSERT INTO users (display_name, telegram_user_id, friend_code, league_tier)
             VALUES ($1, $2, $3, 1) ON CONFLICT (friend_code) DO NOTHING RETURNING id`,
            [person.name, providerId, randomFriendCode()],
          );
          id = inserted.rows[0]?.id;
        }
      }
      const state = createInitialState(now);
      state.profile.displayName = person.name;
      state.avatar = ownedAvatar(person.avatar);
      const today = dateKey(now);
      state.progress.currentStreak = person.streak;
      state.progress.longestStreak = person.streak;
      state.progress.lastCompletedOn = person.streak ? today : null;
      state.progress.totalImpulse = person.impulse;
      state.progress.weeklyImpulse = Math.round(person.impulse / 4);
      state.progress.daily.streakCounted = person.streak > 0;
      await client.query(
        `INSERT INTO player_state (user_id, state, guest_imported) VALUES ($1, $2, true)
         ON CONFLICT (user_id) DO UPDATE SET state = EXCLUDED.state, updated_at = now()`,
        [id, JSON.stringify(normalizeState(state, now))],
      );
      await upsertLeagueRow(client, id, 1, state.progress.weeklyImpulse, now);
      ids.push(id);
    }
    return ids;
  });
}

const BOT_FILTER = `COALESCE(telegram_user_id, '') LIKE '${DEV_ID_PREFIX}%'`;

/** Подружить пользователя со всеми тестовыми ботами. Возвращает число новых дружб. */
export async function befriendDevBots(pool, userId) {
  const bots = await pool.query(`SELECT id FROM users WHERE ${BOT_FILTER}`);
  let created = 0;
  for (const bot of bots.rows) {
    if (bot.id === userId) continue;
    const [a, b] = bot.id < userId ? [bot.id, userId] : [userId, bot.id];
    const inserted = await pool.query("INSERT INTO friendships (user_a, user_b) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1", [a, b]);
    created += inserted.rowCount;
  }
  return created;
}

/** При запуске подружить всех настоящих пользователей с ботами. */
export async function befriendAllRealUsers(pool) {
  const users = await pool.query(`SELECT id FROM users WHERE NOT (${BOT_FILTER})`);
  let total = 0;
  for (const user of users.rows) total += await befriendDevBots(pool, user.id);
  return total;
}

export async function isDevBot(pool, userId) {
  const found = await pool.query(`SELECT 1 FROM users WHERE id = $1 AND ${BOT_FILTER}`, [userId]);
  return found.rowCount > 0;
}

/** Ответы бота: верный ответ с заданной вероятностью, время 3–12 секунд на вопрос. */
export function botAnswers(questionIds, accuracy, random = Math.random) {
  return questionIds.map((id) => {
    const question = getBankCache().singleById.get(id);
    const options = question?.options?.length ?? 4;
    const correct = random() < accuracy;
    let answerIndex = question?.answer ?? 0;
    if (!correct) {
      const wrong = [...Array(options).keys()].filter((index) => index !== question?.answer);
      answerIndex = wrong[Math.floor(random() * wrong.length)] ?? 0;
    }
    return { questionId: id, answerIndex, ms: 3000 + Math.floor(random() * 9000) };
  });
}

async function accuracyOf(pool, botId) {
  const row = await pool.query("SELECT display_name FROM users WHERE id = $1", [botId]);
  return PEOPLE.find((person) => person.name === row.rows[0]?.display_name)?.accuracy ?? 0.6;
}

/** Бот отвечает в дуэли, которую ему прислали, спустя пару секунд. */
export function scheduleBotReply(pool, botId, duelId, questionIds, log, delayMs = 2500) {
  const timer = setTimeout(async () => {
    try {
      await submitDuel(pool, botId, duelId, botAnswers(questionIds, await accuracyOf(pool, botId)));
    } catch (error) {
      if (!(error instanceof ApiError)) log?.warn?.(error, "ответ бота в дуэли");
    }
  }, delayMs);
  timer.unref();
}

/** Бот сам вызывает пользователя: дуэль создаётся, бот сразу отправляет свои ответы. */
export async function challengeFromBot(pool, userId) {
  const bots = await pool.query(
    `SELECT u.id FROM users u
      WHERE COALESCE(u.telegram_user_id, '') LIKE '${DEV_ID_PREFIX}%'
        AND NOT EXISTS (
          SELECT 1 FROM duels d WHERE d.status = 'open' AND d.expires_at > now()
            AND ((d.challenger_id = u.id AND d.opponent_id = $1) OR (d.challenger_id = $1 AND d.opponent_id = u.id)))
      ORDER BY random() LIMIT 1`,
    [userId],
  );
  if (!bots.rowCount) throw new ApiError(409, "Все тестовые друзья уже сыграли с вами: завершите текущие дуэли");
  const botId = bots.rows[0].id;
  await befriendDevBots(pool, userId);
  const duel = await createDuel(pool, botId, userId);
  await submitDuel(pool, botId, duel.id, botAnswers(duel.questions.map((question) => question.id), await accuracyOf(pool, botId)));
  return { id: duel.id };
}

export const DEV_GROUP_TITLE = "Тестовая группа (боты)";

/**
 * Для ручной проверки кабинета преподавателя: делает пользователя преподавателем и заводит группу,
 * куда уже вступили тестовые боты. Повторный вызов ничего не дублирует.
 */
export async function createDevGroup(pool, userId) {
  return withTransaction(pool, async (client) => {
    await client.query("UPDATE users SET role = 'teacher' WHERE id = $1 AND role = 'student'", [userId]);
    let id = (await client.query("SELECT id FROM groups WHERE created_by = $1 AND title = $2", [userId, DEV_GROUP_TITLE])).rows[0]?.id;
    if (!id) {
      id = (await client.query(
        "INSERT INTO groups (kind, title, created_by, invite_token) VALUES ('class', $1, $2, $3) RETURNING id",
        [DEV_GROUP_TITLE, userId, randomToken(24)],
      )).rows[0].id;
      await client.query("INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, 'teacher')", [id, userId]);
    }
    const bots = await client.query(`SELECT id FROM users WHERE ${BOT_FILTER} AND id <> $1`, [userId]);
    for (const bot of bots.rows) {
      await client.query(
        `INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, 'student')
         ON CONFLICT (group_id, user_id) DO UPDATE SET left_at = NULL WHERE group_members.role = 'student'`,
        [id, bot.id],
      );
    }
    return { id, students: bots.rowCount };
  });
}

/* ---------- «Борьба умов» ---------- */

/** Ответ бота в матче: верный с вероятностью `accuracy`, иначе заведомо неверный. */
export function botBattleResponse(question, accuracy, random = Math.random) {
  const correct = random() < accuracy;
  if (question.kind === "single") {
    const options = question.options.length;
    const wrong = [...Array(options).keys()].filter((index) => index !== question.answer);
    const index = correct ? question.answer : wrong[Math.floor(random() * wrong.length)] ?? 0;
    return optionIdOf(index);
  }
  if (question.kind === "number") return String(correct ? question.value : Math.abs(question.value) * 1.7 + 1);
  return "";
}

/**
 * Бот делает всё, что может: выбирает тему, играет раунд. Останавливается, когда ход за человеком
 * или матч окончен. Ошибки состояния (гонка с другим запросом) не считаются сбоем.
 */
export async function runBotMoves(pool, botId, battleId, { notify = null, log = null, config = null } = {}) {
  const accuracy = await accuracyOf(pool, botId);
  try {
    for (let step = 0; step < 24; step += 1) {
      const state = await getBattle(pool, botId, battleId, { notify, config });
      if (state.status !== "open") return;
      const roundNo = state.currentRound;
      if (state.nextAction === "pick") {
        const round = state.rounds.find((item) => item.no === roundNo);
        const choice = round?.choices?.[Math.floor(Math.random() * (round.choices.length || 1))];
        if (!choice) return;
        await pickTopic(pool, botId, battleId, roundNo, choice.node, { notify, config });
      } else if (state.nextAction === "play") {
        const pack = await getRoundPackage(pool, botId, battleId, roundNo, { notify, config });
        for (const item of pack.questions) {
          if (pack.progress[item.index]?.status === "done") continue;
          await openQuestion(pool, botId, battleId, roundNo, item.index, { notify, config });
          const question = getQuestion(item.id);
          const source = question ? instantiateQuestion(question, item.instanceId) : null;
          await answerQuestion(pool, botId, battleId, roundNo, item.index, source ? botBattleResponse(source, accuracy) : "", { notify, config });
        }
      } else {
        return;
      }
    }
  } catch (error) {
    if (!(error instanceof ApiError)) log?.warn?.(error, "ход бота в Борьбе умов");
  }
}

/** Бот отвечает человеку спустя пару секунд, как живой друг. */
export function scheduleBotBattle(pool, botId, battleId, options = {}, delayMs = 2500) {
  const timer = setTimeout(() => {
    runBotMoves(pool, botId, battleId, options).catch((error) => options.log?.warn?.(error, "ход бота"));
  }, delayMs);
  timer.unref();
}

/** Бот сам бросает вызов: создаёт матч, выбирает тему и играет свой первый раунд. */
export async function battleFromBot(pool, userId, options = {}) {
  const bots = await pool.query(
    `SELECT u.id FROM users u
      WHERE COALESCE(u.telegram_user_id, '') LIKE '${DEV_ID_PREFIX}%'
        AND NOT EXISTS (
          SELECT 1 FROM battles b WHERE b.status = 'open'
            AND ((b.challenger_id = u.id AND b.opponent_id = $1) OR (b.challenger_id = $1 AND b.opponent_id = u.id)))
      ORDER BY random() LIMIT 1`,
    [userId],
  );
  if (!bots.rowCount) throw new ApiError(409, "Все тестовые друзья уже играют с вами: завершите текущие матчи");
  const botId = bots.rows[0].id;
  await befriendDevBots(pool, userId);
  const battle = await createBattle(pool, botId, userId);
  await runBotMoves(pool, botId, battle.id, options);
  return { id: battle.id };
}
