import Konva from "konva";
import type { AttachmentPoint } from "./diagram-geometry.ts";
import { createPhysicsEntity, TEXT_FONT_SIZE, TEXT_PAD_X, TEXT_PAD_Y, textBox, textBoxSize, type BoardObject, type BodyTelemetry, type Bounds, type ComputedForceVector, type Point } from "./model";
import type { SelectionHandle } from "./selection-controller.ts";
import type { SnapGuide } from "./snap-controller";
import { normalizeTaskSolutionLayout } from "./task-solution-model.ts";

export type BoardRenderState = {
  objects: BoardObject[];
  selectedIds: Set<string>;
  hoveredObjectId: string | null;
  attachmentPoints: AttachmentPoint[];
  activeAttachmentId: string | null;
  draftObject: BoardObject | null;
  selectionBox: { start: Point; end: Point } | null;
  snapGuides: SnapGuide[];
  localCursor: Point | null;
  localCursorLabel?: string;
  localTrail: Array<Point & { opacity: number; breakBefore: boolean }>;
  /** Чужие курсоры и следы: один в парном режиме, до семи в группе. */
  remotes: RemotePointerView[];
  simulatingFrameId: string | null;
  computedForces: ComputedForceVector[];
  motionTelemetry: BodyTelemetry[];
  showFrameSimulationControls: boolean;
  editingTextId?: string | null;
};

export type RemotePointerView = { label: string; color: string; cursor: Point | null; trail: Array<Point & { opacity: number; breakBefore: boolean }> };

export type BoardHit = {
  objectId: string | null;
  frameSimulate: string | null;
  handle: SelectionHandle | null;
};

const finite = (value: unknown, fallback = 0) => typeof value === "number" && Number.isFinite(value) ? value : fallback;
const SI_COLUMN_ANIMATION_MS = 220;
const animatedWidth = (transition: { from: number; to: number; startedAt: number }, now: number) => {
  const progress = Math.min(1, Math.max(0, (now - transition.startedAt) / SI_COLUMN_ANIMATION_MS));
  const eased = 1 - (1 - progress) ** 3;
  return transition.from + (transition.to - transition.from) * eased;
};
const PALETTE = {
  surface: "#0d2239",
  navy: "#0b1e33",
  blue: "#639bf2",
  orange: "#ff401c",
  white: "#f8fbff",
  muted: "#9eb0c4",
  gridMinor: "rgba(99,155,242,.10)",
  gridMajor: "rgba(99,155,242,.22)",
};

export class KonvaBoardRenderer {
  private readonly stage: Konva.Stage;
  private readonly gridLayer = new Konva.Layer({ listening: false });
  private readonly contentLayer = new Konva.Layer();
  private readonly overlayLayer = new Konva.Layer();
  private readonly content = new Konva.Group();
  private readonly overlay = new Konva.Group();
  private readonly pointers = new Konva.Group({ listening: false });
  private readonly grid: Konva.Shape;
  private readonly observer: ResizeObserver;
  private camera = { x: 0, y: 0, scale: 1 };
  private objectLookup = new Map<string, BoardObject>();
  private readonly solutionSiTransitions = new Map<string, { from: number; to: number; startedAt: number; collapsed: boolean }>();
  private lastState: BoardRenderState | null = null;
  private editingTextId: string | null = null;
  private animationFrame: number | null = null;
  private solutionAnimationActive = false;

  constructor(private readonly container: HTMLDivElement) {
    this.stage = new Konva.Stage({ container, width: container.clientWidth || 1, height: container.clientHeight || 1 });
    this.grid = new Konva.Shape({ sceneFunc: (context) => this.drawGrid(context) });
    this.gridLayer.add(this.grid);
    this.contentLayer.add(this.content);
    this.overlayLayer.add(this.overlay, this.pointers);
    this.stage.add(this.gridLayer, this.contentLayer, this.overlayLayer);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
  }

  destroy() {
    if (this.animationFrame !== null) cancelAnimationFrame(this.animationFrame);
    this.observer.disconnect();
    this.stage.destroy();
  }

  get scale() { return this.camera.scale; }
  get cameraTransform() { return { ...this.camera }; }

  setTool(tool: string) {
    this.container.dataset.tool = tool;
  }

  render(state: BoardRenderState) {
    this.lastState = state;
    this.editingTextId = state.editingTextId || null;
    this.solutionAnimationActive = false;
    this.refreshPalette();
    this.objectLookup = new Map(state.objects.map((object) => [object.id, object]));
    this.content.destroyChildren();
    this.overlay.destroyChildren();
    const priority = (object: BoardObject) => object.kind === "frame" || object.kind === "task-card" || object.kind === "solution-template" ? 0 : object.kind === "rope" ? 1 : object.kind === "pulley" ? 3 : 2;
    const ordered = [...state.objects].sort((a, b) => priority(a) - priority(b));
    const solutionIds = new Set(ordered.filter((object) => object.kind === "solution-template").map((object) => object.id));
    for (const id of this.solutionSiTransitions.keys()) if (!solutionIds.has(id)) this.solutionSiTransitions.delete(id);
    for (const object of ordered) this.content.add(this.objectNode(object, state.selectedIds.has(object.id), object.id === state.hoveredObjectId, state.simulatingFrameId, false, state.showFrameSimulationControls));
    for (const object of ordered.filter((item) => state.selectedIds.has(item.id))) {
      if (object.id === state.editingTextId) continue;
      const handleGroup = new Konva.Group({ objectId: object.id });
      for (const target of this.resizeHitTargets(object)) handleGroup.add(target);
      if (!handleGroup.getChildren().length) continue;
      this.content.add(handleGroup);
    }
    if (state.draftObject) this.content.add(this.objectNode(state.draftObject, false, false, null, true));
    for (const guide of state.snapGuides) this.overlay.add(this.snapGuideNode(guide));
    for (const force of state.computedForces) this.overlay.add(this.computedForceNode(force));
    for (const telemetry of state.motionTelemetry) this.overlay.add(this.telemetryNode(telemetry));
    if (state.selectionBox) this.overlay.add(this.marqueeNode(state.selectionBox));

    for (const attachment of state.attachmentPoints) this.overlay.add(this.attachmentPointNode(attachment, attachment.id === state.activeAttachmentId));
    for (const body of state.objects.filter((object) => object.kind === "block" || object.kind === "ball")) this.overlay.add(this.centerOfMassNode(body));
    if (state.draftObject?.kind === "block" || state.draftObject?.kind === "ball") this.overlay.add(this.centerOfMassNode(state.draftObject));
    this.renderPointers(state);
    this.applyCamera();
    this.gridLayer.batchDraw();
    this.contentLayer.batchDraw();
    this.overlayLayer.batchDraw();
    this.scheduleSolutionAnimation();
  }

  /** Курсоры не пересобирают сцену и DOM полей при каждом движении. */
  renderPointers(state: Pick<BoardRenderState, "localCursor" | "localCursorLabel" | "localTrail" | "remotes">) {
    if (this.lastState) Object.assign(this.lastState, state);
    this.pointers.destroyChildren();
    this.drawTrail(state.localTrail, PALETTE.blue);
    for (const remote of state.remotes) this.drawTrail(remote.trail, remote.color);
    if (state.localCursor) this.pointers.add(this.cursorNode(state.localCursor, state.localCursorLabel || "Вы", PALETTE.blue));
    for (const remote of state.remotes) if (remote.cursor) this.pointers.add(this.cursorNode(remote.cursor, remote.label || "Участник", remote.color));
    this.applyCamera();
    this.overlayLayer.batchDraw();
  }

  private scheduleSolutionAnimation() {
    if (!this.solutionAnimationActive) {
      if (this.animationFrame !== null) cancelAnimationFrame(this.animationFrame);
      this.animationFrame = null;
      return;
    }
    if (this.animationFrame !== null) return;
    this.animationFrame = requestAnimationFrame(() => {
      this.animationFrame = null;
      if (this.lastState) this.render(this.lastState);
    });
  }

  private animatedSolutionSiWidth(id: string, target: number, collapsed: boolean) {
    const now = performance.now();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let transition = this.solutionSiTransitions.get(id);
    if (!transition) {
      transition = { from: target, to: target, startedAt: now - SI_COLUMN_ANIMATION_MS, collapsed };
      this.solutionSiTransitions.set(id, transition);
    } else if (transition.collapsed !== collapsed) {
      const current = animatedWidth(transition, now);
      transition = { from: current, to: target, startedAt: reducedMotion ? now - SI_COLUMN_ANIMATION_MS : now, collapsed };
      this.solutionSiTransitions.set(id, transition);
    } else if (transition.to !== target) {
      transition = { from: target, to: target, startedAt: now - SI_COLUMN_ANIMATION_MS, collapsed };
      this.solutionSiTransitions.set(id, transition);
    }
    const progress = Math.min(1, Math.max(0, (now - transition.startedAt) / SI_COLUMN_ANIMATION_MS));
    if (progress < 1) this.solutionAnimationActive = true;
    return { width: animatedWidth(transition, now), active: progress < 1 };
  }

  toWorldPoint(clientX: number, clientY: number): Point {
    const rect = this.container.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.camera.x) / this.camera.scale,
      y: (clientY - rect.top - this.camera.y) / this.camera.scale,
    };
  }

  worldToScreen(point: Point): Point {
    return {
      x: point.x * this.camera.scale + this.camera.x,
      y: point.y * this.camera.scale + this.camera.y,
    };
  }

  hitAt(clientX: number, clientY: number): BoardHit {
    const rect = this.container.getBoundingClientRect();
    let node: Konva.Node | null = this.stage.getIntersection({ x: clientX - rect.left, y: clientY - rect.top });
    const hit: BoardHit = { objectId: null, frameSimulate: null, handle: null };
    while (node && node !== this.stage) {
      hit.objectId ||= node.getAttr("objectId") || null;
      hit.frameSimulate ||= node.getAttr("frameSimulate") || null;
      hit.handle ||= node.getAttr("boardHandle") || null;
      node = node.getParent();
    }
    return hit;
  }

  panBy(dx: number, dy: number) {
    this.camera.x += dx;
    this.camera.y += dy;
    this.cameraChanged();
  }

  zoomAt(factor: number, clientX?: number, clientY?: number) {
    const oldScale = this.camera.scale;
    const nextScale = Math.min(8, Math.max(.08, oldScale * factor));
    const rect = this.container.getBoundingClientRect();
    const screenX = (clientX ?? rect.left + rect.width / 2) - rect.left;
    const screenY = (clientY ?? rect.top + rect.height / 2) - rect.top;
    const worldX = (screenX - this.camera.x) / oldScale;
    const worldY = (screenY - this.camera.y) / oldScale;
    this.camera.scale = nextScale;
    this.camera.x = screenX - worldX * nextScale;
    this.camera.y = screenY - worldY * nextScale;
    this.cameraChanged();
  }

  resetCamera() {
    this.camera = { x: 0, y: 0, scale: 1 };
    this.cameraChanged();
  }

  fitBounds(bounds: Bounds, padding = 48) {
    const width = Math.max(1, bounds.right - bounds.left);
    const height = Math.max(1, bounds.bottom - bounds.top);
    const availableWidth = Math.max(1, this.stage.width() - padding * 2);
    const availableHeight = Math.max(1, this.stage.height() - padding * 2);
    const scale = Math.min(8, Math.max(.08, Math.min(availableWidth / width, availableHeight / height)));
    this.camera = {
      scale,
      x: (this.stage.width() - width * scale) / 2 - bounds.left * scale,
      y: (this.stage.height() - height * scale) / 2 - bounds.top * scale,
    };
    this.cameraChanged();
  }

  private resize() {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.stage.size({ width, height });
    this.gridLayer.batchDraw();
  }

  private refreshPalette() {
    const styles = getComputedStyle(this.container);
    const value = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
    PALETTE.surface = value("--board-surface", value("--navy", PALETTE.surface));
    PALETTE.navy = value("--navy", PALETTE.navy);
    PALETTE.blue = value("--light-blue", PALETTE.blue);
    PALETTE.orange = value("--orange", PALETTE.orange);
    PALETTE.white = value("--white", PALETTE.white);
    PALETTE.muted = value("--board-muted", PALETTE.muted);
    const light = document.documentElement.dataset.theme === "physics-light";
    PALETTE.gridMinor = light ? "rgba(33,68,133,.09)" : "rgba(99,155,242,.10)";
    PALETTE.gridMajor = light ? "rgba(33,68,133,.15)" : "rgba(99,155,242,.22)";
  }

  private cameraChanged() {
    this.applyCamera();
    this.gridLayer.batchDraw();
    this.contentLayer.batchDraw();
    this.overlayLayer.batchDraw();
  }

  private applyCamera() {
    for (const group of [this.content, this.overlay, this.pointers]) {
      group.position({ x: this.camera.x, y: this.camera.y });
      group.scale({ x: this.camera.scale, y: this.camera.scale });
    }
  }

  private drawGrid(context: Konva.Context) {
    const ctx = context._context;
    const width = this.stage.width(), height = this.stage.height();
    ctx.fillStyle = PALETTE.surface;
    ctx.fillRect(0, 0, width, height);
    const minor = 32 * this.camera.scale;
    if (minor < 7) return;
    const startX = ((this.camera.x % minor) + minor) % minor;
    const startY = ((this.camera.y % minor) + minor) % minor;
    ctx.lineWidth = 1;
    ctx.strokeStyle = PALETTE.gridMinor;
    ctx.beginPath();
    for (let x = startX; x < width; x += minor) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
    for (let y = startY; y < height; y += minor) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
    ctx.stroke();
    const major = minor * 5;
    const majorX = ((this.camera.x % major) + major) % major;
    const majorY = ((this.camera.y % major) + major) % major;
    ctx.strokeStyle = PALETTE.gridMajor;
    ctx.beginPath();
    for (let x = majorX; x < width; x += major) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
    for (let y = majorY; y < height; y += major) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
    ctx.stroke();
  }

  private objectNode(object: BoardObject, selected: boolean, hovered: boolean, simulatingFrameId: string | null, preview = false, showFrameSimulationControls = true) {
    const group = new Konva.Group({ objectId: object.id, opacity: preview ? .7 : 1 });
    const color = object.color || PALETTE.white;
    const x = finite(object.x), y = finite(object.y);
    if (object.kind === "frame") {
      const w = finite(object.w, 720), h = finite(object.h, 460);
      group.add(new Konva.Rect({ x: x - w / 2, y: y - h / 2, width: w, height: h, cornerRadius: 18, fill: "rgba(33,68,133,.08)", stroke: selected ? PALETTE.orange : PALETTE.blue, strokeWidth: 2, dash: [10, 7], listening: false }));
      group.add(new Konva.Rect({ x: x - w / 2, y: y - h / 2, width: w, height: h, cornerRadius: 18, stroke: "rgba(0,0,0,.001)", strokeWidth: 2, hitStrokeWidth: 18 }));
      group.add(new Konva.Text({ x: x - w / 2 + 24, y: y - h / 2 + 20, text: object.label || "Физическая модель", fill: PALETTE.white, fontFamily: "Rubik", fontSize: 18, letterSpacing: 1.4 }));
      if (showFrameSimulationControls) {
        const running = simulatingFrameId === object.id;
        const button = new Konva.Group({ x: x + w / 2 - 54, y: y - h / 2 + 14, frameSimulate: object.id });
        button.add(new Konva.Rect({ width: 40, height: 30, cornerRadius: 7, fill: PALETTE.navy, stroke: running ? PALETTE.orange : PALETTE.blue, strokeWidth: 2 }));
        button.add(new Konva.Text({ width: 40, y: 6, align: "center", text: running ? "Ⅱ" : "▶", fill: running ? PALETTE.orange : PALETTE.blue, fontSize: 16, listening: false }));
        group.add(button);
      }
      return group;
    }
    if (object.kind === "task-card") {
      const w = finite(object.w, 720), h = finite(object.h, 180);
      const left = x - w / 2, top = y - h / 2;
      const attached = [...this.objectLookup.values()].some((candidate) => candidate.kind === "solution-template" && candidate.parentId === object.id);
      const corners = attached ? [18, 18, 0, 0] : 18;
      const light = document.documentElement.dataset.theme === "physics-light";
      group.add(
        new Konva.Rect({ x: left, y: top, width: w, height: h, cornerRadius: corners, fill: light ? "rgba(255,255,255,.72)" : "rgba(16,40,67,.72)", shadowColor: light ? "#214485" : "#000000", shadowBlur: attached ? 0 : 12, shadowOpacity: .08, shadowOffsetY: 3, listening: false }),
        new Konva.Rect({ x: left, y: top, width: w, height: h, cornerRadius: corners, stroke: selected ? PALETTE.orange : PALETTE.white, strokeWidth: selected ? 2 : 1, opacity: selected ? 1 : .42 }),
        new Konva.Text({ x: left + 28, y: top + 24, width: w - 56, text: object.label || "Задача", fill: PALETTE.white, fontFamily: "Rubik", fontSize: 19, fontStyle: "300", listening: false }),
        new Konva.Text({ x: left + 28, y: top + 62, width: w - 56, height: h - 80, text: object.text || "", fill: PALETTE.white, opacity: .86, fontFamily: "Rubik", fontSize: 17, lineHeight: 1.42, wrap: "word", listening: false }),
      );
      return group;
    }
    if (object.kind === "solution-template") {
      const w = finite(object.w, 1080), h = finite(object.h, 680);
      const left = x - w / 2, top = y - h / 2;
      const layout = normalizeTaskSolutionLayout(object.solutionLayout, w, h);
      const siTransition = this.animatedSolutionSiWidth(object.id, layout.siCollapsed ? 0 : layout.siWidth, layout.siCollapsed);
      const siWidth = siTransition.width;
      const siOpacity = layout.siWidth > 0 ? Math.min(1, Math.max(0, siWidth / layout.siWidth)) : 0;
      const solutionX = left + layout.givenWidth + siWidth;
      const answerY = top + h - layout.answerHeight;
      const light = document.documentElement.dataset.theme === "physics-light";
      const attached = this.objectLookup.get(object.parentId || "")?.kind === "task-card";
      const corners = attached ? [0, 0, 18, 18] : 18;
      group.add(new Konva.Rect({ x: left, y: top, width: w, height: h, cornerRadius: corners, fill: light ? "rgba(255,255,255,.58)" : "rgba(16,40,67,.55)", shadowColor: light ? "#214485" : "#000000", shadowBlur: attached ? 0 : 12, shadowOpacity: .08, shadowOffsetY: 3, listening: false }));
      group.add(new Konva.Rect({ x: left, y: top, width: w, height: h, cornerRadius: corners, stroke: selected ? PALETTE.orange : PALETTE.white, strokeWidth: selected ? 2 : 1, opacity: selected ? 1 : .42, listening: false }));
      group.add(new Konva.Rect({ x: left, y: top, width: w, height: h, cornerRadius: corners, fill: "rgba(0,0,0,.001)", hitStrokeWidth: 18 }));
      group.add(new Konva.Line({ points: [left + layout.givenWidth, top, left + layout.givenWidth, top + h], stroke: PALETTE.white, opacity: .78, strokeWidth: 1, listening: false }));
      group.add(new Konva.Line({ points: [left + layout.givenWidth, top, left + layout.givenWidth, top + h], stroke: "rgba(0,0,0,.001)", strokeWidth: 1, hitStrokeWidth: 18, boardHandle: "given-width" }));
      if (siWidth > .5) {
        group.add(new Konva.Line({ points: [solutionX, top, solutionX, top + h], stroke: PALETTE.white, opacity: .78, strokeWidth: 1, listening: false }));
        if (!layout.siCollapsed && !siTransition.active) group.add(new Konva.Line({ points: [solutionX, top, solutionX, top + h], stroke: "rgba(0,0,0,.001)", strokeWidth: 1, hitStrokeWidth: 18, boardHandle: "si-width" }));
      }
      group.add(new Konva.Line({ points: [left, top + layout.givenHeight, left + layout.givenWidth, top + layout.givenHeight], stroke: PALETTE.white, opacity: .78, strokeWidth: 1, listening: false }));
      const heading = (hx: number, hy: number, width: number, label: string) => new Konva.Text({ x: hx, y: hy, width, text: label, align: "center", fill: PALETTE.white, fontFamily: "Rubik", fontSize: 17, fontStyle: "bold", letterSpacing: 1, listening: false });
      group.add(
        heading(left, top + 18, layout.givenWidth, "Дано"),
        heading(left, top + layout.givenHeight + 18, layout.givenWidth, "Найти"),
        heading(solutionX, top + 18, w - layout.givenWidth - siWidth, "Решение"),
        heading(left, answerY + 18, layout.givenWidth, "Ответ"),
      );
      if (siWidth > .5) {
        const siHeading = heading(left + layout.givenWidth, top + 18, siWidth, "СИ");
        siHeading.opacity(siOpacity);
        group.add(siHeading);
      }
      return group;
    }
    if (object.kind === "block") {
      const w = finite(object.w, 170), h = finite(object.h, 105);
      const body = new Konva.Group({ x, y, rotation: finite(object.angle) });
      body.add(new Konva.Rect({ x: -w / 2, y: -h / 2, width: w, height: h, cornerRadius: 7, fill: "rgba(99,155,242,.14)", stroke: selected ? PALETTE.orange : color, strokeWidth: 3 }));
      body.add(this.centeredText(0, -32, object.label || "", 22));
      group.add(body);
      return group;
    }
    if (object.kind === "ball") {
      const r = finite(object.r, 58);
      group.add(new Konva.Circle({ x, y, radius: r, fill: "rgba(99,155,242,.14)", stroke: selected ? PALETTE.orange : color, strokeWidth: 3 }));
      group.add(this.centeredText(x, y - 32, object.label || "", 22));
      return group;
    }
    if (object.kind === "pulley") {
      const r = finite(object.r, 55);
      if (object.movable) {
        group.add(new Konva.Line({ points: [x, y + r, x, y + r + 34, x - 14, y + r + 46, x + 14, y + r + 46, x, y + r + 34], closed: true, stroke: PALETTE.white, strokeWidth: 3 }));
      } else {
        group.add(new Konva.Line({ points: [x, y - r, x, y - r - 45, x - 24, y - r - 45, x + 24, y - r - 45], stroke: PALETTE.white, strokeWidth: 3 }));
      }
      group.add(new Konva.Circle({ x, y, radius: r, fill: PALETTE.surface, stroke: selected ? PALETTE.orange : color, strokeWidth: 4 }));
      group.add(new Konva.Circle({ x, y, radius: r * .38, stroke: color, strokeWidth: 4 }));
      if (object.movable) group.add(this.centeredText(x, y - 12, `${object.label || "m"} · ${finite(object.mass, 1)} кг`, 16, PALETTE.white));
      return group;
    }
    if (object.kind === "vector" || object.kind === "rope") {
      const x1 = finite(object.x1), y1 = finite(object.y1), x2 = finite(object.x2), y2 = finite(object.y2);
      if (object.kind === "vector") {
        group.add(new Konva.Arrow({ points: [x1, y1, x2, y2], stroke: PALETTE.white, fill: PALETTE.white, strokeWidth: 3.75, pointerLength: 15, pointerWidth: 9.75, hitStrokeWidth: 24 }));
        if (selected || hovered) group.add(this.handle(x2, y2, "end"));
      } else {
        const pulley = this.objectLookup.get(object.pulleyId || "");
        const points = pulley?.kind === "pulley" ? [x1, y1, finite(pulley.x), finite(pulley.y), x2, y2] : [x1, y1, x2, y2];
        group.add(new Konva.Line({ points, stroke: color, strokeWidth: 4, lineCap: "round", lineJoin: "round", dash: [3, 3], hitStrokeWidth: 28 }));
        if (selected || hovered) {
          const xs = points.filter((_, index) => index % 2 === 0), ys = points.filter((_, index) => index % 2 === 1);
          const left = Math.min(...xs), top = Math.min(...ys), right = Math.max(...xs), bottom = Math.max(...ys);
          group.add(this.selectionRect(left - 10, top - 10, Math.max(right - left, 4) + 20, Math.max(bottom - top, 4) + 20, 5));
          group.add(this.handle(x1, y1, "start"), this.handle(x2, y2, "end"));
        }
      }
      return group;
    }
    if (object.kind === "axes") {
      const w = finite(object.w, 220), h = finite(object.h, 160);
      const originX = x - w / 2 + 22, originY = y + h / 2 - 22;
      group.add(
        new Konva.Arrow({ points: [originX, originY, x + w / 2, originY], stroke: color, fill: color, strokeWidth: 3, pointerLength: 10, pointerWidth: 9, hitStrokeWidth: 18 }),
        new Konva.Arrow({ points: [originX, originY, originX, y - h / 2], stroke: color, fill: color, strokeWidth: 3, pointerLength: 10, pointerWidth: 9, hitStrokeWidth: 18 }),
        new Konva.Text({ x: x + w / 2 - 18, y: originY + 8, text: "x", fill: color, fontFamily: "Georgia", fontStyle: "italic", fontSize: 20, listening: false }),
        new Konva.Text({ x: originX - 22, y: y - h / 2 - 2, text: "y", fill: color, fontFamily: "Georgia", fontStyle: "italic", fontSize: 20, listening: false }),
        new Konva.Text({ x: originX - 18, y: originY + 6, text: "O", fill: color, fontFamily: "Georgia", fontStyle: "italic", fontSize: 16, listening: false }),
      );
      if (selected) group.add(this.selectionRect(x - w / 2 - 8, y - h / 2 - 8, w + 16, h + 16, 6));
      return group;
    }
    if (object.kind === "surface") {
      const w = finite(object.w, 330), angle = finite(object.angle), rough = finite(object.friction) > 0;
      const surface = new Konva.Group({ x, y, rotation: angle });
      surface.add(new Konva.Rect({ x: -w / 2, y: -18, width: w, height: 36, fill: "rgba(0,0,0,.001)" }));
      surface.add(new Konva.Line({ points: [-w / 2, 0, w / 2, 0], stroke: color, strokeWidth: 5, lineCap: "round", hitStrokeWidth: 20 }));
      if (rough) for (let i = 0; i < 14; i++) { const sx = -w / 2 + i * (w / 13); surface.add(new Konva.Line({ points: [sx, 0, sx - 10, 12], stroke: PALETTE.muted, strokeWidth: 2, listening: false })); }
      if (selected) surface.add(this.selectionRect(-w / 2 - 10, -24, w + 20, 48, 5));
      group.add(surface);
      return group;
    }
    if (object.kind === "spring") {
      const points = springPoints(finite(object.x1), finite(object.y1), finite(object.x2), finite(object.y2));
      group.add(new Konva.Line({
        points,
        stroke: PALETTE.blue,
        strokeWidth: 2,
        lineJoin: "round",
        hitStrokeWidth: 20,
        opacity: selected || preview ? 1 : .32,
      }));
      if (selected || hovered) {
        group.add(this.handle(finite(object.x1), finite(object.y1), "start"));
        group.add(this.handle(finite(object.x2), finite(object.y2), "end"));
      }
      return group;
    }
    if (object.kind === "path") {
      const points = object.points || [];
      group.add(new Konva.Line({ points: points.flatMap((point) => [point.x, point.y]), stroke: color, strokeWidth: 4, lineCap: "round", lineJoin: "round", hitStrokeWidth: 28 }));
      if (selected && points.length) {
        const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
        group.add(this.selectionRect(Math.min(...xs) - 10, Math.min(...ys) - 10, Math.max(...xs) - Math.min(...xs) + 20, Math.max(...ys) - Math.min(...ys) + 20, 5));
      }
      return group;
    }
    if (object.kind === "ink-group") {
      // Сами штрихи рисует слой чернил (`InkCanvasLayer`); здесь — область для выбора и рамка.
      const scale = finite(object.scale, 1), w = finite(object.w, 80) * scale, h = finite(object.h, 40) * scale;
      group.add(new Konva.Rect({ x: x - w / 2 - 6, y: y - h / 2 - 6, width: w + 12, height: h + 12, fill: "rgba(0,0,0,.001)" }));
      if (selected) group.add(this.selectionRect(x - w / 2 - 6, y - h / 2 - 6, w + 12, h + 12, 6));
      return group;
    }
    if (object.kind === "dipole") {
      const scale = finite(object.scale, 1);
      group.add(new Konva.Circle({ x: x - 42 * scale, y, radius: 30 * scale, fill: "rgba(255,64,28,.2)", stroke: PALETTE.orange, strokeWidth: 3 * scale }));
      group.add(new Konva.Circle({ x: x + 42 * scale, y, radius: 30 * scale, fill: "rgba(99,155,242,.2)", stroke: PALETTE.blue, strokeWidth: 3 * scale }));
      group.add(this.centeredText(x - 42 * scale, y - 17 * scale, "+", 30 * scale), this.centeredText(x + 42 * scale, y - 17 * scale, "−", 30 * scale));
      if (selected) group.add(this.selectionRect(x - 84 * scale, y - 42 * scale, 168 * scale, 84 * scale, 8));
      return group;
    }
    if (object.kind === "atom") {
      this.atomNode(group, object);
      const scale = finite(object.scale, 1);
      if (selected) group.add(this.selectionRect(x - 72 * scale, y - 72 * scale, 144 * scale, 176 * scale, 8));
      return group;
    }
    if (object.kind === "orbit") {
      this.orbitNode(group, object);
      const scale = finite(object.scale, 1);
      if (selected) group.add(this.selectionRect(x - 112 * scale, y - 112 * scale, 224 * scale, 252 * scale, 8));
      return group;
    }
    if (object.kind === "container") {
      this.containerNode(group, object, selected);
      return group;
    }
    if (object.kind === "formula") {
      const bounds = createPhysicsEntity(object).bounds();
      group.add(new Konva.Rect({
        x: bounds.left,
        y: bounds.top,
        width: bounds.right - bounds.left,
        height: bounds.bottom - bounds.top,
        fill: "rgba(0,0,0,.001)",
      }));
      return group;
    }
    const box = textBox(object);
    const size = textBoxSize(object.text, object.w, object.h);
    group.add(new Konva.Rect({ x: box.left, y: box.top, width: size.w, height: size.h, fill: "rgba(0,0,0,.001)" }));
    if (this.editingTextId !== object.id) {
      group.add(new Konva.Text({
        x: box.left + TEXT_PAD_X,
        y: box.top + TEXT_PAD_Y,
        width: Math.max(8, size.w - TEXT_PAD_X * 2),
        height: Math.max(8, size.h - TEXT_PAD_Y * 2),
        text: object.text || "",
        fill: PALETTE.white,
        fontFamily: "Rubik",
        fontSize: TEXT_FONT_SIZE,
        lineHeight: 1.25,
        wrap: "word",
        listening: false,
      }));
      if (selected) group.add(this.selectionRect(box.left, box.top, size.w, size.h, 5));
    }
    return group;
  }

  private atomNode(group: Konva.Group, object: BoardObject) {
    const x = finite(object.x), y = finite(object.y), scale = finite(object.scale, 1), p = finite(object.protons, 1), n = finite(object.neutrons), e = finite(object.electrons, p);
    group.add(new Konva.Circle({ x, y, radius: 70 * scale, fill: "rgba(0,0,0,.001)" }), new Konva.Circle({ x, y, radius: 58 * scale, stroke: PALETTE.blue, strokeWidth: 2 * scale, dash: [5 * scale, 5 * scale] }), new Konva.Circle({ x, y, radius: 24 * scale, fill: PALETTE.orange }));
    for (let i = 0; i < Math.min(e, 8); i++) group.add(new Konva.Circle({ x: x + 58 * scale * Math.cos(i / Math.max(e, 1) * Math.PI * 2), y: y + 58 * scale * Math.sin(i / Math.max(e, 1) * Math.PI * 2), radius: 5 * scale, fill: PALETTE.blue }));
    group.add(this.centeredText(x, y + 88 * scale, `Z=${p}, A=${p + n}, q=${p - e}`, 16 * scale, PALETTE.white));
    return group;
  }

  private orbitNode(group: Konva.Group, object: BoardObject) {
    const x = finite(object.x), y = finite(object.y), scale = finite(object.scale, 1);
    group.add(new Konva.Circle({ x, y, radius: 108 * scale, fill: "rgba(0,0,0,.001)" }), new Konva.Circle({ x, y, radius: 24 * scale, fill: PALETTE.orange }), new Konva.Circle({ x, y, radius: 96 * scale, stroke: PALETTE.blue, strokeWidth: 2 * scale, dash: [5 * scale, 5 * scale] }), new Konva.Circle({ x: x + 96 * scale, y, radius: 13 * scale, fill: PALETTE.blue }));
    group.add(this.centeredText(x, y + 118 * scale, "движение по окружности", 16 * scale, PALETTE.white));
    return group;
  }

  private containerNode(group: Konva.Group, object: BoardObject, selected = false) {
    const x = finite(object.x), y = finite(object.y), w = finite(object.w, 280), h = finite(object.h, 170), temp = finite(object.temperature, 20);
    const hot = Math.min(1, Math.max(0, (temp + 20) / 120));
    const color = `rgb(${Math.round(70 + hot * 185)},${Math.round(145 - hot * 85)},${Math.round(242 - hot * 190)})`;
    group.add(new Konva.Rect({ x: x - w / 2, y: y - h / 2, width: w, height: h, cornerRadius: 14, fill: "rgba(99,155,242,.08)", stroke: selected ? PALETTE.orange : PALETTE.blue, strokeWidth: 3 }));
    for (let i = 0; i < 18; i++) group.add(new Konva.Circle({ x: x - w / 2 + 22 + (i * 47) % (w - 40), y: y - h / 2 + 24 + (i * 31) % (h - 45), radius: 4 + i % 3, fill: color, opacity: .8, listening: false }));
    group.add(this.centeredText(x, y + h / 2 + 14, `T = ${temp} °C · тепловая модель`, 16, PALETTE.white));
    return group;
  }

  private centeredText(x: number, y: number, text: string, fontSize: number, fill = PALETTE.white) {
    return new Konva.Text({ x: x - 180, y, width: 360, align: "center", text, fill, fontFamily: "Rubik", fontSize, listening: false });
  }

  private selectionRect(x: number, y: number, width: number, height: number, radius: number) {
    return new Konva.Rect({ x, y, width, height, cornerRadius: radius, stroke: PALETTE.orange, strokeWidth: 2, dash: [8, 6], listening: false });
  }

  private handle(x: number, y: number, boardHandle: SelectionHandle) {
    return new Konva.Circle({
      x, y, radius: 6.5, fill: "#c7d8f6", stroke: "#5278ad", strokeWidth: 1.5,
      shadowColor: "#071525", shadowBlur: 5, shadowOpacity: .22, hitStrokeWidth: 14, boardHandle,
    });
  }

  private resizeHitTargets(object: BoardObject): Konva.Shape[] {
    const entity = createPhysicsEntity(object);
    const handles = entity.resizeHandles();
    if (!handles.length) return [];
    const transparent = "rgba(0,0,0,.001)";
    const embeddedFrame = object.kind === "frame" && this.objectLookup.get(object.parentId || "")?.kind === "solution-template";
    if (embeddedFrame) {
      const south = handles.find((item) => item.handle === "resize-s");
      const southWest = handles.find((item) => item.handle === "resize-sw");
      const southEast = handles.find((item) => item.handle === "resize-se");
      if (!south || !southWest || !southEast) return [];
      return [new Konva.Line({
        points: [southWest.point.x, southWest.point.y, southEast.point.x, southEast.point.y],
        stroke: transparent,
        strokeWidth: 1,
        hitStrokeWidth: 20,
        boardHandle: "resize-s",
      })];
    }
    if (object.kind === "ball" || object.kind === "pulley") {
      const radius = finite(object.r, object.kind === "ball" ? 58 : 55);
      const directions: Array<{ handle: SelectionHandle; rotation: number }> = [
        { handle: "resize-e", rotation: 0 }, { handle: "resize-se", rotation: 45 },
        { handle: "resize-s", rotation: 90 }, { handle: "resize-sw", rotation: 135 },
        { handle: "resize-w", rotation: 180 }, { handle: "resize-nw", rotation: 225 },
        { handle: "resize-n", rotation: 270 }, { handle: "resize-ne", rotation: 315 },
      ];
      return directions.map(({ handle, rotation }) => new Konva.Arc({
        x: finite(object.x), y: finite(object.y), innerRadius: Math.max(1, radius - 10), outerRadius: radius + 10,
        angle: 45, rotation: rotation - 22.5, fill: transparent, boardHandle: handle,
      }));
    }
    const byHandle = new Map(handles.map((item) => [item.handle, item.point]));
    const corners = ["resize-nw", "resize-ne", "resize-se", "resize-sw"] as const;
    if (corners.every((handle) => byHandle.has(handle))) {
      const edge = (from: typeof corners[number], to: typeof corners[number], boardHandle: SelectionHandle) => {
        const start = byHandle.get(from)!, end = byHandle.get(to)!;
        return new Konva.Line({ points: [start.x, start.y, end.x, end.y], stroke: transparent, strokeWidth: 1, hitStrokeWidth: 20, boardHandle });
      };
      const targets: Konva.Shape[] = [
        edge("resize-nw", "resize-ne", "resize-n"),
        edge("resize-ne", "resize-se", "resize-e"),
        edge("resize-sw", "resize-se", "resize-s"),
        edge("resize-nw", "resize-sw", "resize-w"),
      ];
      for (const handle of corners) {
        const point = byHandle.get(handle)!;
        targets.push(new Konva.Rect({ x: point.x - 10, y: point.y - 10, width: 20, height: 20, fill: transparent, boardHandle: handle }));
      }
      return targets;
    }
    return handles.map(({ point, handle }) => new Konva.Rect({
      x: point.x - 10, y: point.y - 10, width: 20, height: 20, fill: transparent, boardHandle: handle,
    }));
  }


  private marqueeNode(box: { start: Point; end: Point }) {
    const bounds = normalizeBounds(box.start, box.end);
    return new Konva.Rect({ x: bounds.left, y: bounds.top, width: bounds.right - bounds.left, height: bounds.bottom - bounds.top, fill: "rgba(99,155,242,.12)", stroke: PALETTE.blue, strokeWidth: 2 / this.camera.scale, dash: [7 / this.camera.scale, 5 / this.camera.scale], listening: false });
  }

  private snapGuideNode(guide: SnapGuide) {
    const points = guide.axis === "x"
      ? [guide.position, guide.from, guide.position, guide.to]
      : [guide.from, guide.position, guide.to, guide.position];
    return new Konva.Line({
      points,
      stroke: guide.source === "object" ? PALETTE.orange : PALETTE.blue,
      strokeWidth: 1.5 / this.camera.scale,
      dash: [7 / this.camera.scale, 5 / this.camera.scale],
      listening: false,
    });
  }

  private computedForceNode(force: ComputedForceVector) {
    const length = Math.min(120, 30 + Math.log1p(force.magnitude) * 28);
    const directionLength = Math.hypot(force.direction.x, force.direction.y) || 1;
    const end = {
      x: force.origin.x + force.direction.x / directionLength * length,
      y: force.origin.y + force.direction.y / directionLength * length,
    };
    const group = new Konva.Group({ listening: false, opacity: .82 });
    group.add(new Konva.Arrow({
      points: [force.origin.x, force.origin.y, end.x, end.y],
      stroke: PALETTE.white,
      fill: PALETTE.white,
      strokeWidth: 4,
      dash: [9, 7],
      pointerLength: 13,
      pointerWidth: 11,
      listening: false,
    }));
    return group;
  }

  private centerOfMassNode(body: BoardObject) {
    return new Konva.Circle({
      x: finite(body.x),
      y: finite(body.y),
      radius: 6,
      fill: PALETTE.orange,
      stroke: PALETTE.navy,
      strokeWidth: 1.5,
      listening: false,
    });
  }

  private attachmentPointNode(attachment: AttachmentPoint, active: boolean) {
    return new Konva.Circle({
      x: attachment.point.x,
      y: attachment.point.y,
      radius: active ? 5.5 : 3.5,
      fill: active ? "#78d6ad" : "#c7d8f6",
      strokeWidth: 0,
      shadowColor: active ? "#2f8d69" : "#071525",
      shadowBlur: active ? 7 : 3,
      shadowOpacity: active ? .34 : .14,
      listening: false,
    });
  }

  private telemetryNode(telemetry: BodyTelemetry) {
    const group = new Konva.Group({ listening: false });
    const vectors = [
      { value: telemetry.velocity, label: "v", unit: "м/с", scale: 10, offsetY: -12, dash: [5, 5], opacity: .68 },
      { value: telemetry.acceleration, label: "a", unit: "м/с²", scale: 4, offsetY: 0, dash: [2, 5], opacity: .78 },
      { value: telemetry.resultantForce, label: "ΣF", unit: "Н", scale: 3, offsetY: 12, dash: [11, 4, 2, 4], opacity: .9 },
    ];
    for (const vector of vectors) {
      const magnitude = Math.hypot(vector.value.x, vector.value.y);
      if (magnitude === 0) continue;
      const direction = { x: vector.value.x / magnitude, y: vector.value.y / magnitude };
      const start = { x: telemetry.origin.x, y: telemetry.origin.y + vector.offsetY };
      const length = Math.min(115, 24 + magnitude * vector.scale);
      const end = { x: start.x + direction.x * length, y: start.y + direction.y * length };
      group.add(new Konva.Arrow({ points: [start.x, start.y, end.x, end.y], stroke: PALETTE.white, fill: PALETTE.white, strokeWidth: 3, dash: vector.dash, pointerLength: 11, pointerWidth: 9, opacity: vector.opacity, listening: false }));
    }
    const body = this.objectLookup.get(telemetry.bodyId);
    const panelY = telemetry.origin.y - this.telemetryHalfHeight(body) - 72;
    const panel = new Konva.Group({ x: telemetry.origin.x - 92, y: panelY, opacity: .92, listening: false });
    panel.add(new Konva.Rect({ width: 184, height: 62, cornerRadius: 7, fill: "rgba(11,30,51,.82)", stroke: PALETTE.white, strokeWidth: 1 }));
    vectors.forEach((vector, index) => {
      const magnitude = Math.hypot(vector.value.x, vector.value.y);
      const quantity = vector.label === "v" ? "Скорость" : vector.label === "a" ? "Ускорение" : "Результирующая";
      panel.add(new Konva.Text({ x: 8, y: 6 + index * 18, width: 168, align: "left", text: `${quantity}: ${formatNumber(magnitude)} ${vector.unit}`, fill: PALETTE.white, fontFamily: "Rubik", fontSize: 12, listening: false }));
    });
    group.add(panel);
    return group;
  }

  private telemetryHalfHeight(body: BoardObject | undefined) {
    if (!body) return 50;
    if (body.kind === "ball" || body.kind === "pulley") return finite(body.r, 58);
    const width = finite(body.w, 170), height = finite(body.h, 105);
    const angle = finite(body.angle) * Math.PI / 180;
    return Math.abs(Math.sin(angle)) * width / 2 + Math.abs(Math.cos(angle)) * height / 2;
  }

  private cursorNode(point: Point, label: string, color: string) {
    const scale = this.camera.scale;
    const screenX = point.x * scale + this.camera.x, screenY = point.y * scale + this.camera.y;
    const x = Math.max(8, Math.min(this.stage.width() - 12, screenX));
    const y = Math.max(8, Math.min(this.stage.height() - 12, screenY));
    const outside = screenX < 0 || screenY < 0 || screenX > this.stage.width() || screenY > this.stage.height();
    const group = new Konva.Group({ x: (x - this.camera.x) / scale, y: (y - this.camera.y) / scale, scaleX: 1 / scale, scaleY: 1 / scale, listening: false });
    if (outside) label += " · за краем";
    group.add(new Konva.Line({ points: [0, 0, 5, 26, 12, 17, 22, 16], closed: true, fill: color }));
    group.add(new Konva.Text({ x: x > this.stage.width() - 180 ? -170 : 20, y: y > this.stage.height() - 50 ? -24 : 22, width: 170, text: label, fill: color, fontFamily: "Rubik", fontSize: 17 }));
    return group;
  }

  private drawTrail(points: Array<Point & { opacity: number; breakBefore: boolean }>, color: string) {
    for (let index = 1; index < points.length; index++) {
      const previous = points[index - 1], point = points[index];
      if (point.breakBefore) continue;
      this.pointers.add(new Konva.Line({
        points: [previous.x, previous.y, point.x, point.y],
        stroke: color,
        strokeWidth: 5 / this.camera.scale,
        lineCap: "round",
        lineJoin: "round",
        opacity: Math.min(previous.opacity, point.opacity),
        listening: false,
      }));
    }
  }
}

function normalizeBounds(a: Point, b: Point): Bounds {
  return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
}

function springPoints(x1: number, y1: number, x2: number, y2: number) {
  const length = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / length, uy = (y2 - y1) / length, px = -uy, py = ux;
  return [{ x: x1, y: y1 }, ...Array.from({ length: 10 }, (_, i) => ({ x: x1 + ux * (20 + i * ((length - 40) / 9)) + px * (i % 2 ? 14 : -14), y: y1 + uy * (20 + i * ((length - 40) / 9)) + py * (i % 2 ? 14 : -14) })), { x: x2, y: y2 }].flatMap((point) => [point.x, point.y]);
}

function formatNumber(value: number) {
  return value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2);
}
