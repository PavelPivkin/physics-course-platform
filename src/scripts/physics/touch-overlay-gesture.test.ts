import assert from "node:assert/strict";
import test from "node:test";
import {
  beginOverlayGesture,
  cancelOverlayGesture,
  endOverlayGesture,
  idleOverlayGesture,
  moveOverlayGesture,
  overlayMovedPastThreshold,
  overlayPanDelta,
  shouldHandleOverlayPanGesture,
} from "./touch-overlay-gesture.ts";

test("короткий сдвиг остаётся тапом, длинный становится pan", () => {
  assert.equal(overlayMovedPastThreshold(0, 0, 6, 6), false);
  assert.equal(overlayMovedPastThreshold(0, 0, 11, 0), true);
});

test("жест руки на таче включается только для pan", () => {
  assert.equal(shouldHandleOverlayPanGesture({ tool: "pan", touchBoard: true, panZoom: true }), true);
  assert.equal(shouldHandleOverlayPanGesture({ tool: "select", touchBoard: true, panZoom: true }), false);
  assert.equal(shouldHandleOverlayPanGesture({ tool: "pan", touchBoard: false, panZoom: true }), false);
  assert.equal(shouldHandleOverlayPanGesture({ tool: "pan", touchBoard: true, panZoom: false }), false);
});

test("отпускание без сдвига даёт тап и не двигает доску", () => {
  const started = beginOverlayGesture(1, 40, 80);
  const moved = moveOverlayGesture(started, 1, 43, 82);
  const ended = endOverlayGesture(moved, 1);
  assert.equal(moved.phase, "pending");
  assert.equal(ended.result, "tap");
  assert.equal(ended.state.phase, "idle");
});

test("сдвиг дальше порога переводит жест в pan и отменяет тап", () => {
  const started = beginOverlayGesture(7, 10, 10);
  const moved = moveOverlayGesture(started, 7, 28, 10);
  const ended = endOverlayGesture(moved, 7);
  assert.equal(moved.phase, "pan");
  assert.deepEqual(overlayPanDelta(started, 28, 10), { dx: 18, dy: 0 });
  assert.equal(ended.result, "pan");
});

test("чужой указатель и отмена не закрывают текущий жест", () => {
  const started = beginOverlayGesture(1, 0, 0);
  assert.equal(moveOverlayGesture(started, 2, 40, 0).phase, "pending");
  assert.equal(endOverlayGesture(started, 2).result, "ignore");
  assert.equal(cancelOverlayGesture(started, 1).phase, "idle");
  assert.equal(idleOverlayGesture().phase, "idle");
});
