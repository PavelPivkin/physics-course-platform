import { fileURLToPath } from "node:url";
import { tests } from "../../src/data/tests.ts";
import { validateTestInput } from "../../src/lib/tests/validate.ts";
import { TEST_INSERT_SQL, testWriteParams } from "../../src/lib/tests/row.ts";
import { loadConfig } from "./config.mjs";
import { createPool, migrate } from "./db.mjs";
import { seedBank } from "./seed-bank.mjs";
import { refreshTestsCache } from "./tests-cache.mjs";

/** Идемпотентная загрузка TS-тестов. Строки, которые правил автор (`updated_by`), не перетираются. */
export async function seedTests(pool, log = console) {
  await seedBank(pool, log);
  const known = new Set((await pool.query("SELECT id FROM bank_items")).rows.map((row) => row.id));
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  for (const definition of tests) {
    const item = validateTestInput({ ...definition, status: "published", revision: 1 }, { knownQuestionIds: known.size ? known : undefined });
    const result = await pool.query(
      `${TEST_INSERT_SQL}
       ON CONFLICT (id) DO UPDATE SET
         revision = EXCLUDED.revision,
         status = EXCLUDED.status,
         title = EXCLUDED.title,
         eyebrow = EXCLUDED.eyebrow,
         description = EXCLUDED.description,
         topic_ids = EXCLUDED.topic_ids,
         tags = EXCLUDED.tags,
         section = EXCLUDED.section,
         show_on_topic_page = EXCLUDED.show_on_topic_page,
         theory_ref = EXCLUDED.theory_ref,
         core_question_ids = EXCLUDED.core_question_ids,
         variable_pools = EXCLUDED.variable_pools,
         pass_ratio = EXCLUDED.pass_ratio,
         legacy_path = EXCLUDED.legacy_path,
         updated_at = now()
       WHERE tests.updated_by IS NULL AND tests.archived_at IS NULL
       RETURNING (xmax = 0) AS inserted`,
      testWriteParams(item, null, null),
    );
    if (!result.rowCount) skipped += 1;
    else if (result.rows[0].inserted) inserted += 1;
    else updated += 1;
  }
  await refreshTestsCache(pool);
  (log.info ?? log.log).call(log, `Тесты: ${tests.length}, +${inserted} новых, ${updated} обновлено из seed, ${skipped} пропущено (правка автора или архив).`);
  return { total: tests.length, inserted, updated, skipped };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  await migrate(pool);
  await seedTests(pool);
  await pool.end();
}
