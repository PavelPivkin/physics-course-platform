// Инструменты письма по всей доске: карандаш, ластик и лассо.
// Знает про указатели и слой отрисовки; сами изменения отдаёт наружу через `commit`.

import type { CameraTransform } from "../formula-overlay.ts";
import { strokeFromPoints, type InkBounds, type InkStroke } from "./ink-model.ts";
import { HoldDetector } from "./hold-detector.ts";
import type { InkCanvasLayer } from "./ink-canvas-layer.ts";
import type { InkOp, InkPoint2, InkStore } from "./ink-store.ts";
import { lineLikeShape, recognizeShape, shapeToStrokePoints, type RecognizedShape } from "./shape-recognition.ts";
import { finalizeStroke, StrokeStabilizer, type InkPoint } from "./smoothing.ts";

export type InkToolName = "pen" | "eraser" | "lasso";
export const INK_TOOLS: readonly string[] = ["pen", "eraser", "lasso"];
export const isInkTool = (tool: string): tool is InkToolName => INK_TOOLS.includes(tool);

export type InkToolsOptions = {
  store: InkStore;
  layer: InkCanvasLayer;
  getSmoothing: () => number;
  getShapeSnap: () => boolean;
  /** Цвет нового штриха; `undefined` — цвет темы. */
  getColor: () => string | undefined;
  getCamera: () => CameraTransform;
  toWorld: (event: PointerEvent) => InkPoint2;
  /** Применить операцию к хранилищу, записать в историю, сохранить и разослать. */
  commit: (op: InkOp) => void;
  onSelectionChange: (ids: ReadonlySet<string>) => void;
};

const SHAPE_HOLD_MS = 650;
const SHAPE_HOLD_TOLERANCE_PX = 4;
const SHAPE_MIN_SIZE_PX = 28;
const ERASER_RADIUS_PX = 12;

type Gesture =
  | { kind: "pen"; pointerId: number; stabilizer: StrokeStabilizer; points: InkPoint[]; live: number[]; scale: number; smoothing: number; hold: HoldDetector | null; shape: RecognizedShape | null; color: string | undefined }
  | { kind: "eraser"; pointerId: number; erased: Set<string>; scale: number }
  | { kind: "lasso"; pointerId: number; points: InkPoint2[]; scale: number }
  | { kind: "move"; pointerId: number; origin: InkPoint2; dx: number; dy: number };

let strokeCounter = 0;
const newStrokeId = () => `s${Date.now().toString(36)}${(strokeCounter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export class InkTools {
  private readonly options: InkToolsOptions;
  private gesture: Gesture | null = null;
  private selected = new Set<string>();
  // Если хотя бы раз был замечен стилус, касания пальцем считаются ладонью и не пишут.
  private stylusSeen = false;

  constructor(options: InkToolsOptions) {
    this.options = options;
  }

  get active() { return this.gesture !== null; }
  get selectedIds(): ReadonlySet<string> { return this.selected; }

  /** Начинает жест. Возвращает true, если указатель принят инструментом. */
  pointerDown(tool: InkToolName, event: PointerEvent): boolean {
    if (event.pointerType === "pen") this.stylusSeen = true;
    if (event.pointerType === "touch" && this.stylusSeen) return false; // защита от ладони
    if (event.pointerType === "mouse" && event.button !== 0) return false;
    if (this.gesture) return false;
    const point = this.options.toWorld(event);
    const scale = Math.max(this.options.getCamera().scale, .05);
    // Обратный конец стилуса стирает независимо от выбранного инструмента.
    const eraserEnd = event.button === 5 || (event.buttons & 32) === 32;
    if (tool === "eraser" || (tool === "pen" && eraserEnd)) {
      this.gesture = { kind: "eraser", pointerId: event.pointerId, erased: new Set(), scale };
      this.erase(point);
      return true;
    }
    if (tool === "lasso") return this.lassoDown(event, point, scale);
    this.clearSelection();
    const smoothing = this.options.getSmoothing();
    const stabilizer = new StrokeStabilizer(smoothing, scale);
    const first = stabilizer.push({ x: point.x, y: point.y, p: this.pressure(event), t: event.timeStamp });
    const gesture: Gesture = { kind: "pen", pointerId: event.pointerId, stabilizer, points: [first], live: [first.x, first.y, first.p], scale, smoothing, hold: null, shape: null, color: this.options.getColor() };
    this.gesture = gesture;
    if (this.options.getShapeSnap()) {
      gesture.hold = new HoldDetector(SHAPE_HOLD_MS, SHAPE_HOLD_TOLERANCE_PX, () => this.snapToShape());
      gesture.hold.start(event.clientX, event.clientY);
    }
    this.options.layer.setLiveColor(gesture.color);
    this.options.layer.setLive(gesture.live.slice());
    return true;
  }

  pointerMove(event: PointerEvent) {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (event.pointerType === "pen") this.stylusSeen = true;
    const events = typeof event.getCoalescedEvents === "function" ? event.getCoalescedEvents() : [];
    for (const item of events.length ? events : [event]) {
      const point = this.options.toWorld(item);
      if (gesture.kind === "pen") this.penMove(gesture, point, item);
      else if (gesture.kind === "eraser") this.erase(point);
      else if (gesture.kind === "lasso") this.lassoMove(gesture, point);
      else this.moveSelection(gesture, point);
    }
    if (gesture.kind === "pen") gesture.hold?.move(event.clientX, event.clientY);
  }

  pointerUp(event: PointerEvent, cancelled = false) {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    this.gesture = null;
    if (gesture.kind === "pen") this.finishPen(gesture, cancelled);
    else if (gesture.kind === "eraser") this.finishEraser(gesture, cancelled);
    else if (gesture.kind === "lasso") this.finishLasso(gesture, this.options.toWorld(event), cancelled);
    else this.finishMove(gesture, cancelled);
  }

  /** Прерывает жест без изменений (например, второй палец на экране — это масштабирование). */
  cancel() {
    const gesture = this.gesture;
    if (!gesture) return;
    this.gesture = null;
    if (gesture.kind === "pen") gesture.hold?.stop();
    this.options.layer.setLive(null);
    this.options.layer.setLasso(null);
    this.options.layer.setHidden(new Set());
    this.options.layer.setDrag(0, 0);
  }

  // ---- выбор ----

  setSelection(ids: Iterable<string>) {
    this.selected = new Set(ids);
    this.syncSelection();
  }

  clearSelection() {
    if (!this.selected.size) return;
    this.selected = new Set();
    this.syncSelection();
  }

  /** Список выбранных штрихов изменился снаружи (отмена, удаление). Лишние идентификаторы убираются. */
  pruneSelection() {
    const next = new Set([...this.selected].filter((id) => this.options.store.get(id)));
    if (next.size === this.selected.size) { this.syncSelection(); return; }
    this.selected = next;
    this.syncSelection();
  }

  selectionBounds(): InkBounds | null {
    return this.selected.size ? this.options.store.boundsOfIds(this.selected) : null;
  }

  private syncSelection() {
    this.options.layer.setSelection(this.selected, this.selectionBounds());
    this.options.onSelectionChange(this.selected);
  }

  // ---- карандаш ----

  private pressure(event: PointerEvent) {
    return event.pointerType === "pen" && event.pressure > 0 ? event.pressure : .5;
  }

  private penMove(gesture: Extract<Gesture, { kind: "pen" }>, point: InkPoint2, event: PointerEvent) {
    if (gesture.shape) {
      // Фигура уже выровнена: прямую и стрелку можно тянуть дальше.
      if (gesture.shape.anchor) this.showShape(gesture, lineLikeShape(gesture.shape.anchor, point, gesture.shape.kind === "arrow"));
      return;
    }
    const smoothed = gesture.stabilizer.push({ x: point.x, y: point.y, p: this.pressure(event), t: event.timeStamp });
    const previous = gesture.points[gesture.points.length - 1];
    if (previous && Math.hypot(smoothed.x - previous.x, smoothed.y - previous.y) < .15 / gesture.scale) return;
    gesture.points.push(smoothed);
    gesture.live.push(smoothed.x, smoothed.y, smoothed.p);
    this.options.layer.setLive(gesture.live.slice());
  }

  /** Перо удержано: пробуем превратить штрих в правильную фигуру. */
  private snapToShape() {
    const gesture = this.gesture;
    if (!gesture || gesture.kind !== "pen" || gesture.shape || gesture.points.length < 3) return;
    const points: Array<{ x: number; y: number }> = [...gesture.points];
    const tail = gesture.stabilizer.finalTarget();
    if (tail) points.push(tail);
    const shape = recognizeShape(points, SHAPE_MIN_SIZE_PX / gesture.scale);
    if (!shape) return;
    this.showShape(gesture, shape);
    navigator.vibrate?.(8);
  }

  private showShape(gesture: Extract<Gesture, { kind: "pen" }>, shape: RecognizedShape) {
    gesture.shape = shape;
    gesture.live = shapeToStrokePoints(shape).flatMap((point) => [point.x, point.y, .5]);
    this.options.layer.setLive(gesture.live.slice());
  }

  private finishPen(gesture: Extract<Gesture, { kind: "pen" }>, cancelled: boolean) {
    gesture.hold?.stop();
    this.options.layer.setLive(null);
    if (cancelled || !gesture.points.length) return;
    let stroke: InkStroke;
    if (gesture.shape) {
      stroke = strokeFromPoints(newStrokeId(), shapeToStrokePoints(gesture.shape).map((point) => ({ ...point, p: .5 })), gesture.color);
    } else {
      const points = [...gesture.points];
      const tail = gesture.stabilizer.finalTarget();
      const last = points[points.length - 1];
      if (tail && Math.hypot(tail.x - last.x, tail.y - last.y) > .2 / gesture.scale) points.push(tail);
      stroke = strokeFromPoints(newStrokeId(), finalizeStroke(points, gesture.smoothing, gesture.scale), gesture.color);
    }
    this.options.commit({ type: "add", strokes: [stroke] });
  }

  // ---- ластик ----

  private erase(point: InkPoint2) {
    const gesture = this.gesture;
    if (!gesture || gesture.kind !== "eraser") return;
    const ids = this.options.store.hitCircle(point.x, point.y, Math.max(6, ERASER_RADIUS_PX / gesture.scale), gesture.erased);
    if (!ids.length) return;
    for (const id of ids) gesture.erased.add(id);
    this.options.layer.setHidden(new Set(gesture.erased));
  }

  private finishEraser(gesture: Extract<Gesture, { kind: "eraser" }>, cancelled: boolean) {
    this.options.layer.setHidden(new Set());
    if (cancelled || !gesture.erased.size) return;
    this.options.commit({ type: "remove", ids: [...gesture.erased] });
  }

  // ---- лассо ----

  private lassoDown(event: PointerEvent, point: InkPoint2, scale: number) {
    const box = this.selectionBounds();
    const pad = 8 / scale;
    if (box && point.x >= box.left - pad && point.x <= box.right + pad && point.y >= box.top - pad && point.y <= box.bottom + pad) {
      this.gesture = { kind: "move", pointerId: event.pointerId, origin: point, dx: 0, dy: 0 };
      return true;
    }
    this.clearSelection();
    this.gesture = { kind: "lasso", pointerId: event.pointerId, points: [point], scale };
    this.options.layer.setLasso([point]);
    return true;
  }

  private lassoMove(gesture: Extract<Gesture, { kind: "lasso" }>, point: InkPoint2) {
    const last = gesture.points[gesture.points.length - 1];
    if (Math.hypot(point.x - last.x, point.y - last.y) < 2 / gesture.scale) return;
    gesture.points.push(point);
    this.options.layer.setLasso(gesture.points.slice());
  }

  private finishLasso(gesture: Extract<Gesture, { kind: "lasso" }>, end: InkPoint2, cancelled: boolean) {
    this.options.layer.setLasso(null);
    if (cancelled) return;
    let length = 0;
    for (let index = 1; index < gesture.points.length; index++) {
      length += Math.hypot(gesture.points[index].x - gesture.points[index - 1].x, gesture.points[index].y - gesture.points[index - 1].y);
    }
    if (length * gesture.scale < 10) {
      // Касание без контура: выбираем штрих под пальцем.
      const hit = this.options.store.hitCircle(end.x, end.y, 10 / gesture.scale);
      this.setSelection(hit.length ? [hit[hit.length - 1]] : []);
      return;
    }
    this.setSelection(this.options.store.selectInPolygon(gesture.points));
  }

  private moveSelection(gesture: Extract<Gesture, { kind: "move" }>, point: InkPoint2) {
    gesture.dx = point.x - gesture.origin.x;
    gesture.dy = point.y - gesture.origin.y;
    this.options.layer.setDrag(gesture.dx, gesture.dy);
  }

  private finishMove(gesture: Extract<Gesture, { kind: "move" }>, cancelled: boolean) {
    this.options.layer.setDrag(0, 0);
    if (cancelled || Math.hypot(gesture.dx, gesture.dy) * this.options.getCamera().scale < 3) return;
    this.options.commit({ type: "move", ids: [...this.selected], dx: gesture.dx, dy: gesture.dy });
    this.syncSelection();
  }
}
