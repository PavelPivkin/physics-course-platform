import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_BOARD_SETTINGS, normalizeBoardSettings, physicsEpsilonForLevel, physicsEpsilonLevel, snapVectorEnd } from "./board-settings.ts";

test("ограничивает шаг поворота вектора диапазоном 1–90 градусов", () => {
  assert.equal(normalizeBoardSettings({ vectorAngleStep: 0 }).vectorAngleStep, 1);
  assert.equal(normalizeBoardSettings({ vectorAngleStep: 5.4 }).vectorAngleStep, 5);
  assert.equal(normalizeBoardSettings({ vectorAngleStep: 120 }).vectorAngleStep, 90);
});

test("по умолчанию использует малую физическую погрешность", () => {
  assert.equal(normalizeBoardSettings({}).physicsEpsilon, 1e-6);
  assert.equal(DEFAULT_BOARD_SETTINGS.physicsEpsilon, 1e-6);
});

test("привязывает физическую погрешность к трём уровням", () => {
  assert.equal(physicsEpsilonForLevel(0), 1e-6);
  assert.equal(physicsEpsilonForLevel(1), 1e-3);
  assert.equal(physicsEpsilonForLevel(2), 1);
  assert.equal(physicsEpsilonLevel(0.0008), 1);
  assert.equal(normalizeBoardSettings({ physicsEpsilon: 0.8 }).physicsEpsilon, 1);
});

test("привязывает скорость симуляции к поддерживаемым значениям", () => {
  assert.equal(DEFAULT_BOARD_SETTINGS.simulationSpeed, 1);
  assert.equal(normalizeBoardSettings({ simulationSpeed: 0.4 }).simulationSpeed, 0.5);
  assert.equal(normalizeBoardSettings({ simulationSpeed: 1.8 }).simulationSpeed, 2);
  assert.equal(normalizeBoardSettings({ simulationSpeed: 100 }).simulationSpeed, 2);
});

test("импорт и экспорт JSON по умолчанию выключены", () => {
  assert.equal(DEFAULT_BOARD_SETTINGS.allowJsonImport, false);
  assert.equal(DEFAULT_BOARD_SETTINGS.allowJsonExport, false);
  assert.deepEqual(
    normalizeBoardSettings({ allowJsonImport: true, allowJsonExport: true }),
    { ...DEFAULT_BOARD_SETTINGS, allowJsonImport: true, allowJsonExport: true },
  );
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

test("сглаживание рукописи ограничено уровнями 0–5", () => {
  assert.equal(DEFAULT_BOARD_SETTINGS.inkSmoothing, 3);
  assert.equal(normalizeBoardSettings({ inkSmoothing: 9 }).inkSmoothing, 5);
  assert.equal(normalizeBoardSettings({ inkSmoothing: -1 }).inkSmoothing, 0);
  assert.equal(normalizeBoardSettings({ inkSmoothing: 2.4 }).inkSmoothing, 2);
  assert.equal(DEFAULT_BOARD_SETTINGS.inkColor, "");
  assert.equal(normalizeBoardSettings({ inkColor: "#639BF2" }).inkColor, "#639bf2");
  assert.equal(normalizeBoardSettings({ inkColor: "red" }).inkColor, "");
  assert.equal(DEFAULT_BOARD_SETTINGS.inkShapeSnap, true);
  assert.equal(normalizeBoardSettings({ inkShapeSnap: false }).inkShapeSnap, false);
  assert.equal(normalizeBoardSettings({ inkShapeSnap: "no" }).inkShapeSnap, true);
});
