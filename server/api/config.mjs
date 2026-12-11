import { parseCreatorIds } from "../../src/lib/account/roles.ts";
import "./tz.mjs";

/** Все настройки берутся из переменных окружения. Токены ботов и пароли в репозитории не хранятся. */
export function loadConfig(env = process.env) {
  const required = (name) => {
    const value = env[name];
    if (!value) throw new Error(`Не задана переменная окружения ${name}`);
    return value;
  };
  return {
    port: Number(env.PORT || 8788),
    host: env.HOST || "0.0.0.0",
    databaseUrl: required("DATABASE_URL"),
    boardIceServers: [
      { urls: env.BOARD_STUN_URL || "stun:stun.l.google.com:19302" },
      ...(env.BOARD_TURN_URL ? [{ urls: env.BOARD_TURN_URL, username: required("BOARD_TURN_USERNAME"), credential: required("BOARD_TURN_CREDENTIAL") }] : []),
    ],
    // Источники, которым разрешён CORS (через запятую): https://<user>.github.io и т.п.
    allowedOrigins: (env.ALLOWED_ORIGINS || "").split(",").map((item) => item.trim()).filter(Boolean),
    siteUrl: (env.PUBLIC_SITE_URL || "").replace(/\/$/, ""),
    loginTtlSeconds: Number(env.LOGIN_TTL_SECONDS || 300),
    sessionTtlDays: Number(env.SESSION_TTL_DAYS || 90),
    // Пока true, ветки карты открыты для всех (как INTENSIVE_OPEN_BETA на сайте).
    intensiveOpenBeta: env.INTENSIVE_OPEN_BETA ? env.INTENSIVE_OPEN_BETA !== "false" : true,
    // webhook — боты шлют обновления на /webhooks/* (боевой режим, нужен публичный HTTPS);
    // polling — сервер сам опрашивает боты (локальная разработка); off — боты не принимаем.
    botMode: ["webhook", "polling", "off"].includes(env.BOT_MODE) ? env.BOT_MODE : "webhook",
    // Тестовые «друзья» для ручной проверки в одиночку: боты-соперники, автодобавление в друзья, /api/dev/*.
    devBots: env.DEV_BOTS === "true",
    // Id мессенджера владельца: при старте API и при входе аккаунт получает роль creator.
    creatorTelegramIds: parseCreatorIds(env.CREATOR_TELEGRAM_IDS),
    creatorMaxIds: parseCreatorIds(env.CREATOR_MAX_IDS),
    dailyEventLimit: Number(env.DAILY_EVENT_LIMIT || 400),
    telegram: {
      token: env.TELEGRAM_BOT_TOKEN || "",
      username: env.TELEGRAM_BOT_USERNAME || "",
      webhookSecret: env.TELEGRAM_WEBHOOK_SECRET || "",
    },
    max: {
      token: env.MAX_BOT_TOKEN || "",
      // Ссылка на бота в MAX без параметров, например https://max.ru/<имя_бота>.
      botLink: (env.MAX_BOT_LINK || "").replace(/\/$/, ""),
      webhookSecret: env.MAX_WEBHOOK_SECRET || "",
      // Платформа MAX просит ходить на platform-api2.max.ru; для него Node нужен сертификат Минцифры (NODE_EXTRA_CA_CERTS).
      apiBase: (env.MAX_API_BASE || "https://platform-api2.max.ru").replace(/\/$/, ""),
    },
    scheduler: {
      enabled: env.SCHEDULER_ENABLED !== "false",
      // Окно, в которое отправляем напоминание о серии (местное время).
      reminderFromHour: Number(env.REMINDER_FROM_HOUR || 18),
      reminderToHour: Number(env.REMINDER_TO_HOUR || 21),
      tickMinutes: Number(env.SCHEDULER_TICK_MINUTES || 15),
    },
  };
}
