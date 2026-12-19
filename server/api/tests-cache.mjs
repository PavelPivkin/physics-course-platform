import { tests as seedTests } from "../../src/data/tests.ts";
import { TEST_COLUMNS, rowToStoredTest } from "../../src/lib/tests/row.ts";
import { toTestDefinition } from "../../src/lib/tests/types.ts";

let cache = seedTests.map((test) => ({ ...test }));
let byId = new Map(cache.map((test) => [test.id, test]));

export function getTestsCache() {
  return { tests: cache, byId };
}

export function getPublishedTest(id) {
  return byId.get(id) ?? null;
}

export function invalidateTestsCache() {
  cache = seedTests.map((test) => ({ ...test }));
  byId = new Map(cache.map((test) => [test.id, test]));
}

export async function refreshTestsCache(pool) {
  if (!pool) return getTestsCache();
  try {
    const { rows } = await pool.query(`SELECT ${TEST_COLUMNS} FROM tests WHERE status = 'published' ORDER BY id`);
    if (!rows.length) return getTestsCache();
    cache = rows.map((row) => toTestDefinition(rowToStoredTest(row)));
    byId = new Map(cache.map((test) => [test.id, test]));
  } catch {
    /* оставляем TS-снимок, если таблицы ещё нет */
  }
  return getTestsCache();
}
