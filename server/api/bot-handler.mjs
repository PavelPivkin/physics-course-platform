import { sendBotMessage } from "./bots.mjs";
import { siteLink } from "./bot-text.mjs";
import { withTransaction } from "./db.mjs";
import { CHANNEL_LABEL } from "./logic.mjs";
import { addFriendByCode, ApiError, completeBotLink, completeBotLogin } from "./service.mjs";

/**
 * Общая обработка `/start` из любого бота (и из вебхука, и из локального опроса).
 * `onNewUser` вызывается для только что созданных аккаунтов (в разработке — чтобы подружить с тестовыми ботами).
 */
export function createBotHandler({ pool, config, send = sendBotMessage, onNewUser }) {
  const profile = (label = "профиль") => siteLink(config, "/profile/", label);
  const friends = () => siteLink(config, "/friends/", "друзья");

  /** Причины привязки на сайте остаются обычным текстом; в бот уходит та же мысль со ссылкой. */
  function linkFailureReply(channel, reason) {
    const label = CHANNEL_LABEL[channel];
    if (/устарела/.test(reason)) {
      return `Эта ссылка привязки устарела. Откройте ${profile()} и нажмите «Привязать» ещё раз.`;
    }
    if (/уже привязан другой аккаунт/.test(reason)) {
      return `К вашему профилю уже привязан другой аккаунт ${label}. Сначала отвяжите его в ${profile("профиле")}.`;
    }
    if (/уже связан с другим профилем/.test(reason)) {
      return `Этот аккаунт ${label} уже связан с другим профилем, где есть прогресс. Войдите на ${profile("сайте")} через ${label}, если хотите пользоваться им, или привяжите другой аккаунт.`;
    }
    return reason;
  }

  return async function handleBotStart(parsed) {
    if (!parsed) return;
    const reply = (text) => send(config, parsed.channel, parsed.providerUserId, text).catch(() => false);
    if (parsed.start?.kind === "login") {
      const result = await completeBotLogin(pool, parsed, config);
      if (result.ok && result.isNew && onNewUser) await onNewUser(result.userId);
      await reply(
        result.ok
          ? `Готово! Вход выполнен. Вернитесь во вкладку сайта, где нажимали «Войти» — она сама завершит вход. Если вкладка закрылась, откройте ${profile("сайт")} в том же браузере.`
          : `Эта ссылка входа устарела. Открой ${profile()} и нажми «Войти» ещё раз.`,
      );
      return;
    }
    if (parsed.start?.kind === "link") {
      const result = await completeBotLink(pool, parsed, config);
      if (!result.ok) {
        await reply(linkFailureReply(parsed.channel, result.reason));
      } else if (result.notifyChannel === parsed.channel) {
        await reply(`Готово! ${CHANNEL_LABEL[parsed.channel]} привязан к твоему профилю. Напоминания и вызовы на дуэль будут приходить сюда. Открыть можно ${profile()}.`);
      } else {
        await reply(`Готово! ${CHANNEL_LABEL[parsed.channel]} привязан к твоему профилю. Напоминания пока приходят в ${CHANNEL_LABEL[result.notifyChannel] ?? "другой мессенджер"}; поменять можно в ${profile("профиле")}.`);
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
        await reply(`Сначала войди через ${profile()}, затем открой приглашение ещё раз.`);
      } else if (joined.error) {
        await reply(joined.error);
      } else if (joined.created) {
        await reply(`Вы теперь друзья! Серия на двоих растёт, когда вы оба занимаетесь в один день. Открой ${siteLink(config, "/friends/", "список друзей")}.`);
      } else {
        await reply(`Вы уже друзья. Открой ${friends()}.`);
      }
      return;
    }
    await reply(`Привет! Это бот «Я сам решу». Открой ${siteLink(config, "/", "сайт")} и войди через ${profile()}, чтобы синхронизировать прогресс.`);
  };
}
