import { isInkTool } from "./ink/ink-tools.ts";
import { isPlacementTool } from "./object-factory.ts";
import type { SelectionHandle } from "./selection-controller.ts";

export type PointerDownIntent =
  | { type: "pinch-start" }
  | { type: "pan" }
  | { type: "ink" }
  | { type: "simulate-frame"; frameId: string }
  | { type: "select"; objectId: string | null; handle?: SelectionHandle; shift: boolean }
  | { type: "open-formula"; objectId: string }
  | { type: "open-solution"; objectId: string }
  | { type: "pointer" }
  | { type: "place" }
  | { type: "ignore" };

export type PointerDownInput = {
  tool: string;
  button: number;
  pointerType: string;
  touchCount: number;
  spacePressed: boolean;
  capabilities: ReadonlySet<string>;
  hit: { objectId?: string | null; handle?: SelectionHandle | null; frameSimulate?: string | null };
  objectKind?: string | null;
  detail: number;
  editable: boolean;
  shiftKey: boolean;
};

export function pointerDownIntent(input: PointerDownInput): PointerDownIntent {
  const has = (capability: string) => input.capabilities.has(capability);
  if (input.pointerType === "touch" && has("panZoom") && input.touchCount === 2) return { type: "pinch-start" };
  if ((input.tool === "pan" || input.spacePressed || input.button === 1) && has("panZoom")) return { type: "pan" };
  if (isInkTool(input.tool)) return { type: "ink" };
  if (input.button !== 0) return { type: "ignore" };
  if (input.hit.frameSimulate) {
    if (!has("simulate")) return { type: "ignore" };
    return { type: "simulate-frame", frameId: input.hit.frameSimulate };
  }
  if (input.tool === "select") {
    const objectId = input.hit.objectId || null;
    if (objectId && input.detail >= 2 && input.objectKind === "formula") return { type: "open-formula", objectId };
    if (objectId && input.detail >= 2 && input.objectKind === "solution-template") return { type: "open-solution", objectId };
    return { type: "select", objectId, handle: input.hit.handle ?? undefined, shift: input.shiftKey };
  }
  if (input.tool === "pointer") return { type: "pointer" };
  if (!input.editable) return { type: "ignore" };
  if (input.tool === "frame" || input.tool === "vector" || input.tool === "rope" || input.tool === "spring" || isPlacementTool(input.tool)) {
    return { type: "place" };
  }
  return { type: "ignore" };
}
