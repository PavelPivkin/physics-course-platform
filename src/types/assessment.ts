/**
 * Общая модель вопроса, ответа и теста. Файл не зависит от браузера: его импортируют и клиент,
 * и серверный контур (`server/api`). Код механик поставляется вместе с платформой; из данных
 * произвольный JavaScript никогда не исполняется.
 */

export type QuestionKind = "single" | "multi" | "number" | "cloze" | "custom";
export type QuestionLevel = 1 | 2 | 3;
export type QuestionVisual = "vectors" | "thermal-bars" | "heating-graph" | "friction";

/** Точная ссылка на теорию: страница темы и, при необходимости, якорь раздела. */
export interface TheoryRef {
  topicSlug: string;
  sectionId?: string;
}

/**
 * Экземпляр шаблона вопроса: другие числа, формулировка или варианты при том же навыке.
 * Поля, которых нет, берутся из шаблона.
 */
export interface QuestionVariant {
  id: string;
  prompt?: string;
  explanation?: string;
  hint?: string;
  formula?: string;
  /** single / multi */
  options?: string[];
  answer?: number;
  answers?: number[];
  /** number */
  value?: number;
  absTolerance?: number;
  relTolerance?: number;
}

export interface QuestionBase {
  id: string;
  /** Растёт при смысловой правке вопроса: попытки привязаны к ревизии. */
  revision: number;
  kind: QuestionKind;
  /** Узел карты Интенсива. */
  node: string;
  level: QuestionLevel;
  /** Читаемое название навыка (используется в интерфейсе и прогрессе игрока). */
  skill: string;
  /** Стабильные идентификаторы навыков. */
  skillIds: string[];
  topicIds: string[];
  tags: string[];
  prompt: string;
  explanation: string;
  formula?: string;
  visual?: QuestionVisual;
  hint?: string;
  /** Лимит времени на ответ; `undefined` — без ограничения. */
  timeLimitSec?: number;
  theoryRef?: TheoryRef;
  variants?: QuestionVariant[];
}

export interface SingleQuestion extends QuestionBase {
  kind: "single";
  options: string[];
  answer: number;
}

export interface MultiQuestion extends QuestionBase {
  kind: "multi";
  options: string[];
  /** Индексы всех верных вариантов. */
  answers: number[];
}

export interface NumberQuestion extends QuestionBase {
  kind: "number";
  value: number;
  /** Единица, которую нужно показать рядом с полем ввода. */
  unit?: string;
  absTolerance?: number;
  relTolerance?: number;
  /** Подсказка о формате ответа, например «Ответ округлите до десятых». */
  format?: string;
}

export type ClozePart = string | { blank: string };

export interface ClozeTerm {
  id: string;
  label: string;
}

export interface ClozeBlank {
  id: string;
  /** Верный `termId`. */
  correct: string;
  /** Допустимые варианты для конкретного пропуска (3–4); если не задано — весь пул терминов. */
  choices?: string[];
}

export interface ClozeQuestion extends QuestionBase {
  kind: "cloze";
  parts: ClozePart[];
  terms: ClozeTerm[];
  blanks: ClozeBlank[];
}

export interface CustomQuestion extends QuestionBase {
  kind: "custom";
  /** Идентификатор встроенной механики из реестра приложения. */
  mechanicId: string;
  config?: Record<string, unknown>;
}

export type QuestionItem = SingleQuestion | MultiQuestion | NumberQuestion | ClozeQuestion | CustomQuestion;

/** Совместимое имя: вопросы с одним верным вариантом (дуэли, «Пятиминутка», квиз). */
export type BankQuestion = SingleQuestion;

/**
 * Ответ в стабильных идентификаторах:
 * single — `optionId`; multi — список `optionId`; number — введённый текст или число;
 * cloze — `blankId → termId`; custom — любое значение, понятное механике.
 */
export type QuestionResponse = string | number | string[] | Record<string, string> | null;

export interface QuestionResult {
  response: QuestionResponse;
  score: number;
  maxScore: number;
  correct: boolean;
  durationMs: number;
  hintsUsed: number;
  timedOut: boolean;
  skipped: boolean;
  attemptNo: number;
  instanceId?: string;
  seed?: number;
}

/** Правило выборки вариативной части теста. */
export interface VariablePool {
  id: string;
  /** Узлы карты, из которых берутся вопросы. */
  nodes?: string[];
  tags?: string[];
  levels?: QuestionLevel[];
  kinds?: QuestionKind[];
  skillIds?: string[];
  count: number;
}

export interface TestDefinition {
  id: string;
  title: string;
  eyebrow: string;
  description: string;
  topicIds: string[];
  tags: string[];
  /** Раздел каталога `/practice/`, по которому тест группируется. */
  section: string;
  theoryRef: TheoryRef;
  /** Обязательное ядро: идёт первым и присутствует в каждой сессии. */
  coreQuestionIds: string[];
  /** Вариативная часть: вопросы выбираются из банка по правилам. */
  variablePools: VariablePool[];
  /** Доля верных ответов для зачёта. */
  passRatio: number;
  /** Старый адрес страницы, который сохраняем редиректом. */
  legacyPath?: string;
}

export interface SessionItem {
  questionId: string;
  instanceId: string;
  part: "core" | "variable";
  question: QuestionItem;
}

export interface TestSession {
  testId: string;
  seed: number;
  sessionId: string;
  items: SessionItem[];
}

/** Дополнительные поля попытки, которые клиент отправляет вместе с ответом. */
export interface AttemptMeta {
  revision?: number;
  instanceId?: string;
  seed?: number;
  sessionId?: string;
  context?: string;
  response?: QuestionResponse;
  score?: number;
  maxScore?: number;
  hintsUsed?: number;
  timedOut?: boolean;
  skipped?: boolean;
  durationMs?: number;
  timeLimitSec?: number;
  attemptNo?: number;
}
