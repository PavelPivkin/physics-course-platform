import { fileURLToPath } from "node:url";
import { USER_ROLES } from "../../src/lib/account/roles.ts";
import { createPool } from "./db.mjs";

export const ROLES = USER_ROLES.filter((role) => role !== "ai-creator");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Выдаёт роль пользователю по коду друга (виден в профиле) или id.
 * Преподаватель и автор (`creator`) могут создавать учебные группы. Возвращает `{ id, displayName, role }` или `null`, если никого не нашли.
 */
export async function setUserRole(pool, who, role) {
  if (role === "ai-creator") throw new Error("Роль ai-creator выдаётся только служебному аккаунту и вечному токену");
  if (!ROLES.includes(role)) throw new Error(`Роль должна быть одной из: ${ROLES.join(", ")}`);
  const key = String(who ?? "").trim();
  if (!key) throw new Error("Укажите код друга или id пользователя");
  const { rows } = await pool.query(
    `UPDATE users SET role = $2 WHERE ($1::uuid IS NOT NULL AND id = $1::uuid) OR ($1::uuid IS NULL AND upper(friend_code) = upper($3))
     RETURNING id, display_name, role`,
    [UUID.test(key) ? key : null, role, key],
  );
  return rows[0] ? { id: rows[0].id, displayName: rows[0].display_name, role: rows[0].role } : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [who, role = "teacher"] = process.argv.slice(2);
  if (!process.env.DATABASE_URL) {
    console.error("Не задан DATABASE_URL: запускайте через npm run db:set-role (он читает server/.env).");
    process.exit(1);
  }
  const pool = createPool(process.env.DATABASE_URL);
  try {
    const result = await setUserRole(pool, who, role);
    if (!result) {
      console.error("Пользователь не найден. Код друга показан в профиле на странице «Профиль».");
      process.exitCode = 1;
    } else {
      console.log(`Готово: ${result.displayName} (${result.id}) теперь «${result.role}». Обновите страницу сайта.`);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
