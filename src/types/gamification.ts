/**
 * Общая схема данных геймификации. Те же типы использует серверный контур (`server/api`),
 * поэтому файл не импортирует ничего из браузерного окружения.
 */

import type { AttemptMeta } from "./assessment.ts";

export type UserRole = "student" | "teacher" | "admin" | "creator" | "ai-creator";
export type SubscriptionTier = "free" | "intensive_paid";
export type AvatarMode = "svg" | "photo";

export interface NotificationSettings {
  /** Уведомления через бота MAX / Telegram. */
  bots: boolean;
  /** Браузерный Web Push. */
  push: boolean;
}

export interface UserProfile {
  id: string;
  role: UserRole;
  displayName: string;
  avatarMode: AvatarMode;
  photoUrl?: string;
  subscriptionTier: SubscriptionTier;
  /** ISO-дата окончания подписки; `undefined` — бессрочно (для учителя) или не оформлена. */
  subscriptionValidUntil?: string;
  /** Публичный ключ read-only отчёта для родителей. */
  parentReportToken: string;
  maxUserId?: string;
  telegramUserId?: string;
  notifications: NotificationSettings;
}

/** Идентификаторы слоёв SVG-аватара; соответствуют записям `avatarCatalog.ts`. */
export interface AvatarConfig {
  headShape: string;
  skinTone: string;
  hairStyle: string;
  hairColor: string;
  eyes: string;
  nose: string;
  mouth: string;
  /** Мелкие детали лица: веснушки, брекеты, пластырь. */
  face: string;
  eyewear: string;
  headwear: string;
  outfit: string;
  background: string;
  frame: string;
  companion: string;
  titleId: string;
}

export type AvatarSlot = keyof AvatarConfig;

export interface SkillRecord {
  correct: number;
  total: number;
  lastSeenOn?: string;
  lastMistakeOn?: string;
  /** Текущий интервал повторения в днях: 1, 3, 7 или 14. */
  intervalDays: number;
  nextReviewOn?: string;
}

export interface NodeProgress {
  completedOn: string;
  bestRatio: number;
  attempts: number;
  lastRefreshedOn?: string;
}

export type GraphNodeStatus = "locked" | "available" | "completed" | "needs_refresh" | "paywalled";

export interface FiveMinuteState {
  questionIds: string[];
  /** questionId → верно ли ответил ученик. */
  results: Record<string, boolean>;
  rewarded: boolean;
}

export interface DailyState {
  /** Локальная дата `YYYY-MM-DD`. */
  date: string;
  answered: number;
  correct: number;
  run: number;
  bestRun: number;
  fiveMinute: FiveMinuteState | null;
  claimedQuests: string[];
  streakCounted: boolean;
}

export interface StreakBet {
  stake: number;
  startedOn: string;
  targetStreak: number;
  status: "active" | "won" | "lost";
}

export type Currency = "lumens" | "impulse";

export interface LedgerEntry {
  at: string;
  currency: Currency;
  amount: number;
  reason: string;
}

export interface ProgressState {
  lumens: number;
  totalImpulse: number;
  weeklyImpulse: number;
  /** ISO-неделя вида `2026-W48`, к которой относится `weeklyImpulse`. */
  weekKey: string;
  currentStreak: number;
  longestStreak: number;
  lastCompletedOn: string | null;
  streakFreezes: number;
  claimedMilestones: number[];
  bet: StreakBet | null;
  skills: Record<string, SkillRecord>;
  nodes: Record<string, NodeProgress>;
  ownedItems: string[];
  /** Полученные достижения (`src/data/achievements.ts`); сервер пополняет список сам. */
  achievements: string[];
  /** questionId → сколько раз за него уже начислялся Импульс. */
  questionRewards: Record<string, number>;
  daily: DailyState;
  ledger: LedgerEntry[];
  recentAttempts: string[];
}

export interface PlayerState {
  schemaVersion: 1;
  profile: UserProfile;
  avatar: AvatarConfig;
  progress: ProgressState;
}

export type RewardEventKind = "impulse" | "lumens" | "streak" | "milestone" | "quest" | "node" | "info";

export interface RewardEvent {
  kind: RewardEventKind;
  amount?: number;
  /** Какая валюта начислена: для неё в наградах рисуется иконка вместо слов. */
  currency?: "lumens" | "impulse";
  /** За что начислено (для Люменов), например «рубеж серии: 7 дн.». */
  reason?: string;
  /** Полный текст (скринридеры, тесты). */
  text: string;
}

export interface ReducerResult<T = PlayerState> {
  state: T;
  events: RewardEvent[];
}

export interface ActionResult extends ReducerResult {
  ok: boolean;
  reason?: string;
}

/** Событие, которое тренажёры отправляют в `window`; его принимает мост `bridge.ts`. */
export interface AnswerEventDetail extends AttemptMeta {
  source: string;
  questionId: string;
  skill: string;
  correct: boolean;
  result?: RewardEvent[];
}

export interface RoundCompleteEventDetail {
  source: string;
  correct: number;
  total: number;
  nodeId?: string;
  /** Заполняется мостом синхронно во время `dispatchEvent`. */
  result?: RewardEvent[];
  passed?: boolean;
  nodeCompleted?: boolean;
}
