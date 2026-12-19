import type { BoardObject, Point } from "./model";
import { createTaskSolutionData, defaultTaskSolutionLayout } from "./task-solution-model.ts";

export type PlacementTool = "block" | "ball" | "pulley" | "surface" | "axes" | "text" | "solution-template";

const PLACEMENT_TOOLS = new Set<PlacementTool>(["block", "ball", "pulley", "surface", "axes", "text", "solution-template"]);

export function isPlacementTool(tool: string): tool is PlacementTool {
  return PLACEMENT_TOOLS.has(tool as PlacementTool);
}

export function createPlacementObject(tool: PlacementTool, point: Point, parentId: string | undefined, id: string): BoardObject {
  const common = { id, x: point.x, y: point.y, parentId };
  if (tool === "solution-template") return { ...common, parentId: undefined, kind: "solution-template", color: "#ffffff", label: "Решение задачи", w: 1080, h: 680, solution: createTaskSolutionData(), solutionLayout: defaultTaskSolutionLayout() };
  if (tool === "block") return { ...common, kind: "block", color: "#639bf2", label: "m", w: 170, h: 105, mass: 1, restitution: .15, airResistance: .01, velocity: { x: 0, y: 0 } };
  if (tool === "ball") return { ...common, kind: "ball", color: "#639bf2", label: "m", r: 58, mass: 1, restitution: .15, airResistance: .01, velocity: { x: 0, y: 0 } };
  if (tool === "pulley") return { ...common, kind: "pulley", color: "#ff401c", label: "", r: 55, movable: false };
  if (tool === "surface") return { ...common, kind: "surface", color: "#ffffff", w: 330, angle: 0, friction: 0, staticFriction: 0 };
  if (tool === "axes") return { ...common, kind: "axes", color: "#ffffff", w: 220, h: 160 };
  return { ...common, kind: "text", color: "#ffffff", text: "подпись", w: 220, h: 56 };
}

export function createDefaultFrame(point: Point, id: string): BoardObject {
  return { id, kind: "frame", color: "#639bf2", label: "Физическая модель", x: point.x, y: point.y, w: 720, h: 460, gravityEnabled: false };
}
