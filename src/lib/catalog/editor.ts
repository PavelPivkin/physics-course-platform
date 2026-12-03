import { catalogFormats, formatTitle, type CatalogItem } from "../../data/itemCatalog.ts";
import { visualNeedLabel } from "../../data/catalogTaxonomy.ts";
import {
  applyItemDraft,
  catalogAnalyticsFor,
  formatTimeLimit,
  loadCatalogDrafts,
  removeCatalogItem,
  saveCatalogDrafts,
  upsertCatalogEdit,
  type CatalogItemDraft,
} from "./drafts.ts";
import { catalogItemHref, catalogItemIdFromSearch, catalogListHref, isUnmodifiedLeftClick } from "./links.ts";

const tabOf = (name: string) => name === "analytics" ? "analytics" : "edit";

function setTab(root: HTMLElement, name: string) {
  const tab = tabOf(name);
  for (const button of root.querySelectorAll<HTMLButtonElement>("[data-editor-tab]")) {
    const active = button.dataset.editorTab === tab;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
  }
  for (const panel of root.querySelectorAll<HTMLElement>("[data-editor-panel]")) {
    panel.hidden = panel.dataset.editorPanel !== tab;
  }
}

function fillAnalytics(root: HTMLElement, itemId: string) {
  const stats = catalogAnalyticsFor(itemId);
  const empty = root.querySelector<HTMLElement>("[data-analytics-empty]");
  const filled = root.querySelector<HTMLElement>("[data-analytics-filled]");
  const hasData = stats.attempts > 0;
  if (empty) empty.hidden = hasData;
  if (filled) filled.hidden = !hasData;
  const set = (key: string, value: string) => {
    const node = root.querySelector(`[data-analytics-${key}]`);
    if (node) node.textContent = value;
  };
  set("attempts", String(stats.attempts));
  set("correct", stats.correctRatio == null ? "—" : `${Math.round(stats.correctRatio * 100)}%`);
  set("time", stats.avgDurationSec == null ? "—" : formatTimeLimit(Math.round(stats.avgDurationSec)));
  set("timeouts", stats.timeoutRatio == null ? "—" : `${Math.round(stats.timeoutRatio * 100)}%`);
  const errors = root.querySelector("[data-analytics-errors]");
  if (errors) errors.textContent = stats.typicalErrors.length ? stats.typicalErrors.join(" · ") : "Пока нет данных";
}

function cardSelector(id: string): string {
  return `[data-catalog-item][data-item-id="${CSS.escape(id)}"]`;
}

function patchCard(root: ParentNode, item: CatalogItem) {
  const card = root.querySelector<HTMLElement>(cardSelector(item.id));
  if (!card) return;
  card.dataset.format = item.formatId;
  card.dataset.level = item.level ? String(item.level) : "";
  card.dataset.time = item.timeLimitSec ? String(item.timeLimitSec) : "";
  card.dataset.visual = item.needsVisual ?? "";
  const statement = card.querySelector("p:not(.visual-need)");
  if (statement) statement.textContent = item.statement;
  const timeChip = card.querySelector("[data-time-chip]");
  if (timeChip) {
    const label = formatTimeLimit(item.timeLimitSec);
    timeChip.textContent = label;
    (timeChip as HTMLElement).hidden = !label;
  }
  const formatChip = card.querySelector("[data-format-chip]");
  if (formatChip) formatChip.textContent = formatTitle(item.formatId);
  const visual = card.querySelector(".visual-need");
  const note = visualNeedLabel(item.needsVisual);
  if (visual instanceof HTMLElement) {
    visual.textContent = note;
    visual.hidden = !note;
  }
}

function readDraft(form: HTMLFormElement): CatalogItemDraft {
  const data = new FormData(form);
  const timeRaw = String(data.get("timeLimitSec") ?? "").trim();
  const visualRaw = String(data.get("needsVisual") ?? "");
  const levelRaw = String(data.get("level") ?? "");
  const sourceRaw = String(data.get("source") ?? "").trim();
  const formatId = catalogFormats.some((format) => format.id === data.get("formatId"))
    ? String(data.get("formatId")) as CatalogItem["formatId"]
    : undefined;
  return {
    statement: String(data.get("statement") ?? "").trim(),
    formatId,
    timeLimitSec: timeRaw === "" ? null : Number(timeRaw),
    needsVisual: visualRaw === "graph" || visualRaw === "illustration" ? visualRaw : null,
    level: levelRaw === "1" || levelRaw === "2" || levelRaw === "3" ? Number(levelRaw) as 1 | 2 | 3 : null,
    source: sourceRaw || null,
  };
}

export function bindCatalogItemEditor(
  root: ParentNode,
  options: {
    items: CatalogItem[];
    onMutate?: () => void;
  },
): void {
  const dialog = root.querySelector<HTMLDialogElement>("[data-item-editor]");
  const form = dialog?.querySelector<HTMLFormElement>("[data-editor-form]");
  const confirm = dialog?.querySelector<HTMLElement>("[data-editor-confirm]");
  const error = dialog?.querySelector<HTMLElement>("[data-editor-error]");
  if (!dialog || !form) return;

  const items = new Map(options.items.map((item) => [item.id, item]));
  let drafts = loadCatalogDrafts();
  let currentId = "";

  const persist = () => {
    saveCatalogDrafts(drafts);
    options.onMutate?.();
  };

  const syncUrl = (id = "") => {
    const next = id ? catalogItemHref(id, location.href) : catalogListHref(location.href);
    if (next !== location.href) history.replaceState(null, "", next);
  };

  const copyLink = async (node: HTMLElement) => {
    const url = catalogItemHref(node.dataset.copyItem || currentId, location.href);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt("Ссылка на задачу", url);
    }
    node.classList.add("is-copied");
    window.setTimeout(() => node.classList.remove("is-copied"), 1400);
  };

  for (const id of drafts.removed) {
    root.querySelector(cardSelector(id))?.remove();
    items.delete(id);
  }
  for (const [id, draft] of Object.entries(drafts.edits)) {
    const item = items.get(id);
    if (!item) continue;
    const next = applyItemDraft(item, draft);
    items.set(id, next);
    patchCard(root, next);
  }
  options.onMutate?.();

  const close = () => {
    confirm?.setAttribute("hidden", "");
    dialog.close();
    currentId = "";
    syncUrl();
  };

  const open = (id: string) => {
    const item = items.get(id);
    if (!item) {
      if (catalogItemIdFromSearch(location.search) === id) syncUrl();
      return;
    }
    currentId = id;
    form.reset();
    if (error) error.hidden = true;
    confirm?.setAttribute("hidden", "");
    (form.elements.namedItem("statement") as HTMLTextAreaElement).value = item.statement;
    (form.elements.namedItem("formatId") as HTMLSelectElement).value = item.formatId;
    (form.elements.namedItem("timeLimitSec") as HTMLInputElement).value = item.timeLimitSec ? String(item.timeLimitSec) : "";
    (form.elements.namedItem("needsVisual") as HTMLSelectElement).value = item.needsVisual ?? "";
    (form.elements.namedItem("level") as HTMLSelectElement).value = item.level ? String(item.level) : "";
    (form.elements.namedItem("source") as HTMLInputElement).value = item.source ?? "";
    const heading = dialog.querySelector<HTMLElement>("[data-editor-heading]");
    if (heading) {
      heading.textContent = item.id;
      heading.dataset.copyItem = item.id;
    }
    fillAnalytics(dialog, id);
    setTab(dialog, "edit");
    syncUrl(id);
    dialog.showModal();
    dialog.focus({ preventScroll: true });
  };

  root.querySelector("[data-task-bank]")?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const copy = target.closest<HTMLElement>("[data-copy-item]");
    if (copy) {
      event.stopPropagation();
      if (event instanceof MouseEvent && isUnmodifiedLeftClick(event)) {
        event.preventDefault();
        void copyLink(copy);
      }
      return;
    }
    const card = target.closest<HTMLElement>("[data-catalog-item]");
    if (!card || card.hidden) return;
    open(card.dataset.itemId ?? "");
  });

  root.querySelector("[data-task-bank]")?.addEventListener("keydown", (event) => {
    if (!(event instanceof KeyboardEvent) || (event.key !== "Enter" && event.key !== " ")) return;
    const card = (event.target as HTMLElement).closest<HTMLElement>("[data-catalog-item]");
    if (!card || event.target !== card) return;
    event.preventDefault();
    open(card.dataset.itemId ?? "");
  });

  dialog.addEventListener("click", (event) => {
    const copy = (event.target as HTMLElement).closest<HTMLElement>("[data-copy-item]");
    if (!copy || !dialog.contains(copy)) return;
    if (event instanceof MouseEvent && isUnmodifiedLeftClick(event)) {
      event.preventDefault();
      void copyLink(copy);
    }
  });

  dialog.querySelector("[data-editor-tabs]")?.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-editor-tab]");
    if (button) setTab(dialog, button.dataset.editorTab ?? "edit");
  });

  dialog.querySelector("[data-editor-close]")?.addEventListener("click", () => close());
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });

  dialog.querySelector("[data-editor-delete]")?.addEventListener("click", () => {
    confirm?.removeAttribute("hidden");
  });
  dialog.querySelector("[data-editor-delete-cancel]")?.addEventListener("click", () => {
    confirm?.setAttribute("hidden", "");
  });
  dialog.querySelector("[data-editor-delete-confirm]")?.addEventListener("click", () => {
    if (!currentId) return;
    drafts = removeCatalogItem(drafts, currentId);
    root.querySelector(cardSelector(currentId))?.remove();
    items.delete(currentId);
    persist();
    close();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!currentId) return;
    const draft = readDraft(form);
    if (!draft.statement) {
      if (error) {
        error.hidden = false;
        error.textContent = "Нужно условие.";
      }
      setTab(dialog, "edit");
      return;
    }
    if (draft.timeLimitSec != null && (!Number.isFinite(draft.timeLimitSec) || draft.timeLimitSec < 1 || draft.timeLimitSec > 3600)) {
      if (error) {
        error.hidden = false;
        error.textContent = "Время — от 1 до 3600 секунд, либо пусто.";
      }
      setTab(dialog, "edit");
      return;
    }
    drafts = upsertCatalogEdit(drafts, currentId, draft);
    const item = items.get(currentId);
    if (item) {
      const next = applyItemDraft(item, draft);
      items.set(currentId, next);
      patchCard(root, next);
    }
    persist();
    close();
  });

  const initialId = catalogItemIdFromSearch(location.search);
  if (initialId) open(initialId);
}
