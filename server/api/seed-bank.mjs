import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.mjs";
import { createPool, migrate } from "./db.mjs";
import { legacyBankItems } from "../../src/lib/bank/fromLegacy.ts";
import { validateBankItemInput } from "../../src/lib/bank/validate.ts";
import { ITEM_INSERT_SQL, itemWriteParams } from "../../src/lib/bank/row.ts";

/** Идемпотентная загрузка TS-банка. Строки, которые правил автор (`updated_by`), не перетираются. */
export async function seedBank(pool, log = console) {
  const items = legacyBankItems().map((item) => validateBankItemInput(item));
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  for (const item of items) {
    const params = [...itemWriteParams(item), null, null, item.status === "archived" ? item.archivedAt ?? new Date().toISOString() : null];
    const result = await pool.query(
      `${ITEM_INSERT_SQL}
       ON CONFLICT (id) DO UPDATE SET
         kind = EXCLUDED.kind,
         revision = EXCLUDED.revision,
         status = EXCLUDED.status,
         title = EXCLUDED.title,
         statement = EXCLUDED.statement,
         explanation = EXCLUDED.explanation,
         node = EXCLUDED.node,
         section_id = EXCLUDED.section_id,
         topic_ids = EXCLUDED.topic_ids,
         skill_ids = EXCLUDED.skill_ids,
         tags = EXCLUDED.tags,
         level = EXCLUDED.level,
         oge_task = EXCLUDED.oge_task,
         time_limit_sec = EXCLUDED.time_limit_sec,
         needs_visual = EXCLUDED.needs_visual,
         source = EXCLUDED.source,
         theory_ref = EXCLUDED.theory_ref,
         typical_errors = EXCLUDED.typical_errors,
         in_variable_pools = EXCLUDED.in_variable_pools,
         payload = EXCLUDED.payload,
         variants = EXCLUDED.variants,
         scene_kind = EXCLUDED.scene_kind,
         updated_at = now()
       WHERE bank_items.updated_by IS NULL AND bank_items.archived_at IS NULL
       RETURNING (xmax = 0) AS inserted`,
      params,
    );
    if (!result.rowCount) skipped += 1;
    else if (result.rows[0].inserted) inserted += 1;
    else updated += 1;
  }
  (log.info ?? log.log).call(log, `Банк: ${items.length} задач, +${inserted} новых, ${updated} обновлено из seed, ${skipped} пропущено (правка автора или архив).`);
  return { total: items.length, inserted, updated, skipped, version: snapshotVersion(items) };
}

export function snapshotVersion(items) {
  return createHash("sha256").update(JSON.stringify(items.map((item) => [item.id, item.revision, item.updatedAt ?? ""]))).digest("hex").slice(0, 16);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  await migrate(pool);
  await seedBank(pool);
  await pool.end();
}
