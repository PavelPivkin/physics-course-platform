import type { BoardObject } from "./model";

export const SCENE_SCHEMA_VERSION = 1;
export const SCENE_FORMAT = "physics-canvas";
export const STORAGE_KEY = "physics-board-v2";

export type BoardDocument = {
  format: typeof SCENE_FORMAT;
  version: typeof SCENE_SCHEMA_VERSION;
  savedAt: string;
  objects: BoardObject[];
};

export function createBoardDocument(objects: BoardObject[]): BoardDocument {
  return {
    format: SCENE_FORMAT,
    version: SCENE_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    objects,
  };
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
