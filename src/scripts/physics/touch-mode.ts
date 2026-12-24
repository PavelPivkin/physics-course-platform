/**
 * Тач-режим полной доски `/canvas/`: телефоны и планшеты с основным указателем `coarse`.
 * Атрибут на `<html>` выставляет встроенный скрипт `canvas.astro` до первой отрисовки,
 * чтобы CSS и стартовый инструмент опирались на один признак.
 */
export const TOUCH_BOARD_ATTRIBUTE = "data-board-touch";

export function isTouchBoardMode(root: Pick<Element, "hasAttribute"> = document.documentElement) {
  return root.hasAttribute(TOUCH_BOARD_ATTRIBUTE);
}

export type StartingToolInput = {
  touch: boolean;
  select: boolean;
  panZoom: boolean;
};

/** Инструмент при открытии доски: на таче — рука, иначе — выбор. */
export function startingTool({ touch, select, panZoom }: StartingToolInput): string {
  if (touch && panZoom) return "pan";
  if (select) return "select";
  return panZoom ? "pan" : "none";
}

/** Куда ведёт кнопка «Назад»: на прошлую страницу сайта или в «Мои доски». */
export function backTarget(referrer: string, origin: string, historyLength: number): "history" | "boards" {
  return historyLength > 1 && referrer !== "" && referrer.startsWith(origin) ? "history" : "boards";
}
