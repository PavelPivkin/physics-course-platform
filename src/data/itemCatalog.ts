import { boardTaskHref } from "./boardTasks.ts";
import { publishedBoardTasks, questionBank } from "../lib/bank/published.ts";
import {
  catalogSections,
  sectionIdForNode,
  sectionIdForTopics,
  sectionIdFromTitle,
  topicTitle,
  visualNeedLabel,
  type CatalogSectionId,
  type VisualNeed,
} from "./catalogTaxonomy.ts";
import { tests } from "./tests.ts";
import type { QuestionKind, QuestionLevel } from "../types/assessment.ts";
import type { BankItemCard } from "../lib/bank/types.ts";
import { parseOgeTaskNumber, type OgeTaskNumber } from "./ogeExam.ts";
import { VARIANT_02_TEST_ID, variant02QuestionIds } from "./variant02.ts";

export type CatalogSolveKind = "test" | "board";
export type CatalogFormatId = "choice" | "number" | "cloze" | "match" | "written";

export interface CatalogFormat {
  id: CatalogFormatId;
  title: string;
}

export const catalogFormats: CatalogFormat[] = [
  { id: "choice", title: "Тест" },
  { id: "number", title: "Числовой ответ" },
  { id: "cloze", title: "Вставка слов" },
  { id: "match", title: "Соответствие" },
  { id: "written", title: "Развёрнутый ответ" },
];

export const catalogFormatById = new Map(catalogFormats.map((format) => [format.id, format]));

export function formatIdOfQuestion(kind: QuestionKind): CatalogFormatId {
  if (kind === "number") return "number";
  if (kind === "cloze") return "cloze";
  if (kind === "match") return "match";
  return "choice";
}

export function formatTitle(id: CatalogFormatId): string {
  return catalogFormatById.get(id)?.title ?? id;
}

export interface CatalogItem {
  id: string;
  title: string;
  statement: string;
  sectionId: CatalogSectionId;
  topicIds: string[];
  topicTitles: string[];
  formatId: CatalogFormatId;
  solveKind: CatalogSolveKind;
  level?: QuestionLevel;
  timeLimitSec?: number;
  testId?: string;
  boardHref?: string;
  needsVisual?: VisualNeed;
  answer?: string;
  solution?: string[];
  source?: string;
  ogeTask?: OgeTaskNumber;
}

const questionTestId = (questionId: string, topicIds: string[]): string | undefined => {
  if (variant02QuestionIds.includes(questionId)) return VARIANT_02_TEST_ID;
  const byCore = tests.find((test) => test.coreQuestionIds.includes(questionId));
  if (byCore) return byCore.id;
  return tests.find((test) => test.showOnTopicPage !== false && topicIds.some((topicId) => test.topicIds.includes(topicId)))?.id;
};

const questionItems: CatalogItem[] = questionBank.map((question) => {
  const sectionId = sectionIdForNode(question.node);
  const testId = questionTestId(question.id, question.topicIds);
  return {
    id: question.id,
    title: question.skill,
    statement: question.prompt,
    sectionId,
    topicIds: question.topicIds,
    topicTitles: question.topicIds.map(topicTitle),
    formatId: formatIdOfQuestion(question.kind),
    solveKind: "test",
    level: question.level,
    timeLimitSec: question.timeLimitSec,
    testId,
    needsVisual: question.needsVisual,
    answer: undefined,
    solution: question.explanation ? [question.explanation] : undefined,
    source: "Вопрос банка",
    ogeTask: parseOgeTaskNumber(question.ogeTask),
  };
});

const boardItems: CatalogItem[] = publishedBoardTasks.map((task) => ({
  id: task.id,
  title: task.title,
  statement: task.statement,
  sectionId: sectionIdForTopics(task.topicIds),
  topicIds: task.topicIds,
  topicTitles: task.topicIds.map(topicTitle),
  formatId: "written",
  solveKind: "board",
  boardHref: task.scene ? boardTaskHref(task.id) : undefined,
  needsVisual: task.needsVisual,
  answer: task.answer,
  solution: task.solution,
  source: task.source,
  ogeTask: parseOgeTaskNumber(task.ogeTask),
}));

export const catalogItems: CatalogItem[] = [...questionItems, ...boardItems];
export const catalogItemById = new Map(catalogItems.map((item) => [item.id, item]));

function catalogFormatOfBankKind(kind: BankItemCard["kind"]): CatalogFormatId {
  if (kind === "number") return "number";
  if (kind === "cloze") return "cloze";
  if (kind === "match") return "match";
  if (kind === "board") return "written";
  return "choice";
}

export function catalogItemFromBankCard(card: BankItemCard): CatalogItem {
  return {
    id: card.id,
    title: card.title,
    statement: card.statement,
    sectionId: card.sectionId,
    topicIds: card.topicIds,
    topicTitles: card.topicIds.map(topicTitle),
    formatId: catalogFormatOfBankKind(card.kind),
    solveKind: card.kind === "board" ? "board" : "test",
    level: card.level,
    timeLimitSec: card.timeLimitSec,
    needsVisual: card.needsVisual,
    source: card.sourceTitle,
    ogeTask: parseOgeTaskNumber(card.ogeTask),
  };
}

/** Задачи, созданные в банке после сборки каталога, добавляются в начало списка. */
export function mergeCatalogWithBank(staticItems: CatalogItem[], cards: BankItemCard[]): CatalogItem[] {
  const known = new Set(staticItems.map((item) => item.id));
  const extra = cards
    .filter((card) => card.status !== "archived" && !known.has(card.id))
    .map(catalogItemFromBankCard);
  return extra.length ? [...extra, ...staticItems] : staticItems;
}

export function catalogCardText(item: CatalogItem): string {
  const note = visualNeedLabel(item.needsVisual);
  return note ? `${item.statement}\n\n${note}` : item.statement;
}

export const catalogFilterFormats = catalogFormats.filter((format) => catalogItems.some((item) => item.formatId === format.id));

export const catalogFilterTopics = [...new Map(
  catalogItems.flatMap((item) => item.topicIds.map((id) => [id, { id, title: topicTitle(id), sectionId: item.sectionId }] as const)),
).values()].sort((a, b) => a.title.localeCompare(b.title, "ru"));

export const catalogFilterSections = catalogSections.filter((section) => catalogItems.some((item) => item.sectionId === section.id));

export interface FilterableTest {
  id: string;
  sectionId: CatalogSectionId;
  topicIds: string[];
}

export const filterableTests: FilterableTest[] = tests.map((test) => ({
  id: test.id,
  sectionId: sectionIdFromTitle(test.section),
  topicIds: test.topicIds,
}));

export const testFilterTopics = [...new Map(
  tests.flatMap((test) => test.topicIds.map((id) => [id, { id, title: topicTitle(id), sectionId: sectionIdFromTitle(test.section) }] as const)),
).values()].sort((a, b) => a.title.localeCompare(b.title, "ru"));

export const testFilterSections = catalogSections.filter((section) => filterableTests.some((test) => test.sectionId === section.id));
