import type { BoardEmbedCapability, BoardEmbedChrome } from "./embed-config";

export type BoardEmbedUrlOptions = {
  baseUrl: string;
  scene: string;
  frameId?: string;
  capabilities?: BoardEmbedCapability[];
  chrome?: BoardEmbedChrome;
};

export function buildPhysicsBoardEmbedUrl({
  baseUrl,
  scene,
  frameId,
  capabilities = ["panZoom", "select"],
  chrome = "compact",
}: BoardEmbedUrlOptions) {
  const base = baseUrl.replace(/\/?$/, "/");
  const sceneUrl = /^https?:\/\//.test(scene) ? scene : `${base}${scene.replace(/^\//, "")}`;
  const query = new URLSearchParams({ embed: "1", scene: sceneUrl, chrome, capabilities: capabilities.join(",") });
  if (frameId) query.set("frame", frameId);
  return `${base}canvas/?${query.toString()}`;
}
