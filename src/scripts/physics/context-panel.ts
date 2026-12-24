import type { ObjectKind } from "./model";

export type ContextPanelState = {
  open: boolean;
  inspector: boolean;
  forces: boolean;
  simulation: boolean;
};

const INSPECTOR_HIDDEN_KINDS = new Set<ObjectKind>(["text", "task-card", "solution-template"]);

export function contextPanelState(options: {
  hasSelection: boolean;
  primaryKind?: ObjectKind;
  activeTool: string;
  simulationActive: boolean;
  canInspect: boolean;
  canUseForces: boolean;
  canSimulate: boolean;
}): ContextPanelState {
  const inspector = options.canInspect && options.hasSelection && !(options.primaryKind && INSPECTOR_HIDDEN_KINDS.has(options.primaryKind));
  const forces = options.canUseForces && (options.primaryKind === "vector" || options.activeTool === "vector");
  const simulation = options.canSimulate && (options.primaryKind === "frame" || options.simulationActive);

  return {
    open: inspector || forces || simulation,
    inspector,
    forces,
    simulation,
  };
}
