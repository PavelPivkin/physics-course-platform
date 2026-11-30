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

test("полный сценарий: вход через бота, события, друзья, дуэль, лига, напоминание", { skip }, async (t) => {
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
