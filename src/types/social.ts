import type { AvatarConfig, PlayerState } from "./gamification.ts";

/** Ответы API социального слоя (см. `server/api/app.mjs`). */

export type MessengerChannel = "max" | "telegram";

export interface Me {
  id: string;
  displayName: string;
  role: "student" | "teacher" | "admin";
  friendCode: string;
  leagueTier: number;
  notifyChannel: MessengerChannel | null;
  notifyEnabled: boolean;
  /** К каким мессенджерам привязан аккаунт. */
  linked: Record<MessengerChannel, boolean>;
  /** Какие боты настроены на сервере (остальные привязать нельзя). */
  bots: Record<MessengerChannel, boolean>;
  invite: { telegram: string | null; max: string | null; site: string | null };
}

export interface LoginSession {
  token: string;
  expiresAt: string;
  links: { telegram: string | null; max: string | null };
}

export type LinkPoll =
  | { status: "pending" }
  | { status: "expired" }
  | { status: "linked"; channel: MessengerChannel }
  | { status: "failed"; channel: MessengerChannel | null; reason: string };

export type LoginPoll =
  | { status: "pending" }
  | { status: "expired" }
  | { status: "ready"; sessionToken: string; isNew: boolean; expiresAt: string };

export interface Friend {
  id: string;
  displayName: string;
  avatar: Partial<AvatarConfig> | null;
  streak: number;
  weeklyImpulse: number;
  doneToday: boolean;
  pairStreak: number;
}

export interface DuelQuestion {
  id: string;
  skill?: string;
  prompt?: string;
  formula?: string | null;
  options?: string[];
}

export interface Duel {
  id: string;
  status: "open" | "finished" | "expired";
  opponentName: string;
  expiresAt: string;
  mySubmitted: boolean;
  myCorrect: number | null;
  theirCorrect: number | null;
  winner: "me" | "them" | "draw" | null;
  /** Есть только у дуэли, где ты ещё не отвечал. */
  questions?: DuelQuestion[];
}

export interface DuelAnswer {
  questionId: string;
  answerIndex: number;
  ms: number;
}

export type DuelResult =
  | { finished: false; myCorrect: number }
  | { finished: true; myCorrect: number; theirCorrect: number; winner: "me" | "them" | "draw" };

export interface LeagueStanding {
  rank: number;
  userId: string;
  displayName: string;
  avatar: Partial<AvatarConfig> | null;
  impulse: number;
  isMe: boolean;
}

export interface League {
  weekKey: string;
  tier: number;
  tierName: string;
  tierNames: string[];
  promote: number;
  demote: number;
  groupSize: number;
  /** Последний день недели, `YYYY-MM-DD`. */
  endsOn: string;
  standings: LeagueStanding[];
}

export interface EventResult {
  id: string;
  status: "applied" | "duplicate" | "rejected";
  reason?: string;
}

export interface EventsResponse {
  state: PlayerState;
  results: EventResult[];
}
