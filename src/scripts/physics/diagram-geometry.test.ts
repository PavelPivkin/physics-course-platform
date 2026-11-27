import assert from "node:assert/strict";
import test from "node:test";
import { attachmentPoints, blockAnchorPoint, bodyAnchorPoint, forceLabelPoint, frameAnchorPoint, nearestAttachmentPoint, nearestBlockAnchor } from "./diagram-geometry.ts";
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

test("строит точки крепления на шаре и границах фрейма", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 250, w: 400, h: 300 };
  const ball: BoardObject = { id: "ball", kind: "ball", color: "#fff", x: 200, y: 200, r: 40 };
  assert.deepEqual(bodyAnchorPoint(ball, "right"), { x: 240, y: 200 });
  const points = attachmentPoints(frame, [block, ball]);
  assert.equal(points.length, 28);
  assert.equal(nearestAttachmentPoint(points, { x: 300, y: 101 }, 12)?.id, "frame:top");
  assert.deepEqual(frameAnchorPoint({ ...frame, w: 600 }, "right"), { x: 600, y: 250 });
});

test("размещает подпись вертикальной силы слева, а горизонтальной — сверху", () => {
  const down = forceLabelPoint({ x: 100, y: 100 }, { x: 100, y: 200 });
  const right = forceLabelPoint({ x: 100, y: 100 }, { x: 200, y: 100 });
  assert.ok(down.x < 100);
  assert.ok(right.y < 100);
});
