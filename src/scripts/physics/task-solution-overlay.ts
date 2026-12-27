import { renderFormula, type CameraTransform } from "./formula-overlay.ts";
import type { BoardObject } from "./model.ts";
import {
  identifierToLatex,
  normalizeTaskSolutionData,
  normalizeTaskSolutionLayout,
  siConversionRequired,
  solutionSlotIds,
  validateTaskSolution,
  valueToLatex,
  type TaskSolutionData,
  type TaskSolutionLayout,
} from "./task-solution-model.ts";
import { parsePrompt, parsePromptSegments, type PromptSegment } from "./task-solution-text.ts";
import { filterUnitSuggestions } from "./unit-catalog.ts";
import { stickyPaletteTranslation } from "./sticky-palette.ts";

export type TaskSolutionOverlayCallbacks = {
  editable: () => boolean;
  onCommit: (objectId: string, data: TaskSolutionData) => void;
  onLayoutCommit: (objectId: string, layout: TaskSolutionLayout) => void;
  onContentHeight: (objectId: string, requiredHeight: number) => void;
  onHints: (objectId: string) => void;
  onCheck: (objectId: string) => void;
};

export class TaskSolutionOverlay {
  private readonly world = document.createElement("div");
  private readonly nodes = new Map<string, HTMLDivElement>();
  private readonly bindings = new Map<string, AbortController>();
  private readonly layouts = new Map<string, TaskSolutionLayout>();
  private readonly collapsedStates = new Map<string, boolean>();
  private readonly collapseTimers = new Map<string, number>();
  private readonly measurementFrames = new Map<string, number>();
  private readonly checkedIds = new Set<string>();

  constructor(private readonly root: HTMLElement, private readonly callbacks: TaskSolutionOverlayCallbacks) {
    this.world.className = "task-solution-overlay-world";
    this.root.replaceChildren(this.world);
  }

  render(objects: BoardObject[], selectedIds: ReadonlySet<string>, camera: CameraTransform) {
    this.world.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`;
    const templates = objects.filter((object) => object.kind === "solution-template");
    const visibleIds = new Set(templates.map((object) => object.id));
    for (const [id, node] of this.nodes) {
      if (visibleIds.has(id)) continue;
      this.bindings.get(id)?.abort();
      this.bindings.delete(id);
      this.layouts.delete(id);
      this.collapsedStates.delete(id);
      const timer = this.collapseTimers.get(id);
      if (timer !== undefined) window.clearTimeout(timer);
      this.collapseTimers.delete(id);
      const measurementFrame = this.measurementFrames.get(id);
      if (measurementFrame !== undefined) window.cancelAnimationFrame(measurementFrame);
      this.measurementFrames.delete(id);
      node.remove();
      this.nodes.delete(id);
    }
    for (const object of templates) this.renderTemplate(object, selectedIds.has(object.id), objects);
    this.updateStickyBlockBanks(camera.scale);
  }

  private updateStickyBlockBanks(scale: number) {
    const viewport = this.root.getBoundingClientRect();
    const viewportBottom = viewport.bottom - 12;
    for (const node of this.nodes.values()) {
      const bank = node.querySelector<HTMLElement>(".available-solution-blocks");
      const assembled = node.querySelector<HTMLElement>(".assembled-solution");
      if (!bank || !assembled) continue;
      bank.style.transform = "";
      const natural = bank.getBoundingClientRect();
      const assembledRect = assembled.getBoundingClientRect();
      const upperBoundary = assembledRect.top;
      const translateY = stickyPaletteTranslation(natural.top, natural.bottom, viewportBottom, upperBoundary);
      bank.style.transform = translateY < -.5 ? `translateY(${translateY / Math.max(scale, .01)}px)` : "";
      bank.classList.toggle("is-stuck", translateY < -.5);
    }
  }

  private renderTemplate(object: BoardObject, selected: boolean, objects: BoardObject[]) {
    const width = finite(object.w, 1080), height = finite(object.h, 680);
    const layout = normalizeTaskSolutionLayout(object.solutionLayout, width, height);
    this.layouts.set(object.id, layout);
    const data = normalizeTaskSolutionData(object.solution);
    const childFrames = objects.filter((candidate) => candidate.kind === "frame" && candidate.parentId === object.id);
    if (childFrames.length) {
      const contentTop = finite(object.y) - height / 2 + 58;
      const bottom = Math.max(...childFrames.map((frame) => finite(frame.y) + finite(frame.h, 460) / 2));
      data.diagramHeight = Math.min(4800, Math.max(0, Math.ceil(bottom - contentTop + 18)));
    } else data.diagramHeight = 0;
    object.solution = data;
    object.solutionLayout = layout;
    let node = this.nodes.get(object.id);
    if (!node) {
      node = document.createElement("div");
      node.className = "task-solution-editor";
      node.dataset.objectId = object.id;
      this.nodes.set(object.id, node);
      this.world.append(node);
    }
    const previousCollapsed = this.collapsedStates.get(object.id);
    this.collapsedStates.set(object.id, layout.siCollapsed);
    if (previousCollapsed !== undefined && previousCollapsed !== layout.siCollapsed) {
      node.classList.add("is-si-animating");
      const previousTimer = this.collapseTimers.get(object.id);
      if (previousTimer !== undefined) window.clearTimeout(previousTimer);
      const timer = window.setTimeout(() => {
        node?.classList.remove("is-si-animating");
        this.collapseTimers.delete(object.id);
      }, 240);
      this.collapseTimers.set(object.id, timer);
    }
    node.style.left = `${finite(object.x) - width / 2}px`;
    node.style.top = `${finite(object.y) - height / 2}px`;
    node.style.width = `${width}px`;
    node.style.height = `${height}px`;
    node.style.setProperty("--given-width", `${layout.givenWidth}px`);
    node.style.setProperty("--si-width", `${layout.siCollapsed ? 0 : layout.siWidth}px`);
    node.style.setProperty("--given-height", `${layout.givenHeight}px`);
    node.style.setProperty("--answer-height", `${layout.answerHeight}px`);
    node.classList.toggle("is-selected", selected);
    node.classList.toggle("is-si-collapsed", layout.siCollapsed);
    const signature = JSON.stringify({ data, checked: this.checkedIds.has(object.id) });
    if (node.dataset.signature === signature) {
      updateCollapseButton(node, layout.siCollapsed);
      this.scheduleContentMeasurement(object.id, node);
      return;
    }
    node.dataset.signature = signature;
    this.bindings.get(object.id)?.abort();
    const binding = new AbortController();
    this.bindings.set(object.id, binding);
    node.innerHTML = templateMarkup(data, layout, this.checkedIds.has(object.id));
    updateCollapseButton(node, layout.siCollapsed);
    this.bindTemplate(node, object.id, data, layout, binding.signal);
    this.scheduleContentMeasurement(object.id, node);
  }

  private scheduleContentMeasurement(objectId: string, node: HTMLDivElement) {
    const previous = this.measurementFrames.get(objectId);
    if (previous !== undefined) window.cancelAnimationFrame(previous);
    const frame = window.requestAnimationFrame(() => {
      this.measurementFrames.delete(objectId);
      const section = node.querySelector<HTMLElement>(".solution-section");
      const content = section?.querySelector<HTMLElement>(".solution-guided-tools");
      if (!section || !content) return;
      this.callbacks.onContentHeight(objectId, Math.ceil(content.offsetTop + content.scrollHeight + 14));
    });
    this.measurementFrames.set(objectId, frame);
  }

  private bindTemplate(node: HTMLElement, objectId: string, current: TaskSolutionData, layout: TaskSolutionLayout, signal: AbortSignal) {
    renderPreviews(node);
    node.querySelectorAll<HTMLButtonElement>("[data-add-quantity]").forEach((button) => {
      button.addEventListener("click", () => {
        const row = button.closest(".task-solution-row");
        row?.classList.add("is-editing");
        row?.querySelector<HTMLInputElement>("[data-formula-input]")?.focus();
      }, { signal });
    });
    node.querySelectorAll<HTMLInputElement>("[data-formula-input]").forEach((input) => {
      input.addEventListener("input", () => {
        renderInputPreview(input);
        updateEmptyRowState(input);
      }, { signal });
      input.addEventListener("blur", () => {
        if (!input.value.trim()) input.closest(".task-solution-row")?.classList.remove("is-editing");
      }, { signal });
    });
    node.querySelectorAll<HTMLInputElement>("[data-unit-input]").forEach((input) => {
      input.addEventListener("input", () => renderUnitSuggestions(input), { signal });
      input.addEventListener("keydown", (event) => handleUnitKeyboard(event, input), { signal });
      input.addEventListener("blur", () => window.setTimeout(() => closeUnitSuggestions(input), 0), { signal });
    });
    node.addEventListener("pointerdown", (event) => {
      const suggestion = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-unit-suggestion]");
      if (!suggestion) return;
      event.preventDefault();
      const input = suggestion.closest(".unit-combobox")?.querySelector<HTMLInputElement>("[data-unit-input]");
      if (!input) return;
      input.value = suggestion.dataset.unitSuggestion || "";
      closeUnitSuggestions(input);
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, { signal });
    node.addEventListener("change", (event) => {
      if (!this.callbacks.editable()) return;
      const control = (event.target as HTMLElement).closest<HTMLInputElement | HTMLSelectElement>("[data-solution-field]");
      if (!control) return;
      const data = structuredClone(current);
      updateField(data, control);
      this.callbacks.onCommit(objectId, normalizeTaskSolutionData(data));
    }, { signal });
    node.querySelector("[data-si-mode]")?.addEventListener("click", () => {
      if (!this.callbacks.editable()) return;
      const data = structuredClone(current);
      for (const row of data.siRows) {
        const numeric = Number(row.coefficient.replace(",", "."));
        if (!Number.isFinite(numeric) || numeric === 0) continue;
        if (data.siMode === "decimal") {
          const exponent = Math.floor(Math.log10(Math.abs(numeric)));
          row.coefficient = formatEditableNumber(numeric / 10 ** exponent);
          row.exponent = exponent;
        } else {
          row.coefficient = formatEditableNumber(numeric * 10 ** row.exponent);
          row.exponent = 0;
        }
      }
      data.siMode = data.siMode === "decimal" ? "scientific" : "decimal";
      this.callbacks.onCommit(objectId, normalizeTaskSolutionData(data));
    }, { signal });
    node.querySelector("[data-si-collapse]")?.addEventListener("click", () => {
      if (!this.callbacks.editable()) return;
      const currentLayout = this.layouts.get(objectId) || layout;
      this.callbacks.onLayoutCommit(objectId, { ...currentLayout, siCollapsed: !currentLayout.siCollapsed });
    }, { signal });
    node.querySelector("[data-solution-hints]")?.addEventListener("click", () => this.callbacks.onHints(objectId), { signal });
    node.querySelector("[data-solution-check]")?.addEventListener("click", () => {
      this.checkedIds.add(objectId);
      this.callbacks.onCheck(objectId);
    }, { signal });
    node.querySelectorAll<HTMLButtonElement>("[data-available-block]").forEach((button) => button.addEventListener("click", () => {
      if (!this.callbacks.editable()) return;
      const data = structuredClone(current);
      const id = button.dataset.availableBlock || "";
      if (id) placeSolutionBlock(data, id, firstEmptySolutionSlot(data));
      this.callbacks.onCommit(objectId, normalizeTaskSolutionData(data));
    }, { signal }));
    node.querySelectorAll<HTMLButtonElement>("[data-assembled-index]").forEach((button) => button.addEventListener("click", () => {
      if (!this.callbacks.editable()) return;
      const data = structuredClone(current);
      removeSolutionBlock(data, Number(button.dataset.assembledIndex));
      this.callbacks.onCommit(objectId, normalizeTaskSolutionData(data));
    }, { signal }));
    node.querySelectorAll<HTMLElement>("[data-drag-block-id]").forEach((block) => block.addEventListener("dragstart", (event) => {
      if (!this.callbacks.editable() || !event.dataTransfer) return;
      const payload = JSON.stringify({ id: block.dataset.dragBlockId || "", sourceIndex: block.dataset.assembledIndex });
      event.dataTransfer.setData("text/plain", payload);
      event.dataTransfer.effectAllowed = "move";
      block.classList.add("is-dragging");
    }, { signal }));
    node.querySelectorAll<HTMLElement>("[data-drag-block-id]").forEach((block) => block.addEventListener("dragend", () => {
      block.classList.remove("is-dragging");
      node.querySelectorAll(".solution-drop-slot.is-drag-over").forEach((slot) => slot.classList.remove("is-drag-over"));
    }, { signal }));
    node.querySelectorAll<HTMLElement>("[data-solution-slot]").forEach((slot) => {
      slot.addEventListener("dragover", (event) => {
        if (!this.callbacks.editable()) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        slot.classList.add("is-drag-over");
      }, { signal });
      slot.addEventListener("dragleave", (event) => {
        if (event.relatedTarget instanceof Node && slot.contains(event.relatedTarget)) return;
        slot.classList.remove("is-drag-over");
      }, { signal });
      slot.addEventListener("drop", (event) => {
        event.preventDefault();
        slot.classList.remove("is-drag-over");
        if (!this.callbacks.editable() || !event.dataTransfer) return;
        const payload = parseSolutionDragPayload(event.dataTransfer.getData("text/plain"));
        if (!payload?.id) return;
        const data = structuredClone(current);
        placeSolutionBlock(data, payload.id, Number(slot.dataset.solutionSlot), payload.sourceIndex);
        this.callbacks.onCommit(objectId, normalizeTaskSolutionData(data));
      }, { signal });
    });
  }
}

function checkState(state: string | undefined, reveal: boolean) {
  if (!reveal) return "neutral";
  return state === "correct" ? "correct" : "incorrect";
}

function siCheckState(data: TaskSolutionData, symbol: string, reveal: boolean, state: string | undefined) {
  if (!reveal) return "neutral";
  if (state === "correct" || state === "incorrect") return state;
  const target = data.expected.given.find((item) => item.symbol.replace(/[\s_{}\\]/g, "") === symbol.replace(/[\s_{}\\]/g, ""));
  return target && !siConversionRequired(target) ? "neutral" : "incorrect";
}

function templateMarkup(data: TaskSolutionData, layout: TaskSolutionLayout, reveal: boolean) {
  const validation = data.mode === "guided" && reveal ? validateTaskSolution(data) : null;
  const visibleGivenRows = data.mode === "guided" ? data.givenRows.filter((row) => row.symbol) : data.givenRows;
  const visibleFindRows = data.mode === "guided" ? data.findRows.filter((row) => row.symbol) : data.findRows;
  const given = visibleGivenRows.map((row) => {
    const locked = data.mode === "guided" && data.expected.given.some((item) => normalized(item.symbol) === normalized(row.symbol));
    const empty = !row.symbol && !row.value && !row.unit;
    return `<div class="task-solution-row given-row${empty ? " is-empty" : ""}" data-state="${checkState(validation?.given[row.id], Boolean(validation))}">
      ${empty ? addQuantityButton("Добавить величину в «Дано»") : ""}${formulaInput("given-symbol", row.id, row.symbol, empty ? "Обозначение" : "m1", locked)}<span class="row-sign">=</span>
      <div class="value-unit-entry">${formulaInput("given-value", row.id, row.value, "2,5")}${unitPicker("given-unit", row.id, row.unit)}</div>
    </div>`;
  }).join("") || `<p class="task-solution-empty">Преподаватель ещё не настроил «Дано»</p>`;
  const find = visibleFindRows.map((row) => {
    const locked = data.mode === "guided" && data.expected.find.some((symbol) => normalized(symbol) === normalized(row.symbol));
    const empty = !row.symbol;
    return `<div class="task-solution-row find-row${empty ? " is-empty" : ""}" data-state="${checkState(validation?.find[row.id], Boolean(validation))}">
      ${empty ? addQuantityButton("Добавить искомую величину") : ""}${formulaInput("find-symbol", row.id, row.symbol, empty ? "Обозначение" : "F", locked)}<span class="row-sign">— ?</span>
    </div>`;
  }).join("") || `<p class="task-solution-empty">Преподаватель ещё не настроил «Найти»</p>`;
  const si = data.givenRows.filter((row) => row.symbol || row.value || row.unit).map((row) => {
    const siRow = data.siRows.find((item) => item.sourceId === row.id) || { coefficient: "", exponent: 0, unit: "" };
    const exponent = data.siMode === "scientific" && siRow.coefficient ? `<span class="si-times">· 10</span><input class="si-exponent" data-solution-field="si-exponent" data-row-id="${escapeAttribute(row.id)}" type="number" min="-24" max="24" step="1" value="${siRow.exponent}" aria-label="Степень десяти" />` : "";
    return `<div class="task-solution-row si-row" data-state="${siCheckState(data, row.symbol, Boolean(validation), validation?.si[row.id])}">
      <div class="value-unit-entry si-value-unit">${formulaInput("si-coefficient", row.id, siRow.coefficient, "")}${exponent}${unitPicker("si-unit", row.id, siRow.unit, "")}</div>
    </div>`;
  }).join("");
  const answerSymbol = visibleFindRows.find((row) => row.symbol)?.symbol || data.expected.find.find(Boolean) || "";
  const usedBlockIds = new Set(data.assembledBlockIds);
  const availableBlocks = data.blocks
    .filter((block) => !usedBlockIds.has(block.id))
    .map((block) => `<button type="button" class="solution-block ${block.kind}" data-available-block="${escapeAttribute(block.id)}" data-drag-block-id="${escapeAttribute(block.id)}" draggable="true">${blockMarkup(block)}</button>`)
    .join("");
  const assembledBlocks = data.assembledBlockIds.map((id, index) => {
    const block = data.blocks.find((item) => item.id === id);
    if (!block) return "";
    return `<button type="button" class="solution-block assembled ${block.kind}" data-assembled-index="${index}" data-drag-block-id="${escapeAttribute(block.id)}" draggable="true" title="Перетащить или убрать блок">${blockMarkup(block)}</button>`;
  }).join("");
  let slotIndex = 0;
  const firstEmptySlot = firstEmptySolutionSlot(data);
  const expectedSlotIds = solutionSlotIds(data.solutionSteps);
  const solutionCorrect = Boolean(validation && validation.solution === "correct");
  const slotMarkup = (index: number, inline: boolean) => {
    const blockId = data.assembledBlockIds[index];
    const block = blockId ? data.blocks.find((item) => item.id === blockId) : undefined;
    const expected = expectedSlotIds[index];
    const tag = inline ? "span" : "div";
    const filledState = block && expected
      ? block.id !== expected ? " is-incorrect" : solutionCorrect ? " is-correct" : ""
      : "";
    const state = `${block ? " is-filled" : index === firstEmptySlot ? " is-next" : ""}${filledState}`;
    const content = block
      ? `<button type="button" class="solution-block assembled ${block.kind}${inline ? " inline" : ""}${filledState}" data-assembled-index="${index}" data-drag-block-id="${escapeAttribute(block.id)}" draggable="true" title="Перетащить или убрать блок">${blockMarkup(block)}</button>`
      : inline ? "" : `<span class="slot-placeholder">Перетащите математическую запись сюда</span>`;
    return `<${tag} class="solution-drop-slot${inline ? " inline" : ""}${state}" data-solution-slot="${index}">${content}</${tag}>`;
  };
  const segmentMarkup = (segment: PromptSegment) => {
    if (segment.type === "text") return escapeHtml(segment.value);
    if (segment.type === "math") return `<span class="solution-inline-math" data-inline-formula="${escapeAttribute(segment.latex)}"></span>`;
    return slotMarkup(slotIndex++, true);
  };
  const solutionSteps = data.solutionSteps.map((step, index) => {
    let hasSlot = false;
    const body = parsePrompt(step.prompt).map((line) => {
      if (line.block) { hasSlot = true; return slotMarkup(slotIndex++, false); }
      if (!line.segments.length) return "";
      hasSlot ||= line.segments.some((segment) => segment.type === "slot");
      return `<p>${line.segments.map(segmentMarkup).join("")}</p>`;
    }).join("");
    // Старые этапы: один пропуск под текстом.
    const legacySlot = step.expectedBlockId && !hasSlot ? slotMarkup(slotIndex++, false) : "";
    const slotted = hasSlot || Boolean(legacySlot);
    return `<div class="solution-step${slotted ? " has-slot" : " is-static"}">
      <span class="solution-step-number">${index + 1}</span><div class="solution-step-content">${body}${legacySlot}</div>
    </div>`;
  }).join("");
  const assembledContent = solutionSteps || assembledBlocks || `<span>Соберите решение из блоков</span>`;
  const guided = data.mode === "guided" ? `<div class="solution-guided-tools"${data.diagramHeight ? ` style="padding-top:${data.diagramHeight}px"` : ""}>
    <div class="solution-toolbar"><button class="solution-hint-button" type="button" data-solution-hints aria-label="Открыть подсказки" title="Подсказка">?</button></div>
    <div class="assembled-solution${solutionSteps ? " has-steps" : ""}" data-state="${validation ? (validation.solution === "correct" ? "correct" : "incorrect") : "empty"}">${assembledContent}</div>
    <div class="available-solution-blocks">${availableBlocks || `<span>${data.blocks.length ? "Все блоки уже использованы" : "Преподаватель ещё не добавил блоки"}</span>`}</div>
  </div>` : "";
  const checkButton = data.mode === "guided" ? `<button type="button" class="answer-check-button" data-solution-check>Проверить</button>` : "";
  return `<section class="task-solution-section given-section">${given}</section>
    <section class="task-solution-section find-section">${find}</section>
    <section class="task-solution-section si-section"><button type="button" class="si-collapse-button" data-si-collapse title="${layout.siCollapsed ? "Показать колонку СИ" : "Скрыть колонку СИ"}" aria-label="${layout.siCollapsed ? "Показать колонку СИ" : "Скрыть колонку СИ"}">‹</button><div class="si-collapsible-content"><button type="button" class="si-mode-button" data-si-mode title="Переключить вид числа" aria-label="Переключить обычную и степенную запись">${data.siMode === "scientific" ? "×10ⁿ" : "123"}</button>${si}</div></section>
    <section class="task-solution-section solution-section">${guided}</section>
    <section class="task-solution-section answer-section" data-state="${checkState(validation?.answer, Boolean(validation))}"><div class="answer-entry"><span class="answer-symbol quantity-entry" data-inline-formula="${escapeAttribute(identifierToLatex(answerSymbol))}"></span><span class="row-sign">=</span><div class="value-unit-entry">${formulaInput("answer-value", "answer", data.answer.value, "4,9")}${unitPicker("answer-unit", "answer", data.answer.unit)}</div></div>${checkButton}</section>`;
}

function blockMarkup(block: TaskSolutionData["blocks"][number]) {
  if (block.kind === "formula") return `<span data-inline-formula="${escapeAttribute(block.content)}"></span>`;
  // В текстовом блоке тоже можно ставить формулы: $v_1$.
  return parsePromptSegments(block.content).map((segment) => (
    segment.type === "math" ? `<span class="solution-inline-math" data-inline-formula="${escapeAttribute(segment.latex)}"></span>`
      : segment.type === "text" ? escapeHtml(segment.value) : ""
  )).join("");
}

function solutionSlotCount(data: TaskSolutionData) {
  return solutionSlotIds(data.solutionSteps).length;
}

function firstEmptySolutionSlot(data: TaskSolutionData) {
  const emptyIndex = data.assembledBlockIds.findIndex((id) => !id);
  return emptyIndex >= 0 ? emptyIndex : data.assembledBlockIds.length;
}

function placeSolutionBlock(data: TaskSolutionData, blockId: string, targetIndex: number, sourceIndex?: number) {
  const slotCount = solutionSlotCount(data);
  if (!slotCount) {
    if (!data.assembledBlockIds.includes(blockId)) data.assembledBlockIds.push(blockId);
    return;
  }
  if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= slotCount) return;
  while (data.assembledBlockIds.length <= targetIndex) data.assembledBlockIds.push("");
  const source = Number.isInteger(sourceIndex) && sourceIndex! >= 0 && sourceIndex! < slotCount ? sourceIndex : data.assembledBlockIds.indexOf(blockId);
  if (source === targetIndex) return;
  const displaced = data.assembledBlockIds[targetIndex] || "";
  data.assembledBlockIds[targetIndex] = blockId;
  if (source !== undefined && source >= 0) data.assembledBlockIds[source] = displaced;
  trimEmptySolutionSlots(data);
}

function removeSolutionBlock(data: TaskSolutionData, index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= data.assembledBlockIds.length) return;
  if (solutionSlotCount(data)) data.assembledBlockIds[index] = "";
  else data.assembledBlockIds.splice(index, 1);
  trimEmptySolutionSlots(data);
}

function trimEmptySolutionSlots(data: TaskSolutionData) {
  while (data.assembledBlockIds.at(-1) === "") data.assembledBlockIds.pop();
}

function parseSolutionDragPayload(value: string): { id: string; sourceIndex?: number } | null {
  try {
    const source = JSON.parse(value) as Record<string, unknown>;
    if (typeof source.id !== "string") return null;
    const numericIndex = typeof source.sourceIndex === "string" ? Number(source.sourceIndex) : NaN;
    return { id: source.id, sourceIndex: Number.isInteger(numericIndex) ? numericIndex : undefined };
  } catch {
    return null;
  }
}

function formulaInput(field: string, rowId: string, value: string, placeholder: string, readonly = false) {
  const latex = field.includes("symbol") ? identifierToLatex(value) : valueToLatex(value);
  const entryKind = field.includes("symbol") ? "quantity-entry" : "value-entry";
  return `<label class="formula-entry ${entryKind}"><span class="formula-entry-preview" data-entry-preview data-inline-formula="${escapeAttribute(latex)}"></span><input data-formula-input data-solution-field="${field}" data-row-id="${escapeAttribute(rowId)}" value="${escapeAttribute(value)}" placeholder="${escapeAttribute(placeholder)}" maxlength="64" autocomplete="off" spellcheck="false" ${readonly ? "readonly" : ""} aria-label="${escapeAttribute(field)}" /></label>`;
}

function addQuantityButton(label: string) {
  return `<button type="button" class="add-quantity-button" data-add-quantity aria-label="${escapeAttribute(label)}" title="${escapeAttribute(label)}">+</button>`;
}

function updateCollapseButton(node: HTMLElement, collapsed: boolean) {
  const button = node.querySelector<HTMLButtonElement>("[data-si-collapse]");
  if (!button) return;
  const label = collapsed ? "Показать колонку СИ" : "Скрыть колонку СИ";
  button.title = label;
  button.setAttribute("aria-label", label);
}

function unitPicker(field: string, rowId: string, selected: string, placeholder = "единица") {
  return `<div class="unit-combobox"><input class="solution-unit-input" data-unit-input data-solution-field="${field}" data-row-id="${escapeAttribute(rowId)}" value="${escapeAttribute(selected)}" placeholder="${escapeAttribute(placeholder)}" maxlength="24" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-label="Единица измерения" /><div class="unit-suggestions" data-unit-suggestions hidden></div></div>`;
}

function updateField(data: TaskSolutionData, control: HTMLInputElement | HTMLSelectElement) {
  const field = control.dataset.solutionField || "", rowId = control.dataset.rowId || "", value = control.value;
  if (field.startsWith("given-")) {
    const row = data.givenRows.find((item) => item.id === rowId);
    if (row) row[field.slice(6) as "symbol" | "value" | "unit"] = value;
  } else if (field === "find-symbol") {
    const row = data.findRows.find((item) => item.id === rowId);
    if (row) row.symbol = value;
  } else if (field.startsWith("si-")) {
    let row = data.siRows.find((item) => item.sourceId === rowId);
    if (!row) { row = { sourceId: rowId, coefficient: "", exponent: 0, unit: "" }; data.siRows.push(row); }
    if (field === "si-coefficient") row.coefficient = value;
    if (field === "si-exponent") row.exponent = Number(value);
    if (field === "si-unit") row.unit = value;
  } else if (field === "answer-value") data.answer.value = value;
  else if (field === "answer-unit") data.answer.unit = value;
}

function renderPreviews(node: HTMLElement) {
  node.querySelectorAll<HTMLElement>("[data-inline-formula]").forEach((element) => renderFormula(element, element.dataset.inlineFormula || ""));
}

function renderInputPreview(input: HTMLInputElement) {
  const preview = input.closest(".formula-entry")?.querySelector<HTMLElement>("[data-entry-preview]");
  if (!preview) return;
  const source = input.dataset.solutionField?.includes("symbol") ? identifierToLatex(input.value) : valueToLatex(input.value);
  preview.dataset.inlineFormula = source;
  renderFormula(preview, source);
}

function updateEmptyRowState(input: HTMLInputElement) {
  if (!input.dataset.solutionField?.includes("symbol")) return;
  input.closest(".task-solution-row")?.classList.toggle("is-empty", !input.value.trim());
}

function renderUnitSuggestions(input: HTMLInputElement) {
  const popup = input.closest(".unit-combobox")?.querySelector<HTMLElement>("[data-unit-suggestions]");
  if (!popup) return;
  const suggestions = filterUnitSuggestions(input.value);
  popup.innerHTML = suggestions.map((unit, index) => `<button type="button" data-unit-suggestion="${escapeAttribute(unit.symbol)}" ${index === 0 ? "data-active=true" : ""}><strong>${escapeHtml(unit.symbol)}</strong><span>${escapeHtml(unit.name)}</span></button>`).join("");
  popup.hidden = suggestions.length === 0;
  input.setAttribute("aria-expanded", String(suggestions.length > 0));
}

function handleUnitKeyboard(event: KeyboardEvent, input: HTMLInputElement) {
  const popup = input.closest(".unit-combobox")?.querySelector<HTMLElement>("[data-unit-suggestions]");
  if (!popup || popup.hidden) return;
  const buttons = [...popup.querySelectorAll<HTMLButtonElement>("[data-unit-suggestion]")];
  if (!buttons.length) return;
  const activeIndex = Math.max(0, buttons.findIndex((button) => button.dataset.active === "true"));
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const nextIndex = (activeIndex + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
    buttons.forEach((button, index) => { button.dataset.active = String(index === nextIndex); });
    return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    buttons[activeIndex].dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  } else if (event.key === "Escape") {
    event.preventDefault();
    closeUnitSuggestions(input);
  }
}

function closeUnitSuggestions(input: HTMLInputElement) {
  const popup = input.closest(".unit-combobox")?.querySelector<HTMLElement>("[data-unit-suggestions]");
  if (popup) popup.hidden = true;
  input.setAttribute("aria-expanded", "false");
}

function normalized(value: string) { return value.toLowerCase().replace(/[\s_{}\\]/g, ""); }
function formatEditableNumber(value: number) { return String(Math.round(value * 1e12) / 1e12).replace(".", ","); }
function finite(value: unknown, fallback = 0) { return typeof value === "number" && Number.isFinite(value) ? value : fallback; }
function escapeHtml(value: string) { return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!); }
const escapeAttribute = escapeHtml;
