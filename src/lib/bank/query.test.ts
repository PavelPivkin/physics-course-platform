import assert from "node:assert/strict";
import test from "node:test";
import { legacyBankItems } from "./fromLegacy.ts";
import { bankQueryToSearch, compareBankCards, emptyBankQuery, parseBankQuery, toBankCard } from "./query.ts";
import { facetsFrom } from "./repository.ts";

test("запрос: пагинация попадает в адрес API, но не в адрес страницы", () => {
  const query = { ...emptyBankQuery(), kind: "number" as const, cursor: "40", limit: 40 };
  assert.equal(bankQueryToSearch(query), "kind=number");
  const api = new URLSearchParams(bankQueryToSearch(query, {}, { paging: true }));
  assert.equal(api.get("cursor"), "40");
  assert.equal(parseBankQuery(api).limit, 40);
});

test("каталожный порядок: короткие id раньше длинных, уровни по возрастанию", () => {
  const base = { sectionId: "mechanics" as const, level: 1 as 1 | 2, ogeTask: undefined };
  const sorted = [{ ...base, id: "v2-10" }, { ...base, id: "v2-2" }, { ...base, level: 2 as 1 | 2, id: "a" }]
    .sort(compareBankCards).map((card) => card.id);
  assert.deepEqual(sorted, ["v2-2", "v2-10", "a"]);
});

test("фасеты: у каждого измерения счётчики считаются без собственного фильтра", () => {
  const items = legacyBankItems();
  const sectionId = items[0]!.sectionId;
  const all = facetsFrom(items, emptyBankQuery());
  const filtered = facetsFrom(items, { ...emptyBankQuery(), section: sectionId });
  assert.deepEqual(filtered.sections, all.sections);
  const withKind = facetsFrom(items, { ...emptyBankQuery(), kind: items[0]!.kind });
  assert.deepEqual(withKind.kinds, all.kinds);
  assert.ok(toBankCard(items[0]!).id);
});
