import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "migrations");

export function createPool(databaseUrl) {
  return new pg.Pool({ connectionString: databaseUrl, max: 10, idleTimeoutMillis: 30_000 });
}

/** Выполняет `work(client)` в транзакции; при ошибке откатывает. */
export async function withTransaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Применяет SQL-файлы из `migrations/` по порядку имён, каждый ровно один раз. */
export async function migrate(pool, log = console) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
  const files = (await readdir(migrationsDir))
    .filter((name) => name.endsWith(".sql") && !name.startsWith("."))
    .sort();
  for (const name of files) {
    const done = await pool.query("SELECT 1 FROM schema_migrations WHERE name = $1", [name]);
    if (done.rowCount) continue;
    const sql = await readFile(join(migrationsDir, name), "utf8");
    await withTransaction(pool, async (client) => {
      // Несколько команд в одном файле: простой протокол, иначе PostgreSQL 18 отвечает 08P01.
      await client.query({ text: sql, queryMode: "simple" });
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
    });
    (log.info ?? log.log).call(log, `Применена миграция ${name}`);
  }
}
