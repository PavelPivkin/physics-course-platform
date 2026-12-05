import type { NumberQuestion, QuestionItem, SingleQuestion } from "../../types/assessment.ts";
import type { BattleReason, NextAction, RoundKind, Side } from "../../types/battle.ts";

/**
 * Правила «Борьбы умов». Файл не зависит от браузера: им пользуются и клиент (счёт, подсказки),
 * и сервер (`server/api/battles.mjs`), поэтому все решения о победе принимаются здесь.
 */

export const BATTLE_ROUNDS = 6;
/** Номер дополнительного раунда при равенстве побед после шести. */
export const EXTRA_ROUND_NO = BATTLE_ROUNDS + 1;
export const ROUND_TESTS = 2;
export const ROUND_NUMBERS = 1;
export const QUESTIONS_PER_ROUND = ROUND_TESTS + ROUND_NUMBERS;
export const TOPIC_CHOICES = 3;
/** Срок на ход: столько часов у игрока на то, чтобы сыграть свою часть. */
export const TURN_TTL_HOURS = 24;
/** Допуск на сеть при проверке времени ответа на сервере. */
export const NETWORK_GRACE_MS = 2000;

/** Лимиты времени: по умолчанию и потолок; `timeLimitSec` вопроса ограничивается потолком. */
export const TIME_LIMITS = {
  single: { fallback: 30, max: 45 },
  number: { fallback: 120, max: 180 },
} as const;

export function timeLimitSec(question: Pick<QuestionItem, "kind" | "timeLimitSec">): number {
  const limits = question.kind === "number" ? TIME_LIMITS.number : TIME_LIMITS.single;
  const own = question.timeLimitSec;
  if (!own || own <= 0) return limits.fallback;
  return Math.min(own, limits.max);
}

export type RoundOutcome = Side | "draw";

/** Победитель раунда по числу верных ответов (0–3); равенство — ничья. */
export function roundWinner(a: number, b: number): RoundOutcome {
  if (a === b) return "draw";
  return a > b ? "a" : "b";
}

export function otherSide(side: Side): Side {
  return side === "a" ? "b" : "a";
}

/** Кто выбирает тему и играет раунд первым: нечётные раунды — вызвавший, чётные — соперник. */
export function roundStarter(roundNo: number): Side {
  return roundNo % 2 === 1 ? "a" : "b";
}

/** Сыгранный обоими игроками раунд. `a` и `b` — число верных ответов. */
export interface RoundScore {
  no: number;
  kind: RoundKind;
  a: number;
  b: number;
}

export type MatchStatus =
  | { phase: "inProgress"; winsA: number; winsB: number; completed: number; nextRound: number }
  | { phase: "extraRound"; winsA: number; winsB: number; completed: number; nextRound: number }
  | {
      phase: "finished";
      winsA: number;
      winsB: number;
      completed: number;
      winner: Side | "draw";
      reason: Exclude<BattleReason, "forfeit">;
    };

/**
 * Состояние матча по сыгранным раундам.
 * - Раунд выигрывает тот, у кого больше верных ответов; матч — по числу выигранных раундов.
 * - Досрочно: победы лидера больше, чем победы соперника плюс оставшиеся раунды (4:0 после четырёх).
 * - Если после шести победы равны, играется один дополнительный раунд; при равенстве в нём — ничья.
 */
export function matchStatus(rounds: RoundScore[]): MatchStatus {
  const normal = rounds.filter((round) => round.kind === "normal");
  const extra = rounds.find((round) => round.kind === "extra");
  let winsA = 0;
  let winsB = 0;
  for (const round of normal) {
    const outcome = roundWinner(round.a, round.b);
    if (outcome === "a") winsA += 1;
    else if (outcome === "b") winsB += 1;
  }
  const completed = normal.length;
  const remaining = BATTLE_ROUNDS - completed;

  if (remaining > 0) {
    if (winsA > winsB + remaining) return { phase: "finished", winsA, winsB, completed, winner: "a", reason: "early" };
    if (winsB > winsA + remaining) return { phase: "finished", winsA, winsB, completed, winner: "b", reason: "early" };
    return { phase: "inProgress", winsA, winsB, completed, nextRound: completed + 1 };
  }

  if (winsA !== winsB) {
    return { phase: "finished", winsA, winsB, completed, winner: winsA > winsB ? "a" : "b", reason: "score" };
  }
  if (!extra) return { phase: "extraRound", winsA, winsB, completed, nextRound: EXTRA_ROUND_NO };
  const outcome = roundWinner(extra.a, extra.b);
  return {
    phase: "finished",
    winsA,
    winsB,
    completed,
    winner: outcome,
    reason: outcome === "draw" ? "draw" : "extra",
  };
}

/** Состояние раунда для вычисления следующего действия игрока. */
export interface RoundProgress {
  no: number;
  kind: RoundKind;
  topicChosen: boolean;
  done: Record<Side, boolean>;
}

/**
 * Что делать игроку `side` сейчас:
 * - `pick` — выбрать тему (только тот, кто начинает обычный раунд);
 * - `play` — сыграть раунд;
 * - `wait` — ждать соперника;
 * - `result` — матч окончен.
 * В обычном раунде второй игрок играет после первого; в дополнительном оба могут играть сразу.
 */
export function nextAction(side: Side, finished: boolean, round: RoundProgress | null): NextAction {
  if (finished || !round) return "result";
  if (round.done[side]) return "wait";
  if (round.kind === "extra") return "play";
  const starter = roundStarter(round.no);
  if (!round.topicChosen) return side === starter ? "pick" : "wait";
  if (side === starter) return "play";
  return round.done[starter] ? "play" : "wait";
}

/** Вопрос, который можно показать в квизе: тест с одним ответом или короткая числовая задача без рисунка. */
export function isBattleQuestion(question: QuestionItem): question is SingleQuestion | NumberQuestion {
  if (question.kind !== "single" && question.kind !== "number") return false;
  if (question.visual || question.needsVisual) return false;
  return true;
}

export interface TopicPool {
  node: string;
  singles: SingleQuestion[];
  numbers: NumberQuestion[];
}

/**
 * Темы, которые можно предложить: в банке есть минимум два теста и одна числовая задача
 * (не показанные раньше в матче) и сама тема ещё не использована.
 */
export function availableTopics(
  bank: QuestionItem[],
  usedQuestionIds: Iterable<string> = [],
  usedNodes: Iterable<string> = [],
): TopicPool[] {
  const usedQuestions = new Set(usedQuestionIds);
  const usedTopics = new Set(usedNodes);
  const pools = new Map<string, TopicPool>();
  for (const question of bank) {
    if (!isBattleQuestion(question) || usedQuestions.has(question.id) || usedTopics.has(question.node)) continue;
    let pool = pools.get(question.node);
    if (!pool) {
      pool = { node: question.node, singles: [], numbers: [] };
      pools.set(question.node, pool);
    }
    if (question.kind === "single") pool.singles.push(question);
    else pool.numbers.push(question);
  }
  return [...pools.values()].filter((pool) => pool.singles.length >= ROUND_TESTS && pool.numbers.length >= ROUND_NUMBERS);
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

/** До трёх тем на выбор: случайные из доступных. */
export function offerTopics(pools: TopicPool[], random: () => number = Math.random): string[] {
  return shuffle(pools, random)
    .slice(0, TOPIC_CHOICES)
    .map((pool) => pool.node);
}

/** Состав раунда: два теста, затем числовая задача. Экземпляр шаблона выбирается случайно. */
export function pickRoundQuestions(
  pool: TopicPool,
  random: () => number = Math.random,
): Array<{ questionId: string; instanceId: string }> {
  const singles = shuffle(pool.singles, random).slice(0, ROUND_TESTS);
  const numbers = shuffle(pool.numbers, random).slice(0, ROUND_NUMBERS);
  return [...singles, ...numbers].map((question) => {
    const variants = ["base", ...(question.variants ?? []).map((variant) => variant.id)];
    return { questionId: question.id, instanceId: variants[Math.floor(random() * variants.length)] ?? "base" };
  });
}

/** Ответ засчитывается вовремя, если пришёл до дедлайна с допуском на сеть. */
export function answeredInTime(openedAtMs: number, answeredAtMs: number, limitSec: number): boolean {
  return answeredAtMs - openedAtMs <= limitSec * 1000 + NETWORK_GRACE_MS;
}

/**
 * Награда за матч Люменами и Импульсом. Суммы вынесены в одно место: экономику обсуждают отдельно,
 * а экран наград показывает то, что вернул сервер. За техническую победу по сроку награды нет.
 */
export const BATTLE_REWARDS = {
  lumens: { win: 15, draw: 5, loss: 0 },
  impulsePerCorrect: 3,
  impulseWin: 15,
  impulseDraw: 5,
} as const;

export type BattleResult = "win" | "draw" | "loss";

export function battleReward(result: BattleResult, correctTotal: number, reason: BattleReason): { lumens: number; impulse: number } {
  if (reason === "forfeit") return { lumens: 0, impulse: 0 };
  const bonus = result === "win" ? BATTLE_REWARDS.impulseWin : result === "draw" ? BATTLE_REWARDS.impulseDraw : 0;
  return {
    lumens: BATTLE_REWARDS.lumens[result],
    impulse: Math.max(0, correctTotal) * BATTLE_REWARDS.impulsePerCorrect + bonus,
  };
}

/** Ранги по числу побед: лестница наград. Совпадает с реестром достижений. */
export const WIN_LADDER = [1, 10, 25, 50, 100, 200] as const;

/** Номер высшей достигнутой ступени (0 — ни одной). */
export function rankForWins(wins: number): number {
  let rank = 0;
  WIN_LADDER.forEach((threshold, index) => {
    if (wins >= threshold) rank = index + 1;
  });
  return rank;
}

/** Сколько побед до следующей ступени; `null` на вершине. */
export function winsToNextRank(wins: number): number | null {
  const next = WIN_LADDER.find((threshold) => wins < threshold);
  return next === undefined ? null : next - wins;
}
