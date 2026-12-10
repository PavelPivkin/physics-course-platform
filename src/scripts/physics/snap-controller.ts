import { PhysicsScene, type Bounds } from "./model.ts";

export type SnapGuide = {
  axis: "x" | "y";
  position: number;
  from: number;
  to: number;
  source: "grid" | "object";
};

export type SnapResult = {
  dx: number;
  dy: number;
  guides: SnapGuide[];
};

type Alignment = {
  correction: number;
  distance: number;
  position: number;
  source: "grid" | "object";
  target?: Bounds;
};

const SNAPPABLE_KINDS = new Set(["frame", "task-card", "solution-template", "block", "ball", "pulley", "formula", "text", "surface", "axes", "dipole", "atom", "orbit", "container"]);
const centerX = (bounds: Bounds) => (bounds.left + bounds.right) / 2;
const centerY = (bounds: Bounds) => (bounds.top + bounds.bottom) / 2;
const translateBounds = (bounds: Bounds, dx: number, dy: number): Bounds => ({ left: bounds.left + dx, top: bounds.top + dy, right: bounds.right + dx, bottom: bounds.bottom + dy });
const intervalGap = (a1: number, a2: number, b1: number, b2: number) => Math.max(0, Math.max(a1, b1) - Math.min(a2, b2));

export class SnapController {
  private readonly gridSize: number;
  private readonly proximity: number;

  constructor(gridSize = 12, proximity = 160) {
    this.gridSize = gridSize;
    this.proximity = proximity;
  }

  snapTranslation(scene: PhysicsScene, movingIds: Iterable<string>, dx: number, dy: number, threshold = 8): SnapResult {
    const moving = [...movingIds].flatMap((id) => scene.get(id) || []);
    if (!moving.length) return { dx, dy, guides: [] };
    const movingBounds = unionBounds(moving.map((object) => scene.entity(object).bounds()));
    const affected = this.affectedIds(scene, moving.map((object) => object.id));
    const candidates = scene.objects
      .filter((object) => !affected.has(object.id) && SNAPPABLE_KINDS.has(object.kind))
      .map((object) => scene.entity(object).bounds());

    const raw = translateBounds(movingBounds, dx, dy);
    const xAlignment = this.bestXAlignment(raw, candidates, threshold);
    const snappedDx = dx + (xAlignment?.correction || 0);
    const afterX = translateBounds(movingBounds, snappedDx, dy);
    const yAlignment = this.bestYAlignment(afterX, candidates, threshold);
    const snappedDy = dy + (yAlignment?.correction || 0);
    const snapped = translateBounds(movingBounds, snappedDx, snappedDy);
    const guides: SnapGuide[] = [];

    if (xAlignment) {
      guides.push({
        axis: "x",
        position: xAlignment.position,
        from: xAlignment.target ? Math.min(snapped.top, xAlignment.target.top) : snapped.top - 32,
        to: xAlignment.target ? Math.max(snapped.bottom, xAlignment.target.bottom) : snapped.bottom + 32,
        source: xAlignment.source,
      });
    }
    if (yAlignment) {
      guides.push({
        axis: "y",
        position: yAlignment.position,
        from: yAlignment.target ? Math.min(snapped.left, yAlignment.target.left) : snapped.left - 32,
        to: yAlignment.target ? Math.max(snapped.right, yAlignment.target.right) : snapped.right + 32,
        source: yAlignment.source,
      });
    }
    return { dx: snappedDx, dy: snappedDy, guides };
  }

  private bestXAlignment(bounds: Bounds, candidates: Bounds[], threshold: number) {
    let best = this.gridAlignment(centerX(bounds), threshold);
    const anchors = [bounds.left, centerX(bounds), bounds.right];
    for (const target of candidates) {
      if (intervalGap(bounds.top, bounds.bottom, target.top, target.bottom) > this.proximity) continue;
      for (const anchor of anchors) for (const targetAnchor of [target.left, centerX(target), target.right]) {
        const correction = targetAnchor - anchor, distance = Math.abs(correction);
        if (distance <= threshold && (!best || distance < best.distance || distance === best.distance && best.source === "grid")) {
          best = { correction, distance, position: targetAnchor, source: "object", target };
        }
      }
    }
    return best;
  }

  private bestYAlignment(bounds: Bounds, candidates: Bounds[], threshold: number) {
    let best = this.gridAlignment(centerY(bounds), threshold);
    const anchors = [bounds.top, centerY(bounds), bounds.bottom];
    for (const target of candidates) {
      if (intervalGap(bounds.left, bounds.right, target.left, target.right) > this.proximity) continue;
      for (const anchor of anchors) for (const targetAnchor of [target.top, centerY(target), target.bottom]) {
        const correction = targetAnchor - anchor, distance = Math.abs(correction);
        if (distance <= threshold && (!best || distance < best.distance || distance === best.distance && best.source === "grid")) {
          best = { correction, distance, position: targetAnchor, source: "object", target };
        }
      }
    }
    return best;
  }

  private gridAlignment(value: number, threshold: number): Alignment | null {
    const position = Math.round(value / this.gridSize) * this.gridSize;
    const correction = position - value, distance = Math.abs(correction);
    return distance <= threshold ? { correction, distance, position, source: "grid" } : null;
  }

  private affectedIds(scene: PhysicsScene, movingIds: string[]) {
    const affected = new Set(movingIds);
    for (const id of movingIds) {
      const object = scene.get(id);
      if (!object) continue;
      if (object.kind === "frame" || object.kind === "surface") {
        for (const child of scene.descendants(id)) affected.add(child.id);
        if (object.kind === "surface") {
          for (const child of scene.descendants(id)) {
            if (!scene.isBody(child)) continue;
            for (const spring of scene.springsFor(child.id)) affected.add(spring.id);
            for (const rope of scene.ropesFor(child.id)) affected.add(rope.id);
          }
        }
      }
      if (["block", "ball"].includes(object.kind)) {
        for (const force of scene.forcesFor(id)) affected.add(force.id);
        for (const spring of scene.springsFor(id)) affected.add(spring.id);
        for (const rope of scene.ropesFor(id)) affected.add(rope.id);
      }
      if (object.kind === "pulley") for (const rope of scene.objects.filter((item) => item.kind === "rope" && item.pulleyId === id)) affected.add(rope.id);
    }
    return affected;
  }
}

function unionBounds(bounds: Bounds[]): Bounds {
  return {
    left: Math.min(...bounds.map((item) => item.left)),
    top: Math.min(...bounds.map((item) => item.top)),
    right: Math.max(...bounds.map((item) => item.right)),
    bottom: Math.max(...bounds.map((item) => item.bottom)),
  };
}
