import assert from "node:assert/strict";
import test from "node:test";
import { blockAnchorPoint, forceLabelPoint, nearestBlockAnchor } from "./diagram-geometry.ts";
import type { BoardObject } from "./model.ts";

const block: BoardObject = { id: "body", kind: "block", color: "#fff", x: 100, y: 100, w: 120, h: 80 };

test("выбирает середину стороны или угол для крепления пружины", () => {
  assert.equal(nearestBlockAnchor(block, { x: 165, y: 102 }), "right");
  assert.equal(nearestBlockAnchor(block, { x: 158, y: 62 }), "top-right");
  assert.deepEqual(blockAnchorPoint(block, "right"), { x: 160, y: 100 });
  assert.deepEqual(blockAnchorPoint(block, "top-left"), { x: 40, y: 60 });
});

test("сохраняет крепление на краю повёрнутого блока", () => {
  const rotated = { ...block, angle: 90 };
  const point = blockAnchorPoint(rotated, "right");
  assert.ok(Math.abs(point.x - 100) < 1e-9);
  assert.ok(Math.abs(point.y - 160) < 1e-9);
});

test("размещает подпись вертикальной силы слева, а горизонтальной — сверху", () => {
  const down = forceLabelPoint({ x: 100, y: 100 }, { x: 100, y: 200 });
  const right = forceLabelPoint({ x: 100, y: 100 }, { x: 200, y: 100 });
  assert.ok(down.x < 100);
  assert.ok(right.y < 100);
});
