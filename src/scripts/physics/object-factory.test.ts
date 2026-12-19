import assert from "node:assert/strict";
import test from "node:test";
import { createDefaultFrame, createPlacementObject, isPlacementTool } from "./object-factory.ts";

test("распознаёт только инструменты размещения", () => {
  assert.equal(isPlacementTool("block"), true);
  assert.equal(isPlacementTool("surface"), true);
  assert.equal(isPlacementTool("axes"), true);
  assert.equal(isPlacementTool("solution-template"), true);
  assert.equal(isPlacementTool("vector"), false);
});

test("создаёт масштабируемые по ширине и высоте координатные оси", () => {
  assert.deepEqual(createPlacementObject("axes", { x: 30, y: 40 }, "workspace", "axes"), {
    id: "axes", kind: "axes", color: "#ffffff", x: 30, y: 40, parentId: "workspace", w: 220, h: 160,
  });
});

test("создаёт текст с рамкой, которую можно растянуть", () => {
  const text = createPlacementObject("text", { x: 12, y: 24 }, "frame", "label");
  assert.equal(text.kind, "text");
  assert.equal(text.parentId, "frame");
  assert.equal(text.w, 220);
  assert.equal(text.h, 56);
});

test("создаёт самостоятельный шаблон решения без физического фрейма", () => {
  const template = createPlacementObject("solution-template", { x: 300, y: 240 }, "ignored", "solution");
  assert.equal(template.kind, "solution-template");
  assert.equal(template.parentId, undefined);
  assert.equal(template.solution?.mode, "sandbox");
  assert.equal(template.w, 1080);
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
    x: 400, y: 300, w: 720, h: 460, gravityEnabled: false,
  });
});
