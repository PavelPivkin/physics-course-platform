import assert from "node:assert/strict";
import test from "node:test";
import { matchesCatalogFilter } from "./filter.ts";

test("фильтр: пустой выбор показывает всё, раздел и темы сужают список", () => {
  const items = [
    { id: "a", sectionId: "mechanics", topicIds: ["motion", "forces"] },
    { id: "b", sectionId: "thermal", topicIds: ["thermal-processes"] },
    { id: "c", sectionId: "mechanics", topicIds: ["friction"] },
  ];
  const all = items.filter((item) => matchesCatalogFilter(item, { section: "", format: "", topicIds: [], ogeTask: "" }));
  assert.equal(all.length, 3);
  const mechanics = items.filter((item) => matchesCatalogFilter(item, { section: "mechanics", format: "", topicIds: [], ogeTask: "" }));
  assert.deepEqual(mechanics.map((item) => item.id), ["a", "c"]);
  const friction = items.filter((item) => matchesCatalogFilter(item, { section: "mechanics", format: "", topicIds: ["friction"], ogeTask: "" }));
  assert.deepEqual(friction.map((item) => item.id), ["c"]);
  const motionFromAll = items.filter((item) => matchesCatalogFilter(item, { section: "", format: "", topicIds: ["motion"], ogeTask: "" }));
  assert.deepEqual(motionFromAll.map((item) => item.id), ["a"]);
});

test("фильтр: тип задания сужает список независимо от раздела", () => {
  const items = [
    { id: "a", sectionId: "mechanics", topicIds: ["motion"], formatId: "choice" },
    { id: "b", sectionId: "thermal", topicIds: ["thermal-processes"], formatId: "cloze" },
    { id: "c", sectionId: "mechanics", topicIds: ["friction"], formatId: "written" },
  ];
  const cloze = items.filter((item) => matchesCatalogFilter(item, { section: "", format: "cloze", topicIds: [], ogeTask: "" }));
  assert.deepEqual(cloze.map((item) => item.id), ["b"]);
  const writtenMechanics = items.filter((item) => matchesCatalogFilter(item, { section: "mechanics", format: "written", topicIds: [], ogeTask: "" }));
  assert.deepEqual(writtenMechanics.map((item) => item.id), ["c"]);
});

test("фильтр: номер ОГЭ оставляет только помеченные этим номером", () => {
  const items = [
    { id: "a", sectionId: "oge", topicIds: ["motion"], ogeTask: 6 },
    { id: "b", sectionId: "oge", topicIds: ["forces"], ogeTask: 7 },
    { id: "c", sectionId: "mechanics", topicIds: ["friction"] },
  ];
  const six = items.filter((item) => matchesCatalogFilter(item, { section: "", format: "", topicIds: [], ogeTask: 6 }));
  assert.deepEqual(six.map((item) => item.id), ["a"]);
  const empty = items.filter((item) => matchesCatalogFilter(item, { section: "", format: "", topicIds: [], ogeTask: "" }));
  assert.equal(empty.length, 3);
});
