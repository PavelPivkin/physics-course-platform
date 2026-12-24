/**
 * На таче рука отличает тап по полю шаблона от сдвига доски.
 * Короткое касание оставляет клик контролу, движение дальше порога становится pan.
 */

export const OVERLAY_PAN_THRESHOLD_PX = 10;

const OVERLAY_ROOT_SELECTOR = ".task-solution-overlay, .text-editor-overlay, .ink-overlay";
const BOARD_CHROME_SELECTOR = [
  ".zoom-controls",
  ".tool-rail",
  ".board-modal",
  "dialog",
  ".physics-panel",
  ".formula-palette-drawer",
  ".physics-palette-drawer",
  ".bank-edit-panel",
  ".mobile-simulation-controls",
].join(", ");

export type OverlayGesturePhase = "idle" | "pending" | "pan";

export type OverlayGestureState = {
  phase: OverlayGesturePhase;
  pointerId: number | null;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
};

export function idleOverlayGesture(): OverlayGestureState {
  return { phase: "idle", pointerId: null, startX: 0, startY: 0, lastX: 0, lastY: 0 };
}

export function overlayMovedPastThreshold(
  startX: number,
  startY: number,
  x: number,
  y: number,
  threshold = OVERLAY_PAN_THRESHOLD_PX,
) {
  return Math.hypot(x - startX, y - startY) > threshold;
}

export function shouldHandleOverlayPanGesture(input: {
  tool: string;
  touchBoard: boolean;
  panZoom: boolean;
}) {
  return input.touchBoard && input.tool === "pan" && input.panZoom;
}

export function isBoardOverlayTarget(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;
  if (target.closest(BOARD_CHROME_SELECTOR)) return false;
  return Boolean(target.closest(OVERLAY_ROOT_SELECTOR));
}

export function beginOverlayGesture(
  pointerId: number,
  x: number,
  y: number,
): OverlayGestureState {
  return { phase: "pending", pointerId, startX: x, startY: y, lastX: x, lastY: y };
}

export function moveOverlayGesture(
  state: OverlayGestureState,
  pointerId: number,
  x: number,
  y: number,
): OverlayGestureState {
  if (state.phase === "idle" || state.pointerId !== pointerId) return state;
  if (state.phase === "pending" && overlayMovedPastThreshold(state.startX, state.startY, x, y)) {
    return { ...state, phase: "pan", lastX: x, lastY: y };
  }
  return { ...state, lastX: x, lastY: y };
}

export function endOverlayGesture(
  state: OverlayGestureState,
  pointerId: number,
): { state: OverlayGestureState; result: "tap" | "pan" | "ignore" } {
  if (state.phase === "idle" || state.pointerId !== pointerId) {
    return { state, result: "ignore" };
  }
  const result = state.phase === "pan" ? "pan" : "tap";
  return { state: idleOverlayGesture(), result };
}

export function cancelOverlayGesture(state: OverlayGestureState, pointerId: number): OverlayGestureState {
  if (state.pointerId !== pointerId) return state;
  return idleOverlayGesture();
}

export function overlayPanDelta(state: OverlayGestureState, x: number, y: number) {
  return { dx: x - state.lastX, dy: y - state.lastY };
}

export function isOverlayTextField(target: EventTarget | null) {
  return target instanceof HTMLElement && target.matches("input, textarea, select");
}
