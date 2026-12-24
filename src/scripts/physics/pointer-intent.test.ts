import assert from "node:assert/strict";
import test from "node:test";
import { pointerDownIntent, type PointerDownInput } from "./pointer-intent.ts";

const ALL = new Set(["panZoom", "select", "edit", "draw", "objects", "forces", "simulate", "formulas"]);

function input(overrides: Partial<PointerDownInput> = {}): PointerDownInput {
  return {
    tool: "select",
    button: 0,
    pointerType: "mouse",
    touchCount: 0,
    spacePressed: false,
    capabilities: ALL,
    hit: {},
    objectKind: null,
    detail: 1,
    editable: true,
    shiftKey: false,
    ...overrides,
  };
}

test("мышь select по телу и по пустому месту", () => {
  assert.deepEqual(pointerDownIntent(input({ hit: { objectId: "body" }, objectKind: "block" })), {
    type: "select", objectId: "body", handle: undefined, shift: false,
  });
  assert.deepEqual(pointerDownIntent(input()), { type: "select", objectId: null, handle: undefined, shift: false });
});

test("Space и средняя кнопка включают pan", () => {
  assert.equal(pointerDownIntent(input({ spacePressed: true })).type, "pan");
  assert.equal(pointerDownIntent(input({ button: 1 })).type, "pan");
  assert.equal(pointerDownIntent(input({ tool: "pan" })).type, "pan");
});

test("два касания — pinch-start, даже если активны чернила", () => {
  assert.equal(pointerDownIntent(input({ pointerType: "touch", touchCount: 2, tool: "pen" })).type, "pinch-start");
  assert.equal(pointerDownIntent(input({ pointerType: "touch", touchCount: 2, tool: "select" })).type, "pinch-start");
});

test("перо, ластик и лассо дают ink", () => {
  assert.equal(pointerDownIntent(input({ tool: "pen" })).type, "ink");
  assert.equal(pointerDownIntent(input({ tool: "eraser" })).type, "ink");
  assert.equal(pointerDownIntent(input({ tool: "lasso" })).type, "ink");
});

test("кнопка симуляции фрейма без capability simulate игнорируется", () => {
  const capabilities = new Set(["panZoom", "select", "edit"]);
  assert.equal(pointerDownIntent(input({ capabilities, hit: { frameSimulate: "frame-1" } })).type, "ignore");
  assert.deepEqual(pointerDownIntent(input({ hit: { frameSimulate: "frame-1" } })), { type: "simulate-frame", frameId: "frame-1" });
});

test("двойной щелчок открывает формулу или шаблон решения", () => {
  assert.deepEqual(
    pointerDownIntent(input({ hit: { objectId: "f1" }, objectKind: "formula", detail: 2 })),
    { type: "open-formula", objectId: "f1" },
  );
  assert.deepEqual(
    pointerDownIntent(input({ hit: { objectId: "s1" }, objectKind: "solution-template", detail: 2 })),
    { type: "open-solution", objectId: "s1" },
  );
});

test("один палец с инструментом pan двигает доску, даже если под пальцем объект", () => {
  assert.equal(pointerDownIntent(input({ tool: "pan", pointerType: "touch", touchCount: 1, hit: { objectId: "body" }, objectKind: "block" })).type, "pan");
});

test("на locked-доске нельзя ставить объекты", () => {
  assert.equal(pointerDownIntent(input({ tool: "block", editable: false })).type, "ignore");
  assert.equal(pointerDownIntent(input({ tool: "frame", editable: false })).type, "ignore");
  assert.equal(pointerDownIntent(input({ tool: "vector", editable: false })).type, "ignore");
  assert.equal(pointerDownIntent(input({ tool: "select", editable: false, hit: { objectId: "body" }, objectKind: "block" })).type, "select");
});
