import type { CatalogFormatId, CatalogItem } from "../../data/itemCatalog.ts";
import type { QuestionLevel } from "../../types/assessment.ts";
import type { VisualNeed } from "../../data/catalogTaxonomy.ts";

export const CATALOG_DRAFTS_KEY = "physics-catalog-drafts";

export interface CatalogItemDraft {
  title?: string;
  statement?: string;
  formatId?: CatalogFormatId;
  timeLimitSec?: number | null;
  needsVisual?: VisualNeed | null;
  level?: QuestionLevel | null;
  source?: string | null;
}

export interface CatalogDrafts {
  v: 1;
  removed: string[];
  edits: Record<string, CatalogItemDraft>;
}

export function emptyCatalogDrafts(): CatalogDrafts {
  return { v: 1, removed: [], edits: {} };
}

export function parseCatalogDrafts(raw: string | null): CatalogDrafts {
  if (!raw) return emptyCatalogDrafts();
  try {
    const data = JSON.parse(raw) as Partial<CatalogDrafts>;
    const removed = Array.isArray(data.removed) ? data.removed.filter((id): id is string => typeof id === "string") : [];
    const edits = data.edits && typeof data.edits === "object" && !Array.isArray(data.edits) ? data.edits : {};
    return { v: 1, removed, edits };
  } catch {
    return emptyCatalogDrafts();
  }
}

export function loadCatalogDrafts(storage: Pick<Storage, "getItem"> = localStorage): CatalogDrafts {
  try {
    return parseCatalogDrafts(storage.getItem(CATALOG_DRAFTS_KEY));
  } catch {
    return emptyCatalogDrafts();
  }
}

export function saveCatalogDrafts(drafts: CatalogDrafts, storage: Pick<Storage, "setItem"> = localStorage): void {
  try {
    storage.setItem(CATALOG_DRAFTS_KEY, JSON.stringify(drafts));
  } catch {
    /* quota / private mode */
  }
}

export function applyItemDraft(item: CatalogItem, draft?: CatalogItemDraft): CatalogItem {
  if (!draft) return item;
  return {
    ...item,
    title: draft.title ?? item.title,
    statement: draft.statement ?? item.statement,
    formatId: draft.formatId ?? item.formatId,
    timeLimitSec: draft.timeLimitSec === null ? undefined : (draft.timeLimitSec ?? item.timeLimitSec),
    needsVisual: draft.needsVisual === null ? undefined : (draft.needsVisual ?? item.needsVisual),
    level: draft.level === null ? undefined : (draft.level ?? item.level),
    source: draft.source === null ? undefined : (draft.source ?? item.source),
  };
}

export function applyCatalogDrafts(items: CatalogItem[], drafts: CatalogDrafts): CatalogItem[] {
  const removed = new Set(drafts.removed);
  return items.filter((item) => !removed.has(item.id)).map((item) => applyItemDraft(item, drafts.edits[item.id]));
}

export function upsertCatalogEdit(drafts: CatalogDrafts, id: string, draft: CatalogItemDraft): CatalogDrafts {
  return {
    ...drafts,
    removed: drafts.removed.filter((itemId) => itemId !== id),
    edits: { ...drafts.edits, [id]: { ...drafts.edits[id], ...draft } },
  };
}

export function removeCatalogItem(drafts: CatalogDrafts, id: string): CatalogDrafts {
  const edits = { ...drafts.edits };
  delete edits[id];
  return {
    ...drafts,
    removed: drafts.removed.includes(id) ? drafts.removed : [...drafts.removed, id],
    edits,
  };
}

export function formatTimeLimit(sec?: number): string {
  if (!sec) return "";
  if (sec % 60 === 0) return `${sec / 60} мин`;
  if (sec > 60) return `${Math.floor(sec / 60)} мин ${sec % 60} с`;
  return `${sec} с`;
}

export interface CatalogItemAnalytics {
  attempts: number;
  correctRatio: number | null;
  avgDurationSec: number | null;
  timeoutRatio: number | null;
  typicalErrors: string[];
}

export function emptyCatalogAnalytics(): CatalogItemAnalytics {
  return { attempts: 0, correctRatio: null, avgDurationSec: null, timeoutRatio: null, typicalErrors: [] };
}

export function catalogAnalyticsFor(_itemId: string): CatalogItemAnalytics {
  return emptyCatalogAnalytics();
}
