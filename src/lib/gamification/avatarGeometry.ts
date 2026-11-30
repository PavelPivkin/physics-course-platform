/** Геометрия аватара в системе координат viewBox 200×200. Общая для обрезки и рамок. */
export const AVATAR_VIEW = 200;
/** Скругление углов карточки (обрезка `clipPath`). */
export const CARD_RADIUS = 32;
/** Радиус круглой обрезки. */
export const CIRCLE_RADIUS = AVATAR_VIEW / 2;

export type AvatarShape = "circle" | "card";

export type RingGeometry =
  | { kind: "circle"; r: number }
  | { kind: "rect"; offset: number; size: number; rx: number };

/**
 * Кольцо рамки, линия которого отстоит от края обрезки на `center` единиц.
 * Скругление рассчитывается так, чтобы кольцо было концентричным обрезке:
 * внешний край самой внешней рамки (`center = толщина / 2`) ложится ровно на край фона.
 */
export function ringGeometry(shape: AvatarShape, center: number): RingGeometry {
  if (shape === "circle") return { kind: "circle", r: CIRCLE_RADIUS - center };
  return {
    kind: "rect",
    offset: center,
    size: AVATAR_VIEW - center * 2,
    rx: Math.max(CARD_RADIUS - center, 0),
  };
}
