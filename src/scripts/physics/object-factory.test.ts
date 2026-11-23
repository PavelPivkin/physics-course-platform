import assert from "node:assert/strict";
import test from "node:test";
import { createDefaultFrame, createPlacementObject, isPlacementTool } from "./object-factory.ts";

test("распознаёт только инструменты размещения", () => {
  assert.equal(isPlacementTool("block"), true);
  assert.equal(isPlacementTool("surface"), true);
  assert.equal(isPlacementTool("vector"), false);
});

test("создаёт тело с физическими значениями по умолчанию", () => {
  const block = createPlacementObject("block", { x: 10, y: 20 }, "frame", "block");

  assert.deepEqual(block, {
    id: "block", kind: "block", color: "#639bf2", label: "m", x: 10, y: 20,
    parentId: "frame", w: 170, h: 105, mass: 1, restitution: .15,
    airResistance: .01, velocity: { x: 0, y: 0 },
  });
});

test("создаёт физический фрейм независимо от DOM", () => {
  assert.deepEqual(createDefaultFrame({ x: 400, y: 300 }, "frame"), {
    id: "frame", kind: "frame", color: "#639bf2", label: "Физическая модель",
    x: 400, y: 300, w: 720, h: 460,
  });
});
