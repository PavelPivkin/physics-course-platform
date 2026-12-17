import assert from "node:assert/strict";
import test from "node:test";
import { legacyBankItems } from "./fromLegacy.ts";
import { bankQueryToSearch, compareBankCards, emptyBankQuery, hasBankFilters, matchesBankQuery, parseBankQuery, toBankCard } from "./query.ts";
import { facetsFrom } from "./repository.ts";

test("активные фильтры: пустой запрос не считается выбранным", () => {
  assert.equal(hasBankFilters(emptyBankQuery()), false);
  assert.equal(hasBankFilters({ ...emptyBankQuery(), q: "сила" }), true);
  assert.equal(hasBankFilters({ ...emptyBankQuery(), topicIds: ["forces"] }), true);
});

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

test("поиск находит скрытую метку источника и в тегах, и в documentStatus", () => {
  const item = {
    id: "a-lift", kind: "number" as const, status: "published" as const, title: "Ящик в кабине", statement: "Кабина едет вверх.",
    sectionId: "mechanics" as const, topicIds: ["forces"], skillIds: ["forces.newton"], tags: ["src:v29-21"],
    level: 2 as const, ogeTask: 21, sceneKind: null, source: { documentStatus: "src:v29-21" },
  };
  assert.equal(matchesBankQuery(item, { ...emptyBankQuery(), q: "src:v29-21" }), true);
  assert.equal(matchesBankQuery({ ...item, tags: [], source: { documentStatus: "src:v18-20" } }, { ...emptyBankQuery(), q: "src:v18-20" }), true);
  assert.equal(matchesBankQuery({ ...item, tags: [], source: {} }, { ...emptyBankQuery(), q: "src:v29-21" }), false);
});
