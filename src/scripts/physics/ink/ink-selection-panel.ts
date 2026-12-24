// Панель над выделенной лассо рукописью: «Слоем» и «Удалить».

import type { CameraTransform } from "../formula-overlay.ts";
import type { InkBounds } from "./ink-model.ts";

export type InkSelectionPanelCallbacks = {
  editable: () => boolean;
  onDelete: (ids: string[]) => void;
  /** Превратить выделенную рукопись в слой-объект, который можно прикрепить к схеме или шаблону. */
  onGroup: (ids: string[]) => void;
};

export class InkSelectionPanel {
  private readonly element = document.createElement("div");
  private readonly controller = new AbortController();
  private selectionKey = "";
  private ids: ReadonlySet<string> = new Set();
  private box: InkBounds | null = null;
  private camera: CameraTransform = { x: 0, y: 0, scale: 1 };
  private readonly callbacks: InkSelectionPanelCallbacks;
  private readonly root: HTMLElement;

  constructor(root: HTMLElement, callbacks: InkSelectionPanelCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.element.className = "ink-selection-panel";
    this.element.hidden = true;
    this.element.innerHTML = `
      <div class="ink-selection-bar">
        <button type="button" data-ink-act="group" title="Сделать слоем: рукопись станет объектом, который можно двигать и прикреплять к схеме или шаблону решения">▣ Слоем</button>
        <button type="button" data-ink-act="delete" title="Удалить выделенное" aria-label="Удалить выделенное">🗑</button>
      </div>`;
    root.append(this.element);
    const { signal } = this.controller;
    this.element.addEventListener("click", (event) => this.handleClick(event), { signal });
    // Касания панели не должны попадать на доску.
    for (const type of ["pointerdown", "pointerup", "pointermove"]) this.element.addEventListener(type, (event) => event.stopPropagation(), { signal });
  }

  destroy() {
    this.controller.abort();
    this.element.remove();
  }

  /** Обновляет выделение и положение. Вызывается на каждом кадре камеры, поэтому работа здесь лёгкая. */
  update(ids: ReadonlySet<string>, box: InkBounds | null, camera: CameraTransform) {
    this.camera = camera;
    this.ids = ids;
    this.box = box;
    this.selectionKey = [...ids].sort().join("|");
    const visible = ids.size > 0 && box !== null;
    this.element.hidden = !visible;
    if (!visible) return;
    const editable = this.callbacks.editable();
    this.element.querySelectorAll<HTMLButtonElement>("button").forEach((button) => { button.disabled = !editable; });
    this.position();
  }

  private position() {
    const box = this.box;
    if (!box) return;
    const { x, y, scale } = this.camera;
    const left = x + box.left * scale, top = y + box.top * scale, bottom = y + box.bottom * scale;
    const width = this.element.offsetWidth, height = this.element.offsetHeight;
    const maxLeft = Math.max(8, this.root.clientWidth - width - 8);
    const touch = document.documentElement.hasAttribute("data-board-touch");
    const topReserve = touch ? 72 : 8;
    const bottomReserve = 8;
    const maxTop = Math.max(topReserve, this.root.clientHeight - height - bottomReserve);
    const above = top - height - 12;
    const placedTop = above >= topReserve ? Math.min(above, maxTop) : Math.min(maxTop, bottom + 12);
    this.element.style.left = `${Math.min(maxLeft, Math.max(8, left))}px`;
    this.element.style.top = `${Math.max(topReserve, placedTop)}px`;
  }

  private handleClick(event: MouseEvent) {
    const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button") : null;
    if (!button || button.disabled || !this.selectionKey) return;
    const act = button.dataset.inkAct;
    if (act === "delete") this.callbacks.onDelete([...this.ids]);
    else if (act === "group") this.callbacks.onGroup([...this.ids]);
  }
}
