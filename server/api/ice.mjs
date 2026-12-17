import { createHmac } from "node:crypto";

const DEFAULT_STUN = "stun:stun.l.google.com:19302";
const list = (value) => String(value || "").split(",").map((item) => item.trim()).filter(Boolean);

/**
 * Настройки ICE из окружения.
 * - `BOARD_STUN_URL` — один или несколько адресов через запятую;
 * - `BOARD_TURN_URL` — один или несколько `turn:`/`turns:` адресов через запятую;
 * - `BOARD_TURN_SECRET` — общий секрет coturn (`use-auth-secret`): браузеры получают
 *   краткоживущие логин/пароль, сам секрет наружу не уходит;
 * - `BOARD_TURN_USERNAME` + `BOARD_TURN_CREDENTIAL` — запасной вариант с постоянной парой.
 */
export function loadIceConfig(env) {
  const turnUrls = list(env.BOARD_TURN_URL);
  const secret = env.BOARD_TURN_SECRET || "";
  const username = env.BOARD_TURN_USERNAME || "";
  const credential = env.BOARD_TURN_CREDENTIAL || "";
  if (turnUrls.length && !secret && !(username && credential)) {
    throw new Error("Для BOARD_TURN_URL нужен BOARD_TURN_SECRET или пара BOARD_TURN_USERNAME и BOARD_TURN_CREDENTIAL");
  }
  const ttl = Number(env.BOARD_TURN_TTL_SECONDS || 6 * 3600);
  return {
    stunUrls: list(env.BOARD_STUN_URL).length ? list(env.BOARD_STUN_URL) : [DEFAULT_STUN],
    turnUrls, secret, username, credential,
    ttlSeconds: Number.isFinite(ttl) && ttl >= 60 ? ttl : 6 * 3600,
  };
}

/** Список `iceServers` для одного участника. `subject` попадает в логин TURN для журнала coturn. */
export function buildIceServers(ice, subject = "guest", now = Date.now()) {
  const servers = [{ urls: ice.stunUrls.length === 1 ? ice.stunUrls[0] : ice.stunUrls }];
  if (!ice.turnUrls.length) return servers;
  if (ice.secret) {
    const username = `${Math.floor(now / 1000) + ice.ttlSeconds}:${String(subject).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "guest"}`;
    const credential = createHmac("sha1", ice.secret).update(username).digest("base64");
    servers.push({ urls: ice.turnUrls, username, credential });
  } else {
    servers.push({ urls: ice.turnUrls, username: ice.username, credential: ice.credential });
  }
  return servers;
}

/** Грубое ограничение для публичной выдачи (временные комнаты без входа): запросов с одного адреса в минуту. */
export function createIceLimiter(limit = 20, windowMs = 60_000) {
  const hits = new Map();
  return (key, now = Date.now()) => {
    for (const [id, item] of hits) if (item.reset <= now) hits.delete(id);
    if (hits.size > 5000) return false;
    const item = hits.get(key) ?? { count: 0, reset: now + windowMs };
    item.count += 1; hits.set(key, item);
    return item.count <= limit;
  };
}
