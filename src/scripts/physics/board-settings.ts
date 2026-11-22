import type { Point } from "./model";

export const BOARD_SETTINGS_KEY = "physics-board-settings";

export type BoardSettings = {
  vectorAngleStep: number;
};

export const DEFAULT_BOARD_SETTINGS: BoardSettings = {
  vectorAngleStep: 5,
};

export function normalizeBoardSettings(value: unknown): BoardSettings {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const rawStep = typeof source.vectorAngleStep === "number" ? source.vectorAngleStep : DEFAULT_BOARD_SETTINGS.vectorAngleStep;
  return { vectorAngleStep: Math.round(Math.min(90, Math.max(1, rawStep))) };
}

export function snapVectorEnd(start: Point, end: Point, angleStep: number, lengthStep = 12): Point {
  const dx = end.x - start.x, dy = end.y - start.y;
  const rawLength = Math.hypot(dx, dy);
  if (!rawLength) return { ...start };
  const stepRadians = Math.min(90, Math.max(1, angleStep)) * Math.PI / 180;
  const angle = Math.round(Math.atan2(dy, dx) / stepRadians) * stepRadians;
  const length = lengthStep > 0 ? Math.round(rawLength / lengthStep) * lengthStep : rawLength;
  return { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length };
}
