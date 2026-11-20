import type { BoardObject } from "./model";

export const SCENE_SCHEMA_VERSION = 1;
export const SCENE_FORMAT = "physics-canvas";
export const STORAGE_KEY = "physics-board-v2";
export const LEGACY_STORAGE_KEY = "physics-board-v1";

export type BoardDocument = {
  format: typeof SCENE_FORMAT;
  version: typeof SCENE_SCHEMA_VERSION;
  exportedAt: string;
  objects: BoardObject[];
};

export function createBoardDocument(objects: BoardObject[]): BoardDocument {
  return {
    format: SCENE_FORMAT,
    version: SCENE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    objects,
  };
}

export function serializeBoard(objects: BoardObject[]) {
  return JSON.stringify(createBoardDocument(objects), null, 2);
}

export function readBoardPayload(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object") throw new Error("Файл не содержит сцену физической доски");

  const document = value as Record<string, unknown>;
  if (document.format !== SCENE_FORMAT) throw new Error("Неизвестный формат файла доски");
  if (typeof document.version !== "number") throw new Error("В файле не указана версия схемы");
  if (document.version > SCENE_SCHEMA_VERSION) throw new Error(`Версия файла ${document.version} новее поддерживаемой ${SCENE_SCHEMA_VERSION}`);
  if (!Array.isArray(document.objects)) throw new Error("В файле отсутствует список объектов");
  return document.objects;
}

export function parseBoardText(text: string) {
  return readBoardPayload(JSON.parse(text) as unknown);
}
