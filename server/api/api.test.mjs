import "./tz.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { questionBank, questionById } from "../../src/data/questionBank.ts";
import { createInitialState } from "../../src/lib/gamification/economy.ts";
import { buildApp } from "./app.mjs";
import { configuredBots, friendLinks, linkMessengerLinks, loginLinks, parseMaxUpdate, parseTelegramUpdate, sendBotMessage } from "./bots.mjs";
import { escapeMarkdown, siteLink } from "./bot-text.mjs";
import { loadConfig } from "./config.mjs";
import { applyGameEvent } from "./game.mjs";
import {
  LEAGUE_GROUP_SIZE,
  pairStreakStep,
  parseStartPayload,
  pickLeagueGroup,
  reminderKind,
  scoreDuelAnswers,
  settleDuel,
  settleLeagueGroup,
} from "./logic.mjs";
import { hashToken, randomFriendCode, randomToken, secretsMatch } from "./tokens.mjs";

const day = (key, hour = 12) => new Date(`${key}T${String(hour).padStart(2, "0")}:00:00`);
const options = { intensiveOpenBeta: true };

/* ---------- Токены ---------- */

test("токены: случайные, хеш стабилен, код приглашения без похожих символов", () => {
  assert.notEqual(randomToken(), randomToken());
  assert.equal(hashToken("a"), hashToken("a"));
  assert.notEqual(hashToken("a"), hashToken("b"));
  for (let index = 0; index < 50; index += 1) assert.match(randomFriendCode(), /^[A-HJ-NP-Z2-9]{8}$/);
});

test("секреты вебхуков: пустой ожидаемый секрет всегда отвергается", () => {
  assert.equal(secretsMatch("s3cret", "s3cret"), true);
  assert.equal(secretsMatch("s3cret", "other!"), false);
  assert.equal(secretsMatch("s3cret", undefined), false);
  assert.equal(secretsMatch("", ""), false);
});

/* ---------- Боты ---------- */

test("разбор start-параметра", () => {
  assert.deepEqual(parseStartPayload("login_abc123"), { kind: "login", value: "abc123" });
  assert.deepEqual(parseStartPayload("friend_K7M2Q9XA"), { kind: "friend", value: "K7M2Q9XA" });
  assert.deepEqual(parseStartPayload("link_tokenABCD"), { kind: "link", value: "tokenABCD" });
  assert.equal(parseStartPayload("hack_abc123"), null);
  assert.equal(parseStartPayload("login_"), null);
  assert.equal(parseStartPayload(undefined), null);
});

test("Telegram: /start login_<token> превращается в событие входа", () => {
  const parsed = parseTelegramUpdate({
    message: { text: "/start login_abcdef123456", from: { id: 42, first_name: "Анна", last_name: "Ёлкина" }, chat: { id: 42 } },
  });
  assert.equal(parsed.channel, "telegram");
  assert.equal(parsed.providerUserId, "42");
  assert.equal(parsed.name, "Анна Ёлкина");
  assert.deepEqual(parsed.start, { kind: "login", value: "abcdef123456" });
  assert.equal(parseTelegramUpdate({ message: { text: "привет", from: { id: 1 } } }), null);
  assert.equal(parseTelegramUpdate({ message: { text: "/start", from: { id: 1, is_bot: true } } }), null);
  assert.equal(parseTelegramUpdate({ message: { text: "/start", from: { id: 7, first_name: "Я" }, chat: { id: 7 } } }).start, null);
});

test("MAX: bot_started с payload", () => {
  const parsed = parseMaxUpdate({
    update_type: "bot_started",
    chat_id: 555,
    user: { user_id: 99, name: "Борис" },
    payload: "login_zzzzzz999999",
  });
  assert.equal(parsed.channel, "max");
  assert.equal(parsed.providerUserId, "99");
  assert.equal(parsed.name, "Борис");
  assert.deepEqual(parsed.start, { kind: "login", value: "zzzzzz999999" });
  assert.equal(parseMaxUpdate({ update_type: "message_created" }), null);
});

test("ссылки входа и приглашения строятся из настроек бота", () => {
  const config = { telegram: { username: "physics_bot" }, max: { botLink: "https://max.ru/physics" }, siteUrl: "https://example.org/p" };
  assert.equal(loginLinks(config, "tok").telegram, "https://t.me/physics_bot?start=login_tok");
  assert.equal(loginLinks(config, "tok").max, "https://max.ru/physics?start=login_tok");
  assert.equal(friendLinks(config, "ABCD2345").site, "https://example.org/p/friends/?invite=ABCD2345");
  assert.equal(loginLinks({ telegram: {}, max: {} }, "tok").telegram, null);
  assert.equal(linkMessengerLinks(config, "tok").max, "https://max.ru/physics?start=link_tok");
  assert.deepEqual(configuredBots({ telegram: { token: "t", username: "b" }, max: { token: "", botLink: "https://max.ru/x" } }), { max: false, telegram: true });
});

test("sendBotMessage: Telegram и MAX используют свои адреса и заголовки; без токена ничего не шлёт", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return { ok: true };
  };
  const config = { telegram: { token: "TG" }, max: { token: "MX", apiBase: "https://platform-api2.max.ru" } };
  assert.equal(await sendBotMessage(config, "telegram", "42", "привет", fetchImpl), true);
  assert.match(calls[0].url, /api\.telegram\.org\/botTG\/sendMessage/);
  assert.equal(JSON.parse(calls[0].init.body).chat_id, "42");
  assert.equal(JSON.parse(calls[0].init.body).parse_mode, "Markdown");
  assert.equal(JSON.parse(calls[0].init.body).disable_web_page_preview, true);
  assert.equal(await sendBotMessage(config, "max", "99", "привет", fetchImpl), true);
  assert.match(calls[1].url, /platform-api2\.max\.ru\/messages\?user_id=99/);
  assert.equal(calls[1].init.headers.Authorization, "MX");
  assert.equal(JSON.parse(calls[1].init.body).format, "markdown");
  assert.equal(JSON.parse(calls[1].init.body).disable_link_preview, true);
  assert.equal(await sendBotMessage({ telegram: {}, max: {} }, "max", "1", "x", fetchImpl), false);
  await assert.rejects(sendBotMessage(config, "telegram", "1", "x", async () => ({ ok: false, status: 403 })));
});

test("именованная ссылка собирается из PUBLIC_SITE_URL и экранирует подпись", () => {
  const config = { siteUrl: "https://example.test" };
  assert.equal(siteLink(config, "/profile/", "профиль"), "[профиль](https://example.test/profile/)");
  assert.equal(siteLink(config, "/", "сайт"), "[сайт](https://example.test/)");
  assert.equal(siteLink({}, "/profile/", "профиль"), "профиль");
  assert.equal(escapeMarkdown("Рычаг_1"), "Рычаг\\_1");
  assert.equal(siteLink(config, "/homework/?id=1", "домашнюю работу"), "[домашнюю работу](https://example.test/homework/?id=1)");
});

/* ---------- Социальная логика ---------- */

test("парная серия: растёт только когда оба закрыли день, обрывается после пропуска", () => {
  assert.equal(pairStreakStep({ pairStreak: 3, pairLastOn: "2026-11-27" }, "2026-11-28", false), null);
  assert.deepEqual(pairStreakStep({ pairStreak: 3, pairLastOn: "2026-11-27" }, "2026-11-28", true), { pairStreak: 4, pairLastOn: "2026-11-28" });
  assert.equal(pairStreakStep({ pairStreak: 4, pairLastOn: "2026-11-28" }, "2026-11-28", true), null, "в тот же день не считаем дважды");
  assert.deepEqual(pairStreakStep({ pairStreak: 9, pairLastOn: "2026-11-20" }, "2026-11-28", true), { pairStreak: 1, pairLastOn: "2026-11-28" });
  assert.deepEqual(pairStreakStep({ pairStreak: 0, pairLastOn: null }, "2026-11-28", true), { pairStreak: 1, pairLastOn: "2026-11-28" });
});

test("дуэль: больше верных → победа, при равенстве быстрее, иначе ничья, пока не ответили оба — не завершена", () => {
  assert.deepEqual(settleDuel({ challengerCorrect: 4, opponentCorrect: null }), { done: false, winner: null });
  assert.equal(settleDuel({ challengerCorrect: 4, opponentCorrect: 3 }).winner, "challenger");
  assert.equal(settleDuel({ challengerCorrect: 2, opponentCorrect: 3 }).winner, "opponent");
  assert.equal(settleDuel({ challengerCorrect: 3, opponentCorrect: 3, challengerMs: 9000, opponentMs: 7000 }).winner, "opponent");
  assert.equal(settleDuel({ challengerCorrect: 3, opponentCorrect: 3, challengerMs: 5000, opponentMs: 5000 }).winner, null);
});

test("ответы дуэли проверяются по банку; чужие вопросы и подделка времени не помогают", () => {
  const bank = new Map(questionBank.map((question) => [question.id, question]));
  const [first, second] = questionBank;
  const result = scoreDuelAnswers(
    [first.id, second.id],
    [
      { questionId: first.id, answerIndex: first.answer, ms: 3000 },
      { questionId: second.id, answerIndex: (second.answer + 1) % second.options.length, ms: -50 },
      { questionId: "чужой", answerIndex: 0, ms: 1 },
    ],
    bank,
  );
  assert.deepEqual(result, { correct: 1, ms: 3000 });
  assert.equal(scoreDuelAnswers([first.id], [{ questionId: first.id, answerIndex: first.answer, ms: 999_999 }], bank).ms, 120_000);
});

test("лиги: заполнение групп и итоги недели", () => {
  assert.equal(pickLeagueGroup(new Map()), 1);
  assert.equal(pickLeagueGroup(new Map([[1, LEAGUE_GROUP_SIZE], [2, 4]])), 2);
  assert.equal(pickLeagueGroup(new Map([[1, LEAGUE_GROUP_SIZE], [2, LEAGUE_GROUP_SIZE]])), 3);

  const big = Array.from({ length: 12 }, (_, index) => ({ userId: `u${index}`, tier: 2, impulse: (12 - index) * 10 }));
  big[11].impulse = 0;
  const changes = Object.fromEntries(settleLeagueGroup(big).map((item) => [item.userId, item.to]));
  assert.equal(changes.u0, 3);
  assert.equal(changes.u4, 3);
  assert.equal(changes.u5, 2);
  assert.equal(changes.u11, 1);

  const small = [{ userId: "a", tier: 1, impulse: 0 }, { userId: "b", tier: 1, impulse: 50 }];
  const smallChanges = Object.fromEntries(settleLeagueGroup(small).map((item) => [item.userId, item.to]));
  assert.equal(smallChanges.a, 1, "в маленькой группе не понижаем");
  assert.equal(smallChanges.b, 2);
  assert.equal(settleLeagueGroup([{ userId: "x", tier: 5, impulse: 99 }])[0].to, 5, "выше максимального уровня не поднимаем");
});

test("напоминание о серии: только вечером, только если вчера занимался, а сегодня ещё нет", () => {
  const window = { from: 18, to: 21 };
  const state = { progress: { currentStreak: 4, lastCompletedOn: "2026-11-27" } };
  assert.equal(reminderKind(state, "2026-11-28", 19, window), "streak_risk");
  assert.equal(reminderKind(state, "2026-11-28", 12, window), null);
  assert.equal(reminderKind(state, "2026-11-28", 21, window), null);
  assert.equal(reminderKind({ progress: { currentStreak: 4, lastCompletedOn: "2026-11-28" } }, "2026-11-28", 19, window), null);
  assert.equal(reminderKind({ progress: { currentStreak: 0, lastCompletedOn: null } }, "2026-11-28", 19, window), null);
  assert.equal(reminderKind({ progress: { currentStreak: 4, lastCompletedOn: "2026-11-20" } }, "2026-11-28", 19, window), null);
});

/* ---------- Серверное применение событий ---------- */

test("сервер сам проверяет ответ по банку, если пришёл выбранный вариант", () => {
  const state = createInitialState(day("2026-11-28"));
  const question = questionBank[0];
  const wrong = (question.answer + 1) % question.options.length;
  const cheat = applyGameEvent(state, { type: "answer", payload: { questionId: question.id, answerIndex: wrong, correct: true, source: "t" } }, day("2026-11-28"), options);
  assert.equal(cheat.attempts[0].correct, false, "флаг correct от клиента игнорируется");
  assert.equal(cheat.attempts[0].verified, true);
  assert.equal(cheat.state.progress.totalImpulse, 0);
  const honest = applyGameEvent(state, { type: "answer", payload: { questionId: question.id, answerIndex: question.answer, source: "t" } }, day("2026-11-28"), options);
  assert.equal(honest.state.progress.totalImpulse, 10);
});

test("сервер проверяет ответы number, multi и cloze и пишет метаданные попытки", () => {
  const state = createInitialState(day("2026-11-28"));
  const answer = (payload) => applyGameEvent(state, { type: "answer", payload: { source: "test-friction", ...payload } }, day("2026-11-28"), options);

  const number = answer({ questionId: "n-friction-1", instanceId: "v1", response: "12 Н", correct: false, seed: 7, sessionId: "s", context: "test", durationMs: 4500, hintsUsed: 1 });
  assert.equal(number.attempts[0].correct, true, "вариант v1: 0,3·40 = 12");
  assert.equal(number.attempts[0].verified, true);
  assert.equal(number.attempts[0].instanceId, "v1");
  assert.equal(number.attempts[0].graderVersion, "grading-1");
  assert.equal(number.attempts[0].durationMs, 4500);
  assert.equal(number.attempts[0].hintsUsed, 1);
  assert.equal(number.attempts[0].seed, 7);
  assert.equal(answer({ questionId: "n-friction-1", response: "12", correct: true }).attempts[0].correct, false, "базовый вариант требует 20");

  const multi = questionById.get("m-friction-1");
  const correctIds = multi.answers.map((index) => `o${index + 1}`);
  const partial = answer({ questionId: multi.id, response: correctIds.slice(0, 1) });
  assert.equal(partial.attempts[0].correct, false);
  assert.equal(partial.attempts[0].score, 1);
  assert.equal(partial.attempts[0].maxScore, multi.answers.length);
  assert.equal(answer({ questionId: multi.id, response: correctIds }).attempts[0].correct, true);

  const cloze = questionById.get("c-friction-1");
  const right = Object.fromEntries(cloze.blanks.map((blank) => [blank.id, blank.correct]));
  assert.equal(answer({ questionId: cloze.id, response: right }).attempts[0].correct, true);
  assert.equal(answer({ questionId: cloze.id, response: {} }).attempts[0].maxScore, cloze.blanks.length);
});

test("сервер: пропуск и таймаут не засчитываются, неизвестный вариант отвергается, ответ ограничивается по размеру", () => {
  const state = createInitialState(day("2026-11-28"));
  const answer = (payload) => applyGameEvent(state, { type: "answer", payload: { source: "t", ...payload } }, day("2026-11-28"), options);
  assert.equal(answer({ questionId: "n-friction-1", response: "20", skipped: true, correct: true }).attempts[0].correct, false);
  assert.equal(answer({ questionId: "n-friction-1", response: "20", timedOut: true, correct: true }).attempts[0].timedOut, true);
  assert.ok(answer({ questionId: "n-friction-1", instanceId: "nope", response: "20" }).rejected);

  const long = answer({ questionId: "formula-builder:speed", skill: "Сборка формул", response: "x".repeat(5000), correct: true, durationMs: 1e12, hintsUsed: 99 });
  assert.equal(long.attempts[0].response.length, 200);
  assert.equal(long.attempts[0].durationMs, 3_600_000);
  assert.equal(long.attempts[0].hintsUsed, 20);
  assert.equal(long.attempts[0].verified, false, "вопрос вне банка проверить нельзя, остаётся клиентский флаг");
});

test("сервер отвергает неизвестные события, закрытые узлы и неверный размер зачёта", () => {
  const state = createInitialState(day("2026-11-28"));
  assert.ok(applyGameEvent(state, { type: "hack" }, day("2026-11-28"), options).rejected);
  assert.ok(applyGameEvent(state, { type: "answer", payload: {} }, day("2026-11-28"), options).rejected);
  const locked = applyGameEvent(state, { type: "round", payload: { source: "node-motion", nodeId: "motion", correct: 5, total: 5 } }, day("2026-11-28"), options);
  assert.equal(locked.rejected, "Узел недоступен");
  const wrongSize = applyGameEvent(state, { type: "round", payload: { source: "node-math", nodeId: "math", correct: 1, total: 1 } }, day("2026-11-28"), options);
  assert.equal(wrongSize.rejected, "Размер зачёта не совпадает с узлом");
});

test("платный режим: сервер не пускает на закрытые ветки, но пускает на фундамент", () => {
  const state = createInitialState(day("2026-11-28"));
  state.progress.nodes.math = { completedOn: "2026-11-28", bestRatio: 1, attempts: 1 };
  state.progress.nodes.si = { completedOn: "2026-11-28", bestRatio: 1, attempts: 1 };
  const paid = { intensiveOpenBeta: false };
  const blocked = applyGameEvent(state, { type: "round", payload: { source: "node-motion", nodeId: "motion", correct: 3, total: 3 } }, day("2026-11-29"), paid);
  assert.equal(blocked.rejected, "Узел недоступен");
});

test("зачёт узла проходит через сервер и возвращает запись для graph_progress", async () => {
  const { nodeQuiz } = await import("../../src/lib/gamification/graph.ts");
  const { graphNodeById } = await import("../../src/data/intensiveGraph.ts");
  const total = nodeQuiz(graphNodeById.get("math")).length;
  const state = createInitialState(day("2026-11-28"));
  const result = applyGameEvent(state, { type: "round", payload: { source: "node-math", nodeId: "math", correct: total, total } }, day("2026-11-28"), options);
  assert.equal(result.rejected, undefined);
  assert.equal(result.passed, true);
  assert.equal(result.nodeCompleted, true);
  assert.equal(result.nodes[0].nodeId, "math");
});

test("покупка и заморозка применяются теми же правилами экономики", () => {
  const state = createInitialState(day("2026-11-28"));
  state.progress.lumens = 100;
  const freeze = applyGameEvent(state, { type: "freeze" }, day("2026-11-28"), options);
  assert.equal(freeze.state.progress.streakFreezes, 1);
  const broke = createInitialState(day("2026-11-28"));
  broke.progress.lumens = 0;
  assert.ok(applyGameEvent(broke, { type: "freeze" }, day("2026-11-28"), options).rejected);
});

/* ---------- HTTP без базы ---------- */

function fakeApp(overrides = {}) {
  const pool = { query: async () => ({ rows: [], rowCount: 0 }), ...overrides };
  const config = loadConfig({
    DATABASE_URL: "postgres://localhost/none",
    TELEGRAM_WEBHOOK_SECRET: "tg-secret",
    MAX_WEBHOOK_SECRET: "max-secret",
    ALLOWED_ORIGINS: "https://site.example",
  });
  return buildApp({ pool, config, logger: false });
}

test("API требует вход: без токена 401, с неизвестным токеном 401", async () => {
  const app = fakeApp();
  assert.equal((await app.inject({ method: "GET", url: "/api/me" })).statusCode, 401);
  assert.equal((await app.inject({ method: "POST", url: "/api/events", payload: { events: [] } })).statusCode, 401);
  assert.equal((await app.inject({ method: "GET", url: "/api/state", headers: { authorization: "Bearer nope" } })).statusCode, 401);
  await app.close();
});

test("вебхуки ботов отвергают запросы без правильного секрета", async () => {
  const app = fakeApp();
  assert.equal((await app.inject({ method: "POST", url: "/webhooks/telegram", payload: {} })).statusCode, 401);
  assert.equal((await app.inject({ method: "POST", url: "/webhooks/telegram", headers: { "x-telegram-bot-api-secret-token": "bad" }, payload: {} })).statusCode, 401);
  assert.equal((await app.inject({ method: "POST", url: "/webhooks/max", payload: {} })).statusCode, 401);
  const ok = await app.inject({ method: "POST", url: "/webhooks/max", headers: { "x-max-bot-api-secret": "max-secret" }, payload: { update_type: "message_created" } });
  assert.equal(ok.statusCode, 200);
  await app.close();
});

test("списки creator читаются из окружения без повторов", () => {
  const config = loadConfig({
    DATABASE_URL: "postgres://localhost/none",
    CREATOR_TELEGRAM_IDS: " 11, 11, 22 ",
    CREATOR_MAX_IDS: "33",
  });
  assert.deepEqual(config.creatorTelegramIds, ["11", "22"]);
  assert.deepEqual(config.creatorMaxIds, ["33"]);
});

test("CORS: разрешён только перечисленный источник; health отвечает", async () => {
  const app = fakeApp();
  const allowed = await app.inject({ method: "GET", url: "/api/health", headers: { origin: "https://site.example" } });
  assert.equal(allowed.statusCode, 200);
  assert.equal(allowed.headers["access-control-allow-origin"], "https://site.example");
  const denied = await app.inject({ method: "GET", url: "/api/health", headers: { origin: "https://evil.example" } });
  assert.equal(denied.headers["access-control-allow-origin"], undefined);
  await app.close();
});

test("сессия входа: токен возвращается вместе со ссылками на ботов", async () => {
  const inserted = [];
  const app = fakeApp({ query: async (sql, params) => { inserted.push({ sql, params }); return { rows: [], rowCount: 1 }; } });
  const response = await app.inject({ method: "POST", url: "/api/auth/bot-session" });
  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.ok(body.token.length >= 16);
  assert.ok(body.expiresAt);
  assert.equal(inserted[0].params[0], hashToken(body.token), "в базу попадает только хеш");
  await app.close();
});
