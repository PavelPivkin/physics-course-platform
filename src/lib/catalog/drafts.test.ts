import assert from "node:assert/strict";
import test from "node:test";
import {
  applyCatalogDrafts,
  applyItemDraft,
  emptyCatalogDrafts,
  formatTimeLimit,
  parseCatalogDrafts,
  removeCatalogItem,
  upsertCatalogEdit,
} from "./drafts.ts";
import type { CatalogItem } from "../../data/itemCatalog.ts";

const item = (id: string, extra: Partial<CatalogItem> = {}): CatalogItem => ({
  id,
  title: `Задача ${id}`,
  statement: `Условие ${id}`,
  sectionId: "mechanics",
  topicIds: ["friction"],
  topicTitles: ["Трение"],
  formatId: "choice",
  solveKind: "test",
  timeLimitSec: 120,
  ...extra,
});

test("черновики: правка и удаление применяются к списку", () => {
  const drafts = removeCatalogItem(
    upsertCatalogEdit(emptyCatalogDrafts(), "a", { title: "Новый заголовок", timeLimitSec: 90 }),
    "b",
  );
  const next = applyCatalogDrafts([item("a"), item("b"), item("c")], drafts);
  assert.deepEqual(next.map((entry) => entry.id), ["a", "c"]);
  assert.equal(next[0]?.title, "Новый заголовок");
  assert.equal(next[0]?.timeLimitSec, 90);
});

test("черновики: null снимает лимит времени", () => {
  const patched = applyItemDraft(item("a"), { timeLimitSec: null, needsVisual: "graph" });
  assert.equal(patched.timeLimitSec, undefined);
  assert.equal(patched.needsVisual, "graph");
});

test("черновики: битый JSON не ломает список", () => {
  assert.deepEqual(parseCatalogDrafts("{"), emptyCatalogDrafts());
  assert.deepEqual(parseCatalogDrafts(null).removed, []);
});

test("формат времени: минуты и секунды", () => {
  assert.equal(formatTimeLimit(), "");
  assert.equal(formatTimeLimit(120), "2 мин");
  assert.equal(formatTimeLimit(90), "1 мин 30 с");
  assert.equal(formatTimeLimit(45), "45 с");
});
