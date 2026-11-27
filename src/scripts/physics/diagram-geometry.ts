import type { BoardObject, Point } from "./model.ts";

export type BodyAnchor = "left" | "right" | "top" | "bottom" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
export type FrameAnchor = "top-left" | "top" | "top-right" | "left-top" | "left" | "left-bottom" | "right-top" | "right" | "right-bottom" | "bottom-left" | "bottom" | "bottom-right";
export type AttachmentPoint = { id: string; ownerId: string; ownerKind: "body" | "frame"; anchor: BodyAnchor | FrameAnchor; point: Point };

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

export function bodyAnchorPoint(body: BoardObject, anchor: BodyAnchor): Point {
  if (body.kind === "block") return blockAnchorPoint(body, anchor);
  const direction = anchorDirection(anchor);
  const radius = finite(body.r, 58);
  return { x: finite(body.x) + direction.x * radius, y: finite(body.y) + direction.y * radius };
}

export function nearestBodyAnchor(body: BoardObject, point: Point): BodyAnchor {
  return BODY_ANCHORS.map((anchor) => ({ anchor, point: bodyAnchorPoint(body, anchor) }))
    .sort((a, b) => distance(a.point, point) - distance(b.point, point))[0].anchor;
}

export const BODY_ANCHORS = Object.keys(anchorFactors) as BodyAnchor[];

export function attachmentPoints(frame: BoardObject, bodies: BoardObject[]): AttachmentPoint[] {
  const bodyPoints = bodies.flatMap((body) => BODY_ANCHORS.map((anchor) => ({
    id: `${body.id}:${anchor}`,
    ownerId: body.id,
    ownerKind: "body" as const,
    anchor,
    point: bodyAnchorPoint(body, anchor),
  })));
  const frameAnchors: FrameAnchor[] = ["top-left", "top", "top-right", "left-top", "left", "left-bottom", "right-top", "right", "right-bottom", "bottom-left", "bottom", "bottom-right"];
  return [...bodyPoints, ...frameAnchors.map((anchor) => ({ id: `${frame.id}:${anchor}`, ownerId: frame.id, ownerKind: "frame" as const, anchor, point: frameAnchorPoint(frame, anchor) }))];
}

export function frameAnchorPoint(frame: BoardObject, anchor: FrameAnchor): Point {
  const left = finite(frame.x) - finite(frame.w, 720) / 2;
  const right = finite(frame.x) + finite(frame.w, 720) / 2;
  const top = finite(frame.y) - finite(frame.h, 460) / 2;
  const bottom = finite(frame.y) + finite(frame.h, 460) / 2;
  const xs = [left + (right - left) * .25, (left + right) / 2, left + (right - left) * .75];
  const ys = [top + (bottom - top) * .25, (top + bottom) / 2, top + (bottom - top) * .75];
  const points: Record<FrameAnchor, Point> = {
    "top-left": { x: xs[0], y: top }, top: { x: xs[1], y: top }, "top-right": { x: xs[2], y: top },
    "left-top": { x: left, y: ys[0] }, left: { x: left, y: ys[1] }, "left-bottom": { x: left, y: ys[2] },
    "right-top": { x: right, y: ys[0] }, right: { x: right, y: ys[1] }, "right-bottom": { x: right, y: ys[2] },
    "bottom-left": { x: xs[0], y: bottom }, bottom: { x: xs[1], y: bottom }, "bottom-right": { x: xs[2], y: bottom },
  };
  return points[anchor];
}

export function nearestAttachmentPoint(points: AttachmentPoint[], point: Point, maxDistance = 48) {
  return points.map((candidate) => ({ candidate, distance: distance(candidate.point, point) }))
    .filter((item) => item.distance <= maxDistance)
    .sort((a, b) => a.distance - b.distance)[0]?.candidate;
}

function anchorDirection(anchor: BodyAnchor): Point {
  const diagonal = Math.SQRT1_2;
  const directions: Record<BodyAnchor, Point> = {
    left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 },
    "top-left": { x: -diagonal, y: -diagonal }, "top-right": { x: diagonal, y: -diagonal },
    "bottom-left": { x: -diagonal, y: diagonal }, "bottom-right": { x: diagonal, y: diagonal },
  };
  return directions[anchor];
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function forceLabelPoint(start: Point, end: Point): Point {
  const dx = end.x - start.x, dy = end.y - start.y;
  const length = Math.hypot(dx, dy) || 1;
  if (Math.abs(dy) > Math.abs(dx) * 1.35) return { x: end.x - 76, y: end.y - 10 };
  let normal = { x: dy / length, y: -dx / length };
  if (normal.y > 0) normal = { x: -normal.x, y: -normal.y };
  return { x: end.x + normal.x * 36, y: end.y + normal.y * 36 };
}
