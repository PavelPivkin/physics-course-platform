import { catalogSections, type CatalogSectionId } from "../../data/catalogTaxonomy.ts";
import { hasCustomGrader } from "../assessment/grading.ts";
import { normalizeTaskSolutionData } from "../../scripts/physics/task-solution-model.ts";
import type { ClozePart, QuestionLevel, QuestionVariant, QuestionVisual, TheoryRef } from "../../types/assessment.ts";
import { blankIdsFromParts } from "./cloze.ts";
import { CATALOG_SECTION_IDS } from "./format.ts";
import {
  BANK_ITEM_ID_RE,
  BANK_KINDS,
  BANK_SCENE_KINDS,
  BANK_SOURCE_TYPES,
  BANK_STATUSES,
  DEFAULT_BANK_SOURCE,
  type BankItem,
  type BankKind,
  type BankPayload,
  type BankSceneKind,
  type BankSource,
  type BankStatus,
  type BoardPayload,
  type ClozePayload,
  type CustomPayload,
  type MatchPayload,
  type MultiPayload,
  type NumberPayload,
  type SinglePayload,
} from "./types.ts";

const BOARD_OBJECT_KINDS = new Set([
  "frame", "task-card", "solution-template", "block", "ball", "pulley", "vector", "rope", "path",
  "formula", "text", "surface", "spring", "axes", "dipole", "atom", "orbit", "container", "ink-group",
]);
const VISUALS = new Set(["vectors", "thermal-bars", "heating-graph", "friction"]);
const TEXT = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const SCENE_BYTES_MAX = 4 * 1024 * 1024;

export class BankValidationError extends Error {
  readonly fields: Record<string, string>;
  constructor(fields: Record<string, string>) {
    super(Object.values(fields)[0] ?? "Некорректная задача");
    this.fields = fields;
  }
}

function fail(fields: Record<string, string>): never {
  throw new BankValidationError(fields);
}

function asStringArray(value: unknown, maxItem: number, maxCount: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => TEXT(item, maxItem)).filter(Boolean).slice(0, maxCount);
}

function asLevel(value: unknown): QuestionLevel | undefined {
  return value === 1 || value === 2 || value === 3 ? value : undefined;
}

function asVisual(value: unknown): QuestionVisual | undefined {
  return typeof value === "string" && VISUALS.has(value) ? value as QuestionVisual : undefined;
}

function validateOptions(options: unknown, field: string): string[] {
  const list = asStringArray(options, 400, 12);
  if (list.length < 2) fail({ [field]: "Нужно минимум два варианта." });
  return list;
}

function validateSingle(payload: unknown): SinglePayload {
  const source = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const options = validateOptions(source.options, "payload.options");
  const answer = Number(source.answer);
  if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) fail({ "payload.answer": "Верный вариант должен быть в списке." });
  return {
    options,
    answer,
    ...(TEXT(source.formula, 240) ? { formula: TEXT(source.formula, 240) } : {}),
    ...(asVisual(source.visual) ? { visual: asVisual(source.visual) } : {}),
    ...(TEXT(source.hint, 400) ? { hint: TEXT(source.hint, 400) } : {}),
  };
}

function validateMulti(payload: unknown): MultiPayload {
  const source = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const options = validateOptions(source.options, "payload.options");
  const answers = Array.isArray(source.answers) ? source.answers.map(Number) : [];
  if (!answers.length || answers.some((index) => !Number.isInteger(index) || index < 0 || index >= options.length)) {
    fail({ "payload.answers": "Отметьте хотя бы один верный вариант из списка." });
  }
  return {
    options,
    answers: [...new Set(answers)],
    ...(TEXT(source.formula, 240) ? { formula: TEXT(source.formula, 240) } : {}),
    ...(asVisual(source.visual) ? { visual: asVisual(source.visual) } : {}),
    ...(TEXT(source.hint, 400) ? { hint: TEXT(source.hint, 400) } : {}),
  };
}

function validateNumber(payload: unknown): NumberPayload {
  const source = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const value = Number(source.value);
  if (!Number.isFinite(value)) fail({ "payload.value": "Укажите числовой ответ." });
  const abs = source.absTolerance == null || source.absTolerance === "" ? undefined : Number(source.absTolerance);
  const rel = source.relTolerance == null || source.relTolerance === "" ? undefined : Number(source.relTolerance);
  if (abs !== undefined && (!Number.isFinite(abs) || abs < 0)) fail({ "payload.absTolerance": "Абсолютный допуск не может быть отрицательным." });
  if (rel !== undefined && (!Number.isFinite(rel) || rel < 0 || rel > 1)) fail({ "payload.relTolerance": "Относительный допуск — число от 0 до 1." });
  return {
    value,
    ...(TEXT(source.unit, 24) ? { unit: TEXT(source.unit, 24) } : {}),
    ...(abs !== undefined ? { absTolerance: abs } : {}),
    ...(rel !== undefined ? { relTolerance: rel } : {}),
    ...(TEXT(source.format, 160) ? { format: TEXT(source.format, 160) } : {}),
    ...(TEXT(source.formula, 240) ? { formula: TEXT(source.formula, 240) } : {}),
    ...(TEXT(source.hint, 400) ? { hint: TEXT(source.hint, 400) } : {}),
  };
}

function validateCloze(payload: unknown): ClozePayload {
  const source = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const parts: ClozePart[] = [];
  if (Array.isArray(source.parts)) {
    for (const part of source.parts) {
      if (typeof part === "string") {
        if (part) parts.push(part.slice(0, 2000));
        continue;
      }
      if (part && typeof part === "object" && typeof (part as { blank?: unknown }).blank === "string") {
        const blank = TEXT((part as { blank: string }).blank, 32);
        if (blank) parts.push({ blank });
      }
    }
  }
  const terms = Array.isArray(source.terms)
    ? source.terms.flatMap((raw) => {
      if (!raw || typeof raw !== "object") return [];
      const term = raw as Record<string, unknown>;
      const id = TEXT(term.id, 32);
      const label = TEXT(term.label, 80);
      return id && label ? [{ id, label }] : [];
    })
    : [];
  if (terms.length < 2) fail({ "payload.terms": "Нужно минимум два термина." });
  const termIds = new Set(terms.map((term) => term.id));
  if (termIds.size !== terms.length) fail({ "payload.terms": "Идентификаторы терминов должны быть уникальны." });
  const inText = blankIdsFromParts(parts);
  if (!inText.length) fail({ "payload.parts": "В тексте нужен хотя бы один пропуск [[id]]." });
  const blanks = Array.isArray(source.blanks)
    ? source.blanks.flatMap((raw) => {
      if (!raw || typeof raw !== "object") return [];
      const blank = raw as Record<string, unknown>;
      const id = TEXT(blank.id, 32);
      const correct = TEXT(blank.correct, 32);
      const choices = Array.isArray(blank.choices) ? blank.choices.map((item) => TEXT(item, 32)).filter(Boolean) : undefined;
      return id ? [{ id, correct, ...(choices?.length ? { choices } : {}) }] : [];
    })
    : [];
  const blankIds = blanks.map((blank) => blank.id).sort();
  if (blankIds.join("|") !== [...inText].sort().join("|")) fail({ "payload.blanks": "Пропуски в тексте и в таблице должны совпадать." });
  for (const blank of blanks) {
    if (!termIds.has(blank.correct)) fail({ [`payload.blanks.${blank.id}`]: "Верный термин должен быть в пуле." });
    if (blank.choices) {
      if (blank.choices.length < 2 || blank.choices.length > 6) fail({ [`payload.blanks.${blank.id}`]: "У пропуска 2–6 вариантов." });
      if (!blank.choices.includes(blank.correct)) fail({ [`payload.blanks.${blank.id}`]: "Среди вариантов нет верного." });
      if (blank.choices.some((choice) => !termIds.has(choice))) fail({ [`payload.blanks.${blank.id}`]: "Варианты пропуска должны быть из пула терминов." });
    }
  }
  return {
    parts,
    terms,
    blanks,
    ...(TEXT(source.hint, 400) ? { hint: TEXT(source.hint, 400) } : {}),
  };
}

function validateMatch(payload: unknown): MatchPayload {
  const source = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const parseOptions = (value: unknown, field: string) => {
    const list = Array.isArray(value)
      ? value.flatMap((raw) => {
        if (!raw || typeof raw !== "object") return [];
        const item = raw as Record<string, unknown>;
        const id = TEXT(item.id, 32);
        const label = TEXT(item.label, 240);
        return id && label ? [{ id, label }] : [];
      })
      : [];
    if (list.length < 2) fail({ [field]: "Нужно минимум две позиции." });
    if (new Set(list.map((item) => item.id)).size !== list.length) fail({ [field]: "Идентификаторы должны быть уникальны." });
    return list;
  };
  const left = parseOptions(source.left, "payload.left");
  const right = parseOptions(source.right, "payload.right");
  const rightIds = new Set(right.map((item) => item.id));
  const answers = source.answers && typeof source.answers === "object" && !Array.isArray(source.answers)
    ? Object.fromEntries(Object.entries(source.answers as Record<string, unknown>).map(([key, value]) => [key, TEXT(value, 32)]))
    : {};
  for (const item of left) {
    const rightId = answers[item.id];
    if (!rightId || !rightIds.has(rightId)) fail({ "payload.answers": `Для «${item.label}» выберите соответствие.` });
  }
  return {
    left,
    right,
    answers,
    ...(TEXT(source.hint, 400) ? { hint: TEXT(source.hint, 400) } : {}),
  };
}

function validateCustom(payload: unknown): CustomPayload {
  const source = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const mechanicId = TEXT(source.mechanicId, 64);
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(mechanicId)) fail({ "payload.mechanicId": "Укажите идентификатор механики." });
  if (!hasCustomGrader(mechanicId)) fail({ "payload.mechanicId": "Эта механика ещё не подключена к платформе." });
  const config = source.config && typeof source.config === "object" && !Array.isArray(source.config)
    ? source.config as Record<string, unknown>
    : undefined;
  return { mechanicId, ...(config ? { config } : {}) };
}

function validateBoard(payload: unknown): BoardPayload {
  const source = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  return {
    answer: TEXT(source.answer, 240),
    solution: asStringArray(source.solution, 500, 20),
  };
}

function validatePayload(kind: BankKind, payload: unknown): BankPayload {
  if (kind === "single") return validateSingle(payload);
  if (kind === "multi") return validateMulti(payload);
  if (kind === "number") return validateNumber(payload);
  if (kind === "cloze") return validateCloze(payload);
  if (kind === "match") return validateMatch(payload);
  if (kind === "custom") return validateCustom(payload);
  return validateBoard(payload);
}

function validateSource(value: unknown): BankSource {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const type = BANK_SOURCE_TYPES.includes(source.type as BankSource["type"]) ? source.type as BankSource["type"] : "author";
  const year = source.year == null || source.year === "" ? undefined : Number(source.year);
  if (year !== undefined && (!Number.isInteger(year) || year < 1990 || year > 2100)) fail({ "source.year": "Год источника выглядит неверно." });
  return {
    type,
    title: TEXT(source.title, 160) || DEFAULT_BANK_SOURCE.title,
    ...(TEXT(source.href, 400) ? { href: TEXT(source.href, 400) } : {}),
    ...(year !== undefined ? { year } : {}),
    ...(TEXT(source.documentStatus, 80) ? { documentStatus: TEXT(source.documentStatus, 80) } : {}),
  };
}

function validateTheoryRef(value: unknown): TheoryRef | undefined {
  if (!value || typeof value !== "object") return undefined;
  const source = value as Record<string, unknown>;
  const topicSlug = TEXT(source.topicSlug, 80);
  if (!topicSlug) return undefined;
  const sectionId = TEXT(source.sectionId, 80);
  return { topicSlug, ...(sectionId ? { sectionId } : {}) };
}

function validateVariants(kind: BankKind, value: unknown): QuestionVariant[] | undefined {
  if (!Array.isArray(value) || !value.length) return undefined;
  return value.slice(0, 20).map((raw, index) => {
    if (!raw || typeof raw !== "object") fail({ variants: "Вариант вопроса записан неверно." });
    const item = raw as Record<string, unknown>;
    const id = TEXT(item.id, 64) || `var-${index + 1}`;
    const variant: QuestionVariant = { id };
    if (TEXT(item.prompt, 2000)) variant.prompt = TEXT(item.prompt, 2000);
    if (TEXT(item.explanation, 2000)) variant.explanation = TEXT(item.explanation, 2000);
    if (TEXT(item.hint, 400)) variant.hint = TEXT(item.hint, 400);
    if (TEXT(item.formula, 240)) variant.formula = TEXT(item.formula, 240);
    if (kind === "single" || kind === "multi") {
      if (Array.isArray(item.options)) variant.options = asStringArray(item.options, 400, 12);
      if (item.answer != null) variant.answer = Number(item.answer);
      if (Array.isArray(item.answers)) variant.answers = item.answers.map(Number);
    }
    if (kind === "number") {
      if (item.value != null) variant.value = Number(item.value);
      if (item.absTolerance != null) variant.absTolerance = Number(item.absTolerance);
      if (item.relTolerance != null) variant.relTolerance = Number(item.relTolerance);
    }
    return variant;
  });
}

export function validateBankItemInput(raw: unknown, options: { partial?: boolean } = {}): BankItem {
  const source = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const id = TEXT(source.id, 80);
  if (!BANK_ITEM_ID_RE.test(id)) fail({ id: "Идентификатор: латиница, цифры, точка, дефис или подчёркивание." });
  const kind = BANK_KINDS.includes(source.kind as BankKind) ? source.kind as BankKind : null;
  if (!kind) fail({ kind: "Выберите тип задачи." });
  const status = BANK_STATUSES.includes(source.status as BankStatus) ? source.status as BankStatus : "draft";
  const title = TEXT(source.title, 240);
  const statement = TEXT(source.statement, 8000);
  if (!options.partial && !title) fail({ title: "Нужно название." });
  if (!statement) fail({ statement: "Нужно условие." });
  const sectionId = CATALOG_SECTION_IDS.includes(source.sectionId as CatalogSectionId)
    ? source.sectionId as CatalogSectionId
    : catalogSections[0]!.id;
  const timeRaw = source.timeLimitSec == null || source.timeLimitSec === "" ? undefined : Number(source.timeLimitSec);
  if (timeRaw !== undefined && (!Number.isInteger(timeRaw) || timeRaw < 1 || timeRaw > 3600)) {
    fail({ timeLimitSec: "Время — от 1 до 3600 секунд, либо пусто." });
  }
  const oge = source.ogeTask == null || source.ogeTask === "" ? undefined : Number(source.ogeTask);
  if (oge !== undefined && (!Number.isInteger(oge) || oge < 1 || oge > 22)) fail({ ogeTask: "Номер ОГЭ — от 1 до 22." });
  const sceneKindRaw = source.sceneKind;
  const sceneKind = sceneKindRaw === null || sceneKindRaw === ""
    ? null
    : BANK_SCENE_KINDS.includes(sceneKindRaw as BankSceneKind) ? sceneKindRaw as BankSceneKind : undefined;
  if (kind === "board" && sceneKindRaw && sceneKind === undefined) fail({ sceneKind: "Неизвестный тип сцены." });
  const visual = source.needsVisual === "graph" || source.needsVisual === "illustration" ? source.needsVisual : undefined;
  return {
    id,
    kind,
    revision: Number(source.revision) > 0 ? Number(source.revision) : 1,
    status,
    title: title || id,
    statement,
    explanation: TEXT(source.explanation, 8000),
    node: TEXT(source.node, 80),
    sectionId,
    topicIds: asStringArray(source.topicIds, 80, 12),
    skillIds: asStringArray(source.skillIds, 80, 12),
    tags: asStringArray(source.tags, 40, 16),
    level: asLevel(source.level == null || source.level === "" ? undefined : Number(source.level)),
    ogeTask: oge,
    timeLimitSec: timeRaw,
    needsVisual: visual,
    source: validateSource(source.source),
    theoryRef: validateTheoryRef(source.theoryRef),
    typicalErrors: asStringArray(source.typicalErrors, 240, 12),
    inVariablePools: source.inVariablePools !== false,
    payload: validatePayload(kind, source.payload),
    variants: validateVariants(kind, source.variants),
    sceneKind: kind === "board" ? sceneKind ?? null : undefined,
    createdBy: typeof source.createdBy === "string" ? source.createdBy : null,
    updatedBy: typeof source.updatedBy === "string" ? source.updatedBy : null,
    createdAt: typeof source.createdAt === "string" ? source.createdAt : undefined,
    updatedAt: typeof source.updatedAt === "string" ? source.updatedAt : undefined,
    archivedAt: typeof source.archivedAt === "string" ? source.archivedAt : source.archivedAt === null ? null : undefined,
  };
}

export function semanticFingerprint(item: Pick<BankItem, "title" | "statement" | "explanation" | "payload" | "variants">): string {
  return JSON.stringify({
    title: item.title,
    statement: item.statement,
    explanation: item.explanation,
    payload: item.payload,
    variants: item.variants ?? null,
  });
}

export function shouldBumpRevision(previous: BankItem, next: BankItem): boolean {
  return semanticFingerprint(previous) !== semanticFingerprint(next);
}

export function validateBoardScene(value: unknown): { format: "physics-canvas"; version: 1; savedAt: string; objects: unknown[]; ink?: unknown[] } {
  if (!value || typeof value !== "object") fail({ scene: "Нет документа доски." });
  const document = value as Record<string, unknown>;
  if (document.format !== "physics-canvas" || document.version !== 1 || !Array.isArray(document.objects)) {
    fail({ scene: "Некорректный документ доски." });
  }
  if (document.objects.length > 500) fail({ scene: "Слишком много объектов на сцене." });
  const encoded = JSON.stringify(document);
  if (encoded.length > SCENE_BYTES_MAX) fail({ scene: "Сцена превышает 4 МБ." });
  const ids = new Set<string>();
  for (const raw of document.objects) {
    if (!raw || typeof raw !== "object") fail({ scene: "Объект сцены записан неверно." });
    const object = raw as Record<string, unknown>;
    const id = TEXT(object.id, 128);
    if (!id || ids.has(id)) fail({ scene: "Объектам нужны уникальные идентификаторы." });
    ids.add(id);
    if (typeof object.kind !== "string" || !BOARD_OBJECT_KINDS.has(object.kind)) fail({ scene: `Неизвестный объект: ${String(object.kind)}.` });
    if (object.kind === "solution-template") normalizeTaskSolutionData(object.solution);
  }
  if (document.ink !== undefined && !Array.isArray(document.ink)) fail({ scene: "Рукопись записана неверно." });
  return {
    format: "physics-canvas",
    version: 1,
    savedAt: typeof document.savedAt === "string" ? document.savedAt : new Date().toISOString(),
    objects: document.objects,
    ...(Array.isArray(document.ink) ? { ink: document.ink } : {}),
  };
}

export function emptyPayload(kind: BankKind): BankPayload {
  if (kind === "single") return { options: ["", ""], answer: 0 };
  if (kind === "multi") return { options: ["", ""], answers: [0] };
  if (kind === "number") return { value: 0 };
  if (kind === "cloze") return { parts: ["Текст с ", { blank: "b1" }, "."], terms: [{ id: "t1", label: "термин" }, { id: "t2", label: "другое" }], blanks: [{ id: "b1", correct: "t1", choices: ["t1", "t2"] }] };
  if (kind === "match") return { left: [{ id: "A", label: "A" }, { id: "B", label: "B" }], right: [{ id: "1", label: "1" }, { id: "2", label: "2" }], answers: { A: "1", B: "2" } };
  if (kind === "custom") return { mechanicId: "demo" };
  return { answer: "", solution: [] };
}
