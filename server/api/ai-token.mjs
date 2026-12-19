import { fileURLToPath } from "node:url";
import { createPool } from "./db.mjs";
import { hashToken, randomToken } from "./tokens.mjs";

export const AI_CREATOR_USER_ID = "00000000-0000-4000-8000-00000000a1c0";
export const AI_CREATOR_FRIEND_CODE = "PHYSAI01";

export async function ensureAiCreatorUser(pool) {
  const existing = await pool.query("SELECT id, role FROM users WHERE id = $1 OR friend_code = $2", [
    AI_CREATOR_USER_ID,
    AI_CREATOR_FRIEND_CODE,
  ]);
  if (existing.rowCount) {
    const row = existing.rows[0];
    if (row.role !== "ai-creator") {
      await pool.query("UPDATE users SET role = 'ai-creator' WHERE id = $1", [row.id]);
    }
    return row.id;
  }
  const inserted = await pool.query(
    `INSERT INTO users (id, display_name, role, friend_code, notify_enabled)
     VALUES ($1, 'AI Creator', 'ai-creator', $2, false)
     RETURNING id`,
    [AI_CREATOR_USER_ID, AI_CREATOR_FRIEND_CODE],
  );
  return inserted.rows[0].id;
}

export async function issueAiToken(pool, name = "ai-creator") {
  const userId = await ensureAiCreatorUser(pool);
  const token = randomToken(32);
  await pool.query(
    "INSERT INTO api_tokens (token_hash, user_id, name) VALUES ($1, $2, $3)",
    [hashToken(token), userId, String(name || "ai-creator").slice(0, 80)],
  );
  return { token, userId, name: String(name || "ai-creator").slice(0, 80) };
}

export async function revokeAiTokens(pool, { name, all = false } = {}) {
  const userId = await ensureAiCreatorUser(pool);
  if (all) {
    const result = await pool.query(
      "UPDATE api_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
      [userId],
    );
    return result.rowCount;
  }
  const result = await pool.query(
    "UPDATE api_tokens SET revoked_at = now() WHERE user_id = $1 AND name = $2 AND revoked_at IS NULL",
    [userId, String(name || "ai-creator")],
  );
  return result.rowCount;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, nameArg] = process.argv.slice(2);
  if (!process.env.DATABASE_URL) {
    console.error("Не задан DATABASE_URL: запускайте через npm run db:issue-ai-token или db:revoke-ai-token.");
    process.exit(1);
  }
  const pool = createPool(process.env.DATABASE_URL);
  try {
    if (command === "issue") {
      const issued = await issueAiToken(pool, nameArg || "ai-creator");
      console.log("Токен ai-creator выпущен. Сохраните его сейчас: повторно сервер его не покажет.");
      console.log(issued.token);
    } else if (command === "revoke") {
      const count = await revokeAiTokens(pool, nameArg === "--all" ? { all: true } : { name: nameArg || "ai-creator" });
      console.log(count ? `Отозвано токенов: ${count}.` : "Активных токенов с таким именем нет.");
    } else {
      console.error("Использование: issue [имя] | revoke [имя|--all]");
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
