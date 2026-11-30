import { parseMaxUpdate, parseTelegramUpdate } from "./bots.mjs";

/**
 * Локальный режим без публичного адреса: сервер сам спрашивает у ботов новые события.
 * Для боевого режима используйте вебхуки (BOT_MODE=webhook): у MAX опрос ограничен по скорости и хранению событий.
 */

const sleep = (ms, signal) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });

async function getJson(url, headers, signal, timeoutMs) {
  const response = await fetch(url, { headers, signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`HTTP ${response.status}${body?.description ? `: ${body.description}` : ""}`);
  return body;
}

/** Цикл с паузой после ошибки; завершается, когда `signal` отменён. */
async function loop(name, log, signal, step) {
  let failures = 0;
  while (!signal.aborted) {
    try {
      await step();
      failures = 0;
    } catch (error) {
      if (signal.aborted) return;
      failures += 1;
      if (failures === 1 || failures % 10 === 0) log.warn(`Опрос ${name}: ${error.message} (повтор через ${Math.min(30, failures * 3)} с)`);
      await sleep(Math.min(30, failures * 3) * 1000, signal);
    }
  }
}

async function pollTelegram(config, handle, log, signal) {
  const base = `https://api.telegram.org/bot${config.telegram.token}`;
  const info = await getJson(`${base}/getWebhookInfo`, {}, signal, 15_000);
  if (info.result?.url) {
    log.warn(`Telegram: у бота уже установлен вебхук (${info.result.url}), локальный опрос не запущен, чтобы не ломать его.`);
    return;
  }
  let offset = 0;
  log.info("Telegram: слушаем бота опросом");
  await loop("Telegram", log, signal, async () => {
    const body = await getJson(`${base}/getUpdates?timeout=25&offset=${offset}&allowed_updates=${encodeURIComponent('["message"]')}`, {}, signal, 40_000);
    for (const update of body.result ?? []) {
      offset = update.update_id + 1;
      await handle(parseTelegramUpdate(update)).catch((error) => log.error(error, "обработка обновления Telegram"));
    }
  });
}

async function pollMax(config, handle, log, signal) {
  const headers = { Authorization: config.max.token };
  const hooks = await getJson(`${config.max.apiBase}/subscriptions`, headers, signal, 15_000);
  if (hooks.subscriptions?.length) {
    log.warn("MAX: у бота есть подписка на вебхук, локальный опрос не запущен, чтобы не ломать её.");
    return;
  }
  let marker = null;
  log.info("MAX: слушаем бота опросом");
  await loop("MAX", log, signal, async () => {
    const query = new URLSearchParams({ timeout: "25", limit: "50", types: "bot_started" });
    if (marker != null) query.set("marker", String(marker));
    const body = await getJson(`${config.max.apiBase}/updates?${query}`, headers, signal, 40_000);
    if (body.marker != null) marker = body.marker;
    for (const update of body.updates ?? []) {
      await handle(parseMaxUpdate(update)).catch((error) => log.error(error, "обработка обновления MAX"));
    }
  });
}

/** Запускает опрос включённых ботов. Возвращает функцию остановки. */
export function startBotPolling(config, handle, log) {
  if (config.botMode !== "polling") return () => {};
  const controller = new AbortController();
  const run = (name, enabled, work) => {
    if (!enabled) return;
    work(config, handle, log, controller.signal).catch((error) => {
      if (!controller.signal.aborted) log.error(`Опрос ${name} не запущен: ${error.message}`);
    });
  };
  run("Telegram", config.telegram.token, pollTelegram);
  run("MAX", config.max.token, pollMax);
  return () => controller.abort();
}
