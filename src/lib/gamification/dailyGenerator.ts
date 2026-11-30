import type { BankQuestion } from "../../data/questionBank.ts";
import type { PlayerState } from "../../types/gamification.ts";
import { dateKey } from "./dates.ts";
import { dueSkills, ECONOMY } from "./economy.ts";

/** Детерминированный генератор: один и тот же ученик в один и тот же день получает один и тот же набор. */
function mulberry32(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

export interface FiveMinuteInput {
  bank: BankQuestion[];
  state: PlayerState;
  now: Date;
  /** Узлы карты, над которыми ученик работает сейчас. */
  currentNodes: string[];
  /** Узлы, доступные ученику (для разогрева и добора). Если не задано — весь банк. */
  allowedNodes?: string[];
}

/**
 * Состав «Пятиминутки дня»:
 * 1 разогревочный вопрос; 2 вопроса по навыкам, которые пора повторить (интервалы 1/3/7/14 дней);
 * 2 вопроса из текущего узла карты. Нехватку добираем из доступных вопросов, затем из всего банка.
 */
export function generateFiveMinute(input: FiveMinuteInput): string[] {
  const { state, now } = input;
  const count = ECONOMY.fiveMinute.questions;
  const today = dateKey(now);
  const random = mulberry32(hashString(`${state.profile.id}:${today}`));
  const allowed = input.allowedNodes ? new Set(input.allowedNodes) : null;
  const pool = input.bank.filter((question) => !allowed || allowed.has(question.node));
  const usable = pool.length >= count ? pool : input.bank;
  const seen = (question: BankQuestion) => state.progress.questionRewards[question.id] ?? 0;

  const picked: BankQuestion[] = [];
  const has = (question: BankQuestion) => picked.some((item) => item.id === question.id);
  const take = (candidates: BankQuestion[], amount: number) => {
    // Сначала то, что ученик видел реже, внутри — случайный порядок.
    const ordered = shuffled(candidates, random).sort((a, b) => seen(a) - seen(b));
    for (const question of ordered) {
      if (amount <= 0) break;
      if (has(question)) continue;
      picked.push(question);
      amount -= 1;
    }
  };

  const warmups = usable.filter((question) => question.level === 1);
  take(warmups.length ? warmups : usable, 1);

  const due = new Set(dueSkills(state.progress, now));
  take(usable.filter((question) => due.has(question.skill) && question.level <= 2), 2);

  const current = new Set(input.currentNodes);
  take(usable.filter((question) => current.has(question.node) && question.level >= 2), 2);

  if (picked.length < count) take(usable.filter((question) => current.has(question.node)), count - picked.length);
  if (picked.length < count) take(usable, count - picked.length);
  if (picked.length < count) take(input.bank, count - picked.length);

  // Показываем от простого к сложному: первые вопросы дают быстрый успех.
  return picked
    .slice(0, count)
    .sort((a, b) => a.level - b.level)
    .map((question) => question.id);
}
