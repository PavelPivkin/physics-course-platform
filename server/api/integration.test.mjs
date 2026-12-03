import "./tz.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { questionBank, questionById } from "../../src/data/questionBank.ts";
import { buildApp } from "./app.mjs";
import { loadConfig } from "./config.mjs";
import { createPool, migrate } from "./db.mjs";
import { sendStreakReminders, settleLeagues } from "./scheduler.mjs";

/**
 * Интеграционный сценарий на настоящем PostgreSQL.
 * Запуск: TEST_DATABASE_URL=postgres://localhost/physics_test npm run test:server
 * Имя базы обязано заканчиваться на `_test`: схема public пересоздаётся.
 */
const url = process.env.TEST_DATABASE_URL;
const skip = !url ? "нет TEST_DATABASE_URL" : !/_test(\?|$)/.test(url) ? "имя тестовой базы должно оканчиваться на _test" : false;

test("доски: один владелец, несколько досок, права участников, отзыв доступа и конфликт версий", { skip }, async (t) => {
  const { call, login, app, pool } = await createHarness(t);
  const owner = await login("telegram", 8001, "Владелец");
  const editor = await login("telegram", 8002, "Редактор");
  const viewer = await login("telegram", 8003, "Читатель");
  const stranger = await login("telegram", 8004, "Посторонний");
  const editorMe = (await call(editor, "GET", "/api/me")).body;
  const viewerMe = (await call(viewer, "GET", "/api/me")).body;
  const board = (await call(owner, "POST", "/api/boards", { taskId: "friction-spring" })).body;
  assert.equal(board.role, "owner");
  assert.ok(board.document.objects.some((item) => item.kind === "solution-template"));
  assert.equal((await call(owner, "POST", "/api/boards", { taskId: "friction-spring" })).body.id, board.id);
  const ownEditorBoard = (await call(editor, "POST", "/api/boards", { taskId: "friction-spring" })).body;
  assert.notEqual(ownEditorBoard.id, board.id);
  const blank = (await call(owner, "POST", "/api/boards", { title: "Семинар" })).body;
  assert.notEqual(blank.id, board.id);
  assert.equal((await call(owner, "GET", "/api/boards")).body.boards.length, 2);
  const path = `/api/boards/${board.id}`;
  assert.equal((await app.inject({ method: "GET", url: path })).statusCode, 401);
  assert.equal((await call(stranger, "GET", path)).status, 404);
  assert.equal((await call(stranger, "GET", "/api/boards")).body.boards.length, 0);
  assert.equal((await call(owner, "PUT", `${path}/access`, { friendCode: editorMe.friendCode, role: "editor" })).status, 200);
  assert.equal((await call(owner, "PUT", `${path}/access`, { friendCode: viewerMe.friendCode, role: "viewer" })).status, 200);
  assert.equal((await call(editor, "GET", path)).body.role, "editor");
  assert.equal((await call(viewer, "GET", path)).body.role, "viewer");
  assert.equal((await call(editor, "GET", "/api/boards")).body.boards.length, 2);
  assert.equal((await call(editor, "PUT", `${path}/access`, { userId: viewerMe.id, role: "editor" })).status, 403);
  assert.equal((await call(viewer, "GET", `${path}/access`)).status, 403);
  const document = { ...board.document, ink: [{ id: "ink", pts: [0, 0, .5, 10, 10, .5] }] };
  assert.equal((await call(viewer, "PUT", path, { revision: 1, document })).status, 403);
  const saved = await call(editor, "PUT", path, { revision: 1, document, ownerId: editorMe.id });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.revision, 2);
  assert.equal(saved.body.ownerId, board.ownerId);
  assert.deepEqual(saved.body.document.ink, document.ink);
  assert.equal((await call(owner, "PUT", path, { revision: 1, document })).status, 409);
  assert.equal((await call(owner, "GET", path)).body.revision, 2);
  await call(owner, "PUT", `${path}/access`, { userId: editorMe.id, role: null });
  assert.equal((await call(editor, "GET", path)).status, 404);
  assert.equal((await call(editor, "PUT", path, { revision: 2, document })).status, 404);
  assert.equal((await call(editor, "GET", "/api/boards")).body.boards.length, 1);
  assert.equal((await call(owner, "PUT", `${path}/access`, { userId: board.ownerId, role: null })).status, 400);
  assert.equal((await call(owner, "PUT", path, { revision: 2, document: {} })).status, 400);
  assert.equal((await call(owner, "POST", "/api/boards", { taskId: "missing" })).status, 400);
  // Независимое ограничение БД: роль владельца нельзя продублировать в ACL.
  await assert.rejects(pool.query("INSERT INTO board_access(board_id,user_id,role) VALUES ($1,$2,'editor')", [board.id, board.ownerId]));
});

/** Пересоздаёт схему, поднимает приложение с поддельной отправкой сообщений и даёт помощники входа и запросов. */
async function createHarness(t, extraEnv = {}) {
  const pool = createPool(url);
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migrate(pool, { info() {} });

  const sent = [];
  const send = async (_config, channel, target, text) => {
    sent.push({ channel, target, text });
    return true;
  };
  const config = loadConfig({
    DATABASE_URL: url,
    TELEGRAM_WEBHOOK_SECRET: "tg",
    MAX_WEBHOOK_SECRET: "mx",
    TELEGRAM_BOT_USERNAME: "physics_bot",
    ...extraEnv,
  });
  const app = buildApp({ pool, config, send, logger: false });
  t.after(async () => {
    await app.close();
    await pool.end();
  });

  /** Вход: сайт создаёт сессию, пользователь жмёт «Запустить» в боте, сайт получает токен. */
  async function login(channel, providerId, name) {
    const created = (await app.inject({ method: "POST", url: "/api/auth/bot-session" })).json();
    const pending = (await app.inject({ method: "GET", url: `/api/auth/bot-session/${created.token}` })).json();
    assert.equal(pending.status, "pending");
    if (channel === "telegram") {
      await app.inject({
        method: "POST",
        url: "/webhooks/telegram",
        headers: { "x-telegram-bot-api-secret-token": "tg" },
        payload: { message: { text: `/start login_${created.token}`, from: { id: providerId, first_name: name }, chat: { id: providerId } } },
      });
    } else {
      await app.inject({
        method: "POST",
        url: "/webhooks/max",
        headers: { "x-max-bot-api-secret": "mx" },
        payload: { update_type: "bot_started", user: { user_id: providerId, name }, payload: `login_${created.token}` },
      });
    }
    const ready = (await app.inject({ method: "GET", url: `/api/auth/bot-session/${created.token}` })).json();
    assert.equal(ready.status, "ready");
    // Повторный опрос не выдаёт второй токен.
    assert.equal((await app.inject({ method: "GET", url: `/api/auth/bot-session/${created.token}` })).json().status, "expired");
    return { headers: { authorization: `Bearer ${ready.sessionToken}` }, isNew: ready.isNew };
  }
  const call = async (auth, method, path, payload) => {
    const response = await app.inject({ method, url: path, headers: auth.headers, payload });
    return { status: response.statusCode, body: response.json() };
  };

  /** Пользователь нажимает «Запустить» в боте с произвольным параметром start. */
  async function start(channel, providerId, name, payload) {
    if (channel === "telegram") {
      await app.inject({
        method: "POST",
        url: "/webhooks/telegram",
        headers: { "x-telegram-bot-api-secret-token": "tg" },
        payload: { message: { text: `/start ${payload}`, from: { id: providerId, first_name: name }, chat: { id: providerId } } },
      });
    } else {
      await app.inject({
        method: "POST",
        url: "/webhooks/max",
        headers: { "x-max-bot-api-secret": "mx" },
        payload: { update_type: "bot_started", user: { user_id: providerId, name }, payload },
      });
    }
  }

  return { pool, app, config, sent, send, login, call, start };
}

test("полный сценарий: вход через бота, события, друзья, дуэль, лига, напоминание", { skip }, async (t) => {
  const { pool, config, sent, send, login, call } = await createHarness(t);

  const anna = await login("telegram", 1001, "Анна");
  const boris = await login("max", 2002, "Борис");
  assert.equal(anna.isNew, true);
  assert.ok(sent.some((item) => item.channel === "telegram" && /вход выполнен/.test(item.text)));

  const meAnna = (await call(anna, "GET", "/api/me")).body;
  const meBoris = (await call(boris, "GET", "/api/me")).body;
  assert.equal(meAnna.displayName, "Анна");
  assert.match(meAnna.invite.telegram, /t\.me\/physics_bot\?start=friend_/);

  // Повторный вход тем же аккаунтом Telegram не создаёт второго пользователя.
  const again = await login("telegram", 1001, "Анна");
  assert.equal(again.isNew, false);
  assert.equal((await call(again, "GET", "/api/me")).body.id, meAnna.id);

  /* --- События и идемпотентность --- */
  const question = questionBank[0];
  const answer = { id: "evt-1", type: "answer", payload: { source: "t", questionId: question.id, answerIndex: question.answer } };
  const first = await call(anna, "POST", "/api/events", { events: [answer] });
  assert.equal(first.status, 200);
  assert.equal(first.body.results[0].status, "applied");
  assert.equal(first.body.state.progress.totalImpulse, 10);
  const repeat = await call(anna, "POST", "/api/events", { events: [answer] });
  assert.equal(repeat.body.results[0].status, "duplicate");
  assert.equal(repeat.body.state.progress.totalImpulse, 10, "повтор события не начисляет награду");
  const { rows: ledger } = await pool.query("SELECT currency, amount FROM economy_ledger WHERE user_id = $1", [meAnna.id]);
  assert.deepEqual(ledger, [{ currency: "impulse", amount: 10 }]);

  const bad = await call(anna, "POST", "/api/events", { events: [{ id: "evt-bad", type: "round", payload: { nodeId: "boss-final", correct: 5, total: 5 } }] });
  assert.equal(bad.body.results[0].status, "rejected");
  assert.equal((await call(anna, "POST", "/api/events", { events: [] })).status, 400);

  /* --- Слияние гостевого прогресса: один раз --- */
  const guest = { ...first.body.state, progress: { ...first.body.state.progress, lumens: 500, totalImpulse: 100 } };
  const imported = await call(boris, "POST", "/api/state/import", { state: guest });
  assert.equal(imported.body.imported, true);
  assert.ok(imported.body.state.progress.lumens >= 500);
  assert.equal((await call(boris, "POST", "/api/state/import", { state: guest })).body.imported, false);

  /* --- Друзья и парная серия --- */
  assert.equal((await call(boris, "POST", "/api/friends/accept", { code: meAnna.friendCode })).body.created, true);
  assert.equal((await call(boris, "POST", "/api/friends/accept", { code: meAnna.friendCode })).body.created, false);
  assert.equal((await call(boris, "POST", "/api/friends/accept", { code: meBoris.friendCode })).status, 400, "нельзя добавить себя");
  assert.equal((await call(boris, "POST", "/api/friends/accept", { code: "NOSUCHCODE" })).status, 404);

  const dayEvents = (prefix) =>
    questionBank.slice(1, 6).map((item, index) => ({
      id: `${prefix}-${index}`,
      type: "answer",
      payload: { source: "t", questionId: item.id, answerIndex: item.answer },
    }));
  await call(anna, "POST", "/api/events", { events: dayEvents("anna-day") });
  await call(boris, "POST", "/api/events", { events: dayEvents("boris-day") });
  const friends = (await call(anna, "GET", "/api/friends")).body.friends;
  assert.equal(friends.length, 1);
  assert.equal(friends[0].displayName, "Борис");
  assert.equal(friends[0].doneToday, true);
  assert.equal(friends[0].pairStreak, 1, "оба закрыли день — парная серия началась");

  /* --- Дуэль --- */
  const duel = (await call(anna, "POST", "/api/duels", { friendId: meBoris.id })).body;
  assert.equal(duel.questions.length, 5);
  assert.ok(duel.questions.every((item) => !("answer" in item)), "правильные ответы клиенту не отдаются");
  assert.equal((await call(anna, "POST", "/api/duels", { friendId: meBoris.id })).status, 409);
  assert.ok(sent.some((item) => item.channel === "max" && /дуэль/.test(item.text)));

  const answersOf = (correctCount) =>
    duel.questions.map((item, index) => {
      const full = questionById.get(item.id);
      const right = index < correctCount;
      return { questionId: item.id, answerIndex: right ? full.answer : (full.answer + 1) % full.options.length, ms: 2000 };
    });
  const annaSubmit = await call(anna, "POST", `/api/duels/${duel.id}/submit`, { answers: answersOf(5) });
  assert.equal(annaSubmit.body.finished, false);
  assert.equal((await call(anna, "POST", `/api/duels/${duel.id}/submit`, { answers: answersOf(5) })).status, 409);
  const borisBefore = (await call(boris, "GET", "/api/state")).body.state.progress.lumens;
  const borisSubmit = await call(boris, "POST", `/api/duels/${duel.id}/submit`, { answers: answersOf(2) });
  assert.equal(borisSubmit.body.finished, true);
  assert.equal(borisSubmit.body.winner, "them");
  const annaDuels = (await call(anna, "GET", "/api/duels")).body.duels;
  assert.equal(annaDuels[0].winner, "me");
  assert.equal((await call(boris, "GET", "/api/state")).body.state.progress.lumens, borisBefore, "проигравший не получает награду");
  assert.equal((await call(anna, "GET", "/api/state")).body.state.progress.lumens >= 30, true, "победитель получил Люмены");

  /* --- Лига --- */
  const league = (await call(anna, "GET", "/api/league")).body;
  assert.equal(league.standings.length, 2);
  assert.equal(league.standings.find((row) => row.isMe).displayName, "Анна");

  // Итоги прошлой недели: двигаем неделю назад и подводим итоги.
  await pool.query("UPDATE weekly_leagues SET week_key = '2000-W01'");
  await settleLeagues(pool);
  const tiers = (await pool.query("SELECT display_name, league_tier FROM users ORDER BY display_name")).rows;
  assert.ok(tiers.every((row) => row.league_tier >= 1));
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM weekly_leagues WHERE NOT settled")).rows[0].n, 0);

  /* --- Напоминание о серии --- */
  const evening = new Date();
  evening.setHours(19, 0, 0, 0);
  const tomorrowEvening = new Date(evening.getTime() + 86_400_000);
  sent.length = 0;
  const reminders = await sendStreakReminders(pool, config, tomorrowEvening, send);
  assert.equal(reminders, 2, "обоим пользователям, у которых серия под угрозой");
  assert.ok(sent.every((item) => /под угрозой/.test(item.text)));
  assert.equal(await sendStreakReminders(pool, config, tomorrowEvening, send), 0, "второй раз за день не отправляем");

  /* --- Выход --- */
  assert.equal((await call(anna, "POST", "/api/auth/logout")).status, 200);
  assert.equal((await call(anna, "GET", "/api/me")).status, 401);
});

test("привязка второго мессенджера, выбор канала уведомлений, отвязка и конфликты", { skip }, async (t) => {
  const { pool, sent, login, call, start } = await createHarness(t, {
    TELEGRAM_BOT_TOKEN: "t",
    MAX_BOT_TOKEN: "m",
    MAX_BOT_LINK: "https://max.ru/physics",
  });

  const anna = await login("telegram", 1001, "Анна");
  const me = (await call(anna, "GET", "/api/me")).body;
  assert.deepEqual(me.linked, { max: false, telegram: true });
  assert.deepEqual(me.bots, { max: true, telegram: true });
  assert.equal(me.notifyChannel, "telegram");

  assert.equal((await call(anna, "PUT", "/api/me", { notifyChannel: "max" })).status, 409, "нельзя выбрать непривязанный мессенджер");
  assert.equal((await call(anna, "PUT", "/api/me", { notifyChannel: "icq" })).status, 400);
  assert.equal((await call(anna, "POST", "/api/me/unlink", { channel: "telegram" })).status, 409, "единственный способ входа не отвязать");

  /** Привязка: сайт получает токен, пользователь жмёт «Запустить» в нужном боте. */
  async function link(user, channel, providerId) {
    const created = (await call(user, "POST", "/api/me/link")).body;
    assert.match(created.links[channel], new RegExp(`start=link_${created.token}$`));
    assert.equal((await call(user, "GET", `/api/me/link/${created.token}`)).body.status, "pending");
    await start(channel, providerId, "Имя", `link_${created.token}`);
    return (await call(user, "GET", `/api/me/link/${created.token}`)).body;
  }

  /* --- Успешная привязка MAX к Telegram-аккаунту --- */
  sent.length = 0;
  const linked = await link(anna, "max", 3003);
  assert.deepEqual(linked, { status: "linked", channel: "max" });
  assert.ok(sent.some((item) => item.channel === "max" && /приходят в Telegram/.test(item.text)), "бот объясняет, куда идут уведомления");
  const afterLink = (await call(anna, "GET", "/api/me")).body;
  assert.deepEqual(afterLink.linked, { max: true, telegram: true });
  assert.equal(afterLink.notifyChannel, "telegram", "выбранный канал не меняется сам");

  // Теперь вход через MAX открывает тот же аккаунт.
  const viaMax = await login("max", 3003, "Анна");
  assert.equal(viaMax.isNew, false);
  assert.equal((await call(viaMax, "GET", "/api/me")).body.id, me.id);
  assert.equal((await call(viaMax, "GET", "/api/me")).body.notifyChannel, "telegram", "повторный вход не перебивает выбор");

  // Токен привязки одноразовый и принадлежит создавшему.
  const stray = (await call(anna, "POST", "/api/me/link")).body;
  assert.equal((await call(anna, "GET", `/api/me/link/${stray.token}`)).body.status, "pending");
  const other = await login("telegram", 9009, "Чужой");
  assert.equal((await call(other, "GET", `/api/me/link/${stray.token}`)).body.status, "expired", "чужой токен не виден");

  /* --- Выбор канала и проверочное сообщение --- */
  assert.equal((await call(anna, "PUT", "/api/me", { notifyChannel: "max" })).body.notifyChannel, "max");
  sent.length = 0;
  const test1 = await call(anna, "POST", "/api/me/notify-test");
  assert.equal(test1.status, 200);
  assert.deepEqual(sent.map((item) => [item.channel, item.target]), [["max", "3003"]], "проверка уходит в выбранный мессенджер");
  assert.equal((await call(anna, "POST", "/api/me/notify-test")).status, 429, "частые проверки ограничены");

  /* --- Отвязка: канал уведомлений переключается на оставшийся --- */
  const unlinked = await call(anna, "POST", "/api/me/unlink", { channel: "max" });
  assert.equal(unlinked.status, 200);
  assert.deepEqual(unlinked.body.linked, { max: false, telegram: true });
  assert.equal(unlinked.body.notifyChannel, "telegram");
  assert.equal((await call(anna, "POST", "/api/me/unlink", { channel: "max" })).status, 409, "повторная отвязка");

  /* --- Конфликт: этот MAX принадлежит профилю с прогрессом --- */
  const carl = await login("max", 5005, "Карл");
  const question = questionBank[0];
  await call(carl, "POST", "/api/events", { events: [{ id: "c1", type: "answer", payload: { source: "t", questionId: question.id, answerIndex: question.answer } }] });
  sent.length = 0;
  const conflict = await link(anna, "max", 5005);
  assert.equal(conflict.status, "failed");
  assert.match(conflict.reason, /уже связан с другим профилем/);
  assert.ok(sent.some((item) => item.target === "5005" && /уже связан/.test(item.text)));
  assert.equal((await call(carl, "GET", "/api/me")).status, 200, "чужой аккаунт не пострадал");
  assert.equal((await call(anna, "GET", "/api/me")).body.linked.max, false);

  /* --- Другой аккаунт того же мессенджера уже привязан --- */
  assert.equal((await link(anna, "max", 3003)).status, "linked");
  const wrongPhone = await link(anna, "max", 7007);
  assert.equal(wrongPhone.status, "failed");
  assert.match(wrongPhone.reason, /уже привязан другой аккаунт MAX/);
  await call(anna, "POST", "/api/me/unlink", { channel: "max" });

  /* --- Пустой аккаунт, созданный входом, поглощается --- */
  const dana = await login("max", 6006, "Дана");
  const danaId = (await call(dana, "GET", "/api/me")).body.id;
  const before = (await pool.query("SELECT count(*)::int AS n FROM users")).rows[0].n;
  assert.equal((await link(anna, "max", 6006)).status, "linked");
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM users")).rows[0].n, before - 1);
  assert.equal((await pool.query("SELECT 1 FROM users WHERE id = $1", [danaId])).rowCount, 0);
  assert.equal((await call(dana, "GET", "/api/me")).status, 401, "сессия поглощённого аккаунта закрыта");
  assert.equal((await login("max", 6006, "Дана")).isNew, false);
  assert.equal((await call(anna, "GET", "/api/me")).body.linked.max, true);

  /* --- Просроченная ссылка --- */
  const stale = (await call(anna, "POST", "/api/me/link")).body;
  await pool.query("UPDATE bot_link_tokens SET expires_at = now() - interval '1 minute'");
  sent.length = 0;
  await start("telegram", 1001, "Анна", `link_${stale.token}`);
  assert.equal((await call(anna, "GET", `/api/me/link/${stale.token}`)).body.status, "expired");
  assert.ok(sent.some((item) => /устарела/.test(item.text)));
});

test("журнал попыток: сервер сам проверяет ответы разных типов и пишет аналитику", { skip }, async (t) => {
  const { pool, login, call } = await createHarness(t);
  const user = await login("telegram", 3003, "Вера");
  const me = (await call(user, "GET", "/api/me")).body;
  const question = questionBank.find((item) => item.kind === "single");
  const legacy = { id: "evt-1", type: "answer", payload: { source: "t", questionId: question.id, answerIndex: question.answer } };
  assert.equal((await call(user, "POST", "/api/events", { events: [legacy] })).body.results[0].status, "applied");

  /* --- Журнал попыток: вариант, ответ, время, повторные попытки --- */
  const numeric = questionById.get("n-si-1");
  assert.equal(numeric.kind, "number");
  const numberEvent = (id, response, extra = {}) => ({
    id,
    type: "answer",
    payload: {
      source: "test-math-si", questionId: numeric.id, instanceId: "v1", response, correct: false, seed: 4242,
      sessionId: "s-1", context: "test", durationMs: 8123, hintsUsed: 1, timeLimitSec: 120, ...extra,
    },
  });
  const graded = await call(user, "POST", "/api/events", { events: [
    numberEvent("evt-n1", "15 м/с"),
    numberEvent("evt-n2", "14"),
    numberEvent("evt-n3", "", { skipped: true, correct: true }),
    { id: "evt-n4", type: "answer", payload: { source: "t", questionId: numeric.id, instanceId: "nope", response: "20" } },
  ] });
  assert.deepEqual(graded.body.results.map((item) => item.status), ["applied", "applied", "applied", "rejected"]);
  const { rows: attempts } = await pool.query(
    `SELECT question_id, instance_id, correct, verified, response, score, max_score, first_try, hints_used, skipped, timed_out,
            duration_ms, time_limit_sec, seed, session_id, context, grader_version, question_revision
       FROM skill_attempts WHERE user_id = $1 ORDER BY id`,
    [me.id],
  );
  assert.equal(attempts.length, 4, "legacy answerIndex + три попытки числового вопроса");
  assert.equal(attempts[0].first_try, true);
  assert.equal(attempts[0].instance_id, "base");
  assert.equal(attempts[0].grader_version, "grading-1");
  const [firstTry, secondTry, skippedTry] = attempts.slice(1);
  assert.equal(firstTry.correct, true, "сервер сам проверил число с единицей");
  assert.equal(firstTry.first_try, true);
  assert.equal(firstTry.instance_id, "v1");
  assert.equal(firstTry.response, "15 м/с");
  assert.equal(firstTry.hints_used, 1);
  assert.equal(firstTry.duration_ms, 8123);
  assert.equal(Number(firstTry.seed), 4242);
  assert.equal(firstTry.context, "test");
  assert.equal(firstTry.question_revision, 1);
  assert.equal(secondTry.correct, false);
  assert.equal(secondTry.first_try, false, "повторная попытка по тому же вопросу");
  assert.equal(skippedTry.skipped, true);
  assert.equal(skippedTry.correct, false, "пропуск не засчитывается, даже если клиент прислал correct");

});
