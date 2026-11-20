import assert from "node:assert/strict";
import test from "node:test";
import { SceneHistory } from "./scene-history.ts";
import type { BoardObject } from "./model.ts";

const frame = (x: number): BoardObject[] => [{ id: "frame", kind: "frame", color: "#639bf2", x, y: 0 }];

test("undo и redo возвращают последовательные снимки", () => {
  const history = new SceneHistory();
  history.push(frame(0));
  history.push(frame(10));

  assert.deepEqual(history.undo(frame(20)), frame(10));
  assert.deepEqual(history.undo(frame(10)), frame(0));
  assert.deepEqual(history.redo(frame(0)), frame(10));
});

test("новое изменение очищает redo-ветку", () => {
  const history = new SceneHistory();
  history.push(frame(0));
  history.undo(frame(10));
  history.push(frame(30));
  assert.equal(history.redo(frame(40)), null);
});

test("история соблюдает заданный лимит", () => {
  const history = new SceneHistory(2);
  history.push(frame(0));
  history.push(frame(10));
  history.push(frame(20));
  assert.deepEqual(history.undo(frame(30)), frame(20));
  assert.deepEqual(history.undo(frame(20)), frame(10));
  assert.equal(history.undo(frame(10)), null);
});
