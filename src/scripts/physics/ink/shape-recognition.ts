// Распознавание простых фигур по завершённому штриху: «удержи перо — штрих выпрямится».
// Как в «Заметках» на iPhone: прямая, стрелка, круг/эллипс, прямоугольник, треугольник.
// Чистые функции без DOM; все допуски относительные, поэтому не зависят от масштаба.

import { simplifyPath } from "./smoothing.ts";

export type ShapePoint = { x: number; y: number };
export type ShapeKind = "line" | "arrow" | "circle" | "ellipse" | "rectangle" | "triangle" | "quadrilateral";

export type RecognizedShape = {
  kind: ShapeKind;
  /** Вершины ломаной (для эллипса — точки гладкой кривой). */
  vertices: ShapePoint[];
  /** true — углы должны остаться острыми (ломаная), false — кривая. */
  sharp: boolean;
  /** Для прямой и стрелки: начало фиксировано, конец можно тянуть пером. */
  anchor?: ShapePoint;
};

const ELLIPSE_SEGMENTS = 48;
const SNAP_ANGLE_TOLERANCE = 4 * Math.PI / 180;
const ARROW_HEAD_ANGLE = 28 * Math.PI / 180;

const distance = (a: ShapePoint, b: ShapePoint) => Math.hypot(a.x - b.x, a.y - b.y);

function pathLength(points: ShapePoint[]) {
  let total = 0;
  for (let index = 1; index < points.length; index++) total += distance(points[index - 1], points[index]);
  return total;
}

function distanceToLine(point: ShapePoint, a: ShapePoint, b: ShapePoint) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (!length) return distance(point, a);
  return Math.abs((point.x - a.x) * dy - (point.y - a.y) * dx) / length;
}

/** Прижимает направление к кратным 45°, если оно уже почти такое. Длина сохраняется. */
export function snapLineEnd(start: ShapePoint, end: ShapePoint): ShapePoint {
  const dx = end.x - start.x, dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (!length) return { ...end };
  const step = Math.PI / 4;
  const angle = Math.atan2(dy, dx);
  const snapped = Math.round(angle / step) * step;
  if (Math.abs(snapped - angle) > SNAP_ANGLE_TOLERANCE) return { x: end.x, y: end.y };
  return { x: start.x + Math.cos(snapped) * length, y: start.y + Math.sin(snapped) * length };
}

/** Прямая или стрелка от `start` до `end`. Используется и при распознавании, и пока автор тянет конец. */
export function lineLikeShape(start: ShapePoint, end: ShapePoint, arrow: boolean, headLength?: number): RecognizedShape {
  const snappedEnd = snapLineEnd(start, end);
  if (!arrow) return { kind: "line", vertices: [{ ...start }, snappedEnd], sharp: true, anchor: { ...start } };
  const length = distance(start, snappedEnd);
  const head = Math.min(length * .35, Math.max(length * .12, headLength ?? length * .2));
  const back = Math.atan2(start.y - snappedEnd.y, start.x - snappedEnd.x);
  const barb = (sign: number): ShapePoint => ({
    x: snappedEnd.x + Math.cos(back + sign * ARROW_HEAD_ANGLE) * head,
    y: snappedEnd.y + Math.sin(back + sign * ARROW_HEAD_ANGLE) * head,
  });
  return {
    kind: "arrow",
    vertices: [{ ...start }, snappedEnd, barb(1), { ...snappedEnd }, barb(-1)],
    sharp: true,
    anchor: { ...start },
  };
}

function recognizeOpen(points: ShapePoint[], length: number): RecognizedShape | null {
  const start = points[0], end = points[points.length - 1];
  const chord = distance(start, end);
  if (chord >= length * .82) {
    const deviation = Math.max(...points.map((point) => distanceToLine(point, start, end)));
    if (deviation <= chord * .09) return lineLikeShape(start, end, false);
  }
  return recognizeArrow(points, length);
}

/** Стрелка одним штрихом: древко, затем две «лапки» у острия (в любом порядке и с возвратом к острию). */
function recognizeArrow(points: ShapePoint[], length: number): RecognizedShape | null {
  const simplified = simplifyPath(points, length * .05);
  if (simplified.length < 4 || simplified.length > 7) return null;
  const tail = simplified[0], tip = simplified[1];
  const shaft = distance(tail, tip);
  if (shaft < length * .42) return null;
  const direction = { x: (tip.x - tail.x) / shaft, y: (tip.y - tail.y) / shaft };
  const rest = simplified.slice(2).filter((point) => distance(point, tip) > shaft * .1);
  if (rest.length < 2 || rest.some((point) => distance(point, tip) > shaft * .55)) return null;
  const side = (point: ShapePoint) => direction.x * (point.y - tip.y) - direction.y * (point.x - tip.x);
  const behind = (point: ShapePoint) => -(direction.x * (point.x - tip.x) + direction.y * (point.y - tip.y));
  // Лапки лежат позади острия по обе стороны древка.
  if (rest.some((point) => behind(point) <= 0)) return null;
  if (!rest.some((point) => side(point) > 0) || !rest.some((point) => side(point) < 0)) return null;
  const lengths = rest.map((point) => distance(point, tip));
  const headLength = lengths.reduce((sum, value) => sum + value, 0) / lengths.length;
  return lineLikeShape(tail, tip, true, headLength);
}

function ellipseVertices(cx: number, cy: number, rx: number, ry: number, from: number) {
  const vertices: ShapePoint[] = [];
  for (let index = 0; index <= ELLIPSE_SEGMENTS; index++) {
    const angle = from + index / ELLIPSE_SEGMENTS * Math.PI * 2;
    vertices.push({ x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry });
  }
  return vertices;
}

function recognizeEllipse(points: ShapePoint[]): RecognizedShape | null {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const point of points) {
    left = Math.min(left, point.x); right = Math.max(right, point.x);
    top = Math.min(top, point.y); bottom = Math.max(bottom, point.y);
  }
  const rx = (right - left) / 2, ry = (bottom - top) / 2;
  if (rx < 4 || ry < 4) return null;
  const cx = (left + right) / 2, cy = (top + bottom) / 2;
  let sum = 0, worst = 0;
  for (const point of points) {
    const deviation = Math.abs(Math.hypot((point.x - cx) / rx, (point.y - cy) / ry) - 1);
    sum += deviation;
    worst = Math.max(worst, deviation);
  }
  if (sum / points.length > .1 || worst > .32) return null;
  const aspect = rx / ry;
  const start = Math.atan2(points[0].y - cy, points[0].x - cx);
  if (aspect > .85 && aspect < 1.18) {
    const radius = (rx + ry) / 2;
    return { kind: "circle", vertices: ellipseVertices(cx, cy, radius, radius, start), sharp: false };
  }
  return { kind: "ellipse", vertices: ellipseVertices(cx, cy, rx, ry, start), sharp: false };
}

function turnAngle(previous: ShapePoint, vertex: ShapePoint, next: ShapePoint) {
  const a = Math.atan2(vertex.y - previous.y, vertex.x - previous.x);
  const b = Math.atan2(next.y - vertex.y, next.x - vertex.x);
  let delta = Math.abs(b - a);
  if (delta > Math.PI) delta = Math.PI * 2 - delta;
  return delta;
}

function recognizePolygon(points: ShapePoint[], diagonal: number): RecognizedShape | null {
  const simplified = simplifyPath(points, diagonal * .07);
  let ring = simplified.slice(0, -1);
  if (ring.length < 3) return null;
  // Убираем вершины, где линия почти не поворачивает (старт часто лежит посреди стороны).
  for (let pass = 0; pass < 3; pass++) {
    const next = ring.filter((vertex, index) => turnAngle(ring[(index + ring.length - 1) % ring.length], vertex, ring[(index + 1) % ring.length]) > 25 * Math.PI / 180);
    if (next.length === ring.length) break;
    ring = next;
    if (ring.length < 3) return null;
  }
  if (ring.length !== 3 && ring.length !== 4) return null;
  const edges = ring.map((vertex, index) => distance(vertex, ring[(index + 1) % ring.length]));
  if (Math.min(...edges) < diagonal * .12) return null;
  if (ring.length === 3) return { kind: "triangle", vertices: [...ring, ring[0]], sharp: true };
  const axisAligned = ring.every((vertex, index) => {
    const next = ring[(index + 1) % ring.length];
    const angle = Math.abs(Math.atan2(next.y - vertex.y, next.x - vertex.x)) % (Math.PI / 2);
    return Math.min(angle, Math.PI / 2 - angle) < 12 * Math.PI / 180;
  });
  if (axisAligned) {
    const xs = ring.map((vertex) => vertex.x), ys = ring.map((vertex) => vertex.y);
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
    return {
      kind: "rectangle",
      vertices: [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }, { x: left, y: top }],
      sharp: true,
    };
  }
  return { kind: "quadrilateral", vertices: [...ring, ring[0]], sharp: true };
}

/**
 * Пытается превратить штрих в правильную фигуру. `minSize` — минимальный размер штриха в тех же единицах,
 * что и координаты: точки и буквы не должны превращаться в фигуры.
 */
export function recognizeShape(points: ShapePoint[], minSize = 24): RecognizedShape | null {
  if (points.length < 3) return null;
  const length = pathLength(points);
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const point of points) {
    left = Math.min(left, point.x); right = Math.max(right, point.x);
    top = Math.min(top, point.y); bottom = Math.max(bottom, point.y);
  }
  const diagonal = Math.hypot(right - left, bottom - top);
  if (diagonal < minSize || length < minSize) return null;
  const gap = distance(points[0], points[points.length - 1]);
  if (gap > length * .22) return recognizeOpen(points, length);
  return recognizeEllipse(points) || recognizePolygon(points, diagonal);
}

/** Точки штриха для хранения: у острой ломаной внутренние вершины удваиваются, чтобы отрисовка не скругляла углы. */
export function shapeToStrokePoints(shape: RecognizedShape): ShapePoint[] {
  if (!shape.sharp) return shape.vertices.map((vertex) => ({ ...vertex }));
  const result: ShapePoint[] = [];
  shape.vertices.forEach((vertex, index) => {
    result.push({ ...vertex });
    if (index > 0 && index < shape.vertices.length - 1) result.push({ ...vertex });
  });
  return result;
}
