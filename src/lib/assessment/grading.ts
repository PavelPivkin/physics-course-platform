import type {
  ClozeQuestion,
  MatchQuestion,
  MultiQuestion,
  NumberQuestion,
  QuestionItem,
  QuestionResponse,
  QuestionVariant,
  SingleQuestion,
} from "../../types/assessment.ts";

/** Версия проверяющего алгоритма: пишется в журнал попыток, чтобы старые оценки можно было пересчитать. */
export const GRADER_VERSION = "grading-1";

export const BASE_INSTANCE = "base";

export interface GradeOutcome {
  correct: boolean;
  score: number;
  maxScore: number;
}

/** Стабильный идентификатор варианта ответа по его позиции в авторском порядке. */
export function optionIdOf(index: number): string {
  return `o${index + 1}`;
}

export function optionIndexOf(optionId: unknown, length: number): number {
  const match = /^o(\d{1,2})$/.exec(String(optionId));
  if (!match) return -1;
  const index = Number(match[1]) - 1;
  return index >= 0 && index < length ? index : -1;
}

/** Применяет экземпляр шаблона: возвращает копию вопроса с подставленными полями варианта. */
export function instantiateQuestion<T extends QuestionItem>(question: T, instanceId: string = BASE_INSTANCE): T {
  if (instanceId === BASE_INSTANCE) return question;
  const variant: QuestionVariant | undefined = question.variants?.find((item) => item.id === instanceId);
  if (!variant) return question;
  const { id: _id, ...overrides } = variant;
  const defined = Object.fromEntries(Object.entries(overrides).filter(([, value]) => value !== undefined));
  return { ...question, ...defined } as T;
}

export function instanceIds(question: QuestionItem): string[] {
  return [BASE_INSTANCE, ...(question.variants ?? []).map((variant) => variant.id)];
}

const SUPERSCRIPTS: Record<string, string> = {
  "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-", "⁺": "+",
};

/**
 * Разбирает числовой ответ ученика: «1,5», «1.5 м/с», «6·10²», «7,2*10^-4», «6e2», «7,2·10⁻⁴».
 * Хвост с единицей измерения игнорируется. Возвращает `NaN`, если число не найдено.
 */
export function parseNumberInput(input: unknown): number {
  if (typeof input === "number") return input;
  let text = String(input ?? "").trim();
  if (!text) return Number.NaN;
  text = text
    .replace(/[⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (run) => `^${[...run].map((char) => SUPERSCRIPTS[char] ?? char).join("")}`)
    .replace(/[−–—]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/(\d),(\d)/g, "$1.$2");
  const power = /^10\s*\^\s*([-+]?\d+)/.exec(text);
  if (power) return 10 ** Number(power[1]);
  const match = /^([-+]?\d*\.?\d+)\s*(?:[·*×xх]\s*10\s*\^?\s*([-+]?\d+)|[eE]([-+]?\d+))?/.exec(text);
  if (!match) return Number.NaN;
  const base = Number(match[1]);
  const exponent = match[2] ?? match[3];
  if (!Number.isFinite(base)) return Number.NaN;
  return exponent === undefined ? base : base * 10 ** Number(exponent);
}

function numbersMatch(given: number, expected: number, question: Pick<NumberQuestion, "absTolerance" | "relTolerance">): boolean {
  if (!Number.isFinite(given)) return false;
  const abs = question.absTolerance ?? 0;
  const rel = question.relTolerance ?? 0.005;
  const allowed = Math.max(abs, Math.abs(expected) * rel, 1e-12);
  return Math.abs(given - expected) <= allowed;
}

function gradeSingle(question: SingleQuestion, response: QuestionResponse): GradeOutcome {
  const selected = optionIndexOf(response, question.options.length);
  const correct = selected >= 0 && selected === question.answer;
  return { correct, score: correct ? 1 : 0, maxScore: 1 };
}

function gradeMulti(question: MultiQuestion, response: QuestionResponse): GradeOutcome {
  const expected = new Set(question.answers);
  const given = new Set(
    (Array.isArray(response) ? response : [])
      .map((optionId) => optionIndexOf(optionId, question.options.length))
      .filter((index) => index >= 0),
  );
  const hits = [...given].filter((index) => expected.has(index)).length;
  const misses = given.size - hits;
  const maxScore = expected.size;
  const score = Math.max(0, hits - misses);
  return { correct: hits === expected.size && misses === 0, score, maxScore };
}

function gradeNumber(question: NumberQuestion, response: QuestionResponse): GradeOutcome {
  const given = parseNumberInput(response);
  const correct = numbersMatch(given, question.value, question);
  return { correct, score: correct ? 1 : 0, maxScore: 1 };
}

function gradeCloze(question: ClozeQuestion, response: QuestionResponse): GradeOutcome {
  const given = response && typeof response === "object" && !Array.isArray(response) ? response : {};
  const score = question.blanks.filter((blank) => given[blank.id] === blank.correct).length;
  return { correct: score === question.blanks.length, score, maxScore: question.blanks.length };
}

function gradeMatch(question: MatchQuestion, response: QuestionResponse): GradeOutcome {
  const given = response && typeof response === "object" && !Array.isArray(response) ? response : {};
  const score = question.left.filter((item) => given[item.id] === question.answers[item.id]).length;
  return { correct: score === question.left.length, score, maxScore: question.left.length };
}

export type CustomGrader = (question: QuestionItem, response: QuestionResponse) => GradeOutcome;

const customGraders = new Map<string, CustomGrader>();

/** Реестр проверок для особых механик: код механики поставляется вместе с приложением. */
export function registerCustomGrader(mechanicId: string, grader: CustomGrader) {
  customGraders.set(mechanicId, grader);
}

export function hasCustomGrader(mechanicId: string): boolean {
  return customGraders.has(mechanicId);
}

/**
 * Единая проверка ответа. Для `custom` нужна зарегистрированная проверка; иначе вопрос нельзя
 * проверить на сервере, и функция возвращает `null`.
 */
export function gradeQuestion(question: QuestionItem, response: QuestionResponse, instanceId: string = BASE_INSTANCE): GradeOutcome | null {
  const item = instantiateQuestion(question, instanceId);
  switch (item.kind) {
    case "single":
      return gradeSingle(item, response);
    case "multi":
      return gradeMulti(item, response);
    case "number":
      return gradeNumber(item, response);
    case "cloze":
      return gradeCloze(item, response);
    case "match":
      return gradeMatch(item, response);
    case "custom": {
      const grader = customGraders.get(item.mechanicId);
      return grader ? grader(item, response) : null;
    }
    default:
      return null;
  }
}
