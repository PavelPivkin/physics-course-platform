import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { loadConfig } from "./config.mjs";
import { createPool, migrate } from "./db.mjs";
import { legacyBankItems } from "../../src/lib/bank/fromLegacy.ts";
import { rowToBankItem } from "../../src/lib/bank/row.ts";
import { ITEM_COLUMNS } from "../../src/lib/bank/row.ts";
import { buildTestsSnapshot, writeTestsSnapshotFile } from "./export-tests.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const outFile = join(root, "public/bank/snapshot.json");

export function snapshotHash(items, scenes) {
  return createHash("sha256").update(JSON.stringify({ items, scenes })).digest("hex").slice(0, 16);
}

export async function buildSnapshot(pool) {
  if (pool) {
    const { rows } = await pool.query(
      `SELECT ${ITEM_COLUMNS} FROM bank_items WHERE status = 'published' ORDER BY id`,
    );
    if (rows.length) {
      const items = rows.map(rowToBankItem);
      const scenes = {};
      const sceneRows = await pool.query(
        `SELECT s.item_id, s.document FROM bank_item_scenes s
         JOIN bank_items i ON i.id = s.item_id WHERE i.status = 'published'`,
      );
      for (const row of sceneRows.rows) scenes[row.item_id] = row.document;
      const generatedAt = new Date().toISOString();
      return { version: snapshotHash(items, scenes), generatedAt, items, scenes };
    }
  }
  const items = legacyBankItems().filter((item) => item.status === "published");
  return { version: snapshotHash(items, {}), generatedAt: new Date().toISOString(), items, scenes: {} };
}

export async function writeSnapshotFile(snapshot, file = outFile) {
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
    const snapshot = await buildSnapshot(pool);
    const file = await writeSnapshotFile(snapshot);
    console.log(`Снимок банка: ${snapshot.items.length} задач, версия ${snapshot.version} → ${file}`);
    const testsSnapshot = await buildTestsSnapshot(pool);
    const testsFile = await writeTestsSnapshotFile(testsSnapshot);
    console.log(`Снимок тестов: ${testsSnapshot.tests.length}, версия ${testsSnapshot.version} → ${testsFile}`);
  } finally {
    await pool?.end();
  }
}
