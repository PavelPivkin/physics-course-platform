import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { tests as seedTests } from "../../src/data/tests.ts";
import { TEST_COLUMNS, rowToStoredTest } from "../../src/lib/tests/row.ts";
import { toTestDefinition } from "../../src/lib/tests/types.ts";
import { loadConfig } from "./config.mjs";
import { createPool, migrate } from "./db.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const outFile = join(root, "public/tests/snapshot.json");

export function testsSnapshotHash(tests) {
  return createHash("sha256").update(JSON.stringify(tests)).digest("hex").slice(0, 16);
}

export async function buildTestsSnapshot(pool) {
  if (pool) {
    try {
      const { rows } = await pool.query(`SELECT ${TEST_COLUMNS} FROM tests WHERE status = 'published' ORDER BY id`);
      if (rows.length) {
        const tests = rows.map((row) => toTestDefinition(rowToStoredTest(row)));
        return { version: testsSnapshotHash(tests), generatedAt: new Date().toISOString(), tests };
      }
    } catch {
      /* таблицы ещё нет */
    }
  }
  const tests = seedTests.map((test) => ({ ...test }));
  return { version: testsSnapshotHash(tests), generatedAt: new Date().toISOString(), tests };
}

export async function writeTestsSnapshotFile(snapshot, file = outFile) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(snapshot)}\n`);
  return file;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let pool = null;
  try {
    const config = loadConfig();
    pool = createPool(config.databaseUrl);
    await migrate(pool);
  } catch {
    pool = null;
  }
  try {
    const snapshot = await buildTestsSnapshot(pool);
    const file = await writeTestsSnapshotFile(snapshot);
    console.log(`Снимок тестов: ${snapshot.tests.length}, версия ${snapshot.version} → ${file}`);
  } finally {
    await pool?.end();
  }
}
