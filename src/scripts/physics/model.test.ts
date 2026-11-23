import assert from "node:assert/strict";
import test from "node:test";
import { forceRoleForLabel, PhysicsScene, type BoardObject } from "./model.ts";

test("определяет роль силы тяжести по подписи на границе ввода", () => {
  assert.equal(forceRoleForLabel("Fтяж"), "gravity");
  assert.equal(forceRoleForLabel("F"), "external");
});

function fixture(): BoardObject[] {
  return [
    { id: "frame", kind: "frame", color: "#639bf2", x: 100, y: 100, w: 400, h: 300 },
    { id: "body", kind: "block", color: "#639bf2", x: 80, y: 100, w: 80, h: 50, parentId: "frame" },
    { id: "force", kind: "vector", color: "#ff401c", x1: 80, y1: 100, x2: 80, y2: 160, parentId: "body" },
    { id: "spring", kind: "spring", color: "#ff401c", x1: 0, y1: 100, x2: 80, y2: 100, parentId: "frame", targetId: "body" },
  ];
}

test("перемещение фрейма переносит все дочерние объекты один раз", () => {
  const scene = new PhysicsScene(fixture());
  scene.translate(["frame"], 25, -10);

  assert.deepEqual({ x: scene.get("frame")?.x, y: scene.get("frame")?.y }, { x: 125, y: 90 });
  assert.deepEqual({ x: scene.get("body")?.x, y: scene.get("body")?.y }, { x: 105, y: 90 });
  assert.deepEqual({ x1: scene.get("force")?.x1, y1: scene.get("force")?.y1, x2: scene.get("force")?.x2, y2: scene.get("force")?.y2 }, { x1: 105, y1: 90, x2: 105, y2: 150 });
  assert.deepEqual({ x1: scene.get("spring")?.x1, y1: scene.get("spring")?.y1, x2: scene.get("spring")?.x2, y2: scene.get("spring")?.y2 }, { x1: 25, y1: 90, x2: 105, y2: 90 });
});

test("меняет цвет группы, сохраняя векторы и надписи белыми", () => {
  const scene = new PhysicsScene(fixture());

  scene.setColor(["body", "force", "spring"], "#ff401c");

  assert.equal(scene.get("body")?.color, "#ff401c");
  assert.equal(scene.get("spring")?.color, "#ff401c");
  assert.equal(scene.get("force")?.color, "#ffffff");
});

test("удаление тела удаляет приложенные силы и закреплённые пружины", () => {
  const scene = new PhysicsScene(fixture());
  scene.remove(new Set(["body"]));
  assert.deepEqual(scene.objects.map((object) => object.id), ["frame"]);
});

test("валидация удаляет силы без физического тела", () => {
  const objects = fixture().filter((object) => object.id !== "body");
  const scene = new PhysicsScene(objects);
  scene.validateForces();
  assert.equal(scene.get("force"), undefined);
});

test("перемещает поверхности, нити и схематические объекты", () => {
  const objects: BoardObject[] = [
    { id: "surface", kind: "surface", color: "#fff", x: 40, y: 50, w: 200 },
    { id: "rope", kind: "rope", color: "#fff", x1: 10, y1: 20, x2: 30, y2: 40 },
    { id: "atom", kind: "atom", color: "#fff", x: 70, y: 80 },
  ];
  const scene = new PhysicsScene(objects);

  scene.translate(["surface", "rope", "atom"], 15, -5);

  assert.deepEqual({ x: scene.get("surface")?.x, y: scene.get("surface")?.y }, { x: 55, y: 45 });
  assert.deepEqual({ x1: scene.get("rope")?.x1, y1: scene.get("rope")?.y1, x2: scene.get("rope")?.x2, y2: scene.get("rope")?.y2 }, { x1: 25, y1: 15, x2: 45, y2: 35 });
  assert.deepEqual({ x: scene.get("atom")?.x, y: scene.get("atom")?.y }, { x: 85, y: 75 });
});

test("перемещение тела переносит закреплённый конец нити", () => {
  const objects: BoardObject[] = [
    { id: "frame", kind: "frame", color: "#fff", x: 200, y: 200 },
    { id: "body", kind: "ball", color: "#fff", x: 100, y: 100, r: 20, parentId: "frame" },
    { id: "rope", kind: "rope", color: "#fff", x1: 100, y1: 100, x2: 200, y2: 100, sourceId: "body", parentId: "frame" },
  ];
  const scene = new PhysicsScene(objects);

  scene.translate(["body"], 20, 30);

  assert.deepEqual({ x1: scene.get("rope")?.x1, y1: scene.get("rope")?.y1, x2: scene.get("rope")?.x2, y2: scene.get("rope")?.y2 }, { x1: 120, y1: 130, x2: 200, y2: 100 });
});

test("удаление тела удаляет связанную с ним нить", () => {
  const objects: BoardObject[] = [
    { id: "frame", kind: "frame", color: "#fff", x: 200, y: 200 },
    { id: "body", kind: "ball", color: "#fff", x: 100, y: 100, r: 20, parentId: "frame" },
    { id: "rope", kind: "rope", color: "#fff", x1: 100, y1: 100, x2: 200, y2: 100, sourceId: "body", parentId: "frame" },
  ];
  const scene = new PhysicsScene(objects);

  scene.remove(new Set(["body"]));

  assert.equal(scene.get("rope"), undefined);
});

test("удаление блока снимает с нити маршрут, но сохраняет её", () => {
  const objects: BoardObject[] = [
    { id: "frame", kind: "frame", color: "#fff", x: 200, y: 200 },
    { id: "pulley", kind: "pulley", color: "#fff", x: 200, y: 100, r: 40, parentId: "frame" },
    { id: "rope", kind: "rope", color: "#fff", x1: 100, y1: 200, x2: 300, y2: 200, pulleyId: "pulley", parentId: "frame" },
  ];
  const scene = new PhysicsScene(objects);

  scene.remove(new Set(["pulley"]));

  assert.equal(scene.get("pulley"), undefined);
  assert.equal(scene.get("rope")?.pulleyId, undefined);
});
