import { boardTaskById, parseBoardTaskOpenMode, type BoardTaskOpenMode } from "../../data/boardTasks.ts";
import { catalogCardText, catalogItemById } from "../../data/itemCatalog.ts";
import { visualNeedLabel } from "../../data/catalogTaxonomy.ts";
import { createGuidedFrictionDemo } from "./task-solution-demo.ts";
import { createBoardDocument } from "./scene-storage.ts";
import type { BoardObject, Point } from "./model.ts";

export type TaskDocumentOptions = { mode?: BoardTaskOpenMode; idFactory?: () => string };

function normalizeTaskDocumentOptions(options: TaskDocumentOptions | (() => string) = {}): Required<TaskDocumentOptions> {
  if (typeof options === "function") return { mode: "guided", idFactory: options };
  return { mode: parseBoardTaskOpenMode(options.mode), idFactory: options.idFactory ?? (() => crypto.randomUUID()) };
}

/** Семинар: карточка и схема без шаблона решения и guided-слотов. */
export function withoutSolutionTemplate(objects: BoardObject[]): BoardObject[] {
  const templates = new Set(objects.filter((object) => object.kind === "solution-template").map((object) => object.id));
  if (!templates.size) return objects;
  return objects
    .filter((object) => object.kind !== "solution-template")
    .map((object) => (object.parentId && templates.has(object.parentId) ? { ...object, parentId: undefined } : object));
}

export function createTaskDocument(taskId: string | null, options: TaskDocumentOptions | (() => string) = {}) {
  const { mode, idFactory } = normalizeTaskDocumentOptions(options);
  if (!taskId) return createBoardDocument([], []);
  const task = boardTaskById.get(taskId);
  if (!task?.scene) throw new Error("Задача недоступна для доски");
  const note = visualNeedLabel(task.needsVisual);
  let objects: BoardObject[] = task.scene === "friction-spring" ? createGuidedFrictionDemo(idFactory) : [{
    id: idFactory(), kind: "task-card", label: task.title,
    text: note ? `${task.statement}\n\n${note}` : task.statement,
    color: "#ffffff", x: 600, y: 220, w: 900, h: 240,
  }];
  if (mode === "seminar") objects = withoutSolutionTemplate(objects);
  return createBoardDocument(objects, []);
}

export function objectsForCatalogItem(itemId: string, idFactory: () => string = () => crypto.randomUUID()): BoardObject[] {
  const task = boardTaskById.get(itemId);
  if (task?.scene) return createTaskDocument(itemId, idFactory).objects;
  const item = catalogItemById.get(itemId);
  if (!item) return [];
  return [{
    id: idFactory(), kind: "task-card", color: "#ffffff", label: item.title, text: catalogCardText(item),
    x: 600, y: 220, w: 900, h: 240,
  }];
}

const shift = (value: number | undefined, delta: number) => (value === undefined ? undefined : value + delta);

/** Копирует группу объектов задачи к точке: новые id, те же связи parent/source/target, карточка у `origin`. */
export function cloneTaskGroup(objects: BoardObject[], origin: Point, idFactory: () => string = () => crypto.randomUUID()): BoardObject[] {
  const ids = new Map(objects.map((object) => [object.id, idFactory()]));
  const remap = (id?: string) => (id ? ids.get(id) ?? id : undefined);
  const card = objects.find((object) => object.kind === "task-card") ?? objects[0];
  const dx = origin.x - (card?.x ?? 0);
  const dy = origin.y - (card?.y ?? 0);
  return objects.map((object) => {
    const copy = structuredClone(object);
    copy.id = ids.get(object.id)!;
    copy.parentId = remap(object.parentId);
    copy.sourceId = remap(object.sourceId);
    copy.targetId = remap(object.targetId);
    copy.pulleyId = remap(object.pulleyId);
    copy.x = shift(object.x, dx);
    copy.y = shift(object.y, dy);
    copy.x1 = shift(object.x1, dx);
    copy.y1 = shift(object.y1, dy);
    copy.x2 = shift(object.x2, dx);
    copy.y2 = shift(object.y2, dy);
    if (object.points) copy.points = object.points.map((point) => ({ x: point.x + dx, y: point.y + dy }));
    return copy;
  });
}
