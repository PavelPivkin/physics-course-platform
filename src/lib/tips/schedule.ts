import type { MicroTip } from "../../data/microTips.ts";

/**
 * Интервальное повторение микрокарточек. Показ карточки — это пассивное повторение,
 * а не попытка: система знает только факт показа и не засчитывает его как верный ответ.
 */

/** Через сколько дней карточка возвращается: 1, 3, 7, 14, 30. */
export const REPEAT_DAYS = [1, 3, 7, 14, 30] as const;
export const DAY_MS = 86_400_000;

export interface TipRecord {
  tipId: string;
  firstShownAt: number;
  lastShownAt: number;
  /** Сколько повторений уже пройдено (индекс в `REPEAT_DAYS`, потолок — последняя ступень). */
  step: number;
  nextDueAt: number;
  shown: number;
}

export type TipHistory = Record<string, TipRecord>;

/** Фиксирует показ: новая карточка стартует с первой ступени, повторение переходит на следующую. */
export function recordShown(history: TipHistory, tipId: string, now: number): TipHistory {
  const previous = history[tipId];
  const step = previous ? Math.min(previous.step + 1, REPEAT_DAYS.length) : 0;
  const gapDays = REPEAT_DAYS[Math.min(step, REPEAT_DAYS.length - 1)];
  return {
    ...history,
    [tipId]: {
      tipId,
      firstShownAt: previous?.firstShownAt ?? now,
      lastShownAt: now,
      step,
      nextDueAt: now + gapDays * DAY_MS,
      shown: (previous?.shown ?? 0) + 1,
    },
  };
}

/**
 * Выбор карточки: наступившее повторение приоритетнее новой (самое просроченное первым);
 * иначе новая карточка по теме текущей сессии, иначе любая новая, иначе самая давно показанная.
 */
export function pickTip(
  tips: MicroTip[],
  history: TipHistory,
  now: number,
  nodeId?: string,
  random: () => number = Math.random,
): MicroTip | null {
  if (!tips.length) return null;
  const due = tips
    .filter((tip) => history[tip.tipId] && history[tip.tipId].nextDueAt <= now)
    .sort((a, b) => history[a.tipId].nextDueAt - history[b.tipId].nextDueAt);
  if (due.length) return due[0];

  const fresh = tips.filter((tip) => !history[tip.tipId]);
  const onTopic = nodeId ? fresh.filter((tip) => tip.nodeIds.includes(nodeId)) : [];
  const pool = onTopic.length ? onTopic : fresh;
  if (pool.length) return pool[Math.floor(random() * pool.length)];

  return [...tips].sort((a, b) => history[a.tipId].lastShownAt - history[b.tipId].lastShownAt)[0];
}
