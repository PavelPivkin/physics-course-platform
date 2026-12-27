import type { BoardEmbedCapability, BoardEmbedChrome } from "./embed-config";

export type BoardEmbedUrlOptions = {
  baseUrl: string;
  scene?: string;
  taskId?: string;
  boardId?: string;
  frameId?: string;
  capabilities?: BoardEmbedCapability[];
  chrome?: BoardEmbedChrome;
};

export function buildPhysicsBoardEmbedUrl({
  baseUrl,
  scene,
  taskId,
  boardId,
  frameId,
  capabilities = ["panZoom", "select"],
  chrome = "compact",
}: BoardEmbedUrlOptions) {
  const sources = [scene, taskId, boardId].filter(Boolean);
  if (sources.length !== 1) throw new Error("Укажите JSON-сцену, taskId или сохранённую доску встроенного просмотра");
  const base = baseUrl.replace(/\/?$/, "/");
  const query = new URLSearchParams({ embed: "1", chrome, capabilities: capabilities.join(",") });
  if (scene) {
    const sceneUrl = /^https?:\/\//.test(scene) ? scene : `${base}${scene.replace(/^\//, "")}`;
    query.set("scene", sceneUrl);
  }
  if (taskId) query.set("task", taskId);
  if (boardId) query.set("board", boardId);
  if (frameId) query.set("frame", frameId);
  return `${base}canvas/?${query.toString()}`;
}
