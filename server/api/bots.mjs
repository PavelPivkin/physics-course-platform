import { parseStartPayload } from "./logic.mjs";

/**
 * Адаптеры ботов. Пользователь сам нажал «Запустить» — значит, бот вправе писать ему первым.
 * Форматы входящих обновлений MAX и Telegram сверяйте с актуальной документацией платформ перед запуском.
 */

/** Telegram: `/start login_<token>` приходит как message.text. */
export function parseTelegramUpdate(update) {
  const message = update?.message;
  if (!message?.from || message.from.is_bot) return null;
  const text = String(message.text ?? "");
  const match = /^\/start(?:@\w+)?(?:\s+(.+))?$/.exec(text);
  if (!match) return null;
  return {
    channel: "telegram",
    providerUserId: String(message.from.id),
    chatId: String(message.chat?.id ?? message.from.id),
    name: [message.from.first_name, message.from.last_name].filter(Boolean).join(" ") || message.from.username || "",
    start: parseStartPayload(match[1]),
  };
}

/** MAX: событие `bot_started` содержит пользователя и payload из ссылки `?start=<payload>`. */
export function parseMaxUpdate(update) {
  if (update?.update_type !== "bot_started") return null;
  const user = update.user;
  if (!user?.user_id || user.is_bot) return null;
  return {
    channel: "max",
    providerUserId: String(user.user_id),
    chatId: String(update.chat_id ?? ""),
    name: user.name || [user.first_name, user.last_name].filter(Boolean).join(" ") || user.username || "",
    start: parseStartPayload(update.payload),
  };
}

/** Ссылки-приглашения в ботов с параметром `start`. Пользователь сам нажмёт «Запустить», поэтому бот вправе писать первым. */
export function botLinks(config, payload) {
  return {
    telegram: config.telegram.username ? `https://t.me/${config.telegram.username}?start=${payload}` : null,
    max: config.max.botLink ? `${config.max.botLink}?start=${payload}` : null,
  };
}

export const loginLinks = (config, token) => botLinks(config, `login_${token}`);
export const linkMessengerLinks = (config, token) => botLinks(config, `link_${token}`);

/** Какие боты реально настроены на сервере (токен и ссылка): остальные на сайте не предлагаем. */
export function configuredBots(config) {
  return {
    max: Boolean(config.max.token && config.max.botLink),
    telegram: Boolean(config.telegram.token && config.telegram.username),
  };
}

export function friendLinks(config, code) {
  const payload = `friend_${code}`;
  return {
    telegram: config.telegram.username ? `https://t.me/${config.telegram.username}?start=${payload}` : null,
    max: config.max.botLink ? `${config.max.botLink}?start=${payload}` : null,
    site: config.siteUrl ? `${config.siteUrl}/friends/?invite=${code}` : null,
  };
}

async function postJson(url, init, fetchImpl) {
  const response = await fetchImpl(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...init.headers },
    body: JSON.stringify(init.body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
}

/** Отправка текста пользователю через его бот. Возвращает false, если канал не настроен. */
export async function sendBotMessage(config, channel, target, text, fetchImpl = fetch) {
  if (channel === "telegram" && config.telegram.token) {
    if (config.telegram.enqueue) {
      await config.telegram.enqueue(target, text);
      return true;
    }
    await postJson(
      `https://api.telegram.org/bot${config.telegram.token}/sendMessage`,
      { body: { chat_id: target, text, parse_mode: "Markdown", disable_web_page_preview: true } },
      fetchImpl,
    );
    return true;
  }
  if (channel === "max" && config.max.token) {
    await postJson(
      `${config.max.apiBase}/messages?user_id=${encodeURIComponent(target)}`,
      { headers: { Authorization: config.max.token }, body: { text, format: "markdown", disable_link_preview: true } },
      fetchImpl,
    );
    return true;
  }
  return false;
}
