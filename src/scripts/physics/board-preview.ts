import { renderFormula } from "./formula-overlay.ts";
import { identifierToLatex, valueToLatex } from "./task-solution-model.ts";

export type FieldPreview = { objectId: string; field: string; row: string; value: string; point?: { x: number; y: number }; latex?: boolean; title?: string };
type Field = FieldPreview;
/** Удалённый ввод — только overlay. Не подменяет локальное поле и не попадает в историю/сохранение. */
export class BoardFieldPreview {
  private bubble = document.createElement("div");
  private remote: Field | null = null;
  private label = "Участник";
  private highlighted: HTMLElement | null = null;
  private lastSent = "";
  private expires = 0;
  private bindings = new AbortController();
  private timer: ReturnType<typeof setInterval>;
  constructor(private root: HTMLElement, private send: (message: Record<string, unknown>) => boolean, private extra?: (input: Element | null) => Field | null, private project?: (point: { x: number; y: number }) => { x: number; y: number }) {
    this.bubble.className = "board-field-preview";
    this.bubble.hidden = true;
    this.root.append(this.bubble);
    for (const type of ["input", "focusin", "focusout"]) document.addEventListener(type, () => queueMicrotask(() => this.publish()), { signal: this.bindings.signal });
    // Heartbeat сохраняет фокус во время паузы и восстанавливает потерянный предпросмотр.
    this.timer = setInterval(() => { this.publish(true); if (Date.now() > this.expires) this.clear(); }, 1500);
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
  receive(message: Record<string, unknown>, label: string) {
    if (message.field === null) { this.clear(); return; }
    const field = message.field as Field | undefined;
    if (!field || ![field.objectId, field.field, field.row, field.value].every((v) => typeof v === "string" && v.length <= 400)) return;
    if (field.point && (!Number.isFinite(field.point.x) || !Number.isFinite(field.point.y) || Math.abs(field.point.x) > 1e7 || Math.abs(field.point.y) > 1e7)) return;
    if (field.title !== undefined && (typeof field.title !== "string" || field.title.length > 80)) return;
    this.remote = field; this.label = label; this.expires = Date.now() + 5000; this.render();
  }
  render() {
    this.highlighted?.classList.remove("is-remote-focus"); this.highlighted = null;
    this.bubble.hidden = true;
    if (!this.remote) return;
    const data = this.remote;
    const editor = [...this.root.querySelectorAll<HTMLElement>("[data-object-id]")].find((node) => node.dataset.objectId === data.objectId);
    const input = editor && [...editor.querySelectorAll<HTMLElement>("[data-solution-field]")].find((node) => node.dataset.solutionField === data.field && (node.dataset.rowId ?? "") === data.row);
    if (!input && !data.point) return;
    if (input) { this.highlighted = input; input.classList.add("is-remote-focus"); }
    const title = document.createElement("span"); title.textContent = `${this.label}${data.title ? ` · ${data.title}` : ""}: `;
    const value = document.createElement("span");
    if (data.latex === true) renderFormula(value, data.value);
    else if (input?.hasAttribute("data-formula-input")) renderFormula(value, data.field.includes("symbol") ? identifierToLatex(data.value) : valueToLatex(data.value));
    else value.textContent = data.value || "…";
    this.bubble.replaceChildren(title, value); this.bubble.hidden = false;
    const parent = this.root.getBoundingClientRect();
    const point = data.point && this.project?.(data.point);
    const rect = input?.getBoundingClientRect() ?? { left: parent.left + (point?.x ?? 8), bottom: parent.top + (point?.y ?? 8) };
    this.bubble.style.maxWidth = `${Math.max(1, parent.width - 16)}px`;
    this.bubble.style.left = `${Math.max(4, Math.min(rect.left - parent.left, parent.width - this.bubble.offsetWidth - 8))}px`;
    this.bubble.style.top = `${Math.max(4, Math.min(rect.bottom - parent.top + 4, parent.height - this.bubble.offsetHeight - 8))}px`;
  }
  clear() { this.remote = null; this.highlighted?.classList.remove("is-remote-focus"); this.highlighted = null; this.bubble.hidden = true; }
  dispose() { this.bindings.abort(); clearInterval(this.timer); this.clear(); this.bubble.remove(); }
}
