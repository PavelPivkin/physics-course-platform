import assert from "node:assert/strict";
import test from "node:test";
import { PhysicsScene, type BoardObject } from "./model.ts";
import { attachTaskCardNear, detachSolutionFromTask } from "./task-card-layout.ts";

const fixture = (): BoardObject[] => [
  { id: "task", kind: "task-card", color: "#fff", x: 500, y: 110, w: 700, h: 180, label: "Задача", text: "Условие" },
  { id: "solution", kind: "solution-template", color: "#fff", x: 520, y: 540, w: 1080, h: 680 },
  { id: "child", kind: "text", color: "#fff", x: 300, y: 300, parentId: "solution" },
];

test("скрепляет карточку с верхней границей шаблона", () => {
  const objects = fixture();
  assert.equal(attachTaskCardNear(objects, "task"), true);
  assert.equal(objects[1].parentId, "task");
  assert.equal(objects[0].x, objects[1].x);
  assert.equal(objects[0].w, objects[1].w);
  assert.equal((objects[0].y || 0) + (objects[0].h || 0) / 2, (objects[1].y || 0) - (objects[1].h || 0) / 2);
});

test("использует увеличенную область прилипания в обе стороны", () => {
  const byCard = fixture();
  byCard[0].y = 0;
  assert.equal(attachTaskCardNear(byCard, "task"), true);

  const bySolution = fixture();
  bySolution[0].y = 0;
  assert.equal(attachTaskCardNear(bySolution, "solution"), true);
});

test("перемещение карточки переносит шаблон и его содержимое", () => {
  const objects = fixture();
  attachTaskCardNear(objects, "task");
  new PhysicsScene(objects).translate(["task"], 40, 25);
  assert.deepEqual({ x: objects[1].x, y: objects[1].y }, { x: 560, y: 565 });
  assert.deepEqual({ x: objects[2].x, y: objects[2].y }, { x: 340, y: 325 });
});

test("шаблон можно открепить от карточки", () => {
  const objects = fixture();
  attachTaskCardNear(objects, "task");
  assert.equal(detachSolutionFromTask(objects, "solution"), true);
  assert.equal(objects[1].parentId, undefined);
});
