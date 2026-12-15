import { sendBotMessage } from "./bots.mjs";
import { withTransaction } from "./db.mjs";
import { CHANNEL_LABEL } from "./logic.mjs";
import { addFriendByCode, ApiError, completeBotLink, completeBotLogin } from "./service.mjs";

/**
 * Общая обработка `/start` из любого бота (и из вебхука, и из локального опроса).
 * `onNewUser` вызывается для только что созданных аккаунтов (в разработке — чтобы подружить с тестовыми ботами).
 */
export function createBotHandler({ pool, config, send = sendBotMessage, onNewUser }) {
  return async function handleBotStart(parsed) {
    if (!parsed) return;
    const reply = (text) => send(config, parsed.channel, parsed.providerUserId, text).catch(() => false);
    if (parsed.start?.kind === "login") {
      const result = await completeBotLogin(pool, parsed, config);
      if (result.ok && result.isNew && onNewUser) await onNewUser(result.userId);
      await reply(
        result.ok
          ? parsed.channel === "max"
            ? "Готово! Вернись на сайт — вход выполнен. Здесь я буду напоминать о серии и звать на дуэли."
            : "Готово! Вернись на сайт — вход выполнен. Напоминания приходят в MAX — его можно привязать в профиле."
          : "Эта ссылка входа устарела. Открой сайт и нажми «Войти» ещё раз.",
      );
      return;
    }
    if (parsed.start?.kind === "link") {
      const result = await completeBotLink(pool, parsed, config);
      if (!result.ok) {
        await reply(result.reason);
      } else if (parsed.channel === "max") {
        await reply(`Готово! MAX привязан к твоему профилю. Напоминания и вызовы на дуэль будут приходить сюда.`);
      } else {
        await reply(`Готово! ${CHANNEL_LABEL[parsed.channel]} привязан к твоему профилю. Напоминания в Telegram не приходят — они идут в MAX.`);
      }
      return;
    }
    if (parsed.start?.kind === "friend") {
      const joined = await withTransaction(pool, async (client) => {
        const { rows } = await client.query(
          `SELECT id FROM users WHERE ${parsed.channel === "max" ? "max_user_id" : "telegram_user_id"} = $1`,
          [parsed.providerUserId],
        );
        if (!rows.length) return { needLogin: true };
        return addFriendByCode(client, rows[0].id, parsed.start.value);
      }).catch((error) => (error instanceof ApiError ? { error: error.message } : Promise.reject(error)));
      if (joined.needLogin) {
        await reply(`Сначала войди на сайте через бота${config.siteUrl ? `: ${config.siteUrl}/profile/` : ""}, затем открой приглашение ещё раз.`);
      } else {
        await reply(joined.error ?? (joined.created ? "Вы теперь друзья! Серия на двоих растёт, когда вы оба занимаетесь в один день." : "Вы уже друзья."));
      }
      return;
    }
    await reply(`Привет! Это бот «Физика с Пивкиным». Открой сайт${config.siteUrl ? `: ${config.siteUrl}` : ""} и нажми «Войти», чтобы синхронизировать прогресс.`);
  };
}
