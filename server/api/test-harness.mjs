import "./tz.mjs";
import assert from "node:assert/strict";
import { buildApp } from "./app.mjs";
import { loadConfig } from "./config.mjs";
import { createPool, migrate } from "./db.mjs";
import { refreshBankCache } from "./bank-cache.mjs";

/** Общая обвязка интеграционных тестов: чистая схема, приложение, вход через бота, вызовы API. */
export const testDatabaseUrl = process.env.TEST_DATABASE_URL;
export const skipIntegration = !testDatabaseUrl ? "нет TEST_DATABASE_URL" : !/_test(\?|$)/.test(testDatabaseUrl) ? "имя тестовой базы должно оканчиваться на _test" : false;

export async function createHarness(t, extraEnv = {}) {
  const pool = createPool(testDatabaseUrl);
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migrate(pool, { info() {} });
  await refreshBankCache(pool);

  const sent = [];
  const send = async (_config, channel, target, text) => {
    sent.push({ channel, target, text });
    return true;
  };
  const config = loadConfig({
    DATABASE_URL: testDatabaseUrl,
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
    // Пока ссылка жива, повторный опрос выдаёт новый токен: первый ответ на телефоне мог не дойти.
    const again = (await app.inject({ method: "GET", url: `/api/auth/bot-session/${created.token}` })).json();
    assert.equal(again.status, "ready");
    assert.equal((await app.inject({ method: "GET", url: "/api/me", headers: { authorization: `Bearer ${again.sessionToken}` } })).statusCode, 200);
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
