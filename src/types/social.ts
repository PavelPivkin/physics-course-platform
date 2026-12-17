import type { AvatarConfig, PlayerState, UserRole } from "./gamification.ts";

/** Ответы API социального слоя (см. `server/api/app.mjs`). */

export type MessengerChannel = "max" | "telegram";

export interface Me {
  id: string;
  displayName: string;
  role: UserRole;
  /** Настоящая роль на сервере, если интерфейс смотрит предпросмотр `?mode=`. */
  realRole?: UserRole;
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
  /** Личное имя ученика, видимое только текущему преподавателю. */
  label?: string | null;
  id: string;
  displayName: string;
  avatar: Partial<AvatarConfig> | null;
  streak: number;
  /** Суммарный Импульс за всё время, не за текущую неделю. */
  totalImpulse: number;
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

/** Учебные группы (см. `server/api/groups.mjs`). */
export type GroupKind = "class" | "cohort";
export type GroupRole = "teacher" | "student";

export interface GroupInvite {
  enabled: boolean;
  token: string;
}

export interface Group {
  id: string;
  kind: GroupKind;
  title: string;
  /** Моя роль в группе. */
  role: GroupRole;
  createdAt: string;
  archived: boolean;
  /** Имена преподавателей группы. */
  teachers: string[];
  /** Только для преподавателя. */
  studentCount?: number;
  lastActiveAt?: string | null;
  /** Только для преподавателя на карточке одной группы. */
  invite?: GroupInvite;
}

export interface GroupMemberProgress {
  currentStreak: number;
  longestStreak: number;
  lastCompletedOn: string | null;
  streakFreezes: number;
  weeklyImpulse: number;
  weekKey: string | null;
  totalImpulse: number;
}

export interface GroupMember {
  userId: string;
  role: GroupRole;
  displayName: string;
  /** Личная подпись преподавателя; видна только преподавателям группы. */
  label: string | null;
  joinedAt: string;
  avatar: Partial<AvatarConfig> | null;
  /** Только у учеников. */
  lastActiveAt?: string | null;
  progress?: GroupMemberProgress;
}

export interface GroupBoard {
  id: string;
  title: string;
  taskId: string | null;
  updatedAt: string;
  ownerId: string;
  ownerName: string;
  own: boolean;
}

export interface InvitePreview {
  title: string;
  kind: GroupKind;
  teachers: string[];
  alreadyMember: boolean;
  /** Есть только если пользователь уже состоит в группе. */
  groupId: string | null;
}

/** Домашняя работа группы (см. `server/api/assignments.mjs`). */
export type AssignmentStatus = "draft" | "published" | "closed";
export type AssignmentSourceKind = "question" | "board_task" | "offline";
export type AssignmentMode = "auto" | "board_guided" | "offline";
export type AssignmentItemStatus = "open" | "submitted" | "confirmed" | "returned";

export interface AssignmentItemDraft {
  sourceKind: AssignmentSourceKind;
  sourceId: string;
  sourceRevision?: number;
  mode?: AssignmentMode;
  required?: boolean;
  points?: number;
}

export interface AssignmentItem {
  id: string;
  position: number;
  sourceKind: AssignmentSourceKind;
  sourceId: string;
  sourceRevision: number;
  mode: AssignmentMode;
  required: boolean;
  points: number;
  title: string;
  statement: string;
  formatId: string;
  questionKind: string | null;
  status?: AssignmentItemStatus;
  /** Пояснение преподавателя, пока пункт в статусе «вернули». */
  reviewNote?: string | null;
}

export interface AssignmentSummary {
  id: string;
  groupId: string | null;
  studentId?: string | null;
  title: string;
  status: AssignmentStatus;
  dueAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  itemCount: number;
  myConfirmedCount?: number;
  myRequiredCount?: number;
  myCompleted?: boolean;
}

export interface Assignment extends AssignmentSummary {
  items: AssignmentItem[];
}

export interface AssignmentStudentProgress {
  userId: string;
  displayName: string;
  label: string | null;
  completed: boolean;
  confirmedCount: number;
  requiredCount: number;
  items: Array<{ itemId: string; status: AssignmentItemStatus; submittedAt: string | null; reviewNote: string | null }>;
}

export type AssignmentProgress =
  | { role: "student"; completed: boolean; items: AssignmentItem[] }
  | { role: "teacher"; items: AssignmentItem[]; students: AssignmentStudentProgress[] };
