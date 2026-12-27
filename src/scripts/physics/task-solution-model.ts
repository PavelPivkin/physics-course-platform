export type TaskSolutionMode = "sandbox" | "guided";
export type SiDisplayMode = "decimal" | "scientific";

export type QuantityRow = {
  id: string;
  symbol: string;
  value: string;
  unit: string;
};

export type FindRow = {
  id: string;
  symbol: string;
};

export type SiRow = {
  sourceId: string;
  coefficient: string;
  exponent: number;
  unit: string;
};

export type SolutionBlock = {
  id: string;
  content: string;
  kind: "text" | "formula";
};

export type SolutionStep = {
  id: string;
  prompt: string;
  expectedBlockId?: string;
};

export type ExpectedQuantity = {
  symbol: string;
  value?: string;
  unit?: string;
  siValue?: number;
  siUnit?: string;
};

export type TaskSolutionExpected = {
  given: ExpectedQuantity[];
  find: string[];
  solutionBlockIds: string[];
  answer: { value: string; unit: string };
};

export type TaskSolutionData = {
  mode: TaskSolutionMode;
  siMode: SiDisplayMode;
  givenRows: QuantityRow[];
  findRows: FindRow[];
  siRows: SiRow[];
  hints: string[];
  blocks: SolutionBlock[];
  solutionSteps: SolutionStep[];
  diagramHeight: number;
  assembledBlockIds: string[];
  answer: { value: string; unit: string };
  expected: TaskSolutionExpected;
};

export type TaskSolutionLayout = {
  givenWidth: number;
  siWidth: number;
  siCollapsed: boolean;
  givenHeight: number;
  answerHeight: number;
};

export type TaskSolutionValidation = {
  configured: boolean;
  given: Record<string, "correct" | "incorrect" | "empty">;
  find: Record<string, "correct" | "incorrect" | "empty">;
  si: Record<string, "correct" | "incorrect" | "empty">;
  solution: "correct" | "incorrect" | "empty";
  answer: "correct" | "incorrect" | "empty";
  complete: boolean;
};

import { promptSlotIds, sanitizePromptSlots } from "./task-solution-text.ts";

let rowSequence = 0;
const nextRowId = () => `row-${Date.now().toString(36)}-${(++rowSequence).toString(36)}`;
const text = (value: unknown, max = 80) => typeof value === "string" ? value.trim().slice(0, max) : "";
const finite = (value: unknown, fallback = 0) => typeof value === "number" && Number.isFinite(value) ? value : fallback;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function createTaskSolutionData(): TaskSolutionData {
  return {
    mode: "sandbox",
    siMode: "decimal",
    givenRows: [{ id: nextRowId(), symbol: "", value: "", unit: "" }],
    findRows: [{ id: nextRowId(), symbol: "" }],
    siRows: [],
    hints: [],
    blocks: [],
    solutionSteps: [],
    diagramHeight: 0,
    assembledBlockIds: [],
    answer: { value: "", unit: "" },
    expected: { given: [], find: [], solutionBlockIds: [], answer: { value: "", unit: "" } },
  };
}

export function defaultTaskSolutionLayout(): TaskSolutionLayout {
  return { givenWidth: 270, siWidth: 230, siCollapsed: false, givenHeight: 310, answerHeight: 160 };
}

export function normalizeTaskSolutionLayout(value: unknown, width = 1080, height = 680): TaskSolutionLayout {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const givenWidth = clamp(finite(source.givenWidth, 270), 190, Math.max(190, width - 430));
  const siWidth = clamp(finite(source.siWidth, 230), 170, Math.max(170, width - givenWidth - 260));
  return {
    givenWidth,
    siWidth,
    siCollapsed: source.siCollapsed === true,
    givenHeight: clamp(finite(source.givenHeight, 310), 170, Math.max(170, height - 150)),
    answerHeight: clamp(finite(source.answerHeight, 160), 140, Math.max(140, height - 230)),
  };
}

export function identifierToLatex(value: unknown) {
  const trimmed = text(value, 48);
  if (!trimmed) return "\\vphantom{x}";
  // В LaTeX пробел завершает имя команды: `\Delta T` нельзя склеивать в `\DeltaT`.
  if (/[_\\{}^]/.test(trimmed)) return trimmed.replace(/\s+/g, " ");
  const compact = trimmed.replace(/\s+/g, "");
  const match = compact.match(/^([^0-9]+)([0-9]+)$/u);
  return match ? `${match[1]}_{${match[2]}}` : compact;
}

export function valueToLatex(value: unknown) {
  const normalized = text(value, 64).replace(",", ".");
  if (!normalized) return "\\vphantom{x}";
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return normalized.replace(".", "{,}");
  return identifierToLatex(normalized);
}

export function normalizeTaskSolutionData(value: unknown): TaskSolutionData {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const givenRows = normalizeGivenRows(source.givenRows);
  const findRows = normalizeFindRows(source.findRows);
  const rowIds = new Set(givenRows.map((row) => row.id));
  const siRows = Array.isArray(source.siRows) ? source.siRows.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const row = raw as Record<string, unknown>;
    const sourceId = text(row.sourceId, 64);
    if (!rowIds.has(sourceId)) return [];
    return [{ sourceId, coefficient: text(row.coefficient, 32), exponent: clamp(Math.round(finite(row.exponent)), -24, 24), unit: text(row.unit, 24) }];
  }) : [];
  for (const row of givenRows.filter((item) => item.symbol || item.value || item.unit)) {
    if (!siRows.some((item) => item.sourceId === row.id)) siRows.push({ sourceId: row.id, coefficient: "", exponent: 0, unit: "" });
  }
  const blocks = normalizeBlocks(source.blocks);
  const blockIds = new Set(blocks.map((block) => block.id));
  const solutionSteps = normalizeSolutionSteps(source.solutionSteps, blockIds);
  const assembledBlockIds = normalizeAssembledBlocks(source.assembledBlockIds, blockIds, solutionSteps);
  const expectedSource = source.expected && typeof source.expected === "object" ? source.expected as Record<string, unknown> : {};
  return {
    mode: source.mode === "guided" ? "guided" : "sandbox",
    siMode: source.siMode === "scientific" ? "scientific" : "decimal",
    givenRows,
    findRows,
    siRows,
    hints: Array.isArray(source.hints) ? source.hints.map((item) => text(item, 300)).filter(Boolean).slice(0, 12) : [],
    blocks,
    solutionSteps,
    diagramHeight: clamp(finite(source.diagramHeight), 0, 4800),
    assembledBlockIds,
    answer: normalizeAnswer(source.answer),
    expected: {
      given: normalizeExpectedGiven(expectedSource.given),
      find: Array.isArray(expectedSource.find) ? expectedSource.find.map((item) => text(item, 48)).filter(Boolean).slice(0, 20) : [],
      solutionBlockIds: Array.isArray(expectedSource.solutionBlockIds) ? expectedSource.solutionBlockIds.map((id) => text(id, 64)).filter((id) => blockIds.has(id)).slice(0, 40) : [],
      answer: normalizeAnswer(expectedSource.answer),
    },
  };
}

export function validateTaskSolution(data: TaskSolutionData): TaskSolutionValidation {
  const expected = data.expected;
  const configured = Boolean(expected.given.length || expected.find.length || expected.solutionBlockIds.length || expected.answer.value);
  const result: TaskSolutionValidation = { configured, given: {}, find: {}, si: {}, solution: "empty", answer: "empty", complete: false };
  if (!configured) return result;

  for (const row of data.givenRows) {
    if (!row.symbol && !row.value) { result.given[row.id] = "empty"; continue; }
    const target = expected.given.find((item) => normalizedSymbol(item.symbol) === normalizedSymbol(row.symbol));
    result.given[row.id] = target && (!target.value || normalizedValue(target.value) === normalizedValue(row.value)) && (!target.unit || normalizedUnit(target.unit) === normalizedUnit(row.unit)) ? "correct" : "incorrect";
    const si = data.siRows.find((item) => item.sourceId === row.id);
    if (!si?.coefficient) { result.si[row.id] = "empty"; continue; }
    const actual = Number(si.coefficient.replace(",", ".")) * 10 ** si.exponent;
    const tolerance = Math.max(1e-9, Math.abs(target?.siValue || 0) * 1e-6);
    result.si[row.id] = target?.siValue !== undefined && Math.abs(actual - target.siValue) <= tolerance && (!target.siUnit || normalizedUnit(si.unit) === normalizedUnit(target.siUnit)) ? "correct" : "incorrect";
  }
  for (const row of data.findRows) {
    if (!row.symbol) { result.find[row.id] = "empty"; continue; }
    result.find[row.id] = expected.find.some((symbol) => normalizedSymbol(symbol) === normalizedSymbol(row.symbol)) ? "correct" : "incorrect";
  }
  result.solution = data.assembledBlockIds.length ? arraysEqual(data.assembledBlockIds, expected.solutionBlockIds) ? "correct" : "incorrect" : "empty";
  result.answer = data.answer.value ? normalizedValue(data.answer.value) === normalizedValue(expected.answer.value) && normalizedUnit(data.answer.unit) === normalizedUnit(expected.answer.unit) ? "correct" : "incorrect" : "empty";
  const expectedGivenSymbols = new Set(expected.given.map((item) => normalizedSymbol(item.symbol)));
  const actualGivenSymbols = new Set(data.givenRows.filter((row) => row.symbol).map((row) => normalizedSymbol(row.symbol)));
  const expectedFindSymbols = new Set(expected.find.map(normalizedSymbol));
  const actualFindSymbols = new Set(data.findRows.filter((row) => row.symbol).map((row) => normalizedSymbol(row.symbol)));
  result.complete = setsEqual(expectedGivenSymbols, actualGivenSymbols)
    && setsEqual(expectedFindSymbols, actualFindSymbols)
    && Object.values(result.given).filter((state) => state !== "empty").every((state) => state === "correct")
    && expected.given.every((item) => siEntrySatisfied(data, result, item))
    && Object.values(result.si).every((state) => state !== "incorrect")
    && (!expected.solutionBlockIds.length || result.solution === "correct")
    && (!expected.answer.value || result.answer === "correct");
  return result;
}

const normalizedSymbolKey = (value: string) => value.replace(/[\s_{}\\]/g, "");

const expectedGivenNumber = (value?: string) => {
  if (!value) return undefined;
  const parsed = Number(value.trim().replace(",", "."));
  return Number.isFinite(parsed) ? parsed : undefined;
};

/** СИ нужно заполнять только если исходные значение или единица ещё не совпадают с эталоном СИ. */
export function siConversionRequired(item: ExpectedQuantity): boolean {
  if (item.siValue === undefined) return false;
  const given = expectedGivenNumber(item.value);
  const unitDiffers = Boolean(item.siUnit) && normalizedUnit(item.unit || "") !== normalizedUnit(item.siUnit || "");
  if (given === undefined) return true;
  const tolerance = Math.max(1e-9, Math.abs(item.siValue) * 1e-6);
  return unitDiffers || Math.abs(given - item.siValue) > tolerance;
}

function siEntrySatisfied(data: TaskSolutionData, result: TaskSolutionValidation, item: ExpectedQuantity) {
  const row = data.givenRows.find((candidate) => normalizedSymbol(candidate.symbol) === normalizedSymbol(item.symbol));
  const state = row ? result.si[row.id] : undefined;
  if (state === "incorrect") return false;
  if (!siConversionRequired(item)) return true;
  return Boolean(row) && state === "correct";
}

/** Какие блоки шаблона ещё не собраны верно: для тоста после «Проверить». */
export function taskSolutionIssueLabels(data: TaskSolutionData, result = validateTaskSolution(data)): string[] {
  if (!result.configured || result.complete) return [];
  const labels: string[] = [];
  const expectedGiven = new Set(data.expected.given.map((item) => normalizedSymbolKey(item.symbol)));
  const actualGiven = new Set(data.givenRows.filter((row) => row.symbol).map((row) => normalizedSymbolKey(row.symbol)));
  const givenFilled = data.expected.given.every((item) => data.givenRows.some((row) => normalizedSymbolKey(row.symbol) === normalizedSymbolKey(item.symbol) && result.given[row.id] === "correct"));
  if (data.expected.given.length && (expectedGiven.size !== actualGiven.size || [...expectedGiven].some((symbol) => !actualGiven.has(symbol)) || !givenFilled || Object.values(result.given).some((state) => state === "incorrect"))) {
    labels.push("Дано");
  }
  const siRequired = data.expected.given.filter(siConversionRequired);
  const siIncorrect = Object.values(result.si).some((state) => state === "incorrect");
  if (siIncorrect || (siRequired.length && !siRequired.every((item) => data.givenRows.some((row) => normalizedSymbolKey(row.symbol) === normalizedSymbolKey(item.symbol) && result.si[row.id] === "correct")))) {
    labels.push("СИ");
  }
  const expectedFind = new Set(data.expected.find.map(normalizedSymbolKey));
  const actualFind = new Set(data.findRows.filter((row) => row.symbol).map((row) => normalizedSymbolKey(row.symbol)));
  if (data.expected.find.length && (expectedFind.size !== actualFind.size || [...expectedFind].some((symbol) => !actualFind.has(symbol)) || Object.values(result.find).some((state) => state === "incorrect"))) {
    labels.push("Найти");
  }
  if (data.expected.solutionBlockIds.length && result.solution !== "correct") labels.push("Решение");
  if (data.expected.answer.value && result.answer !== "correct") labels.push("Ответ");
  return labels;
}

export function taskSolutionCheckMessage(data: TaskSolutionData, result = validateTaskSolution(data)): string {
  if (!result.configured) return "Преподаватель ещё не настроил правильный ответ";
  if (result.complete) return "Решение заполнено верно";
  const labels = taskSolutionIssueLabels(data, result);
  return labels.length ? `Неверно: ${labels.join(", ")}` : "Есть ошибки или незаполненные этапы";
}

function normalizeGivenRows(value: unknown): QuantityRow[] {
  const sourceRows = Array.isArray(value) ? value.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const row = raw as Record<string, unknown>;
    return [{ id: text(row.id, 64) || nextRowId(), symbol: text(row.symbol, 48), value: text(row.value, 64), unit: text(row.unit, 24) }];
  }) : [];
  const emptyId = sourceRows.findLast((row) => !row.symbol)?.id || nextRowId();
  const rows = sourceRows.filter((row) => row.symbol).slice(0, 19);
  rows.push({ id: emptyId, symbol: "", value: "", unit: "" });
  return rows;
}

function normalizeFindRows(value: unknown): FindRow[] {
  const sourceRows = Array.isArray(value) ? value.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const row = raw as Record<string, unknown>;
    return [{ id: text(row.id, 64) || nextRowId(), symbol: text(row.symbol, 48) }];
  }) : [];
  const emptyId = sourceRows.findLast((row) => !row.symbol)?.id || nextRowId();
  const rows = sourceRows.filter((row) => row.symbol).slice(0, 19);
  rows.push({ id: emptyId, symbol: "" });
  return rows;
}

function normalizeBlocks(value: unknown): SolutionBlock[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  return value.flatMap((raw, index) => {
    if (!raw || typeof raw !== "object") return [];
    const block = raw as Record<string, unknown>;
    let id = text(block.id, 64) || `block-${index + 1}`;
    while (ids.has(id)) id = `${id}-${index + 1}`;
    ids.add(id);
    const content = text(block.content, 300);
    return content ? [{ id, content, kind: block.kind === "formula" ? "formula" as const : "text" as const }] : [];
  }).slice(0, 40);
}

function normalizeSolutionSteps(value: unknown, blockIds: Set<string>): SolutionStep[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  const seenBlocks = new Set<string>();
  const legacyBlocks = new Set<string>();
  return value.flatMap((raw, index) => {
    if (!raw || typeof raw !== "object") return [];
    const step = raw as Record<string, unknown>;
    let id = text(step.id, 64) || `step-${index + 1}`;
    while (ids.has(id)) id = `${id}-${index + 1}`;
    ids.add(id);
    const prompt = sanitizePromptSlots(text(step.prompt, 800), blockIds, seenBlocks).trim();
    if (!prompt) return [];
    // Пропуски внутри текста главнее старого поля «пропуск после текста».
    const legacyId = text(step.expectedBlockId, 64);
    const legacy = !promptSlotIds(prompt).length && blockIds.has(legacyId) && (legacyBlocks.has(legacyId) || !seenBlocks.has(legacyId)) ? legacyId : undefined;
    if (legacy) {
      seenBlocks.add(legacy);
      legacyBlocks.add(legacy);
    }
    return [{ id, prompt, expectedBlockId: legacy }];
  }).slice(0, 20);
}

/** Блоки в порядке пропусков: сначала пропуски внутри текста этапа, иначе старый «пропуск после текста». */
export function solutionSlotIds(steps: readonly SolutionStep[]): string[] {
  return steps.flatMap((step) => {
    const inline = promptSlotIds(step.prompt);
    return inline.length ? inline : step.expectedBlockId ? [step.expectedBlockId] : [];
  });
}

function normalizeAssembledBlocks(value: unknown, blockIds: Set<string>, steps: SolutionStep[]): string[] {
  if (!Array.isArray(value)) return [];
  const slotCount = solutionSlotIds(steps).length;
  if (!slotCount) return value.map((id) => text(id, 64)).filter((id) => blockIds.has(id)).slice(0, 40);
  const result = value.slice(0, slotCount).map((id) => {
    const blockId = text(id, 64);
    return blockIds.has(blockId) ? blockId : "";
  });
  while (result.at(-1) === "") result.pop();
  return result;
}

function normalizeExpectedGiven(value: unknown): ExpectedQuantity[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const item = raw as Record<string, unknown>;
    const symbol = text(item.symbol, 48);
    return symbol ? [{ symbol, value: text(item.value, 64) || undefined, unit: text(item.unit, 24) || undefined, siValue: typeof item.siValue === "number" && Number.isFinite(item.siValue) ? item.siValue : undefined, siUnit: text(item.siUnit, 24) || undefined }] : [];
  }).slice(0, 20);
}

function normalizeAnswer(value: unknown) {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return { value: text(source.value, 80), unit: text(source.unit, 24) };
}

// Регистр различает физические величины: M и m, T и t, V и v.
const normalizedSymbol = (value: string) => value.replace(/[\s_{}\\]/g, "");
const normalizedValue = (value: string) => value.trim().toLowerCase().replace(",", ".").replace(/\s+/g, "");
const normalizedUnit = (value: string) => value.trim().toLowerCase().replace(/\s+/g, "");
const arraysEqual = (a: string[], b: string[]) => a.length === b.length && a.every((value, index) => value === b[index]);
const setsEqual = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((value) => b.has(value));
