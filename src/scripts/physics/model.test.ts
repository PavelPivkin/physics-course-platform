import assert from "node:assert/strict";
import test from "node:test";
import { PhysicsScene, type BoardObject } from "./model.ts";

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
