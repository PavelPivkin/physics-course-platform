import assert from "node:assert/strict";
import test from "node:test";
import { matchesCatalogFilter } from "./filter.ts";

test("фильтр: пустой выбор показывает всё, раздел и темы сужают список", () => {
  const items = [
    { id: "a", sectionId: "mechanics", topicIds: ["motion", "forces"] },
    { id: "b", sectionId: "thermal", topicIds: ["thermal-processes"] },
    { id: "c", sectionId: "mechanics", topicIds: ["friction"] },
  ];
  const all = items.filter((item) => matchesCatalogFilter(item, { section: "", format: "", topicIds: [] }));
  assert.equal(all.length, 3);
  const mechanics = items.filter((item) => matchesCatalogFilter(item, { section: "mechanics", format: "", topicIds: [] }));
  assert.deepEqual(mechanics.map((item) => item.id), ["a", "c"]);
  const friction = items.filter((item) => matchesCatalogFilter(item, { section: "mechanics", format: "", topicIds: ["friction"] }));
  assert.deepEqual(friction.map((item) => item.id), ["c"]);
  const motionFromAll = items.filter((item) => matchesCatalogFilter(item, { section: "", format: "", topicIds: ["motion"] }));
  assert.deepEqual(motionFromAll.map((item) => item.id), ["a"]);
});

test("фильтр: тип задания сужает список независимо от раздела", () => {
  const items = [
    { id: "a", sectionId: "mechanics", topicIds: ["motion"], formatId: "choice" },
    { id: "b", sectionId: "thermal", topicIds: ["thermal-processes"], formatId: "cloze" },
    { id: "c", sectionId: "mechanics", topicIds: ["friction"], formatId: "written" },
  ];
  const cloze = items.filter((item) => matchesCatalogFilter(item, { section: "", format: "cloze", topicIds: [] }));
  assert.deepEqual(cloze.map((item) => item.id), ["b"]);
  const writtenMechanics = items.filter((item) => matchesCatalogFilter(item, { section: "mechanics", format: "written", topicIds: [] }));
  assert.deepEqual(writtenMechanics.map((item) => item.id), ["c"]);
});
