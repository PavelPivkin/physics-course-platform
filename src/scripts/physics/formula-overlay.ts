import katex from "katex";
import { normalizeFormulaSource } from "./formula-model";
import type { BoardObject } from "./model";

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

  constructor(private readonly root: HTMLElement) {
    this.world.className = "formula-overlay-world";
    this.root.replaceChildren(this.world);
  }

  render(objects: BoardObject[], selectedIds: ReadonlySet<string>, camera: CameraTransform) {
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
    this.world.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`;
  }

  destroy() {
    this.nodes.clear();
    this.root.replaceChildren();
  }
}

function finite(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
