import { boardTaskById, type BoardTaskOpenMode } from "../../data/boardTasks.ts";
import { catalogCardText, catalogItemById } from "../../data/itemCatalog.ts";
import { publishedBoardTaskById } from "../../lib/bank/published.ts";
import { visualNeedLabel } from "../../data/catalogTaxonomy.ts";
import { createGuidedFrictionDemo } from "./task-solution-demo.ts";
import { createGuidedMomentumSkaterTask } from "./momentum-task-solution-demo.ts";
import { createBoardDocument } from "./scene-storage.ts";
import { alignAttachedTaskCard } from "./task-card-layout.ts";
import { createTaskSolutionData, defaultTaskSolutionLayout, normalizeTaskSolutionData } from "./task-solution-model.ts";
import type { BoardObject, Point } from "./model.ts";
import type { BankItem, BoardPayload } from "../../lib/bank/types.ts";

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

/** Фрейм схемы внутри шаблона решения. `solution` в embed означает именно его. */
export function solutionDiagramFrameId(objects: readonly BoardObject[]): string | null {
  const template = objects.find((object) => object.kind === "solution-template");
  const nested = template
    ? objects.find((object) => object.kind === "frame" && object.parentId === template.id)
    : undefined;
  return nested?.id ?? objects.find((object) => object.kind === "frame")?.id ?? null;
}

export function createTaskDocument(taskId: string | null, options: TaskDocumentOptions | (() => string) = {}) {
  const { mode, idFactory, preserveIds, scene, statement, title, sceneKind } = normalizeTaskDocumentOptions(options);
  if (!taskId) return createBoardDocument([], []);
  const task = publishedBoardTaskById.get(taskId) ?? boardTaskById.get(taskId);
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
        ? createGuidedMomentumSkaterTask(idFactory, taskId === "variant-11-task-21" ? "variant11" : "analog")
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
  const task = publishedBoardTaskById.get(itemId) ?? boardTaskById.get(itemId);
  if (task?.scene || scene?.objects?.length) return createTaskDocument(itemId, { mode, idFactory, scene, statement, title, sceneKind }).objects;
  const item = catalogItemById.get(itemId);
  if (!item && (statement || title || sceneKind)) return createTaskDocument(itemId, { mode, idFactory, scene, statement, title, sceneKind: sceneKind ?? "statement" }).objects;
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

/** Ответ банка («0,25 кг») → число и единица для проверки в шаблоне. */
export function splitAnswer(answer: string): { value: string; unit: string } {
  const match = answer.trim().match(/^([-+−]?\d+(?:[.,]\d+)?)\s*(.*)$/u);
  return match ? { value: match[1]!.replace("−", "-"), unit: match[2]!.trim() } : { value: answer.trim(), unit: "" };
}

/** Готовое решение задачи банка (строки `solution`, ответ) → заготовка шаблона. Пропуски автор расставляет сам. */
export function solutionDataFromItem(item: Pick<BankItem, "kind" | "payload" | "explanation">) {
  if (item.kind !== "board") return createTaskSolutionData();
  const payload = item.payload as BoardPayload;
  const lines = (payload.solution?.length ? payload.solution : item.explanation.split("\n")).map((line) => line.trim()).filter(Boolean);
  const data = createTaskSolutionData();
  return normalizeTaskSolutionData({
    ...data,
    mode: "guided",
    solutionSteps: lines.map((prompt, index) => ({ id: `step-${index + 1}`, prompt })),
    expected: { given: [], find: [], solutionBlockIds: [], answer: splitAnswer(payload.answer ?? "") },
  });
}

export function isSolutionConfigured(solution: BoardObject["solution"]): boolean {
  const data = normalizeTaskSolutionData(solution);
  const { expected } = data;
  return Boolean(data.solutionSteps.length || data.blocks.length || data.hints.length || expected.given.length || expected.find.length || expected.answer.value);
}

/** Доска ещё не решалась: только карточка и пустой шаблон, без рукописи и своих объектов. */
export function isPristineTaskDocument(document: { objects?: BoardObject[]; ink?: unknown[] } | null | undefined): boolean {
  if (!document) return false;
  if (Array.isArray(document.ink) && document.ink.length) return false;
  const objects = Array.isArray(document.objects) ? document.objects : [];
  if (!objects.some((object) => object.kind === "task-card")) return false;
  if (objects.some((object) => object.kind !== "task-card" && object.kind !== "solution-template")) return false;
  const templates = objects.filter((object) => object.kind === "solution-template");
  if (templates.length > 1) return false;
  const template = templates[0];
  if (!template) return objects.length === 1;
  const data = normalizeTaskSolutionData(template.solution);
  return !data.assembledBlockIds.length
    && !data.answer.value
    && data.givenRows.every((row) => !row.value)
    && data.siRows.every((row) => !row.coefficient);
}

export function shouldRefreshTaskDocument(
  current: { objects?: BoardObject[]; ink?: unknown[] } | null | undefined,
  next: { objects?: BoardObject[] } | null | undefined,
): boolean {
  if (!isPristineTaskDocument(current) || !next?.objects?.length) return false;
  const currentGuided = current!.objects!.some((object) => object.kind === "solution-template" && object.solution?.mode === "guided" && (object.solution.hints?.length || object.solution.solutionSteps?.length));
  const nextGuided = next.objects.some((object) => object.kind === "solution-template" && object.solution?.mode === "guided" && (object.solution.hints?.length || object.solution.solutionSteps?.length));
  if (nextGuided && !currentGuided) return true;
  const currentText = current!.objects!.find((object) => object.kind === "task-card")?.text ?? "";
  const nextText = next.objects.find((object) => object.kind === "task-card")?.text ?? "";
  return Boolean(nextText) && currentText !== nextText;
}

/**
 * Режим правки эталона: у задачи с развёрнутым ответом всегда есть шаблон решения.
 * Нет шаблона или он пуст — подгружаем готовое решение из банка, чтобы автор правил, а не писал с нуля.
 */
export function withItemSolutionTemplate(objects: BoardObject[], item: Pick<BankItem, "kind" | "payload" | "explanation">, idFactory: () => string = () => crypto.randomUUID()): BoardObject[] {
  if (item.kind !== "board") return objects;
  const next = objects.map((object) => structuredClone(object));
  const card = next.find((object) => object.kind === "task-card");
  if (!card) return objects;
  const existing = next.find((object) => object.kind === "solution-template");
  if (existing) {
    if (!isSolutionConfigured(existing.solution)) existing.solution = solutionDataFromItem(item);
    return next;
  }
  const template = blankTemplate(card, idFactory());
  template.solution = solutionDataFromItem(item);
  next.push(template);
  alignAttachedTaskCard(next, template.id);
  return next;
}
