export const BOARD_EMBED_CAPABILITIES = [
  "panZoom",
  "select",
  "edit",
  "draw",
  "objects",
  "forces",
  "simulate",
  "tasks",
  "formulas",
  "inspector",
  "history",
  "clear",
  "settings",
  "collaboration",
] as const;

export type BoardEmbedCapability = typeof BOARD_EMBED_CAPABILITIES[number];
export type BoardEmbedChrome = "full" | "compact" | "none";
export type BoardEmbedActivation = "visible" | "immediate";

export type BoardEmbedConfig = {
  embedded: boolean;
  sceneUrl: string | null;
  taskId: string | null;
  boardId: string | null;
  frameId: string | null;
  chrome: BoardEmbedChrome;
  capabilities: ReadonlySet<BoardEmbedCapability>;
};

const ALL_CAPABILITIES = new Set<BoardEmbedCapability>(BOARD_EMBED_CAPABILITIES);
const DEFAULT_EMBED_CAPABILITIES: BoardEmbedCapability[] = ["panZoom", "select"];
export const DEFAULT_BOARD_CAPABILITIES = BOARD_EMBED_CAPABILITIES.filter((capability) => capability !== "simulate");

function requestedCapabilities(params: URLSearchParams): BoardEmbedCapability[] {
  return (params.get("capabilities") || "")
    .split(",")
    .map((value) => value.trim())
    .filter((value): value is BoardEmbedCapability => ALL_CAPABILITIES.has(value as BoardEmbedCapability));
}

function simulationRequested(params: URLSearchParams, requested: BoardEmbedCapability[]): boolean {
  return params.get("simulate") === "1" || requested.includes("simulate");
}

export function parseBoardEmbedConfig(params: URLSearchParams, insideFrame = true): BoardEmbedConfig {
  const embedded = insideFrame && params.get("embed") === "1";
  const requested = requestedCapabilities(params);
  if (!embedded) {
    const capabilities = new Set<BoardEmbedCapability>(DEFAULT_BOARD_CAPABILITIES);
    if (simulationRequested(params, requested)) capabilities.add("simulate");
    return { embedded: false, sceneUrl: null, taskId: null, boardId: null, frameId: null, chrome: "full", capabilities };
  }
  const rawChrome = params.get("chrome");
  const chrome: BoardEmbedChrome = rawChrome === "full" || rawChrome === "none" ? rawChrome : "compact";
  return {
    embedded: true,
    sceneUrl: params.get("scene"),
    taskId: params.get("task"),
    boardId: params.get("board"),
    frameId: params.get("frame"),
    chrome,
    capabilities: new Set(requested.length ? requested : DEFAULT_EMBED_CAPABILITIES),
  };
}

export function capabilityForTool(tool: string): BoardEmbedCapability | null {
  if (tool === "select") return "select";
  if (tool === "pan") return "panZoom";
  if (tool === "pen" || tool === "eraser" || tool === "lasso" || tool === "text" || tool === "pointer") return "draw";
  if (tool === "vector") return "forces";
  if (["frame", "solution-template", "block", "ball", "pulley", "surface", "axes", "spring", "rope"].includes(tool)) return "objects";
  return null;
}
