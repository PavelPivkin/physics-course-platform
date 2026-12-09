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
