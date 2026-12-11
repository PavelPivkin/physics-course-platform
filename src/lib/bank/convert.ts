import { sectionIdForNode, sectionIdForTopics } from "../../data/catalogTaxonomy.ts";
import type { BoardTaskDefinition } from "../../data/boardTasks.ts";
import type {
  ClozeQuestion,
  CustomQuestion,
  MatchQuestion,
  MultiQuestion,
  NumberQuestion,
  QuestionItem,
  SingleQuestion,
} from "../../types/assessment.ts";
import { DEFAULT_BANK_SOURCE, type BankItem, type BankSource, type BoardPayload, type ClozePayload, type CustomPayload, type MatchPayload, type MultiPayload, type NumberPayload, type SinglePayload } from "./types.ts";

function sourceFromText(text: string | undefined, fallback: BankSource = DEFAULT_BANK_SOURCE): BankSource {
  const title = (text ?? "").trim();
  if (!title) return fallback;
  const analog = /аналог/i.test(title);
  return { type: analog ? "analog" : title.toLowerCase().includes("фипи") ? "fipi" : "author", title };
}

export function questionToBankItem(question: QuestionItem): BankItem {
  const payload: BankItem["payload"] = question.kind === "single"
    ? { options: question.options, answer: question.answer, ...(question.formula ? { formula: question.formula } : {}), ...(question.visual ? { visual: question.visual } : {}), ...(question.hint ? { hint: question.hint } : {}) }
    : question.kind === "multi"
      ? { options: question.options, answers: question.answers, ...(question.formula ? { formula: question.formula } : {}), ...(question.visual ? { visual: question.visual } : {}), ...(question.hint ? { hint: question.hint } : {}) }
      : question.kind === "number"
        ? { value: question.value, ...(question.unit ? { unit: question.unit } : {}), ...(question.absTolerance != null ? { absTolerance: question.absTolerance } : {}), ...(question.relTolerance != null ? { relTolerance: question.relTolerance } : {}), ...(question.format ? { format: question.format } : {}), ...(question.formula ? { formula: question.formula } : {}), ...(question.hint ? { hint: question.hint } : {}) }
        : question.kind === "cloze"
          ? { parts: question.parts, terms: question.terms, blanks: question.blanks, ...(question.hint ? { hint: question.hint } : {}) }
          : question.kind === "match"
            ? { left: question.left, right: question.right, answers: question.answers, ...(question.hint ? { hint: question.hint } : {}) }
            : { mechanicId: question.mechanicId, ...(question.config ? { config: question.config } : {}) };
  return {
    id: question.id,
    kind: question.kind,
    revision: question.revision,
    status: "published",
    title: question.skill,
    statement: question.prompt,
    explanation: question.explanation,
    node: question.node,
    sectionId: sectionIdForNode(question.node),
    topicIds: question.topicIds,
    skillIds: question.skillIds,
    tags: question.tags,
    level: question.level,
    ogeTask: question.ogeTask,
    timeLimitSec: question.timeLimitSec,
    needsVisual: question.needsVisual,
    source: { type: "author", title: "Вопрос банка" },
    theoryRef: question.theoryRef,
    typicalErrors: [],
    inVariablePools: question.inVariablePools !== false,
    payload,
    variants: question.variants,
  };
}

export function boardTaskToBankItem(task: BoardTaskDefinition): BankItem {
  return {
    id: task.id,
    kind: "board",
    revision: task.revision,
    status: "published",
    title: task.title,
    statement: task.statement,
    explanation: task.solution.join("\n"),
    node: task.topicIds[0] ?? "",
    sectionId: sectionIdForTopics(task.topicIds),
    topicIds: task.topicIds,
    skillIds: task.skillIds,
    tags: task.topicIds,
    ogeTask: task.ogeTask,
    needsVisual: task.needsVisual,
    source: sourceFromText(task.source),
    theoryRef: theoryFromHref(task.theoryHref),
    typicalErrors: [],
    inVariablePools: false,
    payload: { answer: task.answer, solution: task.solution },
    sceneKind: task.scene,
  };
}

function theoryFromHref(href: string | undefined) {
  const match = href?.match(/learn\/([^/#]+)\/?(?:#(.+))?/);
  return match ? { topicSlug: match[1], ...(match[2] ? { sectionId: match[2] } : {}) } : undefined;
}

export function bankItemToQuestion(item: BankItem): QuestionItem | null {
  if (item.kind === "board") return null;
  const base = {
    id: item.id,
    revision: item.revision,
    node: item.node,
    level: item.level ?? 1 as const,
    skill: item.title,
    skillIds: item.skillIds,
    topicIds: item.topicIds,
    tags: item.tags,
    prompt: item.statement,
    explanation: item.explanation,
    theoryRef: item.theoryRef,
    timeLimitSec: item.timeLimitSec,
    needsVisual: item.needsVisual,
    inVariablePools: item.inVariablePools,
    ogeTask: item.ogeTask,
    variants: item.variants,
  };
  if (item.kind === "single") {
    const payload = item.payload as SinglePayload;
    return { ...base, kind: "single", options: payload.options, answer: payload.answer, formula: payload.formula, visual: payload.visual, hint: payload.hint } satisfies SingleQuestion;
  }
  if (item.kind === "multi") {
    const payload = item.payload as MultiPayload;
    return { ...base, kind: "multi", options: payload.options, answers: payload.answers, formula: payload.formula, visual: payload.visual, hint: payload.hint } satisfies MultiQuestion;
  }
  if (item.kind === "number") {
    const payload = item.payload as NumberPayload;
    return { ...base, kind: "number", value: payload.value, unit: payload.unit, absTolerance: payload.absTolerance, relTolerance: payload.relTolerance, format: payload.format, formula: payload.formula, hint: payload.hint } satisfies NumberQuestion;
  }
  if (item.kind === "cloze") {
    const payload = item.payload as ClozePayload;
    return { ...base, kind: "cloze", parts: payload.parts, terms: payload.terms, blanks: payload.blanks, hint: payload.hint } satisfies ClozeQuestion;
  }
  if (item.kind === "match") {
    const payload = item.payload as MatchPayload;
    return { ...base, kind: "match", left: payload.left, right: payload.right, answers: payload.answers, hint: payload.hint } satisfies MatchQuestion;
  }
  const payload = item.payload as CustomPayload;
  return { ...base, kind: "custom", mechanicId: payload.mechanicId, config: payload.config } satisfies CustomQuestion;
}

export function bankItemToBoardTask(item: BankItem): BoardTaskDefinition | null {
  if (item.kind !== "board") return null;
  const payload = item.payload as BoardPayload;
  const topic = item.theoryRef?.topicSlug;
  return {
    id: item.id,
    revision: item.revision,
    title: item.title,
    statement: item.statement,
    topicIds: item.topicIds,
    skillIds: item.skillIds,
    theoryHref: topic ? `learn/${topic}/${item.theoryRef?.sectionId ? `#${item.theoryRef.sectionId}` : ""}`.replace(/\/#/, "/#") : "",
    source: item.source.title,
    answer: payload.answer,
    solution: payload.solution.length ? payload.solution : (item.explanation ? item.explanation.split("\n").filter(Boolean) : []),
    scene: item.sceneKind ?? null,
    needsVisual: item.needsVisual,
    ogeTask: item.ogeTask,
  };
}

