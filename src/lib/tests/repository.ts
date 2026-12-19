import type { ApiClient } from "../gamification/api.ts";
import { ApiClientError, createApiClient, resolveApiBase } from "../gamification/api.ts";
import { createBankRepository } from "../bank/repository.ts";
import { hydratePublishedBank, publishedBankFromItems, questionBank } from "../bank/published.ts";
import type { QuestionItem, TestDefinition } from "../../types/assessment.ts";
import { hydratePublishedTests, seedPublishedTests } from "./published.ts";
import type { TestsSnapshot } from "./types.ts";

const SNAPSHOT_CACHE_KEY = "physics-tests-snapshot:v1";

let memorySnapshot: TestsSnapshot | null = null;

async function loadSnapshotJson(siteBase: string): Promise<TestsSnapshot | null> {
  if (memorySnapshot) return memorySnapshot;
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(SNAPSHOT_CACHE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as TestsSnapshot;
      if (Array.isArray(parsed.tests)) memorySnapshot = parsed;
    }
  } catch { /* quota */ }
  try {
    const url = `${siteBase.replace(/\/?$/, "/")}tests/snapshot.json`;
    const response = await fetch(url, { credentials: "same-origin" });
    if (!response.ok) return memorySnapshot;
    const snapshot = (await response.json()) as TestsSnapshot;
    if (!Array.isArray(snapshot.tests)) return memorySnapshot;
    memorySnapshot = snapshot;
    try {
      localStorage.setItem(SNAPSHOT_CACHE_KEY, JSON.stringify({ version: snapshot.version, generatedAt: snapshot.generatedAt, tests: snapshot.tests }));
    } catch { /* quota */ }
    return snapshot;
  } catch {
    return memorySnapshot;
  }
}

export async function loadPublishedTests(siteBase: string, api?: ApiClient | null): Promise<TestDefinition[]> {
  const client = api ?? (() => {
    const base = resolveApiBase();
    return base ? createApiClient({ base, storage: typeof localStorage === "undefined" ? null : localStorage }) : null;
  })();
  if (client) {
    try {
      const payload = await client.publishedTests();
      if (Array.isArray(payload.tests) && payload.tests.length) {
        hydratePublishedTests(payload.tests);
        return payload.tests;
      }
    } catch (error) {
      if (!(error instanceof ApiClientError && (error.status === 0 || error.status === 404))) throw error;
    }
  }
  const snapshot = await loadSnapshotJson(siteBase);
  const tests = snapshot?.tests?.length ? snapshot.tests : seedPublishedTests();
  hydratePublishedTests(tests);
  return tests;
}

export async function loadPublishedTest(id: string, siteBase: string, api?: ApiClient | null): Promise<TestDefinition | null> {
  const tests = await loadPublishedTests(siteBase, api);
  return tests.find((test) => test.id === id) ?? null;
}

export async function loadPublishedQuestions(siteBase: string, api?: ApiClient | null): Promise<QuestionItem[]> {
  const client = api ?? (() => {
    const base = resolveApiBase();
    return base ? createApiClient({ base, storage: typeof localStorage === "undefined" ? null : localStorage }) : null;
  })();
  const repo = createBankRepository(client, siteBase);
  try {
    const snapshot = await repo.snapshot();
    if (snapshot.items.length) {
      hydratePublishedBank(snapshot.items);
      return publishedBankFromItems(snapshot.items).questions;
    }
  } catch { /* fallback below */ }
  return questionBank;
}
