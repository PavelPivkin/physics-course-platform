export type Point = { x: number; y: number };
export type Bounds = { left: number; top: number; right: number; bottom: number };
export type ComputedForceVector = { bodyId: string; kind: "normal" | "friction"; origin: Point; direction: Point; magnitude: number };
export type BodyTelemetry = { bodyId: string; origin: Point; velocity: Point; acceleration: Point; resultantForce: Point };
export type ForceRole = "external" | "gravity";
export type ObjectKind = "frame" | "block" | "ball" | "pulley" | "vector" | "rope" | "path" | "formula" | "text" | "surface" | "spring" | "dipole" | "atom" | "orbit" | "container";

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
  pulleyId?: string;
  movable?: boolean;
  temperature?: number;
  velocity?: Point;
  protons?: number;
  neutrons?: number;
  electrons?: number;
};

const number = (value: number | undefined, fallback = 0) => Number.isFinite(value) ? value as number : fallback;

export abstract class PhysicsEntity {
  public readonly data: BoardObject;

  constructor(data: BoardObject) {
    this.data = data;
  }

  get id() { return this.data.id; }
  get parentId() { return this.data.parentId; }
  abstract bounds(): Bounds;

  translate(dx: number, dy: number) {
    this.data.x = number(this.data.x) + dx;
    this.data.y = number(this.data.y) + dy;
  }
}

export class FrameEntity extends PhysicsEntity {
  bounds(): Bounds {
    const x = number(this.data.x), y = number(this.data.y), w = number(this.data.w, 720), h = number(this.data.h, 460);
    return { left: x - w / 2, top: y - h / 2, right: x + w / 2, bottom: y + h / 2 };
  }
}

export class BodyEntity extends PhysicsEntity {
  bounds(): Bounds {
    const x = number(this.data.x), y = number(this.data.y);
    if (this.data.kind === "ball" || this.data.kind === "pulley") {
      const r = number(this.data.r, 58);
      return { left: x - r, top: y - r, right: x + r, bottom: y + r };
    }
    const w = number(this.data.w, 170), h = number(this.data.h, 105);
    const angle = number(this.data.angle) * Math.PI / 180;
    const halfWidth = Math.abs(Math.cos(angle)) * w / 2 + Math.abs(Math.sin(angle)) * h / 2;
    const halfHeight = Math.abs(Math.sin(angle)) * w / 2 + Math.abs(Math.cos(angle)) * h / 2;
    return { left: x - halfWidth, top: y - halfHeight, right: x + halfWidth, bottom: y + halfHeight };
  }
}

export class ForceEntity extends PhysicsEntity {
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

export class GenericEntity extends PhysicsEntity {
  bounds(): Bounds {
    const x = number(this.data.x), y = number(this.data.y), w = number(this.data.w, 120), h = number(this.data.h, 80);
    return { left: x - w / 2, top: y - h / 2, right: x + w / 2, bottom: y + h / 2 };
  }
}

export class PhysicsScene {
  public objects: BoardObject[];

  constructor(objects: BoardObject[]) {
    this.objects = objects;
  }

  entity(object: BoardObject) {
    if (object.kind === "frame") return new FrameEntity(object);
    if (["block", "ball", "pulley"].includes(object.kind)) return new BodyEntity(object);
    if (["vector", "rope", "spring"].includes(object.kind)) return new ForceEntity(object);
    if (object.kind === "path") return new PathEntity(object);
    return new GenericEntity(object);
  }

  get(id: string | null | undefined) { return this.objects.find((object) => object.id === id); }
  isBody(object: BoardObject | undefined): object is BoardObject { return Boolean(object && ["block", "ball"].includes(object.kind)); }

  belongsToFrame(object: BoardObject, frameId: string) {
    let parentId = object.parentId;
    const seen = new Set<string>();
    while (parentId && !seen.has(parentId)) {
      if (parentId === frameId) return true;
      seen.add(parentId);
      parentId = this.get(parentId)?.parentId;
    }
    return false;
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
      object.color = ["vector", "formula", "text"].includes(object.kind) ? "#ffffff" : color;
    }
  }

  remove(ids: Set<string>) {
    const expanded = new Set(ids);
    for (const object of this.objects) {
      if ([...ids].some((id) => object.parentId === id || this.belongsToFrame(object, id))) expanded.add(object.id);
      if (object.kind === "spring" && object.targetId && ids.has(object.targetId)) expanded.add(object.id);
      if (object.kind === "rope" && ((object.sourceId && ids.has(object.sourceId)) || (object.targetId && ids.has(object.targetId)))) expanded.add(object.id);
      if (object.kind === "rope" && object.pulleyId && ids.has(object.pulleyId)) object.pulleyId = undefined;
    }
    this.objects = this.objects.filter((object) => !expanded.has(object.id));
    return this.objects;
  }

  translate(ids: Iterable<string>, dx: number, dy: number) {
    const selected = new Set(ids);
    for (const id of selected) {
      const object = this.get(id);
      if (!object) continue;
      const entity = this.entity(object);
      if (object.kind === "vector" && this.isBody(this.get(object.parentId))) (entity as ForceEntity).translateEnd(dx, dy);
      else entity.translate(dx, dy);
      if (object.kind === "frame") {
        for (const child of this.descendants(object.id)) this.entity(child).translate(dx, dy);
      } else if (["block", "ball"].includes(object.kind)) {
        for (const force of this.forcesFor(object.id)) this.entity(force).translate(dx, dy);
        for (const spring of this.springsFor(object.id)) (this.entity(spring) as ForceEntity).translateEnd(dx, dy);
        for (const rope of this.ropesFor(object.id)) {
          const ropeEntity = this.entity(rope) as ForceEntity;
          if (rope.sourceId === object.id) {
            rope.x1 = number(rope.x1) + dx;
            rope.y1 = number(rope.y1) + dy;
          }
          if (rope.targetId === object.id) ropeEntity.translateEnd(dx, dy);
        }
      }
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
