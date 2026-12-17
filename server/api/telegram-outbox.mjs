import { secretsMatch } from "./tokens.mjs";

/**
 * Очередь исходящих сообщений Telegram для режима TELEGRAM_RELAY=true.
 * Ретранслятор (`npm run tg:relay`) забирает сообщения, отправляет их сам и подтверждает.
 * Аутентификация — тот же секрет, что у вебхука Telegram.
 */

const MAX_AGE = "24 hours";
const BATCH = 30;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function enqueueTelegram(pool, chatId, text) {
  await pool.query("INSERT INTO telegram_outbox (chat_id, text) VALUES ($1, $2)", [String(chatId), text]);
}

async function pending(pool) {
  const { rows } = await pool.query(
    `SELECT id, chat_id, text FROM telegram_outbox
      WHERE sent_at IS NULL AND created_at > now() - interval '${MAX_AGE}'
      ORDER BY id LIMIT ${BATCH}`,
  );
  return rows.map((row) => ({ id: Number(row.id), chatId: row.chat_id, text: row.text }));
}

export function registerTelegramRelay(app, pool, config) {
  if (!config.telegram.relay) return;
  config.telegram.enqueue = (chatId, text) => enqueueTelegram(pool, chatId, text);

  const authorized = (request, reply) => {
    if (secretsMatch(config.telegram.webhookSecret, request.headers["x-telegram-bot-api-secret-token"])) return true;
    reply.code(401).send({ error: "forbidden" });
    return false;
  };

  /** Долгий опрос: ждём до `wait` секунд, пока в очереди что-нибудь появится. */
  app.get("/relay/telegram/outbox", async (request, reply) => {
    if (!authorized(request, reply)) return reply;
    const deadline = Date.now() + Math.min(25, Math.max(0, Number(request.query?.wait) || 0)) * 1000;
    let messages = await pending(pool);
    while (!messages.length && Date.now() < deadline && !request.raw.destroyed) {
      await sleep(1000);
      messages = await pending(pool);
    }
    return { messages };
  });

  /** Подтверждение: `ok` — доставлено, иначе ошибка Telegram, которую повторять бессмысленно. */
  app.post("/relay/telegram/outbox/ack", async (request, reply) => {
    if (!authorized(request, reply)) return reply;
    const results = Array.isArray(request.body?.results) ? request.body.results.slice(0, 100) : [];
    for (const item of results) {
      const id = Number(item?.id);
      if (!Number.isSafeInteger(id)) continue;
      await pool.query(
        "UPDATE telegram_outbox SET sent_at = now(), error = $2 WHERE id = $1 AND sent_at IS NULL",
        [id, item.ok ? null : String(item.error ?? "unknown").slice(0, 500)],
      );
    }
    await pool.query("DELETE FROM telegram_outbox WHERE created_at < now() - interval '7 days'");
    return { ok: true };
  });
}
