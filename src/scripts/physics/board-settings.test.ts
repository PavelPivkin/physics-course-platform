import assert from "node:assert/strict";
import test from "node:test";
import { normalizeBoardSettings, snapVectorEnd } from "./board-settings.ts";

test("ограничивает шаг поворота вектора диапазоном 1–90 градусов", () => {
  assert.equal(normalizeBoardSettings({ vectorAngleStep: 0 }).vectorAngleStep, 1);
  assert.equal(normalizeBoardSettings({ vectorAngleStep: 5.4 }).vectorAngleStep, 5);
  assert.equal(normalizeBoardSettings({ vectorAngleStep: 120 }).vectorAngleStep, 90);
});

test("привязывает направление вектора к заданному угловому шагу", () => {
  const end = snapVectorEnd({ x: 0, y: 0 }, { x: 100, y: 17.6 }, 5, 0);
  const angle = Math.atan2(end.y, end.x) * 180 / Math.PI;
  assert.ok(Math.abs(angle - 10) < 1e-9);
});

test("сохраняет дискретный шаг длины при угловой привязке", () => {
  const end = snapVectorEnd({ x: 10, y: 20 }, { x: 71, y: 20 }, 5, 12);
  assert.ok(Math.abs(end.x - 70) < 1e-9);
  assert.ok(Math.abs(end.y - 20) < 1e-9);
});
