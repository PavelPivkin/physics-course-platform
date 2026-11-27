import assert from "node:assert/strict";
import test from "node:test";
import {
  chaikin,
  DEFAULT_INK_SMOOTHING,
  finalizeStroke,
  normalizeInkSmoothing,
  simplifyPath,
  smoothStrokePoints,
  smoothingProfile,
  StrokeStabilizer,
  thinPoints,
  type InkPoint,
} from "./smoothing.ts";

// Детерминированный «дрожащий» штрих: прямая линия плюс шум.
function noisyLine(count = 120): InkPoint[] {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - .5; };
  return Array.from({ length: count }, (_, index) => ({ x: index * 3, y: 100 + random() * 6, p: .5, t: index * 8 }));
}

// Среднеквадратичное отклонение от истинной прямой y = 100.
const deviation = (points: Array<{ x: number; y: number }>) =>
  Math.sqrt(points.reduce((sum, point) => sum + (point.y - 100) ** 2, 0) / points.length);

test("уровень сглаживания ограничен диапазоном 0-5 и округляется", () => {
  assert.equal(normalizeInkSmoothing(-3), 0);
  assert.equal(normalizeInkSmoothing(2.6), 3);
  assert.equal(normalizeInkSmoothing(99), 5);
  assert.equal(normalizeInkSmoothing("x"), DEFAULT_INK_SMOOTHING);
});

test("уровень 0 не меняет точки штриха", () => {
  const points = noisyLine(30);
  const stabilizer = new StrokeStabilizer(0, 1);
  const filtered = points.map((point) => stabilizer.push(point));
  filtered.forEach((point, index) => {
    assert.ok(Math.abs(point.x - points[index].x) < 1e-9);
    assert.ok(Math.abs(point.y - points[index].y) < 1e-9);
  });
  assert.equal(finalizeStroke(points, 0, 1).length, points.length >= 3 ? thinPoints(points, .6).length : points.length);
});

test("с ростом уровня живой штрих становится заметно глаже", () => {
  // Берём длинный штрих и отбрасываем начало: фильтр стартует с реальной точки касания.
  const points = noisyLine(500);
  const values = [0, 1, 2, 3, 4, 5].map((level) => {
    const stabilizer = new StrokeStabilizer(level, 1);
    return deviation(points.map((point) => stabilizer.push(point)).slice(250));
  });
  for (let level = 1; level < values.length; level++) {
    assert.ok(values[level] <= values[level - 1] + 1e-9, `уровень ${level}: ${values[level]} <= ${values[level - 1]}`);
  }
  assert.ok(values[1] < values[0], "уровень 1 уже сглаживает");
  assert.ok(values[5] < values[0] / 3);
});

test("финальная обработка уменьшает число точек с ростом уровня", () => {
  const points = noisyLine();
  const counts = [0, 1, 2, 3, 4, 5].map((level) => smoothStrokePoints(points, level, 1).length);
  assert.ok(counts[4] < counts[0]);
  assert.ok(counts[2] <= counts[0]);
});

test("сглаживание сохраняет начало и конец штриха", () => {
  const points = noisyLine(80);
  for (const level of [1, 3, 5]) {
    const result = smoothStrokePoints(points, level, 1);
    assert.ok(Math.hypot(result[0].x - points[0].x, result[0].y - points[0].y) < 8, `начало, уровень ${level}`);
    const last = result[result.length - 1], expected = points[points.length - 1];
    assert.ok(Math.hypot(last.x - expected.x, last.y - expected.y) < 8, `конец, уровень ${level}`);
  }
});

test("поводок отстаёт от пера, но финальная цель совпадает с концом линии", () => {
  const stabilizer = new StrokeStabilizer(5, 1);
  const points = Array.from({ length: 40 }, (_, index) => ({ x: index * 5, y: 0, p: .5, t: index * 8 }));
  const live = points.map((point) => stabilizer.push(point));
  assert.ok(live[live.length - 1].x < points[points.length - 1].x);
  assert.ok(Math.abs(stabilizer.finalTarget()!.x - 195) < 40);
});

test("допуски зависят от масштаба камеры", () => {
  const stabilizer = new StrokeStabilizer(5, 4);
  const radiusWorld = smoothingProfile(5).leash / 4;
  stabilizer.push({ x: 0, y: 0, p: .5, t: 0 });
  const moved = stabilizer.push({ x: radiusWorld * .5, y: 0, p: .5, t: 8 });
  assert.ok(Math.abs(moved.x) < 1e-6, "внутри радиуса поводка кисть не двигается");
});

test("упрощение удаляет лишние точки прямой линии и сохраняет изломы", () => {
  const line = Array.from({ length: 20 }, (_, index) => ({ x: index, y: 0 }));
  assert.equal(simplifyPath(line, .1).length, 2);
  const corner = [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 10, y: 10 }];
  assert.deepEqual(simplifyPath(corner, .1), [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
  assert.equal(simplifyPath(corner, 0), corner);
});

test("срезание углов Чайкина сохраняет концы и добавляет точки", () => {
  const points = [{ x: 0, y: 0, p: .5, t: 0 }, { x: 10, y: 10, p: .5, t: 1 }, { x: 20, y: 0, p: .5, t: 2 }];
  const result = chaikin(points, 1);
  assert.deepEqual([result[0].x, result[0].y], [0, 0]);
  assert.deepEqual([result.at(-1)!.x, result.at(-1)!.y], [20, 0]);
  assert.equal(result.length, 6);
});

test("финальная обработка сильнее упрощает на малом масштабе камеры", () => {
  const points = noisyLine(200);
  const zoomedIn = finalizeStroke(points, 4, 4).length;
  const zoomedOut = finalizeStroke(points, 4, .25).length;
  assert.ok(zoomedOut <= zoomedIn);
});
