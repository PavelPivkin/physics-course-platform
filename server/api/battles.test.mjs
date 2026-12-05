import "./tz.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { questionById } from "../../src/data/questionBank.ts";
import { instantiateQuestion, optionIdOf } from "../../src/lib/assessment/grading.ts";
import { createInitialState } from "../../src/lib/gamification/economy.ts";
import { buildApp } from "./app.mjs";
import {
  answerQuestion,
  battleDueSoon,
  createBattle,
  expireBattles,
  getBattle,
  getRoundPackage,
  listBattles,
  markBattleSeen,
  openQuestion,
  pickTopic,
} from "./battles.mjs";
import { loadConfig } from "./config.mjs";
import { createPool, migrate } from "./db.mjs";
import { battleFromBot, ensureDevBots, runBotMoves } from "./devbots.mjs";
import { getPlayerState } from "./service.mjs";

/**
 * «Борьба умов» на настоящем PostgreSQL.
 * Запуск: TEST_DATABASE_URL=postgres://localhost/physics_test npm run test:server
 */
const url = process.env.TEST_DATABASE_URL;
const skip = !url ? "нет TEST_DATABASE_URL" : !/_test(\?|$)/.test(url) ? "имя тестовой базы должно оканчиваться на _test" : false;

async function harness(t) {
  const pool = createPool(url);
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migrate(pool, { info() {} });
  const sent = [];
  const send = async (_config, channel, target, text) => {
    sent.push({ channel, target, text });
    return true;
  };
  const config = loadConfig({ DATABASE_URL: url, TELEGRAM_WEBHOOK_SECRET: "tg", MAX_WEBHOOK_SECRET: "mx", TELEGRAM_BOT_USERNAME: "physics_bot" });
  const app = buildApp({ pool, config, send, logger: false });
  t.after(async () => {
    await app.close();
    await pool.end();
  });

  async function login(providerId, name) {
    const created = (await app.inject({ method: "POST", url: "/api/auth/bot-session" })).json();
    await app.inject({
      method: "POST",
      url: "/webhooks/telegram",
      headers: { "x-telegram-bot-api-secret-token": "tg" },
      payload: { message: { text: `/start login_${created.token}`, from: { id: providerId, first_name: name }, chat: { id: providerId } } },
    });
    const ready = (await app.inject({ method: "GET", url: `/api/auth/bot-session/${created.token}` })).json();
    const headers = { authorization: `Bearer ${ready.sessionToken}` };
    const call = async (method, path, payload) => {
      const response = await app.inject({ method, url: path, headers, payload });
      return { status: response.statusCode, body: response.json() };
    };
    const me = (await call("GET", "/api/me")).body;
    return { id: me.id, code: me.friendCode, call };
  }

  const befriend = async (a, b) => assert.equal((await b.call("POST", "/api/friends/accept", { code: a.code })).status, 200);
  return { pool, app, sent, login, befriend };
}

const respond = (item, ok) => {
  const question = instantiateQuestion(questionById.get(item.id), item.instanceId);
  if (question.kind === "single") {
    const wrong = question.options.findIndex((_, index) => index !== question.answer);
    return optionIdOf(ok ? question.answer : wrong);
  }
  return ok ? String(question.value) : "987654";
};

/** Играет раунд: `oks` — верно ли отвечаем на каждый из трёх вопросов. Время идёт: 5 секунд на вопрос. */
async function playRound(pool, userId, battleId, roundNo, oks, start) {
  const pack = await getRoundPackage(pool, userId, battleId, roundNo, { now: start });
  assert.equal(pack.questions.length, 3);
  let last;
  for (const item of pack.questions) {
    const openedAt = new Date(start.getTime() + item.index * 10_000);
    await openQuestion(pool, userId, battleId, roundNo, item.index, { now: openedAt });
    last = await answerQuestion(pool, userId, battleId, roundNo, item.index, respond(item, oks[item.index]), { now: new Date(openedAt.getTime() + 5_000) });
  }
  assert.equal(last.roundComplete, true);
  return last;
}

async function pick(pool, userId, battleId, roundNo, now) {
  const state = await getBattle(pool, userId, battleId, { now });
  const round = state.rounds.find((item) => item.no === roundNo);
  assert.ok(round.choices.length >= 1 && round.choices.length <= 3);
  await pickTopic(pool, userId, battleId, roundNo, round.choices[0].node, { now });
}

test("Борьба умов: ходы по очереди, награды, достижения и показ результата один раз", { skip }, async (t) => {
  const { pool, login, befriend } = await harness(t);
  const anna = await login(2001, "Анна");
  const boris = await login(2002, "Борис");
  const stranger = await login(2003, "Чужой");
  let now = new Date("2026-12-05T10:00:00Z");

  assert.equal((await anna.call("POST", "/api/battles", { friendId: boris.id })).status, 403, "не друг");
  await befriend(anna, boris);
  const created = await anna.call("POST", "/api/battles", { friendId: boris.id });
  assert.equal(created.status, 200);
  const battleId = created.body.id;
  assert.equal(created.body.nextAction, "pick");
  assert.equal((await anna.call("POST", "/api/battles", { friendId: boris.id })).status, 409, "второй открытый матч с другом");
  assert.equal((await stranger.call("GET", `/api/battles/${battleId}`)).status, 404);
  assert.equal((await boris.call("GET", `/api/battles/${battleId}`)).body.nextAction, "wait");
  await assert.rejects(pickTopic(pool, boris.id, battleId, 1, "math", { now }), /не ваш/);

  const hidden = (await boris.call("GET", `/api/battles/${battleId}`)).body;
  assert.equal(hidden.rounds[0].choices, undefined, "тема выбирается только вызвавшим");

  await pick(pool, anna.id, battleId, 1, now);
  await assert.rejects(getRoundPackage(pool, boris.id, battleId, 1, { now }), /не ваш ход/);
  const pack = await getRoundPackage(pool, anna.id, battleId, 1, { now });
  assert.equal(JSON.stringify(pack).includes("correctText"), false, "пакет раунда без ответов");
  assert.equal(JSON.stringify(pack).includes('"answer"'), false);
  assert.deepEqual(pack.questions.map((item) => item.kind), ["single", "single", "number"]);
  assert.ok(pack.questions.every((item) => item.limitSec > 0));

  await assert.rejects(answerQuestion(pool, anna.id, battleId, 1, 0, "o1", { now }), /не открыт/);
  await assert.rejects(openQuestion(pool, anna.id, battleId, 1, 1, { now }), /предыдущий/);
  const opened = await openQuestion(pool, anna.id, battleId, 1, 0, { now });
  const reopened = await openQuestion(pool, anna.id, battleId, 1, 0, { now: new Date(now.getTime() + 3_000) });
  assert.equal(reopened.deadlineAt, opened.deadlineAt, "перезагрузка не даёт новых секунд");
  const resumed = await getRoundPackage(pool, anna.id, battleId, 1, { now: new Date(now.getTime() + 3_000) });
  assert.equal(resumed.progress[0].status, "open");
  assert.equal(resumed.progress[0].deadlineAt, opened.deadlineAt);

  const first = await answerQuestion(pool, anna.id, battleId, 1, 0, respond(pack.questions[0], true), { now: new Date(now.getTime() + 4_000) });
  assert.equal(first.verdict.correct, true);
  assert.equal(first.roundComplete, false);
  await assert.rejects(answerQuestion(pool, anna.id, battleId, 1, 0, "o1", { now }), /уже принят/);
  for (const item of pack.questions.slice(1)) {
    await openQuestion(pool, anna.id, battleId, 1, item.index, { now: new Date(now.getTime() + 20_000 * item.index) });
    await answerQuestion(pool, anna.id, battleId, 1, item.index, respond(item, true), { now: new Date(now.getTime() + 20_000 * item.index + 3_000) });
  }

  assert.equal((await getBattle(pool, boris.id, battleId, { now })).nextAction, "play");
  const annaMid = await getBattle(pool, anna.id, battleId, { now });
  assert.equal(annaMid.rounds[0].myCorrect, 3);
  assert.equal(annaMid.rounds[0].theirCorrect, null, "счёт соперника скрыт, пока он не сыграл");
  assert.equal(annaMid.nextAction, "wait");

  now = new Date(now.getTime() + 3_600_000);
  await playRound(pool, boris.id, battleId, 1, [false, false, false], now);
  const afterOne = await getBattle(pool, anna.id, battleId, { now });
  assert.deepEqual(afterOne.score, { me: 1, them: 0 });
  assert.equal(afterOne.rounds[0].theirCorrect, 0);
  assert.deepEqual(afterOne.rounds[0].theirResults, [false, false, false]);
  assert.equal(afterOne.currentRound, 2);
  assert.equal(afterOne.nextAction, "wait");
  assert.equal((await getBattle(pool, boris.id, battleId, { now })).nextAction, "pick", "во втором раунде выбирает соперник");

  // Раунды 2–4: Анна выигрывает все, победа досрочно (4:0 при двух оставшихся).
  for (let round = 2; round <= 4; round += 1) {
    now = new Date(now.getTime() + 3_600_000);
    const starter = round % 2 === 0 ? boris : anna;
    const second = starter === boris ? anna : boris;
    await pick(pool, starter.id, battleId, round, now);
    await playRound(pool, starter.id, battleId, round, starter === anna ? [true, true, true] : [false, false, false], now);
    await playRound(pool, second.id, battleId, round, second === anna ? [true, true, true] : [false, false, false], now);
  }

  const final = await getBattle(pool, anna.id, battleId, { now });
  assert.equal(final.status, "finished");
  assert.equal(final.winner, "me");
  assert.equal(final.reason, "early");
  assert.deepEqual(final.score, { me: 4, them: 0 });
  assert.equal(final.nextAction, "result");
  assert.equal(final.resultUnseen, true);
  assert.equal(final.reward.lumens, 15);
  assert.equal(final.reward.impulse, 12 * 3 + 15);
  assert.deepEqual(final.reward.achievements.map((item) => item.id).sort(), ["battle-early-win", "battle-perfect-round", "battle-wins-1"]);
  assert.ok(final.reward.achievements.find((item) => item.id === "battle-wins-1").items.length >= 1);

  const loser = await getBattle(pool, boris.id, battleId, { now });
  assert.equal(loser.winner, "them");
  assert.equal(loser.reward.lumens, 0);
  assert.equal(loser.reward.impulse, 0);
  assert.deepEqual(loser.reward.achievements, []);

  const state = await getPlayerState(pool, anna.id);
  assert.ok(state.progress.achievements.includes("battle-wins-1"));
  const startLumens = createInitialState().progress.lumens;
  assert.equal(state.progress.lumens, startLumens + 15);
  const ledger = await pool.query("SELECT currency, amount FROM economy_ledger WHERE user_id = $1 AND event_id = $2 ORDER BY currency", [anna.id, `battle:${battleId}`]);
  assert.deepEqual(ledger.rows, [{ currency: "impulse", amount: 51 }, { currency: "lumens", amount: 15 }]);

  // Награда показывается один раз и не начисляется повторно.
  await markBattleSeen(pool, anna.id, battleId);
  const again = await getBattle(pool, anna.id, battleId, { now });
  assert.equal(again.resultUnseen, false);
  assert.equal(again.reward, null);
  assert.equal((await getPlayerState(pool, anna.id)).progress.lumens, startLumens + 15);

  const list = await listBattles(pool, anna.id, { now });
  assert.equal(list.battles.length, 1);
  assert.deepEqual(list.stats, { wins: 1, rank: 1, toNext: 9 });
  const attempts = await pool.query("SELECT count(*)::int AS count FROM skill_attempts WHERE user_id = $1 AND source = 'battle'", [anna.id]);
  assert.equal(attempts.rows[0].count, 12);
});

test("Борьба умов: время ответа считает сервер", { skip }, async (t) => {
  const { pool, login, befriend } = await harness(t);
  const anna = await login(2101, "Анна");
  const boris = await login(2102, "Борис");
  await befriend(anna, boris);
  const now = new Date("2026-12-05T10:00:00Z");
  const { id: battleId } = await createBattle(pool, anna.id, boris.id, { now });
  await pick(pool, anna.id, battleId, 1, now);
  const pack = await getRoundPackage(pool, anna.id, battleId, 1, { now });
  const limit = pack.questions[0].limitSec;
  await openQuestion(pool, anna.id, battleId, 1, 0, { now });
  const late = await answerQuestion(pool, anna.id, battleId, 1, 0, respond(pack.questions[0], true), { now: new Date(now.getTime() + (limit + 5) * 1000) });
  assert.equal(late.verdict.timedOut, true);
  assert.equal(late.verdict.correct, false, "поздний верный ответ не засчитывается");
  assert.ok(late.verdict.correctText);

  // Ответ в пределах допуска на сеть засчитывается.
  await openQuestion(pool, anna.id, battleId, 1, 1, { now });
  const edge = await answerQuestion(pool, anna.id, battleId, 1, 1, respond(pack.questions[1], true), { now: new Date(now.getTime() + pack.questions[1].limitSec * 1000 + 1500) });
  assert.equal(edge.verdict.correct, true);

  // Брошенный вопрос закрывается сам, когда время вышло: раунд можно завершить.
  await openQuestion(pool, anna.id, battleId, 1, 2, { now });
  const much = new Date(now.getTime() + 600_000);
  const state = await getBattle(pool, anna.id, battleId, { now: much });
  assert.equal(state.rounds[0].myCorrect, 1);
  assert.equal(state.rounds[0].mine[2].timedOut, true);
});

test("Борьба умов: срок хода, техническая победа и напоминание", { skip }, async (t) => {
  const { pool, login, befriend, sent } = await harness(t);
  const anna = await login(2201, "Анна");
  const boris = await login(2202, "Борис");
  await befriend(anna, boris);
  await boris.call("PUT", "/api/me", { notifyEnabled: true, notifyChannel: "telegram" });
  const start = new Date("2026-12-05T10:00:00Z");
  const { id: battleId } = await createBattle(pool, anna.id, boris.id, { now: start });

  // Анна не выбрала тему за 24 часа — техническое поражение, награды нет.
  const due = await battleDueSoon(pool, { now: new Date(start.getTime() + 20 * 3_600_000), withinHours: 6 });
  assert.deepEqual(due.map((item) => item.userId), [anna.id]);
  const closed = await expireBattles(pool, { now: new Date(start.getTime() + 25 * 3_600_000), notify: async (userId, text) => sent.push({ userId, text }) });
  assert.equal(closed, 1);
  const result = await getBattle(pool, boris.id, battleId, { now: new Date(start.getTime() + 26 * 3_600_000) });
  assert.equal(result.status, "finished");
  assert.equal(result.reason, "forfeit");
  assert.equal(result.winner, "me");
  assert.deepEqual(result.reward, { lumens: 0, impulse: 0, achievements: [] });
  assert.ok(sent.some((item) => item.userId === boris.id && /победа за тобой/.test(item.text)));
  assert.ok(sent.some((item) => item.userId === anna.id && /24 часа/.test(item.text)));
  assert.equal((await getPlayerState(pool, boris.id)).progress.achievements.length, 0, "за техническую победу достижений нет");
  assert.deepEqual((await listBattles(pool, boris.id, { now: start })).stats, { wins: 0, rank: 0, toNext: 1 });

  // После завершения можно начать новый матч.
  assert.ok((await createBattle(pool, boris.id, anna.id, { now: new Date(start.getTime() + 27 * 3_600_000) })).id);
});

test("Борьба умов: тестовый бот вызывает, выбирает тему и доигрывает матч до конца", { skip }, async (t) => {
  const { pool, login } = await harness(t);
  const anna = await login(2301, "Анна");
  await ensureDevBots(pool);
  const { id: battleId } = await battleFromBot(pool, anna.id);
  let state = await getBattle(pool, anna.id, battleId);
  assert.equal(state.nextAction, "play", "бот уже сыграл первый раунд");
  assert.equal(state.opponent.name.length > 0, true);
  const botId = state.opponent.id;

  for (let step = 0; step < 40 && state.status === "open"; step += 1) {
    if (state.nextAction === "pick") {
      const round = state.rounds.find((item) => item.no === state.currentRound);
      await pickTopic(pool, anna.id, battleId, round.no, round.choices[0].node);
    } else if (state.nextAction === "play") {
      const pack = await getRoundPackage(pool, anna.id, battleId, state.currentRound);
      for (const item of pack.questions) {
        await openQuestion(pool, anna.id, battleId, pack.round, item.index);
        await answerQuestion(pool, anna.id, battleId, pack.round, item.index, respond(item, item.index !== 2));
      }
    }
    await runBotMoves(pool, botId, battleId);
    state = await getBattle(pool, anna.id, battleId);
  }
  assert.equal(state.status, "finished");
  assert.ok(["me", "them", "draw"].includes(state.winner));
  assert.ok(state.rounds.length >= 1);
});
