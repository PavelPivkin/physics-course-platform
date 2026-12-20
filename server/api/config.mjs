import { parseCreatorIds } from "../../src/lib/account/roles.ts";
import "./tz.mjs";
import { loadIceConfig } from "./ice.mjs";
import { GROUP_LIMITS } from "../../src/lib/boards/group-protocol.ts";

/** Числовые переопределения лимитов групповой доски: `BOARD_GROUP_LIMITS='{"orphanMs":600000}'`. Неизвестные ключи игнорируются. */
function parseGroupLimits(value) {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return Object.fromEntries(Object.entries(parsed).filter(([key, item]) => key in GROUP_LIMITS && Number.isFinite(item) && item >= 0));
  } catch { return {}; }
}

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
    ice: loadIceConfig(env),
    // Источники, которым разрешён CORS (через запятую): https://<user>.github.io и т.п.
    allowedOrigins: (env.ALLOWED_ORIGINS || "").split(",").map((item) => item.trim()).filter(Boolean),
    // Групповые доски (до 8 человек). Флаг — аварийный выключатель; лимиты подобраны под VPS 1 vCPU / ~1 ГБ.
    groupLive: {
      enabled: env.BOARD_GROUP_LIVE !== "false",
      maxRooms: Math.max(1, Number(env.BOARD_GROUP_MAX_ROOMS || 6)),
      maxConnections: Math.max(2, Number(env.BOARD_GROUP_MAX_CONNECTIONS || 40)),
      maxMembers: Math.min(16, Math.max(2, Number(env.BOARD_GROUP_MAX_MEMBERS || GROUP_LIMITS.maxMembers))),
      limits: parseGroupLimits(env.BOARD_GROUP_LIMITS),
    },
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
      // true — сообщения в Telegram кладутся в очередь, а отправляет их ретранслятор (`npm run tg:relay`).
      relay: env.TELEGRAM_RELAY === "true",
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
