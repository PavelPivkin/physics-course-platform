import assert from "node:assert/strict";
import test from "node:test";
import { backTarget, isTouchBoardMode, startingTool, TOUCH_BOARD_ATTRIBUTE } from "./touch-mode.ts";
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

test("«Назад» возвращает на страницу сайта или ведёт в «Мои доски»", () => {
  assert.equal(backTarget("https://example.org/board/", "https://example.org", 3), "history");
  assert.equal(backTarget("", "https://example.org", 3), "boards");
  assert.equal(backTarget("https://other.example/", "https://example.org", 3), "boards");
  assert.equal(backTarget("https://example.org/board/", "https://example.org", 1), "boards");
});

test("один палец с инструментом pan двигает доску", () => {
  const intent = pointerDownIntent({
    tool: "pan", button: 0, pointerType: "touch", touchCount: 1, spacePressed: false,
    capabilities: new Set(["panZoom", "select", "edit"]), hit: { objectId: "body" }, objectKind: "block",
    detail: 1, editable: true, shiftKey: false,
  });
  assert.equal(intent.type, "pan");
});
