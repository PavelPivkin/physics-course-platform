import assert from "node:assert/strict";
import test from "node:test";
import { UndoLog } from "./undo-log.ts";

test("отмена идёт в обратном порядке действий, повтор — в прямом", () => {
  const log = new UndoLog();
  log.push("scene");
  log.push("ink");
  log.push("both");
  assert.equal(log.undo(), "both");
  assert.equal(log.undo(), "ink");
  assert.equal(log.redo(), "ink");
  assert.equal(log.undo(), "ink");
  assert.equal(log.undo(), "scene");
  assert.equal(log.undo(), null);
  assert.equal(log.canUndo, false);
  assert.equal(log.canRedo, true);
});

test("новое действие сбрасывает повтор", () => {
  const log = new UndoLog();
  log.push("ink");
  log.undo();
  log.push("scene");
  assert.equal(log.redo(), null);
});

test("предел истории отбрасывает самые старые записи", () => {
  const log = new UndoLog(2);
  log.push("scene");
  log.push("ink");
  log.push("both");
  assert.equal(log.undo(), "both");
  assert.equal(log.undo(), "ink");
  assert.equal(log.undo(), null);
});

test("запись, которую не удалось выполнить, забывается", () => {
  const log = new UndoLog();
  log.push("scene");
  assert.equal(log.undo(), "scene");
  log.discardUndone();
  assert.equal(log.redo(), null);
  log.push("ink");
  log.undo();
  assert.equal(log.redo(), "ink");
  log.discardRedone();
  assert.equal(log.canUndo, false);
});
