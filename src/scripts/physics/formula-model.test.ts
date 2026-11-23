import assert from "node:assert/strict";
import test from "node:test";
import { estimateFormulaSize, MAX_FORMULA_SOURCE_LENGTH, normalizeFormulaSource } from "./formula-model.ts";

test("нормализует и ограничивает исходник формулы", () => {
  assert.equal(normalizeFormulaSource("  \\frac{mv^2}{2}  "), "\\frac{mv^2}{2}");
  assert.equal(normalizeFormulaSource("   "), "\\square");
  assert.equal(normalizeFormulaSource("x".repeat(800)).length, MAX_FORMULA_SOURCE_LENGTH);
});

test("оценивает границы сложной формулы для hit testing", () => {
  const simple = estimateFormulaSize("F = ma");
  const fraction = estimateFormulaSize("E_k = \\frac{mv^2}{2}");
  assert.ok(simple.width >= 96);
  assert.ok(fraction.width > simple.width);
  assert.ok(fraction.height > simple.height);
});

test("FormulaEntity использует измеренный DOM-размер вместо приблизительного", async () => {
  const { createPhysicsEntity } = await import("./model.ts");
  const entity = createPhysicsEntity({ id: "formula", kind: "formula", color: "#fff", text: "x", x: 100, y: 80, w: 74, h: 46 });
  assert.deepEqual(entity.bounds(), { left: 100, top: 34, right: 174, bottom: 80 });
});
