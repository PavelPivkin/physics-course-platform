import type { BattleVerdict, RoundPackage } from "../../types/battle.ts";

/**
 * Состояние прохождения раунда на клиенте. Это чистый reducer: сервер остаётся судьёй,
 * а здесь только последовательность «открыть вопрос → ответ → вердикт → следующий».
 *
 * Пакет раунда загружен целиком до начала, поэтому между вопросами нет ожиданий загрузки;
 * ждём только короткие ответы сервера (открытие таймера и вердикт).
 */

export type QuestionPhase =
  | "ready" // вопрос ещё не открыт, ждём «Поехали» или автозапуск
  | "opening" // запрос на старт таймера отправлен
  | "answering" // идёт ответ
  | "submitting" // ответ отправлен, ждём вердикт
  | "feedback"; // вердикт получен, показываем разбор

export interface RoundFlow {
  round: RoundPackage;
  index: number;
  phase: QuestionPhase;
  /** Дедлайн по серверным часам (мс с эпохи); `null`, пока вопрос не открыт. */
  deadlineMs: number | null;
  verdicts: Array<BattleVerdict | null>;
  /** Введённый ответ по вопросам (для разбора). */
  responses: Array<string | null>;
  finished: boolean;
}

export type RoundFlowAction =
  | { type: "opening" }
  | { type: "opened"; deadlineAt: string }
  | { type: "openFailed" }
  | { type: "submitting"; response: string | null }
  | { type: "verdict"; verdict: BattleVerdict; roundComplete: boolean }
  | { type: "next" };

export function createRoundFlow(round: RoundPackage): RoundFlow {
  const verdicts = round.questions.map((_, index) => round.progress[index]?.verdict ?? null);
  const firstOpen = round.questions.findIndex((_, index) => round.progress[index]?.status !== "done");
  if (firstOpen === -1) {
    return { round, index: round.questions.length - 1, phase: "feedback", deadlineMs: null, verdicts, responses: verdicts.map(() => null), finished: true };
  }
  const progress = round.progress[firstOpen];
  const resumed = progress?.status === "open" && progress.deadlineAt;
  return {
    round,
    index: firstOpen,
    phase: resumed ? "answering" : "ready",
    deadlineMs: resumed ? Date.parse(progress.deadlineAt as string) : null,
    verdicts,
    responses: verdicts.map(() => null),
    finished: false,
  };
}

export function reduceRoundFlow(flow: RoundFlow, action: RoundFlowAction): RoundFlow {
  switch (action.type) {
    case "opening":
      return flow.phase === "ready" ? { ...flow, phase: "opening" } : flow;
    case "openFailed":
      return flow.phase === "opening" ? { ...flow, phase: "ready" } : flow;
    case "opened":
      return flow.phase === "ready" || flow.phase === "opening"
        ? { ...flow, phase: "answering", deadlineMs: Date.parse(action.deadlineAt) }
        : flow;
    case "submitting": {
      if (flow.phase !== "answering") return flow;
      const responses = [...flow.responses];
      responses[flow.index] = action.response;
      return { ...flow, phase: "submitting", responses };
    }
    case "verdict": {
      if (flow.phase !== "submitting" && flow.phase !== "answering") return flow;
      const verdicts = [...flow.verdicts];
      verdicts[flow.index] = action.verdict;
      return { ...flow, phase: "feedback", verdicts, deadlineMs: null, finished: action.roundComplete };
    }
    case "next": {
      if (flow.phase !== "feedback" || flow.finished) return flow;
      const index = flow.index + 1;
      if (index >= flow.round.questions.length) return { ...flow, finished: true };
      return { ...flow, index, phase: "ready", deadlineMs: null };
    }
    default:
      return flow;
  }
}

/** Разница серверных и локальных часов: прибавляется к `Date.now()`, чтобы получить серверное время. */
export function clockOffset(serverNow: string, clientNowMs: number): number {
  const server = Date.parse(serverNow);
  return Number.isFinite(server) ? server - clientNowMs : 0;
}

/** Сколько миллисекунд осталось до дедлайна (не меньше нуля). */
export function remainingMs(deadlineMs: number | null, offsetMs: number, nowMs: number): number {
  if (deadlineMs === null) return 0;
  return Math.max(0, deadlineMs - (nowMs + offsetMs));
}

export function correctInRound(flow: Pick<RoundFlow, "verdicts">): number {
  return flow.verdicts.filter((verdict) => verdict?.correct).length;
}

/** Через сколько показывать следующий вопрос после верного ответа и после неверного (мс). */
export const FEEDBACK_AUTO_MS = { correct: 1400, wrong: 0 } as const;
