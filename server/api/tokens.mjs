import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Случайный токен для ссылки входа или сессии (в базе храним только хеш). */
export function randomToken(bytes = 24) {
  return randomBytes(bytes).toString("base64url");
}

export function hashToken(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}

/** Короткий код приглашения: без похожих символов, чтобы его можно было продиктовать. */
export function randomFriendCode(length = 8) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(length);
  let code = "";
  for (let index = 0; index < length; index += 1) code += alphabet[bytes[index] % alphabet.length];
  return code;
}

/** Сравнение секретов вебхуков без утечки по времени. Пустой ожидаемый секрет всегда отвергается. */
export function secretsMatch(expected, received) {
  if (!expected || typeof received !== "string") return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}
