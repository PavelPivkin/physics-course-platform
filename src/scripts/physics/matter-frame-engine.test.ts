import assert from "node:assert/strict";
import test from "node:test";
import { MatterFrameEngine } from "./matter-frame-engine.ts";
import type { BoardObject } from "./model.ts";

test("создаёт нерастяжимую связь для нити между телами", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 250, w: 600, h: 500 };
  const objects: BoardObject[] = [
    frame,
    { id: "a", kind: "ball", color: "#fff", x: 220, y: 250, r: 20, mass: 1, parentId: frame.id },
    { id: "b", kind: "ball", color: "#fff", x: 380, y: 250, r: 20, mass: 1, parentId: frame.id },
    { id: "rope", kind: "rope", color: "#fff", x1: 220, y1: 250, x2: 380, y2: 250, restLength: 160, sourceId: "a", targetId: "b", parentId: frame.id },
  ];

  const engine = new MatterFrameEngine(frame, objects, false);

  assert.equal(engine.constraintCount, 1);
});

test("не создаёт физическую связь для незакреплённой линии", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 250, w: 600, h: 500 };
  const rope: BoardObject = { id: "rope", kind: "rope", color: "#fff", x1: 220, y1: 250, x2: 380, y2: 250, parentId: frame.id };

  const engine = new MatterFrameEngine(frame, [frame, rope], false);

  assert.equal(engine.constraintCount, 0);
});
