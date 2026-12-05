/** Номер задания на бланке ОГЭ, 1–22. */
export type OgeTaskNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22;

export const OGE_TASK_NUMBERS = Array.from({ length: 22 }, (_, index) => (index + 1) as OgeTaskNumber);

/** Максимум первичных баллов по спецификации КИМ 2026. */
export const OGE_TASK_MAX: Record<OgeTaskNumber, number> = {
  1: 2, 2: 2, 3: 1, 4: 2, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1, 10: 1, 11: 1,
  12: 2, 13: 2, 14: 2, 15: 1, 16: 2, 17: 3, 18: 2, 19: 2, 20: 3, 21: 3, 22: 3,
};

export const OGE_PRIMARY_MAX = 39;
export const OGE_SCALE_YEAR = 2026;

export function isOgeTaskNumber(value: unknown): value is OgeTaskNumber {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 22;
}

export function parseOgeTaskNumber(value: unknown): OgeTaskNumber | undefined {
  const n = typeof value === "number" ? value : Number(value);
  return isOgeTaskNumber(n) ? n : undefined;
}

/** Суффикс `v2-01` — номер бланка. Сами id не показываем ученику. */
export function ogeTaskFromAnalogId(id: string): OgeTaskNumber | undefined {
  const match = /^v2-(\d{2})$/.exec(id);
  return match ? parseOgeTaskNumber(Number(match[1])) : undefined;
}

export function ogeTaskLabel(task: OgeTaskNumber): string {
  return `№ ${task}`;
}

export function isWrittenOgeTask(task: OgeTaskNumber): boolean {
  return task >= 17;
}

/**
 * Первичный балл номера по правилу бланка.
 * Соответствие и вставка: одна ошибка позиции даёт 1 из 2, две и больше — 0.
 * У номера с максимумом 1 частичного балла нет. Развёрнутый ответ автобаллом не ставится.
 */
export function examPointsForAttempt(task: OgeTaskNumber, score: number, maxScore: number): number {
  if (isWrittenOgeTask(task)) return 0;
  const max = OGE_TASK_MAX[task];
  if (max <= 0 || maxScore <= 0 || !Number.isFinite(score)) return 0;
  const earned = Math.max(0, Math.min(score, maxScore));
  if (max === 1) return earned >= maxScore ? 1 : 0;
  const missed = maxScore - earned;
  if (missed <= 0) return 2;
  if (missed === 1 && maxScore >= 2) return 1;
  return 0;
}

export function markFromPrimary(primary: number): 2 | 3 | 4 | 5 {
  if (primary >= 30) return 5;
  if (primary >= 20) return 4;
  if (primary >= 10) return 3;
  return 2;
}

export function nextMarkGap(primary: number): { mark: 3 | 4 | 5; need: number } | null {
  if (primary < 10) return { mark: 3, need: 10 - primary };
  if (primary < 20) return { mark: 4, need: 20 - primary };
  if (primary < 30) return { mark: 5, need: 30 - primary };
  return null;
}

export interface OgeTrainer {
  id: string;
  title: string;
  ogeTask: OgeTaskNumber;
  href: string;
  prefix: string;
}

/** Тренажёры формата соответствия: понятия — №1, единицы — №2. */
export const OGE_TRAINERS: readonly OgeTrainer[] = [
  { id: "term-sorter", title: "Разложи термины", ogeTask: 1, href: "practice/term-sorter/", prefix: "term-sorter:" },
  { id: "device-principles", title: "Устройства и принципы", ogeTask: 1, href: "practice/device-principles/", prefix: "device-principles:" },
  { id: "instrument-quantities", title: "Приборы и величины", ogeTask: 1, href: "practice/instrument-quantities/", prefix: "instrument-quantities:" },
  { id: "unit-match", title: "Величины и единицы", ogeTask: 2, href: "practice/unit-match/", prefix: "unit-match:" },
];

export const ogeTrainerById = new Map(OGE_TRAINERS.map((trainer) => [trainer.id, trainer]));

export function ogeTrainerOfQuestionId(questionId: string): OgeTrainer | undefined {
  return OGE_TRAINERS.find((trainer) => questionId === trainer.id || questionId.startsWith(trainer.prefix));
}

export function trainerIdOfQuestionId(questionId: string): string | undefined {
  return ogeTrainerOfQuestionId(questionId)?.id;
}
