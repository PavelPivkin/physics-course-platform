import type { BoardObject, Point } from "./model.ts";

export type BodyAnchor = "left" | "right" | "top" | "bottom" | "top-left" | "top-right" | "bottom-left" | "bottom-right";

const finite = (value: number | undefined, fallback = 0) => Number.isFinite(value) ? value as number : fallback;

const anchorFactors: Record<BodyAnchor, Point> = {
  left: { x: -.5, y: 0 }, right: { x: .5, y: 0 }, top: { x: 0, y: -.5 }, bottom: { x: 0, y: .5 },
  "top-left": { x: -.5, y: -.5 }, "top-right": { x: .5, y: -.5 },
  "bottom-left": { x: -.5, y: .5 }, "bottom-right": { x: .5, y: .5 },
};

export function nearestBlockAnchor(block: BoardObject, point: Point): BodyAnchor {
  const center = { x: finite(block.x), y: finite(block.y) };
  const angle = -finite(block.angle) * Math.PI / 180;
  const dx = point.x - center.x, dy = point.y - center.y;
  const local = { x: Math.cos(angle) * dx - Math.sin(angle) * dy, y: Math.sin(angle) * dx + Math.cos(angle) * dy };
  const width = finite(block.w, 170), height = finite(block.h, 105);
  return (Object.entries(anchorFactors) as [BodyAnchor, Point][]).map(([anchor, factor]) => ({
    anchor,
    distance: Math.hypot(local.x - factor.x * width, local.y - factor.y * height),
  })).sort((a, b) => a.distance - b.distance)[0].anchor;
}

export function blockAnchorPoint(block: BoardObject, anchor: BodyAnchor): Point {
  const factor = anchorFactors[anchor] || anchorFactors.right;
  const local = { x: factor.x * finite(block.w, 170), y: factor.y * finite(block.h, 105) };
  const angle = finite(block.angle) * Math.PI / 180;
  return {
    x: finite(block.x) + Math.cos(angle) * local.x - Math.sin(angle) * local.y,
    y: finite(block.y) + Math.sin(angle) * local.x + Math.cos(angle) * local.y,
  };
}

export function forceLabelPoint(start: Point, end: Point): Point {
  const dx = end.x - start.x, dy = end.y - start.y;
  const length = Math.hypot(dx, dy) || 1;
  if (Math.abs(dy) > Math.abs(dx) * 1.35) return { x: end.x - 76, y: end.y - 10 };
  let normal = { x: dy / length, y: -dx / length };
  if (normal.y > 0) normal = { x: -normal.x, y: -normal.y };
  return { x: end.x + normal.x * 36, y: end.y + normal.y * 36 };
}
