import type { AvatarConfig } from "./gamification.ts";

/** Типы «Борьбы умов»: пошаговой асинхронной дуэли 1×1 (сервер: `server/api/battles.mjs`). */

/** Сторона матча: `a` — вызвавший, `b` — соперник. На клиент сервер отдаёт уже «я / соперник». */
export type Side = "a" | "b";
export type RoundKind = "normal" | "extra";
export type BattleStatus = "open" | "finished" | "expired";
export type BattleReason = "score" | "early" | "extra" | "draw" | "forfeit";
export type NextAction = "pick" | "play" | "wait" | "result";
export type BattleWinner = "me" | "them" | "draw";

export interface TopicChoice {
  node: string;
  title: string;
}

export interface BattleOpponent {
  id: string;
  name: string;
  avatar: Partial<AvatarConfig> | null;
  /** Высшая ступень лестницы побед (0 — нет), для значка ранга. */
  rank: number;
}

/** Вопрос раунда без правильного ответа. */
export interface BattleQuestionPublic {
  index: number;
  id: string;
  instanceId: string;
  kind: "single" | "number";
  skill: string;
  prompt: string;
  formula: string | null;
  options: string[] | null;
  unit: string | null;
  format: string | null;
  limitSec: number;
}

/** Результат одного ответа, который сервер отдаёт сразу после проверки. */
export interface BattleVerdict {
  correct: boolean;
  timedOut: boolean;
  correctText: string;
  explanation: string;
}

/** Данные для показа вопроса в разборе матча. */
export interface BattleAnswerView extends BattleVerdict {
  index: number;
  prompt: string;
  skill: string;
  response: string | null;
}

export interface BattleRoundView {
  no: number;
  kind: RoundKind;
  /** Узел карты; `null`, пока тему ещё не выбрали. */
  topic: string | null;
  topicTitle: string | null;
  starter: "me" | "them";
  /** Верных ответов; `null`, пока игрок не закончил раунд. */
  myCorrect: number | null;
  /** Скрыто, пока я сам не закончил раунд. */
  theirCorrect: number | null;
  /** Разбор моих ответов: только когда раунд мной сыгран. */
  mine?: BattleAnswerView[];
  /** Ответы соперника по вопросам (верно / неверно): только когда я закончил раунд. */
  theirResults?: boolean[];
  /** Три темы на выбор; приходит только тому, кто выбирает. */
  choices?: TopicChoice[];
}

export interface BattleAchievementView {
  id: string;
  title: string;
  description: string;
  icon: string;
  items: Array<{ id: string; name: string; slot: string }>;
}

export interface BattleReward {
  lumens: number;
  impulse: number;
  achievements: BattleAchievementView[];
}

export interface BattleSummary {
  id: string;
  status: BattleStatus;
  opponent: BattleOpponent;
  nextAction: NextAction;
  /** Победы в раундах: я / соперник. */
  score: { me: number; them: number };
  completedRounds: number;
  winner: BattleWinner | null;
  reason: BattleReason | null;
  turnDeadlineAt: string | null;
  /** Результат завершён, но игрок ещё не видел экран наград. */
  resultUnseen: boolean;
}

export interface BattleState extends BattleSummary {
  rounds: BattleRoundView[];
  /** Номер раунда, который сейчас идёт (или `null`, если матч окончен). */
  currentRound: number | null;
  serverNow: string;
  reward: BattleReward | null;
}

/** Где игрок остановился в вопросе: после перезагрузки страницы раунд продолжается с этого места. */
export interface QuestionProgress {
  index: number;
  status: "new" | "open" | "done";
  /** Для `open`: когда истекает время (считает сервер). */
  deadlineAt?: string;
  /** Для `done`: вердикт, чтобы не показывать вопрос повторно. */
  verdict?: BattleVerdict;
}

export interface RoundPackage {
  battleId: string;
  round: number;
  kind: RoundKind;
  topic: string;
  topicTitle: string;
  questions: BattleQuestionPublic[];
  progress: QuestionProgress[];
  serverNow: string;
}

export interface AnswerResult {
  verdict: BattleVerdict;
  /** Мой раунд завершён: можно загружать итог раунда. */
  roundComplete: boolean;
}

export interface OpenedQuestion {
  deadlineAt: string;
  serverNow: string;
}

export interface BattleStats {
  wins: number;
  /** Высшая достигнутая ступень лестницы побед (0 — нет). */
  rank: number;
  /** Сколько побед до следующей ступени; `null` на вершине. */
  toNext: number | null;
}

export interface BattleList {
  battles: BattleSummary[];
  stats: BattleStats;
}
