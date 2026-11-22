import type { Point } from "./model";

export const BOARD_SETTINGS_KEY = "physics-board-settings";
export const PHYSICS_EPSILON_LEVELS = [1e-6, 1e-3, 1] as const;

export type BoardSettings = {
  vectorAngleStep: number;
  physicsEpsilon: number;
};

export const DEFAULT_BOARD_SETTINGS: BoardSettings = {
  vectorAngleStep: 5,
  physicsEpsilon: PHYSICS_EPSILON_LEVELS[0],
};

export function normalizeBoardSettings(value: unknown): BoardSettings {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const rawStep = typeof source.vectorAngleStep === "number" ? source.vectorAngleStep : DEFAULT_BOARD_SETTINGS.vectorAngleStep;
  const rawEpsilon = typeof source.physicsEpsilon === "number" && source.physicsEpsilon > 0 ? source.physicsEpsilon : DEFAULT_BOARD_SETTINGS.physicsEpsilon;
  return {
    vectorAngleStep: Math.round(Math.min(90, Math.max(1, rawStep))),
    physicsEpsilon: PHYSICS_EPSILON_LEVELS[physicsEpsilonLevel(rawEpsilon)],
  };
}

export function physicsEpsilonLevel(epsilon: number) {
  if (!Number.isFinite(epsilon) || epsilon <= 0) return 0;
  const logarithm = Math.log10(epsilon);
  return PHYSICS_EPSILON_LEVELS.reduce((best, candidate, index) => Math.abs(Math.log10(candidate) - logarithm) < Math.abs(Math.log10(PHYSICS_EPSILON_LEVELS[best]) - logarithm) ? index : best, 0);
}

export function physicsEpsilonForLevel(level: number) {
  return PHYSICS_EPSILON_LEVELS[Math.min(PHYSICS_EPSILON_LEVELS.length - 1, Math.max(0, Math.round(level)))] ?? PHYSICS_EPSILON_LEVELS[0];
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
