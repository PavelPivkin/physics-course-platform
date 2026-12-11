import type { ApiClient } from "../gamification/api.ts";
import { ApiClientError } from "../gamification/api.ts";
import { legacyBankItems } from "./fromLegacy.ts";
import { hydratePublishedBank } from "./published.ts";
import { compareBankCards, matchesBankQuery, paginateCards, toBankCard, withoutBankFilter } from "./query.ts";
import type { BankFacets, BankItem, BankListPage, BankQuery, BankSnapshot } from "./types.ts";
import type { BoardDocument } from "../../scripts/physics/scene-storage.ts";

const SNAPSHOT_CACHE_KEY = "physics-bank-snapshot:v1";

export interface BankRepository {
  list(query: BankQuery): Promise<BankListPage>;
  get(id: string): Promise<BankItem | null>;
  getMany(ids: string[]): Promise<BankItem[]>;
  facets(query?: BankQuery): Promise<BankFacets>;
  snapshot(): Promise<BankSnapshot>;
  scene(id: string): Promise<BoardDocument | null>;
}

let memorySnapshot: BankSnapshot | null = null;

/** Счётчики для фильтров: каждый список считается при всех остальных активных фильтрах. */
export function facetsFrom(items: BankItem[], query: BankQuery = {}): BankFacets {
  const facets: BankFacets = { kinds: {}, sections: {}, levels: {}, oge: {}, statuses: {} };
  const bump = (bucket: Record<string, number>, key: string) => { bucket[key] = (bucket[key] ?? 0) + 1; };
  for (const item of items) {
    if (matchesBankQuery(item, withoutBankFilter(query, "kind"))) bump(facets.kinds, item.kind);
    if (matchesBankQuery(item, withoutBankFilter(query, "section"))) bump(facets.sections, item.sectionId);
    if (item.level && matchesBankQuery(item, withoutBankFilter(query, "level"))) bump(facets.levels, String(item.level));
    if (item.ogeTask && matchesBankQuery(item, withoutBankFilter(query, "oge"))) bump(facets.oge, String(item.ogeTask));
    if (matchesBankQuery(item, query)) bump(facets.statuses!, item.status);
  }
  return facets;
}

function fromItems(items: BankItem[], scenes: Record<string, BoardDocument> = {}): BankRepository {
  const byId = new Map(items.map((item) => [item.id, item]));
  return {
    async list(query) {
      const filtered = items.filter((item) => matchesBankQuery({ ...item, hasScene: Boolean(scenes[item.id] || (item.sceneKind && item.sceneKind !== "statement")) }, query));
      const cards = filtered
        .map((item) => toBankCard(item, Boolean(scenes[item.id] || (item.sceneKind && item.sceneKind !== "statement"))))
        .sort(compareBankCards);
      return paginateCards(cards, query);
    },
    async get(id) {
      return byId.get(id) ?? null;
    },
    async getMany(ids) {
      return ids.map((id) => byId.get(id)).filter((item): item is BankItem => Boolean(item));
    },
    async facets(query = {}) {
      return facetsFrom(items, query);
    },
    async snapshot() {
      return { version: "local", generatedAt: new Date().toISOString(), items, scenes };
    },
    async scene(id) {
      return scenes[id] ?? null;
    },
  };
}

async function loadSnapshotJson(siteBase: string): Promise<BankSnapshot | null> {
  if (memorySnapshot) return memorySnapshot;
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(SNAPSHOT_CACHE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as BankSnapshot;
      if (Array.isArray(parsed.items)) memorySnapshot = parsed;
    }
  } catch { /* quota */ }
  try {
    const url = `${siteBase.replace(/\/?$/, "/")}bank/snapshot.json`;
    const response = await fetch(url, { credentials: "same-origin" });
    if (!response.ok) return memorySnapshot;
    const snapshot = await response.json() as BankSnapshot;
    if (!Array.isArray(snapshot.items)) return memorySnapshot;
    memorySnapshot = snapshot;
    hydratePublishedBank(snapshot.items);
    try { localStorage.setItem(SNAPSHOT_CACHE_KEY, JSON.stringify({ version: snapshot.version, generatedAt: snapshot.generatedAt, items: snapshot.items, scenes: {} })); }
    catch { /* scenes can be large; cards still work from memory */ }
    return snapshot;
  } catch {
    return memorySnapshot;
  }
}

export function legacyRepository(): BankRepository {
  return fromItems(legacyBankItems());
}

export function createBankRepository(api: ApiClient | null, siteBase: string): BankRepository {
  const fallback = async (): Promise<BankRepository> => {
    const snapshot = await loadSnapshotJson(siteBase);
    return snapshot ? fromItems(snapshot.items, snapshot.scenes) : legacyRepository();
  };
  if (!api) {
    return {
      list: async (query) => (await fallback()).list(query),
      get: async (id) => (await fallback()).get(id),
      getMany: async (ids) => (await fallback()).getMany(ids),
      facets: async (query) => (await fallback()).facets(query),
      snapshot: async () => (await fallback()).snapshot(),
      scene: async (id) => (await fallback()).scene(id),
    };
  }
  return {
    async list(query) {
      try { return await api.bankItems(query); }
      catch (error) {
        if (error instanceof ApiClientError && error.status === 0) return (await fallback()).list(query);
        throw error;
      }
    },
    async get(id) {
      try { return (await api.bankItem(id)).item; }
      catch (error) {
        if (error instanceof ApiClientError && (error.status === 404 || error.status === 0)) return (await fallback()).get(id);
        throw error;
      }
    },
    async getMany(ids) {
      try { return (await api.bankBatch(ids)).items; }
      catch (error) {
        if (error instanceof ApiClientError && error.status === 0) return (await fallback()).getMany(ids);
        throw error;
      }
    },
    async facets(query) {
      try { return await api.bankFacets(query); }
      catch (error) {
        if (error instanceof ApiClientError && error.status === 0) return (await fallback()).facets(query);
        throw error;
      }
    },
    async snapshot() {
      try { return await api.bankSnapshot(); }
      catch { return (await fallback()).snapshot(); }
    },
    async scene(id) {
      try { return (await api.bankScene(id)).scene; }
      catch { return (await fallback()).scene(id); }
    },
  };
}
