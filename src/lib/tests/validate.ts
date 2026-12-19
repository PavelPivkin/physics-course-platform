import { catalogSections, topicBySlug } from "../../data/catalogTaxonomy.ts";
import type { QuestionKind, QuestionLevel, TheoryRef, VariablePool } from "../../types/assessment.ts";
import { BANK_ITEM_ID_RE } from "../bank/types.ts";
import { TEST_STATUSES, type StoredTest, type TestStatus } from "./types.ts";

const TEXT = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const KINDS = new Set<QuestionKind>(["single", "multi", "number", "cloze", "match", "custom"]);
const LEVELS = new Set<QuestionLevel>([1, 2, 3]);
const SECTIONS = new Set(catalogSections.map((section) => section.title));

export class TestValidationError extends Error {
  readonly fields: Record<string, string>;
  constructor(fields: Record<string, string>) {
    super(Object.values(fields)[0] ?? "Некорректный тест");
    this.fields = fields;
  }
}

function fail(fields: Record<string, string>): never {
  throw new TestValidationError(fields);
}

function asStringArray(value: unknown, maxItem: number, maxCount: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => TEXT(item, maxItem)).filter(Boolean).slice(0, maxCount);
}

function asTheoryRef(value: unknown): TheoryRef | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as { topicSlug?: unknown; sectionId?: unknown };
  const topicSlug = TEXT(raw.topicSlug, 80);
  if (!topicSlug) return null;
  const sectionId = TEXT(raw.sectionId, 80);
  return sectionId ? { topicSlug, sectionId } : { topicSlug };
}

function asPool(value: unknown, index: number): VariablePool {
  if (!value || typeof value !== "object") fail({ variablePools: `Пул ${index + 1}: нужен объект` });
  const raw = value as Record<string, unknown>;
  const id = TEXT(raw.id, 40);
  if (!id) fail({ variablePools: `Пул ${index + 1}: нужен id` });
  const count = Number(raw.count);
  if (!Number.isInteger(count) || count < 1 || count > 40) fail({ variablePools: `Пул ${id}: count от 1 до 40` });
  const pool: VariablePool = { id, count };
  const nodes = asStringArray(raw.nodes, 80, 40);
  const tags = asStringArray(raw.tags, 40, 40);
  const skillIds = asStringArray(raw.skillIds, 80, 40);
  if (nodes.length) pool.nodes = nodes;
  if (tags.length) pool.tags = tags;
  if (skillIds.length) pool.skillIds = skillIds;
  if (Array.isArray(raw.levels)) {
    const levels = raw.levels.filter((level): level is QuestionLevel => LEVELS.has(level as QuestionLevel));
    if (levels.length) pool.levels = levels;
  }
  if (Array.isArray(raw.kinds)) {
    const kinds = raw.kinds.filter((kind): kind is QuestionKind => KINDS.has(kind as QuestionKind));
    if (kinds.length) pool.kinds = kinds;
  }
  return pool;
}

export function validateTestInput(
  raw: unknown,
  { knownQuestionIds }: { knownQuestionIds?: ReadonlySet<string> } = {},
): StoredTest {
  if (!raw || typeof raw !== "object") fail({ test: "Нужен объект теста" });
  const input = raw as Record<string, unknown>;
  const id = TEXT(input.id, 80);
  if (!BANK_ITEM_ID_RE.test(id)) fail({ id: "Некорректный идентификатор теста" });
  const title = TEXT(input.title, 240);
  if (!title) fail({ title: "Нужно название теста" });
  const section = TEXT(input.section, 80);
  if (!SECTIONS.has(section)) fail({ section: "Неизвестный раздел каталога" });
  const theoryRef = asTheoryRef(input.theoryRef);
  if (!theoryRef) fail({ theoryRef: "Нужна ссылка на тему теории" });
  if (!topicBySlug.has(theoryRef.topicSlug)) fail({ theoryRef: `Нет темы ${theoryRef.topicSlug}` });
  const topicIds = asStringArray(input.topicIds, 80, 40);
  if (!topicIds.length) fail({ topicIds: "Нужна хотя бы одна тема" });
  for (const topicId of topicIds) {
    if (!topicBySlug.has(topicId)) fail({ topicIds: `Нет темы ${topicId}` });
  }
  const coreQuestionIds = asStringArray(input.coreQuestionIds, 80, 80);
  const poolsRaw = Array.isArray(input.variablePools) ? input.variablePools : [];
  if (poolsRaw.length > 20) fail({ variablePools: "Не больше 20 пулов" });
  const variablePools = poolsRaw.map((pool, index) => asPool(pool, index));
  const poolIds = new Set(variablePools.map((pool) => pool.id));
  if (poolIds.size !== variablePools.length) fail({ variablePools: "id пулов должны быть уникальны" });
  if (!coreQuestionIds.length && !variablePools.length) fail({ coreQuestionIds: "Нужно ядро или вариативный пул" });
  if (knownQuestionIds) {
    for (const questionId of coreQuestionIds) {
      if (!knownQuestionIds.has(questionId)) fail({ coreQuestionIds: `В банке нет вопроса ${questionId}` });
    }
  }
  const passRatio = Number(input.passRatio);
  if (!(passRatio > 0 && passRatio <= 1)) fail({ passRatio: "passRatio должен быть больше 0 и не больше 1" });
  const status = TEST_STATUSES.includes(input.status as TestStatus) ? (input.status as TestStatus) : "draft";
  const revision = Number.isInteger(Number(input.revision)) && Number(input.revision) > 0 ? Number(input.revision) : 1;
  const showOnTopicPage = input.showOnTopicPage === false ? false : true;
  const legacyPath = TEXT(input.legacyPath, 120) || undefined;
  return {
    id,
    revision,
    status,
    title,
    eyebrow: TEXT(input.eyebrow, 240),
    description: TEXT(input.description, 4000),
    topicIds,
    tags: asStringArray(input.tags, 40, 40),
    section,
    showOnTopicPage,
    theoryRef,
    coreQuestionIds,
    variablePools,
    passRatio,
    legacyPath,
  };
}
