import assert from "node:assert/strict";
import test from "node:test";
import { cloneTaskGroup, createTaskDocument, objectsForCatalogItem } from "./task-scenes.ts";

test("cloneTaskGroup: новые id, сохранённые связи, карточка у заданной точки, исходник не меняется", () => {
  const original = createTaskDocument("friction-spring", (() => { let n = 0; return () => `old-${n++}`; })()).objects;
  const originalCard = original.find((object) => object.kind === "task-card");
  const originalX = originalCard?.x;
  const originalIds = original.map((object) => object.id);
  let n = 0;
  const cloned = cloneTaskGroup(original, { x: 100, y: 40 }, () => `new-${n++}`);
  assert.deepEqual(original.map((object) => object.id), originalIds);
  assert.equal(originalCard?.x, originalX);
  assert.equal(cloned.length, original.length);
  assert.ok(cloned.every((object) => object.id.startsWith("new-")));
  const card = cloned.find((object) => object.kind === "task-card");
  const template = cloned.find((object) => object.kind === "solution-template");
  assert.equal(card?.x, 100);
  assert.equal(card?.y, 40);
  assert.equal(template?.parentId, card?.id);
  const frame = cloned.find((object) => object.kind === "frame");
  assert.equal(frame?.parentId, template?.id);
});

test("objectsForCatalogItem: вопрос без сцены даёт карточку условия", () => {
  const objects = objectsForCatalogItem("v2-03", () => "card");
  assert.equal(objects.length, 1);
  assert.equal(objects[0]?.kind, "task-card");
  assert.match(objects[0]?.text ?? "", /ртути/);
});

test("objectsForCatalogItem: seminar кладёт карточку и схему без шаблона", () => {
  let n = 0;
  const seminar = objectsForCatalogItem("friction-spring", { mode: "seminar", idFactory: () => `s${n++}` });
  assert.ok(seminar.some((object) => object.kind === "task-card"));
  assert.ok(seminar.some((object) => object.kind === "frame"));
  assert.ok(!seminar.some((object) => object.kind === "solution-template"));
  n = 0;
  const guided = objectsForCatalogItem("friction-spring", { mode: "guided", idFactory: () => `g${n++}` });
  assert.ok(guided.some((object) => object.kind === "solution-template"));
});

test("objectsForCatalogItem: template сцепляет карточку с шаблоном и убирает схему", () => {
  let n = 0;
  const objects = objectsForCatalogItem("friction-spring", { mode: "template", idFactory: () => `t${n++}` });
  const card = objects.find((object) => object.kind === "task-card");
  const template = objects.find((object) => object.kind === "solution-template");
  assert.ok(card);
  assert.ok(template);
  assert.equal(template?.parentId, card?.id);
  assert.equal(template?.solution?.mode, "sandbox");
  assert.deepEqual(template?.solution?.hints, []);
  assert.ok(!objects.some((object) => object.kind === "frame"));
  assert.ok(template?.solution?.givenRows.some((row) => row.symbol === "m"));
});

test("objectsForCatalogItem: template для вопроса без сцены добавляет пустой шаблон", () => {
  let n = 0;
  const objects = objectsForCatalogItem("v2-03", { mode: "template", idFactory: () => `q${n++}` });
  const card = objects.find((object) => object.kind === "task-card");
  const template = objects.find((object) => object.kind === "solution-template");
  assert.equal(objects.length, 2);
  assert.equal(template?.parentId, card?.id);
  assert.equal(template?.solution?.mode, "sandbox");
});

test("createTaskDocument: guided содержит шаблон, seminar — карточку и схему без него", () => {
  const guided = createTaskDocument("friction-spring");
  assert.ok(guided.objects.some((object) => object.kind === "solution-template"));
  assert.ok(guided.objects.some((object) => object.kind === "task-card"));
  assert.ok(guided.objects.some((object) => object.kind === "frame"));

  let n = 0;
  const seminar = createTaskDocument("friction-spring", { mode: "seminar", idFactory: () => `s${n++}` });
  assert.ok(seminar.objects.some((object) => object.kind === "task-card"));
  assert.ok(seminar.objects.some((object) => object.kind === "frame"));
  assert.ok(!seminar.objects.some((object) => object.kind === "solution-template"));
  const frame = seminar.objects.find((object) => object.kind === "frame");
  assert.equal(frame?.parentId, undefined);
});

test("режимы сцены считаются из одного сохранённого документа", () => {
  let n = 0;
  const saved = createTaskDocument("friction-spring", { preserveIds: true, idFactory: () => `keep-${n++}` });
  n = 0;
  const guided = createTaskDocument("friction-spring", { mode: "guided", scene: saved, idFactory: () => `g${n++}` });
  n = 0;
  const template = createTaskDocument("friction-spring", { mode: "template", scene: saved, idFactory: () => `t${n++}` });
  n = 0;
  const seminar = createTaskDocument("friction-spring", { mode: "seminar", scene: saved, idFactory: () => `s${n++}` });
  assert.ok(guided.objects.some((object) => object.kind === "solution-template"));
  assert.ok(guided.objects.some((object) => object.kind === "frame"));
  assert.ok(template.objects.some((object) => object.kind === "solution-template"));
  assert.ok(!template.objects.some((object) => object.kind === "frame"));
  assert.ok(seminar.objects.some((object) => object.kind === "task-card"));
  assert.ok(seminar.objects.some((object) => object.kind === "frame"));
  assert.ok(!seminar.objects.some((object) => object.kind === "solution-template"));
});

test("задача на импульс содержит подсказки и полную цепочку решения", () => {
  let n = 0;
  const document = createTaskDocument("momentum-skater-recoil", { mode: "guided", idFactory: () => `m${n++}` });
  const template = document.objects.find((object) => object.kind === "solution-template");
  assert.ok(template?.solution);
  assert.equal(template.solution.hints.length, 5);
  assert.deepEqual(template.solution.expected.answer, { value: "16", unit: "м/с" });
  assert.ok(template.solution.expected.solutionBlockIds.includes("momentum-projection"));
  assert.ok(document.objects.some((object) => object.kind === "frame"));
});
