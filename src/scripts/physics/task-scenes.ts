import { boardTaskById, type BoardTaskOpenMode } from "../../data/boardTasks.ts";
import { catalogCardText, catalogItemById } from "../../data/itemCatalog.ts";
import { visualNeedLabel } from "../../data/catalogTaxonomy.ts";
import { createGuidedFrictionDemo } from "./task-solution-demo.ts";
import { createGuidedMomentumSkaterTask } from "./momentum-task-solution-demo.ts";
import { createBoardDocument } from "./scene-storage.ts";
import { alignAttachedTaskCard } from "./task-card-layout.ts";
import { createTaskSolutionData, defaultTaskSolutionLayout, normalizeTaskSolutionData } from "./task-solution-model.ts";
import type { BoardObject, Point } from "./model.ts";

/** Как положить задачу на уже открытую доску. `seminar` остаётся для ссылки `?mode=seminar`. */
export type TaskPlacementMode = BoardTaskOpenMode | "template";
export type TaskDocumentOptions = {
  mode?: TaskPlacementMode;
  idFactory?: () => string;
  /** Сохранённая сцена банка. Если нет — берётся фабрика. */
  scene?: { objects?: BoardObject[]; ink?: import("./ink/ink-model.ts").InkStroke[] } | null;
  /** Не переназначать id: режим правки эталона. */
  preserveIds?: boolean;
  statement?: string;
  title?: string;
  sceneKind?: "friction-spring" | "momentum-skater-recoil" | "statement" | null;
};

export function parseTaskPlacementMode(value: unknown): TaskPlacementMode {
  return value === "seminar" || value === "template" ? value : "guided";
}

function normalizeTaskDocumentOptions(options: TaskDocumentOptions | (() => string) = {}): Required<Omit<TaskDocumentOptions, "scene" | "statement" | "title" | "sceneKind">> & Pick<TaskDocumentOptions, "scene" | "statement" | "title" | "sceneKind"> {
  if (typeof options === "function") {
    return { mode: "guided", idFactory: options, preserveIds: false, scene: null, statement: undefined, title: undefined, sceneKind: undefined };
  }
  return {
    mode: parseTaskPlacementMode(options.mode),
    idFactory: options.idFactory ?? (() => crypto.randomUUID()),
    preserveIds: options.preserveIds === true,
    scene: options.scene ?? null,
    statement: options.statement,
    title: options.title,
    sceneKind: options.sceneKind,
  };
}

/** Семинар: карточка и схема без шаблона решения и guided-слотов. */
export function withoutSolutionTemplate(objects: BoardObject[]): BoardObject[] {
  const templates = new Set(objects.filter((object) => object.kind === "solution-template").map((object) => object.id));
  if (!templates.size) return objects;
  return objects
    .filter((object) => object.kind !== "solution-template")
    .map((object) => (object.parentId && templates.has(object.parentId) ? { ...object, parentId: undefined } : object));
}

function withoutFrames(objects: BoardObject[]): BoardObject[] {
  const drop = new Set(objects.filter((object) => object.kind === "frame").map((object) => object.id));
  let added = true;
  while (added) {
    added = false;
    for (const object of objects) {
      if (object.parentId && drop.has(object.parentId) && !drop.has(object.id)) {
        drop.add(object.id);
        added = true;
      }
    }
  }
  return objects.filter((object) => !drop.has(object.id));
}

function toUnhintedSolution(solution: BoardObject["solution"]) {
  const data = normalizeTaskSolutionData(solution);
  return {
    ...createTaskSolutionData(),
    givenRows: data.givenRows,
    findRows: data.findRows,
    siRows: data.siRows,
    diagramHeight: 0,
  };
}

function blankTemplate(card: BoardObject, id: string): BoardObject {
  return {
    id,
    kind: "solution-template",
    color: "#ffffff",
    label: "Решение задачи",
    parentId: card.id,
    x: card.x ?? 760,
    y: (card.y ?? 220) + (card.h ?? 180) / 2 + 340,
    w: Math.max(card.w ?? 0, 1080),
    h: 680,
    solution: createTaskSolutionData(),
    solutionLayout: defaultTaskSolutionLayout(),
  };
}

/** Карточка + шаблон, уже сцепленные; без схемы сил и без подсказок. Рисунок из условия на карточке не трогаем. */
export function asLinkedTemplate(objects: BoardObject[], idFactory: () => string): BoardObject[] {
  const stripped = withoutFrames(objects).map((object) => (
    object.kind === "solution-template" ? { ...object, solution: toUnhintedSolution(object.solution) } : object
  ));
  const card = stripped.find((object) => object.kind === "task-card");
  if (!card) return stripped;
  let template = stripped.find((object) => object.kind === "solution-template");
  if (!template) {
    template = blankTemplate(card, idFactory());
    stripped.push(template);
  } else {
    template.parentId = card.id;
  }
  alignAttachedTaskCard(stripped, template.id);
  return stripped;
}

function applyStatement(objects: BoardObject[], title?: string, statement?: string): BoardObject[] {
  if (!title && !statement) return objects;
  return objects.map((object) => {
    if (object.kind !== "task-card") return object;
    return {
      ...object,
      ...(title ? { label: title } : {}),
      ...(statement ? { text: statement } : {}),
    };
  });
}

export function createTaskDocument(taskId: string | null, options: TaskDocumentOptions | (() => string) = {}) {
  const { mode, idFactory, preserveIds, scene, statement, title, sceneKind } = normalizeTaskDocumentOptions(options);
  if (!taskId) return createBoardDocument([], []);
  const task = boardTaskById.get(taskId);
  const saved = Array.isArray(scene?.objects) ? scene!.objects : null;
  const kind = sceneKind ?? task?.scene ?? null;
  if (!saved?.length && !kind && !statement && !task) throw new Error("Задача недоступна для доски");
  const note = visualNeedLabel(task?.needsVisual);
  const cardText = statement ?? (note ? `${task?.statement}\n\n${note}` : task?.statement ?? "");
  const cardTitle = title ?? task?.title ?? "Задача";
  let objects: BoardObject[];
  let ink = scene?.ink;
  if (saved?.length) {
    objects = preserveIds ? saved.map((object) => structuredClone(object)) : cloneTaskGroup(saved, {
      x: saved.find((object) => object.kind === "task-card")?.x ?? 600,
      y: saved.find((object) => object.kind === "task-card")?.y ?? 220,
    }, idFactory);
  } else {
    objects = kind === "friction-spring"
      ? createGuidedFrictionDemo(idFactory)
      : kind === "momentum-skater-recoil"
        ? createGuidedMomentumSkaterTask(idFactory)
        : [{
          id: idFactory(), kind: "task-card", label: cardTitle,
          text: cardText,
          color: "#ffffff", x: 600, y: 220, w: 900, h: 240,
        }];
  }
  objects = applyStatement(objects, cardTitle, cardText);
  if (mode === "seminar") objects = withoutSolutionTemplate(objects);
  if (mode === "template") objects = asLinkedTemplate(objects, idFactory);
  return createBoardDocument(objects, ink);
}

export function objectsForCatalogItem(itemId: string, options: TaskDocumentOptions | (() => string) = {}): BoardObject[] {
  const { mode, idFactory, scene, statement, title, sceneKind } = normalizeTaskDocumentOptions(options);
  const task = boardTaskById.get(itemId);
  if (task?.scene || scene?.objects?.length) return createTaskDocument(itemId, { mode, idFactory, scene, statement, title, sceneKind }).objects;
  const item = catalogItemById.get(itemId);
  if (!item) return [];
  const card: BoardObject = {
    id: idFactory(), kind: "task-card", color: "#ffffff", label: item.title, text: catalogCardText(item),
    x: 600, y: 220, w: 900, h: 240,
  };
  return mode === "template" ? asLinkedTemplate([card], idFactory) : [card];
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
