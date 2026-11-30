import { loadConfig } from "./config.mjs";

/**
 * Проверка настроек ботов без запуска сервера: `npm run api:check`.
 * Токены в вывод не попадают.
 */
const config = loadConfig();

async function getJson(url, headers = {}) {
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
    const body = await response.json().catch(() => null);
    return { status: response.status, body };
  } catch (error) {
    return { error: error.cause?.code ?? error.message };
  }
}

let failed = false;
const report = (ok, text) => {
  console.log(`${ok ? "✔" : "✖"} ${text}`);
  if (!ok) failed = true;
};

if (config.telegram.token) {
  const me = await getJson(`https://api.telegram.org/bot${config.telegram.token}/getMe`);
  if (me.error) report(false, `Telegram: нет связи (${me.error})`);
  else if (me.body?.ok) {
    const username = me.body.result.username;
    report(true, `Telegram: бот @${username}${username === config.telegram.username ? "" : ` (в .env указан @${config.telegram.username} — не совпадает!)`}`);
    if (username !== config.telegram.username) failed = true;
    const hook = await getJson(`https://api.telegram.org/bot${config.telegram.token}/getWebhookInfo`);
    const url = hook.body?.result?.url;
    console.log(url ? `  вебхук уже установлен: ${url} (локальный опрос его не трогает)` : "  вебхука нет — можно получать обновления опросом");
  } else report(false, `Telegram: токен отклонён (${me.status})`);
} else {
  console.log("– Telegram: токен не задан");
}

if (config.max.token) {
  const host = config.max.apiBase;
  const me = await getJson(`${host}/me`, { Authorization: config.max.token });
  if (me.error) report(false, `MAX: нет связи с ${host} (${me.error}). Для платформы MAX нужен сертификат Минцифры: NODE_EXTRA_CA_CERTS`);
  else if (me.status === 200) {
    report(true, `MAX: бот «${me.body?.name ?? me.body?.first_name ?? "?"}» (@${me.body?.username ?? "?"})`);
    const subscriptions = await getJson(`${host}/subscriptions`, { Authorization: config.max.token });
    const hooks = subscriptions.body?.subscriptions ?? [];
    console.log(hooks.length ? `  вебхуки уже подписаны: ${hooks.map((item) => item.url).join(", ")} (локальный опрос недоступен)` : "  вебхуков нет — можно получать обновления опросом");
  } else report(false, `MAX: токен отклонён (${me.status})`);
} else {
  console.log("– MAX: токен не задан");
}

process.exit(failed ? 1 : 0);
