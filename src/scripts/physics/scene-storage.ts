import type { BoardObject } from "./model";
import { normalizeInkStrokes, type InkStroke } from "./ink/ink-model.ts";

export const SCENE_SCHEMA_VERSION = 1;
export const SCENE_FORMAT = "physics-canvas";
export const STORAGE_KEY = "physics-board-v2";

export type BoardDocument = {
  format: typeof SCENE_FORMAT;
  version: typeof SCENE_SCHEMA_VERSION;
  savedAt: string;
  objects: BoardObject[];
  /** Рукопись всей доски. Поле необязательное: файлы без него остаются валидными. */
  ink?: InkStroke[];
};

export function createBoardDocument(objects: BoardObject[], ink?: readonly InkStroke[]): BoardDocument {
  return {
    format: SCENE_FORMAT,
    version: SCENE_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    objects,
    ...(ink ? { ink: ink.slice() } : {}),
  };
}

/**
 * Текст для файла экспорта. Объекты печатаются с отступами, а штрихи — по одному на строку:
 * при обычном `JSON.stringify(..., null, 2)` каждое число рукописи заняло бы отдельную строку.
 */
export function serializeBoardDocument(document: BoardDocument) {
  const { ink, ...rest } = document;
  const head = JSON.stringify(rest, null, 2);
  if (!ink) return head;
  const strokes = ink.map((stroke) => `    ${JSON.stringify(stroke)}`).join(",\n");
  return `${head.slice(0, head.lastIndexOf("}")).trimEnd()},\n  "ink": [${strokes ? `\n${strokes}\n  ` : ""}]\n}`;
}

/** Рукопись из документа: `null`, если в файле её нет (старый файл или доска без записей). */
export function readBoardInk(value: unknown): InkStroke[] | null {
  if (!value || typeof value !== "object") return null;
  const ink = (value as Record<string, unknown>).ink;
  return Array.isArray(ink) ? normalizeInkStrokes(ink) : null;
}

export function readBoardPayload(value: unknown): unknown[] {
  if (Array.isArray(value)) throw new Error("Файл не содержит документ текущего формата");
  if (!value || typeof value !== "object") throw new Error("Файл не содержит сцену физической доски");

  const document = value as Record<string, unknown>;
  if (document.format !== SCENE_FORMAT) throw new Error("Неизвестный формат файла доски");
  if (document.version !== SCENE_SCHEMA_VERSION) throw new Error(`Поддерживается только версия схемы ${SCENE_SCHEMA_VERSION}`);
  if (!Array.isArray(document.objects)) throw new Error("В файле отсутствует список объектов");
  return document.objects;
}

export function selectFrameObjects(objects: BoardObject[], frameId: string) {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return objects.filter((object) => {
    if (object.id === frameId) return object.kind === "frame";
    let parentId = object.parentId;
    const visited = new Set<string>();
    while (parentId && !visited.has(parentId)) {
      if (parentId === frameId) return true;
      visited.add(parentId);
      parentId = byId.get(parentId)?.parentId;
    }
    return false;
  });
}
