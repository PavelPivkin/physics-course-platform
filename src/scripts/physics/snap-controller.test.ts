import assert from "node:assert/strict";
import test from "node:test";
import { PhysicsScene, type BoardObject } from "./model.ts";
import { SnapController } from "./snap-controller.ts";

test("привязывает центр перемещаемого объекта к сетке", () => {
  const objects: BoardObject[] = [{ id: "body", kind: "block", color: "#fff", x: 10, y: 10, w: 20, h: 20 }];
  const result = new SnapController(12).snapTranslation(new PhysicsScene(objects), ["body"], 3, 3, 8);

  assert.deepEqual({ dx: result.dx, dy: result.dy }, { dx: 2, dy: 2 });
  assert.deepEqual(result.guides.map((guide) => [guide.axis, guide.position, guide.source]), [["x", 12, "grid"], ["y", 12, "grid"]]);
});

test("привязывает край к краю соседнего объекта", () => {
  const objects: BoardObject[] = [
    { id: "moving", kind: "block", color: "#fff", x: 0, y: 0, w: 20, h: 20 },
    { id: "target", kind: "block", color: "#fff", x: 50, y: 0, w: 20, h: 20 },
  ];
  const result = new SnapController(12).snapTranslation(new PhysicsScene(objects), ["moving"], 29, 0, 8);

  assert.equal(result.dx, 30);
  assert.ok(result.guides.some((guide) => guide.axis === "x" && guide.position === 40 && guide.source === "object"));
});

test("привязывает группу как единый bounding box", () => {
  const objects: BoardObject[] = [
    { id: "a", kind: "block", color: "#fff", x: 0, y: 0, w: 20, h: 20 },
    { id: "b", kind: "block", color: "#fff", x: 30, y: 0, w: 20, h: 20 },
  ];
  const result = new SnapController(10).snapTranslation(new PhysicsScene(objects), ["a", "b"], 3, 0, 8);

  assert.equal(result.dx, 5);
  assert.equal(result.guides.find((guide) => guide.axis === "x")?.position, 20);
});

test("не использует далёкий объект как направляющую", () => {
  const objects: BoardObject[] = [
    { id: "moving", kind: "block", color: "#fff", x: 0, y: 0, w: 20, h: 20 },
    { id: "far", kind: "block", color: "#fff", x: 0, y: 1000, w: 20, h: 20 },
  ];
  const result = new SnapController(12, 100).snapTranslation(new PhysicsScene(objects), ["moving"], 1, 0, 8);

  assert.equal(result.guides.find((guide) => guide.axis === "x")?.source, "grid");
});

test("плоскость не привязывается направляющими к сидящему на ней бруску", () => {
  const objects: BoardObject[] = [
    { id: "frame", kind: "frame", color: "#fff", x: 1000, y: 1000, w: 200, h: 200 },
    { id: "surface", kind: "surface", color: "#fff", x: 300, y: 250, w: 300, parentId: "frame" },
    { id: "body", kind: "block", color: "#fff", x: 308, y: 222, w: 80, h: 50, parentId: "surface" },
  ];
  const result = new SnapController(12).snapTranslation(new PhysicsScene(objects), ["surface"], 7, 0, 8);

  assert.equal(result.guides.find((guide) => guide.axis === "x")?.source, "grid");
  assert.equal(result.dx, 12);
});
