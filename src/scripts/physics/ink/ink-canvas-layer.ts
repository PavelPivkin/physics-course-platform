// Слой чернил поверх доски: один canvas размером с окно, а не узел на штрих.
// Неподвижные штрихи кэшируются в отдельном холсте и перерисовываются только при смене
// камеры, набора штрихов или выделения; при письме каждый кадр — копия кэша + живой штрих.

import type { CameraTransform } from "../formula-overlay.ts";
import type { InkBounds, InkStroke } from "./ink-model.ts";
import type { BoardObject } from "../model.ts";
import type { InkPoint2, InkStore } from "./ink-store.ts";

const BASE_WIDTH = 3.2;
const MAX_BITMAP_PIXELS = 20_000_000;

type PreparedStroke = { path: Path2D; width: number; dot: boolean };

/** Строит путь через середины отрезков: квадратичные кривые дают гладкую линию без «ломаной». */
function buildPath(pts: number[]): Path2D {
  const path = new Path2D();
  const count = pts.length / 3;
  if (count === 1) {
    path.arc(pts[0], pts[1], .5, 0, Math.PI * 2);
    return path;
  }
  path.moveTo(pts[0], pts[1]);
  for (let index = 1; index < count; index++) {
    const x = pts[index * 3], y = pts[index * 3 + 1];
    if (index === count - 1) path.quadraticCurveTo(x, y, x, y);
    else path.quadraticCurveTo(x, y, (x + pts[(index + 1) * 3]) / 2, (y + pts[(index + 1) * 3 + 1]) / 2);
  }
  return path;
}

function widthFor(pts: number[]) {
  let sum = 0;
  const count = pts.length / 3;
  for (let index = 0; index < count; index++) sum += pts[index * 3 + 2];
  return BASE_WIDTH * (.55 + .9 * Math.min(1, Math.max(0, sum / Math.max(1, count))));
}

// Номера массивов штрихов: изменение массива (а не только положения) должно сбрасывать кэш.
const strokeRefs = new WeakMap<object, number>();
let strokeRefCounter = 0;
function strokesRef(strokes: object) {
  let id = strokeRefs.get(strokes);
  if (id === undefined) {
    id = ++strokeRefCounter;
    strokeRefs.set(strokes, id);
  }
  return id;
}

export class InkCanvasLayer {
  private readonly canvas = document.createElement("canvas");
  private readonly context: CanvasRenderingContext2D;
  private readonly base = document.createElement("canvas");
  private readonly baseContext: CanvasRenderingContext2D;
  private readonly observer: ResizeObserver;
  private readonly prepared = new WeakMap<InkStroke, PreparedStroke>();
  private store: InkStore | null = null;
  private camera: CameraTransform = { x: 0, y: 0, scale: 1 };
  private groups: BoardObject[] = [];
  private groupsKey = "";
  private selected: ReadonlySet<string> = new Set();
  private hidden: ReadonlySet<string> = new Set();
  private drag = { dx: 0, dy: 0 };
  private live: number[] | null = null;
  private remoteLives: InkStroke[] = [];
  private onLive: ((points: number[] | null, color?: string) => void) | null = null;
  private liveColor: string | undefined;
  private inkColor = "#ffffff";
  private lasso: InkPoint2[] | null = null;
  private selectionBox: InkBounds | null = null;
  private width = 1;
  private height = 1;
  private ratio = 1;
  private baseKey = "";
  private frame = 0;
  private onFrame: (() => void) | null = null;

  constructor(private readonly root: HTMLElement) {
    this.canvas.className = "ink-layer-canvas";
    this.canvas.setAttribute("aria-hidden", "true");
    const context = this.canvas.getContext("2d");
    const baseContext = this.base.getContext("2d");
    if (!context || !baseContext) throw new Error("Canvas 2D недоступен");
    this.context = context;
    this.baseContext = baseContext;
    this.root.prepend(this.canvas);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.root);
    this.resize();
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.canvas.remove();
  }

  /** Вызывается после каждого кадра: панель выделения следует за камерой. */
  setFrameCallback(callback: (() => void) | null) { this.onFrame = callback; }

  /** Слои рукописи из сцены: рисуются под обычными штрихами. Перерисовка только при изменении. */
  setGroups(objects: readonly BoardObject[]) {
    const groups = objects.filter((object) => object.kind === "ink-group" && object.strokes?.length);
    const key = groups.map((object) => `${object.id}:${object.x}:${object.y}:${object.scale}:${strokesRef(object.strokes!)}`).join("|");
    if (key === this.groupsKey) return;
    this.groups = groups;
    this.groupsKey = key;
    this.baseKey = "";
    this.invalidate();
  }

  setStore(store: InkStore) { this.store = store; this.invalidate(); }
  setCamera(camera: CameraTransform) {
    if (camera.x === this.camera.x && camera.y === this.camera.y && camera.scale === this.camera.scale) return;
    this.camera = { ...camera };
    this.invalidate();
  }
  setSelection(ids: ReadonlySet<string>, box: InkBounds | null) { this.selected = ids; this.selectionBox = box; this.baseKey = ""; this.invalidate(); }
  setHidden(ids: ReadonlySet<string>) { this.hidden = ids; this.baseKey = ""; this.invalidate(); }
  setDrag(dx: number, dy: number) { this.drag = { dx, dy }; this.invalidate(); }
  setLiveColor(color: string | undefined) { this.liveColor = color; }
  setLiveCallback(callback: (points: number[] | null, color?: string) => void) { this.onLive = callback; }
  /** Штрихи, которые другие участники рисуют прямо сейчас (предпросмотр, не попадает в сохранение). */
  setRemoteLives(lives: ReadonlyArray<{ id: string; points: number[]; color?: string }>) {
    if (!lives.length && !this.remoteLives.length) return;
    const previous = new Map(this.remoteLives.map((stroke) => [stroke.id, stroke]));
    let changed = lives.length !== this.remoteLives.length;
    this.remoteLives = lives.map((live) => {
      const id = `remote-live-${live.id}`, old = previous.get(id);
      // Точки копятся в одном массиве: путь пересобираем только при росте штриха или смене цвета.
      if (old && old.pts.length === live.points.length && old.color === live.color) return old;
      changed = true;
      return { id, pts: live.points.slice(), color: live.color };
    });
    if (changed) this.invalidate();
  }
  setRemoteLive(points: number[] | null, color?: string) { this.setRemoteLives(points ? [{ id: "0", points, color }] : []); }
  setLive(points: number[] | null) { this.live = points; this.onLive?.(points, this.liveColor); this.invalidate(); }
  setLasso(points: InkPoint2[] | null) { this.lasso = points; this.invalidate(); }

  /** Принудительная перерисовка кэша (смена темы, данные пришли извне). */
  refresh() { this.baseKey = ""; this.invalidate(); }

  private resize() {
    const width = Math.max(1, this.root.clientWidth), height = Math.max(1, this.root.clientHeight);
    let ratio = Math.min(3, window.devicePixelRatio || 1);
    while (ratio > 1 && width * height * ratio * ratio > MAX_BITMAP_PIXELS) ratio -= .25;
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    for (const element of [this.canvas, this.base]) {
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
    }
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.baseKey = "";
    this.invalidate();
  }

  private invalidate() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.paint();
      this.onFrame?.();
    });
  }

  private prepare(stroke: InkStroke): PreparedStroke {
    let item = this.prepared.get(stroke);
    if (!item) {
      item = { path: buildPath(stroke.pts), width: widthFor(stroke.pts), dot: stroke.pts.length === 3 };
      this.prepared.set(stroke, item);
    }
    return item;
  }

  private visibleRect(): InkBounds {
    const { x, y, scale } = this.camera;
    return { left: -x / scale, top: -y / scale, right: (this.width - x) / scale, bottom: (this.height - y) / scale };
  }

  private setWorldTransform(context: CanvasRenderingContext2D) {
    const { x, y, scale } = this.camera;
    context.setTransform(this.ratio * scale, 0, 0, this.ratio * scale, this.ratio * x, this.ratio * y);
  }

  /** `color` перекрывает цвет штриха (выделение рисуется акцентным). */
  private drawStroke(context: CanvasRenderingContext2D, stroke: InkStroke, color?: string) {
    const item = this.prepare(stroke);
    const paint = color ?? stroke.color ?? this.inkColor;
    context.strokeStyle = paint;
    context.fillStyle = paint;
    if (item.dot) {
      context.beginPath();
      context.arc(stroke.pts[0], stroke.pts[1], item.width / 2, 0, Math.PI * 2);
      context.fill();
      return;
    }
    context.lineWidth = item.width;
    context.stroke(item.path);
  }

  private paintGroups(context: CanvasRenderingContext2D, visible: InkBounds) {
    for (const object of this.groups) {
      const scale = object.scale ?? 1, x = object.x ?? 0, y = object.y ?? 0;
      const halfW = (object.w ?? 0) * scale / 2 + 8, halfH = (object.h ?? 0) * scale / 2 + 8;
      if (x + halfW < visible.left || x - halfW > visible.right || y + halfH < visible.top || y - halfH > visible.bottom) continue;
      context.save();
      context.translate(x, y);
      context.scale(scale, scale);
      for (const stroke of object.strokes ?? []) this.drawStroke(context, stroke);
      context.restore();
    }
  }

  private paint() {
    const styles = getComputedStyle(this.canvas);
    const ink = styles.color;
    this.inkColor = ink;
    const accent = styles.getPropertyValue("--orange").trim() || "#ff401c";
    const store = this.store;
    const visible = this.visibleRect();
    const key = [this.groupsKey, store?.version ?? 0, this.camera.x, this.camera.y, this.camera.scale, this.width, this.height, this.ratio, ink, this.selected.size, this.hidden.size].join("|");
    if (key !== this.baseKey) {
      this.baseKey = key;
      const context = this.baseContext;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, this.base.width, this.base.height);
      this.setWorldTransform(context);
      context.strokeStyle = ink;
      context.fillStyle = ink;
      context.lineCap = "round";
      context.lineJoin = "round";
      this.paintGroups(context, visible);
      if (store) {
        const margin = 8;
        for (const stroke of store.query(visible, margin)) {
          if (this.selected.has(stroke.id) || this.hidden.has(stroke.id)) continue;
          this.drawStroke(context, stroke);
        }
      }
    }

    const context = this.context;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    context.drawImage(this.base, 0, 0);
    this.setWorldTransform(context);
    context.lineCap = "round";
    context.lineJoin = "round";

    if (store && this.selected.size) {
      context.strokeStyle = accent;
      context.fillStyle = accent;
      context.save();
      context.translate(this.drag.dx, this.drag.dy);
      for (const id of this.selected) {
        const stroke = store.get(id);
        if (stroke) this.drawStroke(context, stroke, accent);
      }
      context.restore();
    }
    if (this.selectionBox) {
      const box = this.selectionBox, pad = 6 / this.camera.scale;
      context.save();
      context.strokeStyle = accent;
      context.lineWidth = 1.5 / this.camera.scale;
      context.setLineDash([6 / this.camera.scale, 5 / this.camera.scale]);
      context.strokeRect(box.left + this.drag.dx - pad, box.top + this.drag.dy - pad, box.right - box.left + pad * 2, box.bottom - box.top + pad * 2);
      context.restore();
    }
    for (const stroke of this.remoteLives) this.drawStroke(context, stroke);
    if (this.live && this.live.length >= 3) {
      this.drawStroke(context, { id: "live", pts: this.live }, this.liveColor ?? ink);
    }
    if (this.lasso && this.lasso.length > 1) {
      context.save();
      context.strokeStyle = accent;
      context.lineWidth = 1.5 / this.camera.scale;
      context.setLineDash([7 / this.camera.scale, 5 / this.camera.scale]);
      context.beginPath();
      context.moveTo(this.lasso[0].x, this.lasso[0].y);
      for (const point of this.lasso) context.lineTo(point.x, point.y);
      context.stroke();
      context.restore();
    }
  }
}
