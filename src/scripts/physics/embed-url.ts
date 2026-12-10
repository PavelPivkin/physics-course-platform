import type { BoardEmbedCapability, BoardEmbedChrome } from "./embed-config";

export type BoardEmbedUrlOptions = {
  baseUrl: string;
  scene?: string;
  taskId?: string;
  frameId?: string;
  capabilities?: BoardEmbedCapability[];
  chrome?: BoardEmbedChrome;
};

export function buildPhysicsBoardEmbedUrl({
  baseUrl,
  scene,
  taskId,
  frameId,
  capabilities = ["panZoom", "select"],
  chrome = "compact",
}: BoardEmbedUrlOptions) {
  if ((!scene && !taskId) || (scene && taskId)) throw new Error("Укажите либо JSON-сцену, либо taskId встроенной доски");
  const base = baseUrl.replace(/\/?$/, "/");
  const query = new URLSearchParams({ embed: "1", chrome, capabilities: capabilities.join(",") });
  if (scene) {
    const sceneUrl = /^https?:\/\//.test(scene) ? scene : `${base}${scene.replace(/^\//, "")}`;
    query.set("scene", sceneUrl);
  }
  if (taskId) query.set("task", taskId);
  if (frameId) query.set("frame", frameId);
  return `${base}canvas/?${query.toString()}`;
}
