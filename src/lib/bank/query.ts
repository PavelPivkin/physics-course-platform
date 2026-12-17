import { catalogSections } from "../../data/catalogTaxonomy.ts";
import type { BankItem, BankItemCard, BankQuery } from "./types.ts";

export function emptyBankQuery(): BankQuery {
  return { q: "", kind: "", section: "", topicIds: [], skill: "", level: "", oge: "", hasScene: "", status: "", sort: "" };
}

export function hasBankFilters(query: BankQuery): boolean {
  return Boolean(query.topicIds?.length || query.q?.trim() || query.kind || query.section || query.level || query.oge || query.status);
}

const SECTION_ORDER = new Map<string, number>(catalogSections.map((section, index) => [section.id, index]));

/** Порядок каталога: раздел → уровень → номер ОГЭ → короткие id раньше длинных (`v2-2` перед `v2-10`). */
export function compareBankCards(a: Pick<BankItemCard, "id" | "sectionId" | "level" | "ogeTask">, b: Pick<BankItemCard, "id" | "sectionId" | "level" | "ogeTask">): number {
  const section = (SECTION_ORDER.get(a.sectionId) ?? 99) - (SECTION_ORDER.get(b.sectionId) ?? 99);
  if (section) return section;
  const level = (a.level ?? 9) - (b.level ?? 9);
  if (level) return level;
  const oge = (a.ogeTask ?? 99) - (b.ogeTask ?? 99);
  if (oge) return oge;
  return a.id.length - b.id.length || a.id.localeCompare(b.id);
}

/** Порядок разделов для SQL `array_position`. */
export const BANK_SECTION_ORDER: string[] = catalogSections.map((section) => section.id);

function textHaystack(item: Pick<BankItem, "id" | "title" | "statement" | "tags"> & { source?: { documentStatus?: string } }): string {
  return `${item.id} ${item.title} ${item.statement} ${item.tags.join(" ")} ${item.source?.documentStatus ?? ""}`.toLowerCase();
}

export function matchesBankQuery(
  item: Pick<BankItem, "id" | "kind" | "status" | "title" | "statement" | "sectionId" | "topicIds" | "skillIds" | "tags" | "level" | "ogeTask" | "sceneKind"> & { hasScene?: boolean; source?: { documentStatus?: string } },
  query: BankQuery,
): boolean {
  if (query.status && item.status !== query.status) return false;
  if (query.kind && item.kind !== query.kind) return false;
  if (query.section && item.sectionId !== query.section) return false;
  if (query.topicIds?.length && !query.topicIds.some((topicId) => item.topicIds.includes(topicId))) return false;
  if (query.skill && !item.skillIds.includes(query.skill) && !item.skillIds.some((id) => id.includes(query.skill!))) return false;
  if (query.level !== undefined && query.level !== "" && item.level !== query.level) return false;
  if (query.oge !== undefined && query.oge !== "" && item.ogeTask !== query.oge) return false;
  if (query.hasScene === true && !(item.hasScene || item.sceneKind)) return false;
  if (query.hasScene === false && (item.hasScene || item.sceneKind)) return false;
  const q = query.q?.trim().toLowerCase();
  if (q && !textHaystack(item).includes(q)) return false;
  return true;
}

/** Когда в фасете нужно «все остальные фильтры, кроме одного». */
export function withoutBankFilter(query: BankQuery, key: "kind" | "section" | "level" | "oge"): BankQuery {
  return { ...query, [key]: "" };
}

export function toBankCard(item: BankItem, hasScene = false): BankItemCard {
  return {
    id: item.id,
    kind: item.kind,
    revision: item.revision,
    status: item.status,
    title: item.title,
    statement: item.statement,
    sectionId: item.sectionId,
    topicIds: item.topicIds,
    skillIds: item.skillIds,
    tags: item.tags,
    level: item.level,
    ogeTask: item.ogeTask,
    timeLimitSec: item.timeLimitSec,
    needsVisual: item.needsVisual,
    sourceTitle: item.source.title,
    sceneKind: item.sceneKind,
    hasScene,
    node: item.node,
  };
}

export function paginateCards(items: BankItemCard[], query: BankQuery): { items: BankItemCard[]; nextCursor: string | null; total: number } {
  const limit = Math.min(100, Math.max(1, query.limit ?? 40));
  const start = decodeCursor(query.cursor);
  const slice = items.slice(start, start + limit);
  const next = start + limit < items.length ? encodeCursor(start + limit) : null;
  return { items: slice, nextCursor: next, total: items.length };
}

export function encodeCursor(offset: number): string {
  return String(offset);
}

export function decodeCursor(cursor?: string): number {
  if (!cursor) return 0;
  const raw = Number(cursor);
  return Number.isInteger(raw) && raw >= 0 ? raw : 0;
}

export function parseBankQuery(params: URLSearchParams): BankQuery {
  const topics = params.getAll("topic").filter(Boolean);
  const levelRaw = params.get("level");
  const ogeRaw = params.get("oge");
  const hasSceneRaw = params.get("hasScene");
  const level = levelRaw === "1" || levelRaw === "2" || levelRaw === "3" ? Number(levelRaw) as 1 | 2 | 3 : "";
  const oge = ogeRaw && /^\d+$/.test(ogeRaw) ? Number(ogeRaw) : "";
  return {
    q: params.get("q") ?? "",
    kind: (params.get("kind") ?? "") as BankQuery["kind"],
    section: params.get("section") ?? "",
    topicIds: topics,
    skill: params.get("skill") ?? "",
    level,
    oge: oge === "" || (typeof oge === "number" && oge >= 1 && oge <= 22) ? oge : "",
    hasScene: hasSceneRaw === "1" || hasSceneRaw === "true" ? true : hasSceneRaw === "0" || hasSceneRaw === "false" ? false : "",
    status: (params.get("status") ?? "") as BankQuery["status"],
    sort: params.get("sort") === "recent" ? "recent" : "",
    cursor: params.get("cursor") ?? "",
    limit: params.get("limit") ? Number(params.get("limit")) : undefined,
  };
}

/** `paging: true` добавляет cursor и limit — для запросов к API; в адрес страницы их не кладём. */
export function bankQueryToSearch(query: BankQuery, extra?: Record<string, string>, options: { paging?: boolean } = {}): string {
  const params = new URLSearchParams();
  if (query.q?.trim()) params.set("q", query.q.trim());
  if (query.kind) params.set("kind", query.kind);
  if (query.section) params.set("section", query.section);
  for (const topic of query.topicIds ?? []) params.append("topic", topic);
  if (query.skill) params.set("skill", query.skill);
  if (query.level) params.set("level", String(query.level));
  if (query.oge) params.set("oge", String(query.oge));
  if (query.hasScene === true) params.set("hasScene", "1");
  if (query.hasScene === false) params.set("hasScene", "0");
  if (query.status) params.set("status", query.status);
  if (query.sort) params.set("sort", query.sort);
  if (options.paging) {
    if (query.cursor) params.set("cursor", query.cursor);
    if (query.limit) params.set("limit", String(query.limit));
  }
  if (extra) for (const [key, value] of Object.entries(extra)) if (value) params.set(key, value);
  return params.toString();
}
