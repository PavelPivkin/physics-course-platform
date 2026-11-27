// «Слой рукописи»: выделенные лассо штрихи становятся объектом сцены `ink-group`.
// Такой объект можно выбирать, двигать, масштабировать и прикреплять к фрейму, шаблону решения
// или другому объекту — он двигается вместе с родителем. Штрихи хранятся относительно центра объекта.

import type { BoardObject, Bounds, Point, PhysicsScene } from "../model.ts";
import type { InkBounds, InkStroke } from "./ink-model.ts";

/** Сколько штрихов может быть в одном слое: слой лежит в сцене и уходит в полную синхронизацию. */
export const INK_GROUP_LIMIT = 800;

const round = (value: number) => Math.round(value * 10) / 10;

/** Создаёт объект-слой из штрихов в мировых координатах. Штрихи сдвигаются к центру границ. */
export function createInkGroup(strokes: readonly InkStroke[], bounds: InkBounds, id: string, parentId?: string): BoardObject {
  const cx = (bounds.left + bounds.right) / 2, cy = (bounds.top + bounds.bottom) / 2;
  return {
    id,
    kind: "ink-group",
    color: "#ffffff",
    x: round(cx),
    y: round(cy),
    w: Math.max(8, round(bounds.right - bounds.left)),
    h: Math.max(8, round(bounds.bottom - bounds.top)),
    scale: 1,
    parentId,
    strokes: strokes.map((stroke) => {
      const pts = stroke.pts.slice();
      for (let index = 0; index < pts.length; index += 3) {
        pts[index] = round(pts[index] - cx);
        pts[index + 1] = round(pts[index + 1] - cy);
      }
      return stroke.color ? { id: stroke.id, pts, color: stroke.color } : { id: stroke.id, pts };
    }),
  };
}

/** Штрихи слоя в мировых координатах (для возврата в обычную рукопись). */
export function inkGroupStrokesInWorld(object: BoardObject): InkStroke[] {
  const x = object.x ?? 0, y = object.y ?? 0, scale = object.scale ?? 1;
  return (object.strokes ?? []).map((stroke) => {
    const pts = stroke.pts.slice();
    for (let index = 0; index < pts.length; index += 3) {
      pts[index] = round(x + pts[index] * scale);
      pts[index + 1] = round(y + pts[index + 1] * scale);
    }
    return stroke.color ? { id: stroke.id, pts, color: stroke.color } : { id: stroke.id, pts };
  });
}

/** Виды объектов, к которым можно прикрепить слой. Подписи и формулы не берём: случайно задеть их слишком легко. */
const ATTACH_KINDS = new Set(["frame", "task-card", "solution-template", "block", "ball", "pulley", "surface", "axes", "container", "dipole", "atom", "orbit"]);

/**
 * Объект, к которому прикрепится слой с центром в `point`: самый маленький из тех, чьи границы
 * содержат точку. Так блок внутри фрейма важнее фрейма, а фрейм внутри шаблона — шаблона.
 */
export function findAttachTarget(scene: PhysicsScene, point: Point, excludeId?: string): BoardObject | undefined {
  let best: BoardObject | undefined;
  let bestArea = Infinity;
  for (const object of scene.objects) {
    if (!ATTACH_KINDS.has(object.kind) || object.id === excludeId) continue;
    const bounds: Bounds = scene.entity(object).bounds();
    if (point.x < bounds.left || point.x > bounds.right || point.y < bounds.top || point.y > bounds.bottom) continue;
    const area = (bounds.right - bounds.left) * (bounds.bottom - bounds.top);
    if (area < bestArea) {
      best = object;
      bestArea = area;
    }
  }
  return best;
}

export function attachTargetName(object: BoardObject): string {
  switch (object.kind) {
    case "frame": return "физическому фрейму";
    case "solution-template": return "шаблону решения";
    case "task-card": return "карточке задачи";
    case "block": return "бруску";
    case "ball": return "шару";
    default: return object.label ? `объекту «${object.label}»` : "объекту";
  }
}
