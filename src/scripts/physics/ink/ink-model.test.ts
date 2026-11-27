import assert from "node:assert/strict";
import test from "node:test";
import {
  INK_LIMITS,
  inkBounds,
  normalizeInkColor,
  normalizeInkStrokes,
  strokeFromPoints,
  strokesTouchedByCircle,
  type InkStroke,
} from "./ink-model.ts";

const stroke = (id: string, points: Array<[number, number]>): InkStroke => ({ id, pts: points.flatMap(([x, y]) => [x, y, .5]) });

test("нормализация отбрасывает мусор, дубли идентификаторов и ограничивает размеры", () => {
  const strokes = normalizeInkStrokes([
    { id: "a", pts: [1.234, 2.345, 2, 3, 4, -1] },
    { id: "a", pts: [5, 6, .5] },
    { pts: "x" },
    null,
    { pts: [7, 8, .5] },
  ]);
  assert.equal(strokes.length, 2);
  assert.deepEqual(strokes[0].pts, [1.2, 2.3, 1, 3, 4, 0]);
  assert.equal(strokes[1].id, "stroke-5");
  const many = Array.from({ length: INK_LIMITS.strokes + 50 }, (_, index) => ({ id: `s${index}`, pts: [index, 0, .5] }));
  assert.equal(normalizeInkStrokes(many).length, INK_LIMITS.strokes);
  assert.deepEqual(normalizeInkStrokes("мусор"), []);
});

test("границы рукописи учитывают все штрихи", () => {
  assert.equal(inkBounds([]), null);
  assert.deepEqual(inkBounds([stroke("a", [[10, 20], [30, 5]]), stroke("b", [[-4, 40]])]), { left: -4, top: 5, right: 30, bottom: 40 });
});

test("ластик задевает штрих только рядом с линией", () => {
  const strokes = [stroke("a", [[0, 0], [100, 0]]), stroke("b", [[0, 50], [100, 50]]), stroke("dot", [[200, 200]])];
  assert.deepEqual(strokesTouchedByCircle(strokes, 50, 4, 6), ["a"]);
  assert.deepEqual(strokesTouchedByCircle(strokes, 50, 25, 6), []);
  assert.deepEqual(strokesTouchedByCircle(strokes, 202, 201, 6), ["dot"]);
});

test("точки живого пера прореживаются до лимита с сохранением конца", () => {
  const points = Array.from({ length: INK_LIMITS.pointsPerStroke * 2 + 10 }, (_, index) => ({ x: index, y: 0, p: .5 }));
  const result = strokeFromPoints("long", points);
  assert.ok(result.pts.length / 3 <= INK_LIMITS.pointsPerStroke + 1);
  assert.equal(result.pts[result.pts.length - 3], points.at(-1)!.x);
});

test("цвет штриха принимается только из палитры и сохраняется при нормализации", () => {
  assert.equal(normalizeInkColor("#FF401C"), "#ff401c");
  assert.equal(normalizeInkColor("red"), undefined);
  assert.equal(normalizeInkColor("#123456"), undefined);
  const [colored, plain] = normalizeInkStrokes([
    { id: "a", pts: [0, 0, .5], color: "#639BF2" },
    { id: "b", pts: [1, 1, .5], color: "javascript:1" },
  ]);
  assert.equal(colored.color, "#639bf2");
  assert.equal("color" in plain, false);
  assert.equal(strokeFromPoints("c", [{ x: 0, y: 0, p: .5 }], "#4cc38a").color, "#4cc38a");
});
