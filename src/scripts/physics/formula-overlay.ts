import katex from "katex";
import { forceLabelPoint } from "./diagram-geometry.ts";
import { normalizeFormulaSource } from "./formula-model";
import type { BoardObject, BodyTelemetry, ComputedForceVector, Point } from "./model";
import { vectorValueLatex } from "./vector-label-format.ts";

export type CameraTransform = { x: number; y: number; scale: number };

const KATEX_OPTIONS = {
  throwOnError: false,
  strict: false as const,
  trust: false,
  errorColor: "#ff765c",
  output: "htmlAndMathml" as const,
};

export function renderFormula(element: HTMLElement, source: unknown, displayMode = false) {
  const normalized = normalizeFormulaSource(source);
  if (element.dataset.formulaSource === normalized && element.dataset.displayMode === String(displayMode)) return;
  katex.render(normalized, element, { ...KATEX_OPTIONS, displayMode });
  element.dataset.formulaSource = normalized;
  element.dataset.displayMode = String(displayMode);
  element.setAttribute("aria-label", normalized);
}

export class FormulaOverlay {
  private readonly world = document.createElement("div");
  private readonly nodes = new Map<string, HTMLDivElement>();
  private readonly vectorNodes = new Map<string, HTMLDivElement>();

  constructor(private readonly root: HTMLElement) {
    this.world.className = "formula-overlay-world";
    this.root.replaceChildren(this.world);
  }

  render(objects: BoardObject[], selectedIds: ReadonlySet<string>, camera: CameraTransform, computedForces: ComputedForceVector[] = [], telemetry: BodyTelemetry[] = [], editedVectorId: string | null = null) {
    const formulas = objects.filter((object) => object.kind === "formula");
    const visibleIds = new Set(formulas.map((object) => object.id));
    for (const [id, node] of this.nodes) {
      if (visibleIds.has(id)) continue;
      node.remove();
      this.nodes.delete(id);
    }
    for (const formula of formulas) {
      let node = this.nodes.get(formula.id);
      if (!node) {
        node = document.createElement("div");
        node.className = "canvas-formula";
        node.dataset.objectId = formula.id;
        this.nodes.set(formula.id, node);
        this.world.append(node);
      }
      node.style.left = `${finite(formula.x)}px`;
      node.style.top = `${finite(formula.y)}px`;
      node.classList.toggle("is-selected", selectedIds.has(formula.id));
      renderFormula(node, formula.text);
      const width = node.offsetWidth;
      const height = node.offsetHeight;
      if (width > 0 && height > 0) {
        formula.w = width;
        formula.h = height;
      }
    }
    const labels = vectorLabels(objects, computedForces, telemetry, editedVectorId);
    const visibleVectorIds = new Set(labels.map((label) => label.id));
    for (const [id, node] of this.vectorNodes) {
      if (visibleVectorIds.has(id)) continue;
      node.remove();
      this.vectorNodes.delete(id);
    }
    for (const label of labels) {
      let node = this.vectorNodes.get(label.id);
      if (!node) {
        node = document.createElement("div");
        node.className = "canvas-vector-label";
        this.vectorNodes.set(label.id, node);
        this.world.append(node);
      }
      node.style.left = `${label.point.x}px`;
      node.style.top = `${label.point.y}px`;
      node.style.opacity = String(label.opacity);
      renderFormula(node, label.source);
    }
    this.world.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`;
  }

  destroy() {
    this.nodes.clear();
    this.vectorNodes.clear();
    this.root.replaceChildren();
  }
}

type VectorLabel = { id: string; point: Point; source: string; opacity: number };

function vectorLabels(objects: BoardObject[], computedForces: ComputedForceVector[], telemetry: BodyTelemetry[], editedVectorId: string | null): VectorLabel[] {
  const labels: VectorLabel[] = objects.filter((object) => object.kind === "vector").map((object) => {
    const start = { x: finite(object.x1), y: finite(object.y1) }, end = { x: finite(object.x2), y: finite(object.y2) };
    return { id: `vector:${object.id}`, point: forceLabelPoint(start, end), source: vectorValueLatex(object.label || "F", object.id === editedVectorId ? object.force : undefined), opacity: 1 };
  });
  for (const force of computedForces) {
    const length = Math.min(120, 30 + Math.log1p(force.magnitude) * 28);
    const directionLength = Math.hypot(force.direction.x, force.direction.y) || 1;
    const end = { x: force.origin.x + force.direction.x / directionLength * length, y: force.origin.y + force.direction.y / directionLength * length };
    labels.push({ id: `computed:${force.bodyId}:${force.kind}`, point: forceLabelPoint(force.origin, end), source: vectorValueLatex(force.kind === "normal" ? "N" : "Fтр", force.magnitude, "Н", "расч."), opacity: .82 });
  }
  for (const item of telemetry) {
    const vectors = [
      { value: item.velocity, label: "v", unit: "м/с", scale: 10, offsetY: -12, opacity: .68 },
      { value: item.acceleration, label: "a", unit: "м/с²", scale: 4, offsetY: 0, opacity: .78 },
      { value: item.resultantForce, label: "ΣF", unit: "Н", scale: 3, offsetY: 12, opacity: .9 },
    ];
    for (const vector of vectors) {
      const magnitude = Math.hypot(vector.value.x, vector.value.y);
      if (!magnitude) continue;
      const start = { x: item.origin.x, y: item.origin.y + vector.offsetY };
      const length = Math.min(115, 24 + magnitude * vector.scale);
      const end = { x: start.x + vector.value.x / magnitude * length, y: start.y + vector.value.y / magnitude * length };
      labels.push({ id: `telemetry:${item.bodyId}:${vector.label}`, point: forceLabelPoint(start, end), source: vectorValueLatex(vector.label, magnitude, vector.unit), opacity: vector.opacity });
    }
  }
  return labels;
}

function finite(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
