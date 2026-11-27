// Хранилище штрихов всей доски: операции, отмена/повтор, выбор по области и синхронизация.
// Штрихи неизменяемы: перемещение создаёт новые объекты, поэтому кэши отрисовки можно держать по ссылке.
// Всё без DOM — покрыто тестами.

import {
  INK_LIMITS,
  normalizeInkStrokes,
  strokeBounds,
  strokesTouchedByCircle,
  type InkBounds,
  type InkStroke,
} from "./ink-model.ts";

export type InkOp =
  | { type: "add"; strokes: InkStroke[] }
  | { type: "remove"; ids: string[] }
  | { type: "move"; ids: string[]; dx: number; dy: number }
  /** Заменяет всё содержимое (импорт файла). По сети не передаётся — вместо неё уходит полное состояние. */
  | { type: "replace"; strokes: InkStroke[] };

export type InkPoint2 = { x: number; y: number };

export class InkStore {
  private strokes: InkStroke[] = [];
  private readonly byId = new Map<string, InkStroke>();
  private readonly boundsCache = new WeakMap<InkStroke, InkBounds>();
  /** Растёт при любом изменении: по нему слой отрисовки понимает, что кэш устарел. */
  version = 0;

  get size() { return this.strokes.length; }
  all(): readonly InkStroke[] { return this.strokes; }
  get(id: string) { return this.byId.get(id); }

  boundsOf(stroke: InkStroke): InkBounds {
    let bounds = this.boundsCache.get(stroke);
    if (!bounds) {
      bounds = strokeBounds(stroke);
      this.boundsCache.set(stroke, bounds);
    }
    return bounds;
  }

  boundsOfIds(ids: Iterable<string>): InkBounds | null {
    let result: InkBounds | null = null;
    for (const id of ids) {
      const stroke = this.byId.get(id);
      if (!stroke) continue;
      const bounds = this.boundsOf(stroke);
      result = result
        ? { left: Math.min(result.left, bounds.left), top: Math.min(result.top, bounds.top), right: Math.max(result.right, bounds.right), bottom: Math.max(result.bottom, bounds.bottom) }
        : { ...bounds };
    }
    return result;
  }

  replaceAll(strokes: InkStroke[]) {
    this.strokes = strokes.slice(0, INK_LIMITS.strokes);
    this.byId.clear();
    for (const stroke of this.strokes) this.byId.set(stroke.id, stroke);
    this.version++;
  }

  /** Штрихи, чьи границы пересекают прямоугольник (с запасом на толщину линии). */
  query(rect: InkBounds, margin = 0): InkStroke[] {
    const result: InkStroke[] = [];
    for (const stroke of this.strokes) {
      const bounds = this.boundsOf(stroke);
      if (bounds.right < rect.left - margin || bounds.left > rect.right + margin || bounds.bottom < rect.top - margin || bounds.top > rect.bottom + margin) continue;
      result.push(stroke);
    }
    return result;
  }

  /** Идентификаторы штрихов, задетых кругом (ластик, выбор касанием). */
  hitCircle(x: number, y: number, radius: number, exclude?: ReadonlySet<string>): string[] {
    const candidates = this.query({ left: x - radius, top: y - radius, right: x + radius, bottom: y + radius })
      .filter((stroke) => !exclude?.has(stroke.id));
    return strokesTouchedByCircle(candidates, x, y, radius);
  }

  /** Штрихи, не менее `ratio` точек которых лежат внутри многоугольника (лассо). */
  selectInPolygon(polygon: InkPoint2[], ratio = .6): string[] {
    if (polygon.length < 3) return [];
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const point of polygon) {
      left = Math.min(left, point.x); right = Math.max(right, point.x);
      top = Math.min(top, point.y); bottom = Math.max(bottom, point.y);
    }
    const ids: string[] = [];
    for (const stroke of this.query({ left, top, right, bottom })) {
      const count = stroke.pts.length / 3;
      const step = Math.max(1, Math.floor(count / 40));
      let inside = 0, total = 0;
      for (let index = 0; index < count; index += step) {
        total++;
        if (pointInPolygon(stroke.pts[index * 3], stroke.pts[index * 3 + 1], polygon)) inside++;
      }
      if (total && inside / total >= ratio) ids.push(stroke.id);
    }
    return ids;
  }

  /** Применяет операцию и возвращает обратную; null, если ничего не изменилось. */
  apply(op: InkOp): InkOp | null {
    if (op.type === "add") {
      const added: InkStroke[] = [];
      for (const stroke of op.strokes) {
        if (this.byId.has(stroke.id) || this.strokes.length >= INK_LIMITS.strokes) continue;
        this.strokes.push(stroke);
        this.byId.set(stroke.id, stroke);
        added.push(stroke);
      }
      if (!added.length) return null;
      this.version++;
      return { type: "remove", ids: added.map((stroke) => stroke.id) };
    }
    if (op.type === "remove") {
      const ids = new Set(op.ids);
      const removed = this.strokes.filter((stroke) => ids.has(stroke.id));
      if (!removed.length) return null;
      this.strokes = this.strokes.filter((stroke) => !ids.has(stroke.id));
      for (const stroke of removed) this.byId.delete(stroke.id);
      this.version++;
      return { type: "add", strokes: removed };
    }
    if (op.type === "replace") {
      const previous = this.strokes;
      if (!previous.length && !op.strokes.length) return null;
      this.replaceAll(op.strokes);
      return { type: "replace", strokes: previous };
    }
    const dx = finite(op.dx), dy = finite(op.dy);
    if (!dx && !dy) return null;
    const moved: string[] = [];
    const ids = new Set(op.ids);
    this.strokes = this.strokes.map((stroke) => {
      if (!ids.has(stroke.id)) return stroke;
      const pts = stroke.pts.slice();
      for (let index = 0; index < pts.length; index += 3) {
        pts[index] = Math.round((pts[index] + dx) * 10) / 10;
        pts[index + 1] = Math.round((pts[index + 1] + dy) * 10) / 10;
      }
      const next: InkStroke = stroke.color ? { id: stroke.id, pts, color: stroke.color } : { id: stroke.id, pts };
      this.byId.set(stroke.id, next);
      moved.push(stroke.id);
      return next;
    });
    if (!moved.length) return null;
    this.version++;
    return { type: "move", ids: moved, dx: -dx, dy: -dy };
  }
}

function finite(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function pointInPolygon(x: number, y: number, polygon: InkPoint2[]) {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const a = polygon[index], b = polygon[previous];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** История чернил: пары «операция / обратная операция». */
export class InkHistory {
  private readonly undoStack: Array<{ redo: InkOp; undo: InkOp }> = [];
  private readonly futureStack: Array<{ redo: InkOp; undo: InkOp }> = [];
  private readonly limit: number;

  constructor(limit = 400) {
    this.limit = limit;
  }

  record(redo: InkOp, undo: InkOp) {
    this.undoStack.push({ redo, undo });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.futureStack.length = 0;
  }

  clearFuture() {
    this.futureStack.length = 0;
  }

  /** Отменяет последнюю операцию; возвращает применённую операцию (для рассылки) или null. */
  undo(store: InkStore): InkOp | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    store.apply(entry.undo);
    this.futureStack.push(entry);
    return entry.undo;
  }

  redo(store: InkStore): InkOp | null {
    const entry = this.futureStack.pop();
    if (!entry) return null;
    store.apply(entry.redo);
    this.undoStack.push(entry);
    return entry.redo;
  }
}

// ---- синхронизация и хранение ----

/** Проверяет операцию, пришедшую по сети: данные из внешнего источника не доверенные. */
export function normalizeInkOp(value: unknown): InkOp | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  const ids = (raw: unknown) => Array.isArray(raw)
    ? raw.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= INK_LIMITS.idLength).slice(0, INK_LIMITS.strokes)
    : [];
  if (source.type === "add") {
    const strokes = normalizeInkStrokes(source.strokes, 500);
    return strokes.length ? { type: "add", strokes } : null;
  }
  if (source.type === "remove") {
    const list = ids(source.ids);
    return list.length ? { type: "remove", ids: list } : null;
  }
  if (source.type === "move" && typeof source.dx === "number" && typeof source.dy === "number" && Number.isFinite(source.dx) && Number.isFinite(source.dy)) {
    const list = ids(source.ids);
    return list.length ? { type: "move", ids: list, dx: source.dx, dy: source.dy } : null;
  }
  return null;
}

/** Делит штрихи на пачки ограниченного размера: сообщения WebRTC не должны быть слишком большими. */
export function chunkStrokes(strokes: readonly InkStroke[], maxChars = 12000): InkStroke[][] {
  const chunks: InkStroke[][] = [];
  let current: InkStroke[] = [], size = 0;
  for (const stroke of strokes) {
    const length = stroke.pts.length * 6 + stroke.id.length + 24;
    if (current.length && size + length > maxChars) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(stroke);
    size += length;
  }
  if (current.length || !chunks.length) chunks.push(current);
  return chunks;
}

/** Собирает полное состояние чернил из пачек `ink-state`. */
export class InkStateAssembler {
  private parts: InkStroke[][] = [];
  private expected = 0;

  /** Возвращает все штрихи, когда пришла последняя пачка. */
  accept(message: Record<string, unknown>): InkStroke[] | null {
    const part = typeof message.part === "number" ? Math.floor(message.part) : -1;
    const total = typeof message.total === "number" ? Math.floor(message.total) : 0;
    if (part < 0 || total < 1 || total > 4000 || part >= total) return null;
    if (part === 0) {
      this.parts = [];
      this.expected = total;
    }
    if (total !== this.expected || part !== this.parts.length) {
      this.parts = [];
      this.expected = 0;
      return null;
    }
    this.parts.push(normalizeInkStrokes(message.strokes, 500));
    if (this.parts.length < total) return null;
    const all = normalizeInkStrokes(this.parts.flat());
    this.parts = [];
    this.expected = 0;
    return all;
  }
}

export const INK_STORAGE_KEY = "physics-board-ink-v1";

export function serializeInk(strokes: readonly InkStroke[]) {
  return JSON.stringify({ version: 1, strokes });
}

export function parseInk(raw: string | null): InkStroke[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; strokes?: unknown };
    return parsed.version === 1 ? normalizeInkStrokes(parsed.strokes) : [];
  } catch {
    return [];
  }
}
