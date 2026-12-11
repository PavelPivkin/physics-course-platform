import assert from "node:assert/strict";
import test from "node:test";
import { legacyBankItems } from "./fromLegacy.ts";
import { ITEM_INSERT_SQL, ITEM_UPDATE_SQL, itemInsertParams, itemUpdateParams } from "./row.ts";

/** pg отвергает запрос, где параметров больше (или меньше), чем $n в тексте. */
function placeholders(sql: string): number {
  return Math.max(...[...sql.matchAll(/\$(\d+)/g)].map((match) => Number(match[1])));
}

test("INSERT и UPDATE банка: число параметров совпадает с плейсхолдерами", () => {
  const item = legacyBankItems()[0]!;
  assert.equal(itemInsertParams(item, "u", null).length, placeholders(ITEM_INSERT_SQL));
  assert.equal(itemUpdateParams(item, "u", null).length, placeholders(ITEM_UPDATE_SQL));
  const used = new Set([...ITEM_UPDATE_SQL.matchAll(/\$(\d+)/g)].map((match) => Number(match[1])));
  for (let n = 1; n <= placeholders(ITEM_UPDATE_SQL); n += 1) assert.ok(used.has(n), `в UPDATE не используется $${n}`);
});
