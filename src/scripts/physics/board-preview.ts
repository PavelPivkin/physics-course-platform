import { renderFormula } from "./formula-overlay.ts";
import { identifierToLatex, valueToLatex } from "./task-solution-model.ts";

export type FieldPreview = { objectId: string; field: string; row: string; value: string; point?: { x: number; y: number }; latex?: boolean; title?: string };
type Field = FieldPreview;
/** Удалённый ввод — только overlay. Не подменяет локальное поле и не попадает в историю/сохранение. */
export class BoardFieldPreview {
  private bubbles = new Map<number, HTMLDivElement>();
  private remotes: ReadonlyArray<{ slot: number; label: string; color?: string; field: Field }> = [];
  private highlighted = new Set<HTMLElement>();
  private lastSent = "";
  private bindings = new AbortController();
  private timer: ReturnType<typeof setInterval>;
  constructor(private root: HTMLElement, private send: (message: Record<string, unknown>) => boolean, private extra?: (input: Element | null) => Field | null, private project?: (point: { x: number; y: number }) => { x: number; y: number }) {
    for (const type of ["input", "focusin", "focusout"]) document.addEventListener(type, () => queueMicrotask(() => this.publish()), { signal: this.bindings.signal });
    // Heartbeat сохраняет фокус во время паузы и восстанавливает потерянный предпросмотр.
    this.timer = setInterval(() => this.publish(true), 1500);
  }
  private publish(force = false) {
    const input = document.activeElement;
    const editor = input instanceof HTMLElement ? input.closest<HTMLElement>("[data-object-id]") : null;
    const field = input instanceof HTMLInputElement || input instanceof HTMLSelectElement || input instanceof HTMLTextAreaElement
      ? input.dataset.solutionField : undefined;
    const value = editor?.dataset.objectId && field && this.root.contains(editor)
      ? { objectId: editor.dataset.objectId, field, row: (input as HTMLElement).dataset.rowId ?? "", value: (input as HTMLInputElement).value.slice(0, 400) } : this.extra?.(input) ?? null;
    const key = JSON.stringify(value);
    if (force || key !== this.lastSent) { if (this.send({ type: "field-preview", field: value })) this.lastSent = key; }
  }
  /** Проверка чужого предпросмотра: в парном режиме данные приходят напрямую от собеседника. */
  static read(message: Record<string, unknown>): Field | null {
    const field = message.field as Field | undefined;
    if (!field || ![field.objectId, field.field, field.row, field.value].every((v) => typeof v === "string" && v.length <= 400)) return null;
    if (field.point && (!Number.isFinite(field.point.x) || !Number.isFinite(field.point.y) || Math.abs(field.point.x) > 1e7 || Math.abs(field.point.y) > 1e7)) return null;
    if (field.title !== undefined && (typeof field.title !== "string" || field.title.length > 80)) return null;
    return field;
  }
  /** Что сейчас вводят другие: не больше нескольких пузырей, по одному на участника. Источник — реестр удалённых участников. */
  setRemotes(items: ReadonlyArray<{ slot: number; label: string; color?: string; field: Field }>) {
    if (items.length === this.remotes.length && items.every((item, index) => item.slot === this.remotes[index].slot && item.field === this.remotes[index].field && item.label === this.remotes[index].label)) return;
    this.remotes = items; this.render();
  }
  /** Поля с чужим фокусом: чтобы мягко предупредить, что их редактирует другой. */
  remoteFocus(objectId: string, field: string, row = "") { return this.remotes.find((item) => item.field.objectId === objectId && item.field.field === field && item.field.row === row) ?? null; }
  render() {
    for (const node of this.highlighted) node.classList.remove("is-remote-focus");
    this.highlighted.clear();
    const live = new Set(this.remotes.map((item) => item.slot));
    for (const [slot, node] of this.bubbles) if (!live.has(slot)) { node.remove(); this.bubbles.delete(slot); }
    for (const item of this.remotes) this.renderBubble(item);
  }
  private renderBubble(item: { slot: number; label: string; color?: string; field: Field }) {
    const data = item.field;
    let bubble = this.bubbles.get(item.slot);
    if (!bubble) { bubble = document.createElement("div"); bubble.className = "board-field-preview"; this.root.append(bubble); this.bubbles.set(item.slot, bubble); }
    bubble.hidden = true;
    const editor = [...this.root.querySelectorAll<HTMLElement>("[data-object-id]")].find((node) => node.dataset.objectId === data.objectId);
    const input = editor && [...editor.querySelectorAll<HTMLElement>("[data-solution-field]")].find((node) => node.dataset.solutionField === data.field && (node.dataset.rowId ?? "") === data.row);
    if (!input && !data.point) return;
    if (input) { this.highlighted.add(input); input.classList.add("is-remote-focus"); }
    const title = document.createElement("span"); title.textContent = `${item.label}${data.title ? ` · ${data.title}` : ""}: `;
    if (item.color) title.style.color = item.color;
    const value = document.createElement("span");
    if (data.latex === true) renderFormula(value, data.value);
    else if (input?.hasAttribute("data-formula-input")) renderFormula(value, data.field.includes("symbol") ? identifierToLatex(data.value) : valueToLatex(data.value));
    else value.textContent = data.value || "…";
    bubble.replaceChildren(title, value); bubble.hidden = false;
    const parent = this.root.getBoundingClientRect();
    const point = data.point && this.project?.(data.point);
    const rect = input?.getBoundingClientRect() ?? { left: parent.left + (point?.x ?? 8), bottom: parent.top + (point?.y ?? 8) };
    // Пузыри разных участников у одного поля не налезают друг на друга: каждый следующий ниже на высоту пузыря.
    const stack = [...this.bubbles.keys()].filter((slot) => slot < item.slot && !this.bubbles.get(slot)!.hidden && Math.abs(this.bubbles.get(slot)!.offsetTop - (rect.bottom - parent.top + 4)) < 28).length;
    bubble.style.maxWidth = `${Math.max(1, parent.width - 16)}px`;
    bubble.style.left = `${Math.max(4, Math.min(rect.left - parent.left, parent.width - bubble.offsetWidth - 8))}px`;
    bubble.style.top = `${Math.max(4, Math.min(rect.bottom - parent.top + 4 + stack * (bubble.offsetHeight + 4), parent.height - bubble.offsetHeight - 8))}px`;
  }
  clear() { this.remotes = []; this.render(); }
  dispose() { this.bindings.abort(); clearInterval(this.timer); this.clear(); }
}
