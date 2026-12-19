/**
 * Временный ретранслятор Telegram ↔ VPS для машины, где api.telegram.org открывается.
 * Входящие: забирает обновления бота опросом и пересылает их как есть на боевой вебхук с секретом.
 * Исходящие: забирает очередь сообщений с VPS (TELEGRAM_RELAY=true), отправляет их и подтверждает.
 * Пока он работает, вебхук у бота снят: Telegram не может достучаться до VPS напрямую.
 * Вернуть вебхук: `npm run tg:relay -- --restore`.
 */

const token = process.env.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
const target = process.env.TG_RELAY_TARGET || "https://api.yasamreshu.online/webhooks/telegram";
const outboxUrl = new URL("/relay/telegram/outbox", target).href;
if (!token || !secret) {
  console.error("Нужны TELEGRAM_BOT_TOKEN и TELEGRAM_WEBHOOK_SECRET в server/.env");
  process.exit(1);
}

const base = `https://api.telegram.org/bot${token}`;
const controller = new AbortController();
const { signal } = controller;
const log = (...args) => console.log(new Date().toLocaleTimeString("ru-RU"), ...args);
const secretHeader = { "X-Telegram-Bot-Api-Secret-Token": secret };

class TelegramError extends Error {
  constructor(method, status, body) {
    super(`${method}: ${body?.description ?? `HTTP ${status}`}`);
    this.status = status;
    this.retryAfter = body?.parameters?.retry_after;
  }
}

async function telegram(method, params = {}, timeoutMs = 15_000) {
  const response = await fetch(`${base}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(params),
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
  });
  const body = await response.json().catch(() => null);
  if (!body?.ok) throw new TelegramError(method, response.status, body);
  return body.result;
}

async function vps(url, init = {}, timeoutMs = 30_000) {
  const response = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", ...secretHeader, ...init.headers },
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
  });
  if (response.status === 401) throw Object.assign(new Error("VPS отклонил секрет (401)"), { fatal: true });
  if (!response.ok) throw Object.assign(new Error(`VPS ответил HTTP ${response.status}`), { status: response.status });
  return response.json().catch(() => null);
}

const sleep = (ms) => new Promise((resolve) => {
  const timer = setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
});

/** Цикл с растущей паузой после ошибок; неверный секрет останавливает весь ретранслятор. */
async function loop(name, step) {
  let failures = 0;
  while (!signal.aborted) {
    try {
      await step();
      failures = 0;
    } catch (error) {
      if (signal.aborted) return;
      if (error.fatal) {
        console.error(`${name}: ${error.message}`);
        process.exit(1);
      }
      failures += 1;
      const pause = Math.min(60, failures * 3);
      if (failures === 1 || failures % 10 === 0) log(`${name}: ${error.message} (повтор через ${pause} с)`);
      await sleep(pause * 1000);
    }
  }
}

if (process.argv.includes("--restore")) {
  await telegram("setWebhook", { url: target, secret_token: secret, allowed_updates: ["message"] });
  log(`Вебхук снова указывает на ${target}`);
  process.exit(0);
}

process.on("SIGINT", () => controller.abort());
process.on("SIGTERM", () => controller.abort());

const info = await telegram("getWebhookInfo");
if (info.url) {
  await telegram("deleteWebhook", { drop_pending_updates: false });
  log(`Вебхук ${info.url} снят, необработанных обновлений: ${info.pending_update_count}`);
}
log(`Входящие → ${target}, исходящие ← ${outboxUrl}. Остановить: Ctrl+C`);

let offset = 0;
const incoming = loop("Входящие", async () => {
  const updates = await telegram("getUpdates", { offset, timeout: 25, allowed_updates: ["message"] }, 40_000);
  for (const update of updates) {
    await vps(target, { method: "POST", body: JSON.stringify(update) });
    offset = update.update_id + 1;
    log(`→ ${update.message?.text?.split(" ")[0] ?? "обновление"} от ${update.message?.from?.id ?? "?"}`);
  }
});

const outgoing = loop("Исходящие", async () => {
  const body = await vps(`${outboxUrl}?wait=25`, {}, 40_000);
  const results = [];
  try {
    for (const message of body?.messages ?? []) {
      try {
        await telegram("sendMessage", {
          chat_id: message.chatId,
          text: message.text,
          parse_mode: "Markdown",
          disable_web_page_preview: true,
        });
        results.push({ id: message.id, ok: true });
        log(`← сообщение для ${message.chatId}`);
      } catch (error) {
        if (!(error instanceof TelegramError) || error.status === 429 || error.status >= 500) {
          if (error.retryAfter) await sleep(error.retryAfter * 1000);
          throw error;
        }
        results.push({ id: message.id, ok: false, error: error.message });
        log(`× сообщение для ${message.chatId}: ${error.message}`);
      }
    }
  } finally {
    if (results.length) await vps(`${outboxUrl}/ack`, { method: "POST", body: JSON.stringify({ results }) });
  }
});

await Promise.all([incoming, outgoing]);
log("Ретранслятор остановлен. Вебхук не восстановлен: обновления дождутся следующего запуска (Telegram хранит их сутки).");
