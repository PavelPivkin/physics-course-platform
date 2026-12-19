import { textBoxSize, type BoardObject, type Bounds, type Point } from "./model.ts";
import { normalizeTaskSolutionLayout } from "./task-solution-model.ts";

const finite = (value: number | undefined, fallback = 0) => Number.isFinite(value) ? value as number : fallback;

export type FormulaClipboardItem = {
  text: string;
  color: string;
  w?: number;
  h?: number;
  parentId?: string;
  x?: number;
  y?: number;
};

function containsPoint(bounds: Bounds, point: Point) {
  return point.x >= bounds.left && point.x <= bounds.right && point.y >= bounds.top && point.y <= bounds.bottom;
}

function templateBounds(template: BoardObject): Bounds {
  const width = finite(template.w, 1080);
  const height = finite(template.h, 680);
  const x = finite(template.x);
  const y = finite(template.y);
  return { left: x - width / 2, top: y - height / 2, right: x + width / 2, bottom: y + height / 2 };
}

function frameBounds(frame: BoardObject): Bounds {
  const width = finite(frame.w, 720);
  const height = finite(frame.h, 460);
  const x = finite(frame.x);
  const y = finite(frame.y);
  return { left: x - width / 2, top: y - height / 2, right: x + width / 2, bottom: y + height / 2 };
}

function isGuidedTemplate(object: BoardObject | undefined) {
  return object?.kind === "solution-template" && object.solution?.mode === "guided";
}

/** Шаблон решения, которому принадлежит объект: сам шаблон или предок фрейма. */
function owningTemplate(objects: readonly BoardObject[], object: BoardObject | undefined) {
  let current = object;
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    if (current.kind === "solution-template") return current;
    seen.add(current.id);
    current = objects.find((item) => item.id === current?.parentId);
  }
  return undefined;
}

function frameOfGuidedTemplate(objects: readonly BoardObject[], frame: BoardObject) {
  const parent = objects.find((item) => item.id === frame.parentId);
  return isGuidedTemplate(owningTemplate(objects, parent));
}

/** Прямоугольник колонки «Решение». У guided-шаблона колонка не принимает подписи. */
export function solutionColumnBounds(template: BoardObject): Bounds | null {
  if (template.kind !== "solution-template" || isGuidedTemplate(template)) return null;
  const width = finite(template.w, 1080);
  const height = finite(template.h, 680);
  const layout = normalizeTaskSolutionLayout(template.solutionLayout, width, height);
  const siWidth = layout.siCollapsed ? 0 : layout.siWidth;
  const left = finite(template.x) - width / 2 + layout.givenWidth + siWidth;
  const top = finite(template.y) - height / 2;
  return { left, top, right: finite(template.x) + width / 2, bottom: top + height };
}

/** Верхний шаблон, в чьи общие границы попала точка. Нужен, чтобы не ставить подпись в «Дано». */
export function templateAt(objects: readonly BoardObject[], point: Point) {
  return [...objects].reverse().find((object) => object.kind === "solution-template" && containsPoint(templateBounds(object), point));
}

/**
 * Куда крепить формулу или текст.
 * Фрейм важнее колонки. Среди наложившихся фреймов берётся последний в списке — он рисуется сверху.
 * Guided-шаблон и его фрейм не подходят.
 */
export function annotationHostAt(objects: readonly BoardObject[], point: Point) {
  const frame = [...objects].reverse().find((object) => object.kind === "frame"
    && !frameOfGuidedTemplate(objects, object)
    && containsPoint(frameBounds(object), point));
  if (frame) return frame;
  return [...objects].reverse().find((object) => {
    const column = object.kind === "solution-template" ? solutionColumnBounds(object) : null;
    return Boolean(column && containsPoint(column, point));
  });
}

/**
 * Холст по выделению, без подстановки «первого объекта на доске».
 * Фрейм в цепочке родителей важнее шаблона. Guided не возвращается.
 */
export function selectedAnnotationHost(objects: readonly BoardObject[], selectedId: string | null | undefined) {
  let object = objects.find((item) => item.id === selectedId);
  const seen = new Set<string>();
  while (object && !seen.has(object.id)) {
    if (object.kind === "frame") return frameOfGuidedTemplate(objects, object) ? undefined : object;
    if (object.kind === "solution-template") return isGuidedTemplate(object) ? undefined : object;
    seen.add(object.id);
    object = objects.find((item) => item.id === object?.parentId);
  }
  return undefined;
}

/** Точка внутри уже выбранного холста: фрейм — у его центра, колонка — под вложенными фреймами. */
export function formulaAnchor(objects: readonly BoardObject[], host: BoardObject): Point {
  const siblings = objects.filter((object) => object.kind === "formula" && object.parentId === host.id).length;
  const dx = (siblings % 2) * 36;
  const dy = (siblings % 4) * 28;
  if (host.kind === "frame") return { x: finite(host.x) - 40 + dx, y: finite(host.y) + dy };
  const column = solutionColumnBounds(host);
  if (!column) return { x: finite(host.x), y: finite(host.y) };
  const frames = objects.filter((object) => object.kind === "frame" && object.parentId === host.id);
  let y = column.top + 72 + dy;
  if (frames.length) {
    const bottom = Math.max(...frames.map((frame) => finite(frame.y) + finite(frame.h, 460) / 2));
    y = bottom + 72 + dy;
  }
  return {
    x: Math.min(column.right - 24, column.left + 36 + dx),
    y: Math.min(column.bottom - 16, Math.max(column.top + 48, y)),
  };
}

export function annotationLimits(objects: readonly BoardObject[], object: BoardObject): Bounds | null {
  const parent = objects.find((item) => item.id === object.parentId);
  if (!parent) return null;
  if (parent.kind === "frame" && !frameOfGuidedTemplate(objects, parent)) return frameBounds(parent);
  if (parent.kind === "solution-template") return solutionColumnBounds(parent);
  return null;
}

/** Сдвиг, который возвращает границы объекта в пределы родителя. */
export function annotationShiftInto(bounds: Bounds, limits: Bounds): Point {
  let dx = 0;
  let dy = 0;
  if (bounds.left < limits.left) dx = limits.left - bounds.left;
  else if (bounds.right > limits.right) dx = limits.right - bounds.right;
  if (bounds.top < limits.top) dy = limits.top - bounds.top;
  else if (bounds.bottom > limits.bottom) dy = limits.bottom - bounds.bottom;
  return { x: dx, y: dy };
}

export function formulaClipboardItems(objects: readonly BoardObject[], selectedIds: Iterable<string>): FormulaClipboardItem[] {
  const selected = new Set(selectedIds);
  return objects.filter((object) => object.kind === "formula" && selected.has(object.id)).map((object) => ({
    text: object.text || "",
    color: object.color,
    w: object.w,
    h: object.h,
    parentId: object.parentId,
    x: object.x,
    y: object.y,
  }));
}

export function pastedFormulas(items: readonly FormulaClipboardItem[], idFactory: () => string, offset = 24): BoardObject[] {
  return items.map((item) => ({
    id: idFactory(),
    kind: "formula",
    color: item.color || "#ffffff",
    text: item.text,
    w: item.w,
    h: item.h,
    parentId: item.parentId,
    x: finite(item.x) + offset,
    y: finite(item.y) + offset,
  }));
}

export function ensureTextSize(object: BoardObject) {
  if (object.kind !== "text") return object;
  const size = textBoxSize(object.text, object.w, object.h);
  if (!(object.w && object.w > 0)) object.w = size.w;
  if (!(object.h && object.h > 0)) object.h = size.h;
  return object;
}
