import { estimateFormulaSize } from "./formula-model.ts";
import { normalizeTaskSolutionLayout, type TaskSolutionData, type TaskSolutionLayout } from "./task-solution-model.ts";
import type { BodyAnchor, FrameAnchor } from "./diagram-geometry.ts";
import type { InkStroke } from "./ink/ink-model.ts";

export type Point = { x: number; y: number };
export type Bounds = { left: number; top: number; right: number; bottom: number };
export type ResizeHandle = "resize-n" | "resize-ne" | "resize-e" | "resize-se" | "resize-s" | "resize-sw" | "resize-w" | "resize-nw";
export type ResizeHandlePoint = { point: Point; handle: ResizeHandle };
export type ComputedForceVector = { bodyId: string; kind: "normal" | "friction"; origin: Point; direction: Point; magnitude: number };
export type BodyTelemetry = { bodyId: string; origin: Point; velocity: Point; acceleration: Point; resultantForce: Point };
export type ForceRole = "external" | "gravity";
export type ObjectKind = "frame" | "task-card" | "solution-template" | "block" | "ball" | "pulley" | "vector" | "rope" | "path" | "formula" | "text" | "surface" | "spring" | "axes" | "dipole" | "atom" | "orbit" | "container" | "ink-group";

export function forceRoleForLabel(label: string | undefined): ForceRole {
  const normalized = (label || "").toLowerCase().replace(/[\s_{}]/g, "");
  return normalized === "fтяж" || normalized === "fт" ? "gravity" : "external";
}

export type BoardObject = {
  id: string;
  kind: ObjectKind;
  color: string;
  label?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  r?: number;
  scale?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  points?: Point[];
  text?: string;
  parentId?: string;
  force?: number;
  forceRole?: ForceRole;
  mass?: number;
  friction?: number;
  staticFriction?: number;
  restitution?: number;
  airResistance?: number;
  angle?: number;
  stiffness?: number;
  restLength?: number;
  sourceId?: string;
  targetId?: string;
  sourceAnchor?: BodyAnchor;
  targetAnchor?: BodyAnchor;
  sourceFrameAnchor?: FrameAnchor;
  targetFrameAnchor?: FrameAnchor;
  pulleyId?: string;
  movable?: boolean;
  gravityEnabled?: boolean;
  temperature?: number;
  velocity?: Point;
  protons?: number;
  neutrons?: number;
  electrons?: number;
  solution?: TaskSolutionData;
  solutionLayout?: TaskSolutionLayout;
  /** Для `ink-group`: штрихи рукописи в координатах относительно центра объекта. */
  strokes?: InkStroke[];
  /** Ширина текста задана ручкой: при наборе переносится строка, а не растёт рамка. */
  textFixedWidth?: boolean;
};

const number = (value: number | undefined, fallback = 0) => Number.isFinite(value) ? value as number : fallback;
const cleanNumber = (value: number) => Math.round(value * 1e6) / 1e6;
const cleanPoint = (x: number, y: number): Point => ({ x: cleanNumber(x), y: cleanNumber(y) });
const clampNumber = (value: number, min: number, max: number) => cleanNumber(Math.min(max, Math.max(min, value)));
const assertNever = (value: never): never => { throw new Error(`Unsupported board object: ${value}`); };

export const SURFACE_SNAP_DISTANCE = 84;
export const SURFACE_SIT_DISTANCE = 12;

export type SurfaceSupport = Point & { angle: number; distance: number; surfaceId: string };

export function hasAncestor(objects: BoardObject[], object: BoardObject, ancestorId: string) {
  const byId = new Map(objects.map((item) => [item.id, item]));
  let parentId = object.parentId;
  const seen = new Set<string>();
  while (parentId && !seen.has(parentId)) {
    if (parentId === ancestorId) return true;
    seen.add(parentId);
    parentId = byId.get(parentId)?.parentId;
  }
  return false;
}

export function supportOnSurface(body: BoardObject, surface: BoardObject, point: Point): SurfaceSupport | null {
  if (surface.kind !== "surface") return null;
  const support = body.kind === "ball" ? number(body.r, 58) : number(body.h, 105) / 2;
  const angle = number(surface.angle);
  const radians = angle * Math.PI / 180;
  const tangent = { x: Math.cos(radians), y: Math.sin(radians) };
  const normal = { x: -Math.sin(radians), y: Math.cos(radians) };
  const dx = point.x - number(surface.x), dy = point.y - number(surface.y);
  const along = dx * tangent.x + dy * tangent.y;
  if (Math.abs(along) > number(surface.w, 330) / 2) return null;
  const lineX = number(surface.x) + tangent.x * along, lineY = number(surface.y) + tangent.y * along;
  const x = lineX - normal.x * (support + 3);
  const y = lineY - normal.y * (support + 3);
  return { x, y, angle, distance: Math.hypot(x - point.x, y - point.y), surfaceId: surface.id };
}

export type InspectorField = {
  label: string;
  property: InspectorProperty;
  value: number;
  min: number;
  max: number;
  step: number;
};

export type InspectorProperty = "w" | "h" | "r" | "scale" | "mass" | "velocityX" | "velocityY" | "restitution" | "airResistance" | "friction" | "staticFriction" | "angle" | "stiffness" | "restLength" | "temperature" | "protons" | "neutrons" | "electrons" | "givenWidth" | "siWidth" | "givenHeight" | "answerHeight";

export type ResizeContext = {
  point: Point;
  original: BoardObject;
  proportional: boolean;
  handle?: ResizeHandle;
};

export type EntityCapabilities = {
  movable: boolean;
  resizable: boolean;
  rotatable: boolean;
  scalable: boolean;
};

const field = (label: string, property: InspectorProperty, value: number, min: number, max: number, step = 1): InspectorField => ({ label, property, value, min, max, step });
const dynamicBodyFields = (data: BoardObject, massLabel = "Масса, кг") => [
  field(massLabel, "mass", number(data.mass, 1), .1, 100, .1),
  field("Скорость vₓ, м/с", "velocityX", number(data.velocity?.x), -100, 100, .05),
  field("Скорость vᵧ, м/с", "velocityY", number(data.velocity?.y), -100, 100, .05),
  field("Упругость e", "restitution", number(data.restitution, .15), 0, 1, .05),
  field("Сопротивление среды", "airResistance", number(data.airResistance, .01), 0, 1, .05),
];

export abstract class PhysicsEntity {
  public readonly data: BoardObject;

  constructor(data: BoardObject) {
    this.data = data;
  }

  get id() { return this.data.id; }
  get parentId() { return this.data.parentId; }
  get capabilities(): EntityCapabilities { return { movable: true, resizable: false, rotatable: false, scalable: false }; }
  abstract bounds(): Bounds;

  inspectorFields(): InspectorField[] { return []; }

  resize(_context: ResizeContext) { return false; }

  resizeHandle(): Point | null { return null; }

  resizeHandles(): ResizeHandlePoint[] {
    const point = this.resizeHandle();
    return point ? [{ point, handle: "resize-se" }] : [];
  }

  applyNumericProperty(property: string, value: number) {
    const descriptor = this.inspectorFields().find((item) => item.property === property);
    if (!descriptor || !Number.isFinite(value)) return false;
    const next = clampNumber(value, descriptor.min, descriptor.max);
    if (property === "velocityX" || property === "velocityY") {
      this.data.velocity ||= { x: 0, y: 0 };
      this.data.velocity[property === "velocityX" ? "x" : "y"] = next;
    } else {
      (this.data as unknown as Record<string, unknown>)[property] = next;
    }
    this.normalizeAfterPropertyChange(property);
    return true;
  }

  protected normalizeAfterPropertyChange(_property: string) {}

  translate(dx: number, dy: number) {
    this.data.x = number(this.data.x) + dx;
    this.data.y = number(this.data.y) + dy;
  }
}

export abstract class RectangularEntity extends PhysicsEntity {
  protected sizeConfig() {
    return { width: { fallback: 120, min: 20, max: 1600 }, height: { fallback: 80, min: 20, max: 1200 } };
  }

  get capabilities(): EntityCapabilities { return { movable: true, resizable: true, rotatable: false, scalable: false }; }

  bounds(): Bounds {
    const x = number(this.data.x), y = number(this.data.y), config = this.sizeConfig();
    const w = number(this.data.w, config.width.fallback), h = number(this.data.h, config.height.fallback);
    const angle = number(this.data.angle) * Math.PI / 180;
    const halfWidth = Math.abs(Math.cos(angle)) * w / 2 + Math.abs(Math.sin(angle)) * h / 2;
    const halfHeight = Math.abs(Math.sin(angle)) * w / 2 + Math.abs(Math.cos(angle)) * h / 2;
    return { left: x - halfWidth, top: y - halfHeight, right: x + halfWidth, bottom: y + halfHeight };
  }

  inspectorFields() {
    const config = this.sizeConfig();
    return [
      field("Ширина, px", "w", number(this.data.w, config.width.fallback), config.width.min, config.width.max),
      field("Высота, px", "h", number(this.data.h, config.height.fallback), config.height.min, config.height.max),
    ];
  }

  resizeHandle() {
    const config = this.sizeConfig(), w = number(this.data.w, config.width.fallback), h = number(this.data.h, config.height.fallback);
    const angle = number(this.data.angle) * Math.PI / 180;
    return cleanPoint(
      number(this.data.x) + Math.cos(angle) * w / 2 - Math.sin(angle) * h / 2,
      number(this.data.y) + Math.sin(angle) * w / 2 + Math.cos(angle) * h / 2,
    );
  }

  resizeHandles() {
    const config = this.sizeConfig();
    return rectangularResizeHandles(
      number(this.data.x),
      number(this.data.y),
      number(this.data.w, config.width.fallback),
      number(this.data.h, config.height.fallback),
      number(this.data.angle),
    );
  }

  resize({ point, original, proportional, handle = "resize-se" }: ResizeContext) {
    const config = this.sizeConfig(), angle = number(original.angle) * Math.PI / 180;
    const dx = point.x - number(original.x), dy = point.y - number(original.y);
    const localX = Math.cos(angle) * dx + Math.sin(angle) * dy;
    const localY = -Math.sin(angle) * dx + Math.cos(angle) * dy;
    const originalWidth = number(original.w, config.width.fallback), originalHeight = number(original.h, config.height.fallback);
    const direction = handle.slice("resize-".length);
    const horizontal = direction.includes("e") ? 1 : direction.includes("w") ? -1 : 0;
    const vertical = direction.includes("s") ? 1 : direction.includes("n") ? -1 : 0;
    let width = horizontal ? horizontal * (localX + horizontal * originalWidth / 2) : originalWidth;
    let height = vertical ? vertical * (localY + vertical * originalHeight / 2) : originalHeight;
    if (proportional) {
      const widthFactor = horizontal ? width / originalWidth : 0;
      const heightFactor = vertical ? height / originalHeight : 0;
      const factor = horizontal && vertical
        ? (Math.abs(widthFactor - 1) >= Math.abs(heightFactor - 1) ? widthFactor : heightFactor)
        : horizontal ? widthFactor : heightFactor;
      const minFactor = Math.max(config.width.min / originalWidth, config.height.min / originalHeight);
      const maxFactor = Math.min(config.width.max / originalWidth, config.height.max / originalHeight);
      width = originalWidth * Math.min(maxFactor, Math.max(minFactor, factor));
      height = originalHeight * Math.min(maxFactor, Math.max(minFactor, factor));
    } else {
      width = clampNumber(width, config.width.min, config.width.max);
      height = clampNumber(height, config.height.min, config.height.max);
    }
    const centerLocalX = horizontal ? horizontal * (width - originalWidth) / 2 : 0;
    const centerLocalY = vertical ? vertical * (height - originalHeight) / 2 : 0;
    this.data.x = cleanNumber(number(original.x) + Math.cos(angle) * centerLocalX - Math.sin(angle) * centerLocalY);
    this.data.y = cleanNumber(number(original.y) + Math.sin(angle) * centerLocalX + Math.cos(angle) * centerLocalY);
    this.data.w = cleanNumber(width);
    this.data.h = cleanNumber(height);
    return true;
  }
}

export class FrameEntity extends RectangularEntity {
  protected sizeConfig() { return { width: { fallback: 720, min: 240, max: 2400 }, height: { fallback: 460, min: 180, max: 1600 } }; }
}

export class TaskCardEntity extends RectangularEntity {
  protected sizeConfig() { return { width: { fallback: 720, min: 320, max: 2400 }, height: { fallback: 180, min: 120, max: 720 } }; }
}

export class TaskSolutionEntity extends RectangularEntity {
  protected sizeConfig() { return { width: { fallback: 1080, min: 720, max: 2400 }, height: { fallback: 680, min: 480, max: 4800 } }; }

  inspectorFields() {
    const width = number(this.data.w, 1080), height = number(this.data.h, 680);
    const layout = normalizeTaskSolutionLayout(this.data.solutionLayout, width, height);
    return [
      ...super.inspectorFields(),
      field("Ширина «Дано / Найти», px", "givenWidth", layout.givenWidth, 190, Math.max(190, width - 430)),
      field("Ширина «СИ», px", "siWidth", layout.siWidth, 170, Math.max(170, width - layout.givenWidth - 260)),
      field("Высота «Дано», px", "givenHeight", layout.givenHeight, 170, Math.max(170, height - 150)),
      field("Область «Ответ», px", "answerHeight", layout.answerHeight, 140, Math.max(140, height - 230)),
    ];
  }

  applyNumericProperty(property: string, value: number) {
    if (!["givenWidth", "siWidth", "givenHeight", "answerHeight"].includes(property)) {
      const changed = super.applyNumericProperty(property, value);
      if (changed) this.normalizeLayout();
      return changed;
    }
    const descriptor = this.inspectorFields().find((item) => item.property === property);
    if (!descriptor || !Number.isFinite(value)) return false;
    const layout = normalizeTaskSolutionLayout(this.data.solutionLayout, number(this.data.w, 1080), number(this.data.h, 680));
    (layout as unknown as Record<string, number>)[property] = clampNumber(value, descriptor.min, descriptor.max);
    this.data.solutionLayout = normalizeTaskSolutionLayout(layout, number(this.data.w, 1080), number(this.data.h, 680));
    return true;
  }

  resize(context: ResizeContext) {
    const resized = super.resize(context);
    if (resized) this.normalizeLayout();
    return resized;
  }

  private normalizeLayout() {
    this.data.solutionLayout = normalizeTaskSolutionLayout(this.data.solutionLayout, number(this.data.w, 1080), number(this.data.h, 680));
  }
}

export class BlockEntity extends RectangularEntity {
  protected sizeConfig() { return { width: { fallback: 170, min: 20, max: 1300 }, height: { fallback: 105, min: 20, max: 900 } }; }
  get capabilities(): EntityCapabilities { return { ...super.capabilities, rotatable: true }; }
  inspectorFields() { return [...super.inspectorFields(), ...dynamicBodyFields(this.data)]; }
}

export abstract class RadialEntity extends PhysicsEntity {
  protected radiusConfig() { return { fallback: 58, min: 18, max: 180 }; }
  get capabilities(): EntityCapabilities { return { movable: true, resizable: true, rotatable: false, scalable: false }; }

  bounds(): Bounds {
    const x = number(this.data.x), y = number(this.data.y), r = number(this.data.r, this.radiusConfig().fallback);
    return { left: x - r, top: y - r, right: x + r, bottom: y + r };
  }

  inspectorFields() {
    const config = this.radiusConfig();
    return [field("Радиус, px", "r", number(this.data.r, config.fallback), config.min, config.max)];
  }

  resizeHandle() {
    const r = number(this.data.r, this.radiusConfig().fallback) / Math.SQRT2;
    return cleanPoint(number(this.data.x) + r, number(this.data.y) + r);
  }

  resizeHandles() {
    const bounds = this.bounds();
    return rectangularResizeHandles(
      (bounds.left + bounds.right) / 2,
      (bounds.top + bounds.bottom) / 2,
      bounds.right - bounds.left,
      bounds.bottom - bounds.top,
      0,
    );
  }

  resize({ point }: ResizeContext) {
    const config = this.radiusConfig();
    this.data.r = clampNumber(Math.hypot(point.x - number(this.data.x), point.y - number(this.data.y)), config.min, config.max);
    return true;
  }
}

export class BallEntity extends RadialEntity {
  inspectorFields() { return [...super.inspectorFields(), ...dynamicBodyFields(this.data)]; }
}

export class PulleyEntity extends RadialEntity {
  protected radiusConfig() { return { fallback: 55, min: 18, max: 180 }; }
  inspectorFields() { return [...super.inspectorFields(), ...(this.data.movable ? dynamicBodyFields(this.data, "Масса блока, кг") : [])]; }
}

export class SegmentEntity extends PhysicsEntity {
  bounds(): Bounds {
    const x1 = number(this.data.x1), y1 = number(this.data.y1), x2 = number(this.data.x2), y2 = number(this.data.y2);
    return { left: Math.min(x1, x2), top: Math.min(y1, y2), right: Math.max(x1, x2), bottom: Math.max(y1, y2) };
  }

  translateEnd(dx: number, dy: number) {
    this.data.x2 = number(this.data.x2) + dx;
    this.data.y2 = number(this.data.y2) + dy;
  }

  translate(dx: number, dy: number) {
    this.data.x1 = number(this.data.x1) + dx;
    this.data.y1 = number(this.data.y1) + dy;
    this.translateEnd(dx, dy);
  }
}

export class ForceEntity extends SegmentEntity {}

export class RopeEntity extends SegmentEntity {
  inspectorFields() { return [field("Длина нити, px", "restLength", number(this.data.restLength, this.length()), 1, 3000)]; }
  private length() { return Math.hypot(number(this.data.x2) - number(this.data.x1), number(this.data.y2) - number(this.data.y1)); }
}

export class SpringEntity extends SegmentEntity {
  inspectorFields() {
    const length = Math.hypot(number(this.data.x2) - number(this.data.x1), number(this.data.y2) - number(this.data.y1));
    return [field("Жёсткость k, Н/м", "stiffness", number(this.data.stiffness, 20), 1, 300), field("Длина покоя, px", "restLength", number(this.data.restLength, length), 1, 1000)];
  }
}

export class PathEntity extends PhysicsEntity {
  bounds(): Bounds {
    const points = this.data.points || [];
    if (!points.length) return { left: 0, top: 0, right: 0, bottom: 0 };
    return {
      left: Math.min(...points.map((point) => point.x)),
      top: Math.min(...points.map((point) => point.y)),
      right: Math.max(...points.map((point) => point.x)),
      bottom: Math.max(...points.map((point) => point.y)),
    };
  }

  translate(dx: number, dy: number) {
    this.data.points = (this.data.points || []).map((point) => ({ x: point.x + dx, y: point.y + dy }));
  }
}

export class SurfaceEntity extends PhysicsEntity {
  get capabilities(): EntityCapabilities { return { movable: true, resizable: true, rotatable: true, scalable: false }; }

  bounds(): Bounds {
    const x = number(this.data.x), y = number(this.data.y), w = number(this.data.w, 330), angle = number(this.data.angle) * Math.PI / 180;
    const dx = Math.cos(angle) * w / 2, dy = Math.sin(angle) * w / 2;
    return { left: Math.min(x - dx, x + dx), top: Math.min(y - dy, y + dy) - 18, right: Math.max(x - dx, x + dx), bottom: Math.max(y - dy, y + dy) + 18 };
  }

  inspectorFields() {
    return [
      field("Длина, px", "w", number(this.data.w, 330), 60, 1600),
      field("Трение скольжения μₖ", "friction", number(this.data.friction), 0, 2, .05),
      field("Трение покоя μₛ", "staticFriction", number(this.data.staticFriction, number(this.data.friction) * 1.25), 0, 3, .05),
      field("Угол, °", "angle", number(this.data.angle), -75, 75),
    ];
  }

  resizeHandle() {
    const angle = number(this.data.angle) * Math.PI / 180, half = number(this.data.w, 330) / 2;
    return cleanPoint(number(this.data.x) + Math.cos(angle) * half, number(this.data.y) + Math.sin(angle) * half);
  }

  resizeHandles(): ResizeHandlePoint[] {
    const point = this.resizeHandle();
    return [{ point, handle: "resize-e" }];
  }

  resize({ point, original }: ResizeContext) {
    const angle = number(original.angle) * Math.PI / 180;
    const projected = Math.abs((point.x - number(original.x)) * Math.cos(angle) + (point.y - number(original.y)) * Math.sin(angle));
    this.data.w = clampNumber(projected * 2, 60, 1600);
    return true;
  }

  protected normalizeAfterPropertyChange() {
    const kinetic = Math.max(0, number(this.data.friction));
    this.data.staticFriction = Math.max(kinetic, number(this.data.staticFriction, kinetic));
  }
}

export class ContainerEntity extends RectangularEntity {
  protected sizeConfig() { return { width: { fallback: 280, min: 120, max: 1200 }, height: { fallback: 170, min: 90, max: 800 } }; }
  bounds(): Bounds {
    const bounds = super.bounds();
    return { ...bounds, bottom: bounds.bottom + 42 };
  }
  inspectorFields() { return [...super.inspectorFields(), field("Температура, °C", "temperature", number(this.data.temperature, 20), -50, 200)]; }
}

export class AxesEntity extends RectangularEntity {
  protected sizeConfig() { return { width: { fallback: 220, min: 80, max: 1200 }, height: { fallback: 160, min: 80, max: 900 } }; }
}

export abstract class ScaledSymbolEntity extends PhysicsEntity {
  protected abstract intrinsicBounds(): Bounds;
  get capabilities(): EntityCapabilities { return { movable: true, resizable: true, rotatable: false, scalable: true }; }

  bounds(): Bounds {
    const x = number(this.data.x), y = number(this.data.y), scale = number(this.data.scale, 1), bounds = this.intrinsicBounds();
    return { left: x + bounds.left * scale, top: y + bounds.top * scale, right: x + bounds.right * scale, bottom: y + bounds.bottom * scale };
  }

  inspectorFields() { return [field("Масштаб", "scale", number(this.data.scale, 1), .5, 3, .05)]; }

  resizeHandle() {
    const bounds = this.bounds();
    return cleanPoint(bounds.right, bounds.bottom);
  }

  resize({ point }: ResizeContext) {
    const intrinsic = this.intrinsicBounds();
    const baseDistance = Math.hypot(intrinsic.right, intrinsic.bottom) || 1;
    this.data.scale = clampNumber(Math.hypot(point.x - number(this.data.x), point.y - number(this.data.y)) / baseDistance, .5, 3);
    return true;
  }
}

export class DipoleEntity extends ScaledSymbolEntity {
  protected intrinsicBounds(): Bounds { return { left: -84, top: -42, right: 84, bottom: 42 }; }
}

export class AtomEntity extends ScaledSymbolEntity {
  protected intrinsicBounds(): Bounds { return { left: -72, top: -72, right: 72, bottom: 104 }; }
  inspectorFields() {
    return [...super.inspectorFields(), field("Протоны", "protons", number(this.data.protons, 1), 1, 118), field("Нейтроны", "neutrons", number(this.data.neutrons), 0, 180), field("Электроны", "electrons", number(this.data.electrons, 1), 0, 118)];
  }
}

/** Слой рукописи: границы задают `w` и `h`, масштаб — `scale` (штрихи хранятся относительно центра). */
export class InkGroupEntity extends ScaledSymbolEntity {
  protected intrinsicBounds(): Bounds {
    const w = number(this.data.w, 80) / 2, h = number(this.data.h, 40) / 2;
    return { left: -w, top: -h, right: w, bottom: h };
  }
  inspectorFields() { return [field("Масштаб", "scale", number(this.data.scale, 1), .25, 4, .05)]; }
  resize({ point }: ResizeContext) {
    const intrinsic = this.intrinsicBounds();
    const baseDistance = Math.hypot(intrinsic.right, intrinsic.bottom) || 1;
    this.data.scale = clampNumber(Math.hypot(point.x - number(this.data.x), point.y - number(this.data.y)) / baseDistance, .25, 4);
    return true;
  }
}

export class OrbitEntity extends ScaledSymbolEntity {
  protected intrinsicBounds(): Bounds { return { left: -112, top: -112, right: 112, bottom: 140 }; }
}

export class FormulaEntity extends PhysicsEntity {
  bounds(): Bounds {
    const x = number(this.data.x), y = number(this.data.y);
    const fallback = estimateFormulaSize(this.data.text);
    const measuredWidth = number(this.data.w);
    const measuredHeight = number(this.data.h);
    const width = measuredWidth > 0 ? measuredWidth : fallback.width;
    const height = measuredHeight > 0 ? measuredHeight : fallback.height;
    return { left: x, top: y - height, right: x + width, bottom: y };
  }
}

export const BOARD_TEXT_LIMIT = 600;
export const TEXT_FONT_SIZE = 25;
export const TEXT_PAD_X = 12;
export const TEXT_PAD_Y = 10;
export const TEXT_MIN_WIDTH = 48;
export const TEXT_MAX_WIDTH = 1600;
export const TEXT_MIN_HEIGHT = 36;
export const TEXT_MAX_HEIGHT = 1200;

/** Размер текстовой рамки. Без записанных `w`/`h` совпадает со старой однострочной оценкой. */
export function textBoxSize(text: string | undefined, w?: number, h?: number) {
  return {
    w: w && w > 0 ? w : Math.max(90, (text || "").length * TEXT_FONT_SIZE * .62),
    h: h && h > 0 ? h : TEXT_FONT_SIZE + TEXT_PAD_Y * 2,
  };
}

/** Рамка текста: `(x, y)` остаётся прежней точкой у левого края строки, чтобы старые подписи не сдвигались. */
export function textBox(object: BoardObject): Bounds {
  const size = textBoxSize(object.text, object.w, object.h);
  const left = number(object.x) - TEXT_PAD_X;
  const top = number(object.y) - TEXT_FONT_SIZE - TEXT_PAD_Y;
  return { left, top, right: left + size.w, bottom: top + size.h };
}

export class TextEntity extends PhysicsEntity {
  get capabilities(): EntityCapabilities {
    return { movable: true, resizable: true, rotatable: false, scalable: false };
  }

  bounds(): Bounds {
    return textBox(this.data);
  }

  resizeHandles() {
    const box = this.bounds();
    return rectangularResizeHandles((box.left + box.right) / 2, (box.top + box.bottom) / 2, box.right - box.left, box.bottom - box.top, 0);
  }

  resize({ point, original, proportional, handle = "resize-se" }: ResizeContext) {
    const size = textBoxSize(original.text, original.w, original.h);
    const left = number(original.x) - TEXT_PAD_X;
    const top = number(original.y) - TEXT_FONT_SIZE - TEXT_PAD_Y;
    const centerX = left + size.w / 2;
    const centerY = top + size.h / 2;
    const localX = point.x - centerX;
    const localY = point.y - centerY;
    const direction = handle.slice("resize-".length);
    const horizontal = direction.includes("e") ? 1 : direction.includes("w") ? -1 : 0;
    const vertical = direction.includes("s") ? 1 : direction.includes("n") ? -1 : 0;
    let width = horizontal ? horizontal * (localX + horizontal * size.w / 2) : size.w;
    let height = vertical ? vertical * (localY + vertical * size.h / 2) : size.h;
    if (proportional) {
      const widthFactor = horizontal ? width / size.w : 0;
      const heightFactor = vertical ? height / size.h : 0;
      const factor = horizontal && vertical
        ? (Math.abs(widthFactor - 1) >= Math.abs(heightFactor - 1) ? widthFactor : heightFactor)
        : horizontal ? widthFactor : heightFactor;
      const minFactor = Math.max(TEXT_MIN_WIDTH / size.w, TEXT_MIN_HEIGHT / size.h);
      const maxFactor = Math.min(TEXT_MAX_WIDTH / size.w, TEXT_MAX_HEIGHT / size.h);
      const scale = Math.min(maxFactor, Math.max(minFactor, factor));
      width = size.w * scale;
      height = size.h * scale;
    } else {
      width = clampNumber(width, TEXT_MIN_WIDTH, TEXT_MAX_WIDTH);
      height = clampNumber(height, TEXT_MIN_HEIGHT, TEXT_MAX_HEIGHT);
    }
    const nextLeft = centerX + (horizontal ? horizontal * (width - size.w) / 2 : 0) - width / 2;
    const nextTop = centerY + (vertical ? vertical * (height - size.h) / 2 : 0) - height / 2;
    this.data.w = cleanNumber(width);
    this.data.h = cleanNumber(height);
    this.data.x = cleanNumber(nextLeft + TEXT_PAD_X);
    this.data.y = cleanNumber(nextTop + TEXT_FONT_SIZE + TEXT_PAD_Y);
    if (horizontal) this.data.textFixedWidth = true;
    return true;
  }
}

export function createPhysicsEntity(object: BoardObject): PhysicsEntity {
  switch (object.kind) {
    case "frame": return new FrameEntity(object);
    case "task-card": return new TaskCardEntity(object);
    case "solution-template": return new TaskSolutionEntity(object);
    case "block": return new BlockEntity(object);
    case "ball": return new BallEntity(object);
    case "pulley": return new PulleyEntity(object);
    case "vector": return new ForceEntity(object);
    case "rope": return new RopeEntity(object);
    case "spring": return new SpringEntity(object);
    case "path": return new PathEntity(object);
    case "surface": return new SurfaceEntity(object);
    case "axes": return new AxesEntity(object);
    case "container": return new ContainerEntity(object);
    case "dipole": return new DipoleEntity(object);
    case "atom": return new AtomEntity(object);
    case "ink-group": return new InkGroupEntity(object);
    case "orbit": return new OrbitEntity(object);
    case "formula": return new FormulaEntity(object);
    case "text": return new TextEntity(object);
    default: return assertNever(object.kind);
  }
}

function rectangularResizeHandles(x: number, y: number, width: number, height: number, angleDegrees: number): ResizeHandlePoint[] {
  const angle = angleDegrees * Math.PI / 180;
  const rotate = (localX: number, localY: number): Point => cleanPoint(
    x + Math.cos(angle) * localX - Math.sin(angle) * localY,
    y + Math.sin(angle) * localX + Math.cos(angle) * localY,
  );
  const halfWidth = width / 2, halfHeight = height / 2;
  return [
    { point: rotate(0, -halfHeight), handle: "resize-n" },
    { point: rotate(halfWidth, -halfHeight), handle: "resize-ne" },
    { point: rotate(halfWidth, 0), handle: "resize-e" },
    { point: rotate(halfWidth, halfHeight), handle: "resize-se" },
    { point: rotate(0, halfHeight), handle: "resize-s" },
    { point: rotate(-halfWidth, halfHeight), handle: "resize-sw" },
    { point: rotate(-halfWidth, 0), handle: "resize-w" },
    { point: rotate(-halfWidth, -halfHeight), handle: "resize-nw" },
  ];
}

export class PhysicsScene {
  public objects: BoardObject[];

  constructor(objects: BoardObject[]) {
    this.objects = objects;
  }

  entity(object: BoardObject) {
    return createPhysicsEntity(object);
  }

  get(id: string | null | undefined) { return this.objects.find((object) => object.id === id); }
  isBody(object: BoardObject | undefined): object is BoardObject { return Boolean(object && ["block", "ball"].includes(object.kind)); }

  belongsToFrame(object: BoardObject, frameId: string) {
    return hasAncestor(this.objects, object, frameId);
  }

  frameOf(object: BoardObject | undefined) {
    if (!object) return undefined;
    if (object.kind === "frame") return object;
    return this.objects.find((candidate) => candidate.kind === "frame" && this.belongsToFrame(object, candidate.id));
  }

  descendants(frameId: string) { return this.objects.filter((object) => this.belongsToFrame(object, frameId)); }
  forcesFor(bodyId: string) { return this.objects.filter((object) => object.kind === "vector" && object.parentId === bodyId); }
  springsFor(bodyId: string) { return this.objects.filter((object) => object.kind === "spring" && object.targetId === bodyId); }
  ropesFor(bodyId: string) { return this.objects.filter((object) => object.kind === "rope" && (object.sourceId === bodyId || object.targetId === bodyId)); }

  setColor(ids: Iterable<string>, color: string) {
    const selected = new Set(ids);
    for (const object of this.objects) {
      if (!selected.has(object.id)) continue;
      object.color = ["vector", "formula", "text", "task-card", "solution-template", "ink-group"].includes(object.kind) ? "#ffffff" : color;
    }
  }

  remove(ids: Set<string>) {
    const expanded = new Set(ids);
    for (const object of this.objects) {
      if ([...expanded].some((id) => object.parentId === id || this.belongsToFrame(object, id))) expanded.add(object.id);
    }
    for (const object of this.objects) {
      if (object.kind === "spring" && object.targetId && expanded.has(object.targetId)) expanded.add(object.id);
      if (object.kind === "rope" && ((object.sourceId && expanded.has(object.sourceId)) || (object.targetId && expanded.has(object.targetId)))) expanded.add(object.id);
      if (object.kind === "rope" && object.pulleyId && expanded.has(object.pulleyId)) object.pulleyId = undefined;
    }
    this.objects = this.objects.filter((object) => !expanded.has(object.id));
    return this.objects;
  }

  surfacesFor(body: BoardObject) {
    const frame = this.frameOf(body);
    return this.objects.filter((item) => {
      if (item.kind !== "surface") return false;
      if (frame) return this.belongsToFrame(item, frame.id);
      return item.id === body.parentId || item.parentId === body.parentId;
    });
  }

  nearestSurfaceSupport(body: BoardObject, point: Point, maxDistance = SURFACE_SNAP_DISTANCE) {
    let nearest: SurfaceSupport | null = null;
    for (const surface of this.surfacesFor(body)) {
      const support = supportOnSurface(body, surface, point);
      if (!support || support.distance > maxDistance) continue;
      if (!nearest || support.distance < nearest.distance) nearest = support;
    }
    return nearest;
  }

  attachBodyToSurface(body: BoardObject, point: Point, maxDistance = SURFACE_SNAP_DISTANCE) {
    const support = this.nearestSurfaceSupport(body, point, maxDistance);
    if (support) {
      body.parentId = support.surfaceId;
      return support;
    }
    const parent = this.get(body.parentId);
    if (parent?.kind === "surface") body.parentId = parent.parentId;
    return { x: point.x, y: point.y, angle: 0 };
  }

  adoptBodiesSittingOn(surface: BoardObject) {
    const frame = this.frameOf(surface);
    for (const body of this.objects) {
      if (!this.isBody(body) || body.parentId === surface.id) continue;
      if (this.get(body.parentId)?.kind === "surface") continue;
      const sameHost = frame ? this.belongsToFrame(body, frame.id) : body.parentId === surface.parentId;
      if (!sameHost) continue;
      const point = { x: number(body.x), y: number(body.y) };
      const support = supportOnSurface(body, surface, point);
      if (support && support.distance <= SURFACE_SIT_DISTANCE) body.parentId = surface.id;
    }
  }

  translate(ids: Iterable<string>, dx: number, dy: number) {
    const selected = new Set(ids);
    for (const id of selected) {
      const object = this.get(id);
      if (!object) continue;
      const entity = this.entity(object);
      if (object.kind === "vector" && this.isBody(this.get(object.parentId))) (entity as SegmentEntity).translateEnd(dx, dy);
      else entity.translate(dx, dy);
      if (object.kind === "frame" || object.kind === "task-card" || object.kind === "solution-template") {
        for (const child of this.descendants(object.id)) this.entity(child).translate(dx, dy);
      } else if (object.kind === "surface") {
        this.adoptBodiesSittingOn(object);
        for (const body of this.objects) {
          if (!this.isBody(body) || body.parentId !== object.id || selected.has(body.id)) continue;
          this.entity(body).translate(dx, dy);
          this.translateBodyAttachments(body, dx, dy);
          for (const layer of this.objects) if (layer.kind === "ink-group" && layer.parentId === body.id) this.entity(layer).translate(dx, dy);
        }
      } else if (["block", "ball"].includes(object.kind)) {
        this.translateBodyAttachments(object, dx, dy);
      }
      // Слои рукописи, прикреплённые к объекту, двигаются вместе с ним (у контейнеров это уже учтено выше).
      if (!["frame", "task-card", "solution-template", "ink-group"].includes(object.kind)) {
        for (const layer of this.objects) if (layer.kind === "ink-group" && layer.parentId === object.id) this.entity(layer).translate(dx, dy);
      }
    }
  }

  private translateBodyAttachments(body: BoardObject, dx: number, dy: number) {
    for (const force of this.forcesFor(body.id)) this.entity(force).translate(dx, dy);
    for (const spring of this.springsFor(body.id)) (this.entity(spring) as SegmentEntity).translateEnd(dx, dy);
    for (const rope of this.ropesFor(body.id)) {
      const ropeEntity = this.entity(rope) as SegmentEntity;
      if (rope.sourceId === body.id) {
        rope.x1 = number(rope.x1) + dx;
        rope.y1 = number(rope.y1) + dy;
      }
      if (rope.targetId === body.id) ropeEntity.translateEnd(dx, dy);
    }
  }

  inside(bounds: Bounds, frameId?: string) {
    return this.objects.filter((object) => {
      if (object.kind === "frame" || (frameId && !this.belongsToFrame(object, frameId))) return false;
      const box = this.entity(object).bounds();
      return box.left >= bounds.left && box.right <= bounds.right && box.top >= bounds.top && box.bottom <= bounds.bottom;
    });
  }

  validateForces() {
    const bodies = new Set(this.objects.filter((object) => ["block", "ball"].includes(object.kind)).map((object) => object.id));
    this.objects = this.objects.filter((object) => object.kind !== "vector" || Boolean(object.parentId && bodies.has(object.parentId)));
    return this.objects;
  }
}
