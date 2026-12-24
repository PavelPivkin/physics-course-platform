import assert from "node:assert/strict";
import test from "node:test";
import { contextPanelState } from "./context-panel.ts";

const capabilities = { canInspect: true, canUseForces: true, canSimulate: true };

test("context panel stays closed without selection or an active contextual mode", () => {
  assert.deepEqual(contextPanelState({ ...capabilities, hasSelection: false, activeTool: "select", simulationActive: false }), {
    open: false,
    inspector: false,
    forces: false,
    simulation: false,
  });
});

test("text selection does not open the inspector", () => {
  assert.deepEqual(contextPanelState({ ...capabilities, hasSelection: true, primaryKind: "text", activeTool: "select", simulationActive: false }), {
    open: false,
    inspector: false,
    forces: false,
    simulation: false,
  });
});

test("task card and solution template selection do not open the inspector", () => {
  for (const primaryKind of ["task-card", "solution-template"] as const) {
    assert.deepEqual(contextPanelState({ ...capabilities, hasSelection: true, primaryKind, activeTool: "select", simulationActive: false }), {
      open: false,
      inspector: false,
      forces: false,
      simulation: false,
    });
  }
});

test("body selection opens only the object inspector", () => {
  assert.deepEqual(contextPanelState({ ...capabilities, hasSelection: true, primaryKind: "block", activeTool: "select", simulationActive: false }), {
    open: true,
    inspector: true,
    forces: false,
    simulation: false,
  });
});

test("force section opens for a selected vector or while drawing one", () => {
  assert.equal(contextPanelState({ ...capabilities, hasSelection: true, primaryKind: "vector", activeTool: "select", simulationActive: false }).forces, true);
  assert.equal(contextPanelState({ ...capabilities, hasSelection: false, activeTool: "vector", simulationActive: false }).forces, true);
});

test("simulation section stays hidden when the board has no simulate capability", () => {
  assert.equal(contextPanelState({
    canInspect: true, canUseForces: true, canSimulate: false,
    hasSelection: true, primaryKind: "frame", activeTool: "select", simulationActive: false,
  }).simulation, false);
});

test("simulation section opens only for a frame or an active simulation", () => {
  assert.equal(contextPanelState({ ...capabilities, hasSelection: true, primaryKind: "frame", activeTool: "select", simulationActive: false }).simulation, true);
  assert.equal(contextPanelState({ ...capabilities, hasSelection: true, primaryKind: "block", activeTool: "select", simulationActive: false }).simulation, false);
  assert.equal(contextPanelState({ ...capabilities, hasSelection: false, activeTool: "select", simulationActive: true }).simulation, true);
});

test("capabilities keep unavailable contextual sections hidden", () => {
  const state = contextPanelState({
    hasSelection: true,
    primaryKind: "vector",
    activeTool: "vector",
    simulationActive: true,
    canInspect: false,
    canUseForces: false,
    canSimulate: false,
  });
  assert.equal(state.open, false);
});
