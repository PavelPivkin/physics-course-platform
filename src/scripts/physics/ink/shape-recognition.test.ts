import assert from "node:assert/strict";
import test from "node:test";
import { HoldDetector, type HoldTimers } from "./hold-detector.ts";
import { lineLikeShape, recognizeShape, shapeToStrokePoints, snapLineEnd, type ShapePoint } from "./shape-recognition.ts";

// Детерминированный «дрожащий» шум, чтобы тесты не были случайными.
function noise(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296 - .5;
  };
}

function walk(vertices: ShapePoint[], step: number, jitter: number, seed = 7): ShapePoint[] {
  const random = noise(seed);
  const points: ShapePoint[] = [];
  for (let index = 1; index < vertices.length; index++) {
    const a = vertices[index - 1], b = vertices[index];
    const count = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let i = index === 1 ? 0 : 1; i <= count; i++) {
      points.push({ x: a.x + (b.x - a.x) * i / count + random() * jitter, y: a.y + (b.y - a.y) * i / count + random() * jitter });
    }
  }
  return points;
}

const ellipse = (cx: number, cy: number, rx: number, ry: number, turns = 1.03, jitter = 3) => {
  const random = noise(11);
  return Array.from({ length: 80 }, (_, index) => {
    const angle = index / 79 * Math.PI * 2 * turns - Math.PI / 2;
    return { x: cx + Math.cos(angle) * rx + random() * jitter, y: cy + Math.sin(angle) * ry + random() * jitter };
  });
};

test("слегка кривая линия выпрямляется", () => {
  const points = walk([{ x: 0, y: 0 }, { x: 200, y: 30 }], 6, 3);
  const shape = recognizeShape(points);
  assert.equal(shape?.kind, "line");
  assert.equal(shape?.vertices.length, 2);
  assert.deepEqual(shape?.vertices[0], points[0]);
});

test("почти горизонтальная и почти вертикальная линии прижимаются к осям", () => {
  const horizontal = recognizeShape(walk([{ x: 0, y: 0 }, { x: 240, y: 6 }], 6, 2));
  assert.equal(horizontal?.vertices[1].y, horizontal?.vertices[0].y);
  const vertical = recognizeShape(walk([{ x: 50, y: 0 }, { x: 46, y: 200 }], 6, 1));
  assert.ok(Math.abs((vertical?.vertices[1].x ?? 0) - (vertical?.vertices[0].x ?? 1)) < 1e-9);
});

test("наклонная линия сохраняет свой угол, если он далёк от кратного 45°", () => {
  const end = snapLineEnd({ x: 0, y: 0 }, { x: 200, y: 70 });
  assert.deepEqual(end, { x: 200, y: 70 });
});

test("круг, эллипс и их размеры распознаются", () => {
  const circle = recognizeShape(ellipse(100, 100, 60, 58));
  assert.equal(circle?.kind, "circle");
  assert.equal(circle?.sharp, false);
  const xs = circle!.vertices.map((point) => point.x);
  assert.ok(Math.abs((Math.max(...xs) - Math.min(...xs)) / 2 - 59) < 4);
  assert.equal(recognizeShape(ellipse(100, 100, 120, 50))?.kind, "ellipse");
});

test("прямоугольник со стартом посреди стороны становится ровным прямоугольником", () => {
  const points = walk([
    { x: 100, y: 0 }, { x: 200, y: 4 }, { x: 203, y: 120 }, { x: 0, y: 118 }, { x: -2, y: 2 }, { x: 100, y: 0 },
  ], 6, 3);
  const shape = recognizeShape(points);
  assert.equal(shape?.kind, "rectangle");
  const [a, b, c, d, e] = shape!.vertices;
  assert.equal(a.y, b.y);
  assert.equal(b.x, c.x);
  assert.equal(c.y, d.y);
  assert.equal(d.x, a.x);
  assert.deepEqual(e, a);
});

test("треугольник распознаётся по трём вершинам", () => {
  const shape = recognizeShape(walk([{ x: 0, y: 150 }, { x: 160, y: 150 }, { x: 80, y: 10 }, { x: 0, y: 150 }], 6, 3));
  assert.equal(shape?.kind, "triangle");
  assert.equal(shape?.vertices.length, 4);
});

test("стрелка одним штрихом: древко и две лапки", () => {
  const tip = { x: 240, y: 100 };
  const points = walk([{ x: 0, y: 100 }, tip, { x: 215, y: 80 }, tip, { x: 215, y: 120 }], 6, 2);
  const shape = recognizeShape(points);
  assert.equal(shape?.kind, "arrow");
  assert.equal(shape?.vertices.length, 5);
  assert.deepEqual(shape?.vertices[0], points[0]);
  assert.ok(Math.abs(shape!.vertices[1].y - shape!.vertices[0].y) < 1e-6);
});

test("точки, короткие штрихи и буквы не превращаются в фигуры", () => {
  assert.equal(recognizeShape([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }]), null);
  assert.equal(recognizeShape(walk([{ x: 0, y: 0 }, { x: 10, y: 5 }], 2, 0)), null);
  // «L» и «S» — не фигуры
  assert.equal(recognizeShape(walk([{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 60, y: 100 }], 5, 1)), null);
  const s = Array.from({ length: 60 }, (_, index) => {
    const t = index / 59;
    return { x: 40 + Math.sin(t * Math.PI * 2) * 30, y: t * 120 };
  });
  assert.equal(recognizeShape(s), null);
});

test("прямая и стрелка строятся из начала и конца, конец можно тянуть", () => {
  const arrow = lineLikeShape({ x: 0, y: 0 }, { x: 100, y: 0 }, true);
  assert.equal(arrow.kind, "arrow");
  assert.equal(arrow.vertices[1].x, 100);
  assert.ok(arrow.vertices[2].x < 100 && arrow.vertices[4].x < 100);
  assert.ok(arrow.vertices[2].y * arrow.vertices[4].y < 0);
});

test("острые ломаные хранятся с удвоенными внутренними вершинами, кривые — как есть", () => {
  const rectangle = recognizeShape(walk([{ x: 0, y: 0 }, { x: 150, y: 0 }, { x: 150, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }], 6, 0))!;
  assert.equal(shapeToStrokePoints(rectangle).length, rectangle.vertices.length + (rectangle.vertices.length - 2));
  const circle = recognizeShape(ellipse(0, 0, 60, 60, 1.03, 0))!;
  assert.equal(shapeToStrokePoints(circle).length, circle.vertices.length);
});

test("удержание срабатывает после паузы, дрожание не сбрасывает, заметное движение сбрасывает", () => {
  const scheduled: Array<{ id: number; callback: () => void; cancelled: boolean }> = [];
  const timers: HoldTimers = {
    set: (callback) => { const item = { id: scheduled.length, callback, cancelled: false }; scheduled.push(item); return item; },
    clear: (handle) => { (handle as { cancelled: boolean }).cancelled = true; },
  };
  let holds = 0;
  const detector = new HoldDetector(650, 3, () => { holds++; }, timers);
  detector.start(10, 10);
  detector.move(11, 11);
  assert.equal(scheduled.length, 1);
  detector.move(30, 30);
  assert.equal(scheduled.length, 2);
  assert.equal(scheduled[0].cancelled, true);
  scheduled[1].callback();
  assert.equal(holds, 1);
  detector.start(0, 0);
  detector.stop();
  assert.equal(scheduled[2].cancelled, true);
});
