import assert from "node:assert/strict";
import test from "node:test";
import { PhysicsScene, type BoardObject } from "./model.ts";
import { SelectionController } from "./selection-controller.ts";

const objects = (): BoardObject[] => [
  { id: "frame", kind: "frame", color: "#fff" },
  { id: "body", kind: "block", color: "#fff", parentId: "frame" },
  { id: "force", kind: "vector", color: "#fff", parentId: "body" },
  { id: "spring", kind: "spring", color: "#fff", parentId: "frame", targetId: "body" },
];

test("управляет одиночным и добавочным выделением", () => {
  const selection = new SelectionController();

  selection.selectHit("body", false);
  selection.selectHit("spring", true);
  assert.deepEqual([...selection.ids], ["body", "spring"]);
  assert.equal(selection.primaryId, "spring");

  selection.selectHit("spring", true);
  assert.deepEqual([...selection.ids], ["body"]);
  assert.equal(selection.primaryId, "body");
});

test("хранит неизменяемый снимок drag-сессии и очищает его", () => {
  const selection = new SelectionController();
  const source = objects();
  selection.replace(["body"]);
  selection.beginDrag("body", "resize-se", source, false);
  source[1].x = 500;

  const restored = selection.restoreDragScene();
  assert.equal(restored?.[1].x, undefined);
  assert.equal(selection.dragOriginal?.x, undefined);
  assert.equal(selection.handle, "resize-se");
  assert.equal(selection.markMoved(3), true);

  selection.endDrag();
  assert.equal(selection.dragSceneOriginal, null);
  assert.equal(selection.moved, false);
});

test("оставляет в групповом перемещении только верхнеуровневые сущности", () => {
  const selection = new SelectionController();
  const scene = new PhysicsScene(objects());

  selection.replace(["frame", "body", "force", "spring"]);

  assert.deepEqual(selection.topLevel(scene), ["frame"]);
});

test("брусок на плоскости не перемещается отдельно, если выделена плоскость", () => {
  const selection = new SelectionController();
  const scene = new PhysicsScene([
    { id: "frame", kind: "frame", color: "#fff" },
    { id: "surface", kind: "surface", color: "#fff", parentId: "frame" },
    { id: "body", kind: "block", color: "#fff", parentId: "surface" },
    { id: "force", kind: "vector", color: "#fff", parentId: "body" },
  ]);

  selection.replace(["surface", "body", "force"]);

  assert.deepEqual(selection.topLevel(scene), ["surface"]);
});
