import assert from "node:assert/strict";
import test from "node:test";
import { isTouchBoardMode, overlayPassesPointer, startingTool, TOUCH_BOARD_ATTRIBUTE } from "./touch-mode.ts";
import { pointerDownIntent } from "./pointer-intent.ts";

test("на таче доска открывается с рукой, на десктопе — с выбором", () => {
  assert.equal(startingTool({ touch: true, select: true, panZoom: true }), "pan");
  assert.equal(startingTool({ touch: false, select: true, panZoom: true }), "select");
});

test("без panZoom тач не получает руку", () => {
  assert.equal(startingTool({ touch: true, select: true, panZoom: false }), "select");
  assert.equal(startingTool({ touch: true, select: false, panZoom: false }), "none");
  assert.equal(startingTool({ touch: false, select: false, panZoom: true }), "pan");
});

test("признак тач-режима читается с корневого элемента", () => {
  assert.equal(isTouchBoardMode({ hasAttribute: (name: string) => name === TOUCH_BOARD_ATTRIBUTE }), true);
  assert.equal(isTouchBoardMode({ hasAttribute: () => false }), false);
});

test("поля шаблона и текста пропускают жест, пока инструмент не «Выбор»", () => {
  assert.equal(overlayPassesPointer("pan"), true);
  assert.equal(overlayPassesPointer("pen"), true);
  assert.equal(overlayPassesPointer("pointer"), true);
  assert.equal(overlayPassesPointer("select"), false);
});

test("один палец с инструментом pan двигает доску", () => {
  const intent = pointerDownIntent({
    tool: "pan", button: 0, pointerType: "touch", touchCount: 1, spacePressed: false,
    capabilities: new Set(["panZoom", "select", "edit"]), hit: { objectId: "body" }, objectKind: "block",
    detail: 1, editable: true, shiftKey: false,
  });
  assert.equal(intent.type, "pan");
});
