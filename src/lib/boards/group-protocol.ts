/**
 * Протокол групповой доски (до 8 человек). Общий для сервера и клиента: сервер импортирует этот
 * файл так же, как `operations.ts`.
 *
 * Два класса сообщений:
 * - упорядоченные (`propose` → `committed`): правки сцены и чернил, сервер выдаёт `seq`;
 * - эфемерные (`eph`, `hb`, `voice`): не хранятся и не подтверждаются, при перегрузке отбрасываются.
 */
import type { BoardPatch } from "./operations.ts";

/** Стартовые значения; сервер может переопределить их окружением, потолки калибруются нагрузочным тестом. */
export const GROUP_LIMITS = {
  maxMembers: 8,
  /** Слот, который занимают только ведущие: комната не может целиком заполниться учениками. */
  moderatorReserve: 1,
  opBytes: 256 * 1024,
  ephemeralBytes: 4096,
  signalBytes: 16 * 1024,
  opsPerSec: 30, opsBurst: 60,
  ephemeralPerSec: 40, ephemeralBurst: 60,
  signalsPerSec: 20, signalsBurst: 40,
  /** Кольцевой буфер подтверждённых правок для резюме. */
  ringOps: 2000,
  ringBytes: 2 * 1024 * 1024,
  resumeWindowMs: 120_000,
  emptyGraceMs: 60_000,
  orphanMs: 10 * 60_000,
  moderatorGraceMs: 2 * 60_000,
  idleWarnMs: 25 * 60_000,
  idleMs: 30 * 60_000,
  maxSessionMs: 6 * 3600_000,
  leaseMs: 45_000,
  leaseRefreshMs: 15_000,
  recheckMs: 30_000,
  recheckCoalesceMs: 1000,
  cursorTickMs: 66,
} as const;

export type GroupLimits = { -readonly [K in keyof typeof GROUP_LIMITS]: number };

export type VoiceState = "off" | "listen" | "talk";
export type GroupRole = "teacher" | "student" | "participant";
export type BoardRole = "owner" | "editor" | "viewer";

/** Участник комнаты. Имя, роль и аватар выдаёт сервер из аккаунта, а не клиент. */
export interface GroupMember {
  /** Короткий номер участника в комнате: на нём строятся компактные кадры курсоров и сигналы голоса. */
  slot: number;
  userId: string;
  name: string;
  role: GroupRole;
  boardRole: BoardRole;
  moderator: boolean;
  avatar: Record<string, string>;
  voice: VoiceState;
  /** Нет соединения, но место удерживается на время переподключения. */
  online: boolean;
}

export type EphemeralKind = "cur" | "ink" | "field" | "pres";

export type Ephemeral =
  | { k: "cur"; x: number; y: number; d: 0 | 1; s: 0 | 1 }
  | { k: "ink"; pts: number[] | null; from: number; color?: string }
  | { k: "field"; field: Record<string, unknown> | null }
  | { k: "pres"; speaking: boolean };

export type Receipt = { type: "committed"; opId: string; authorId: string; patch: BoardPatch; seq: number };

const OP_ID = /^[a-zA-Z0-9_-]{1,100}$/;
const COLOR = /^#[0-9a-f]{6}$/i;
const finite = (value: unknown, limit = 1e7): value is number => typeof value === "number" && Number.isFinite(value) && Math.abs(value) < limit;
const text = (value: unknown, max: number) => typeof value === "string" && value.length <= max;

/** Точка предпросмотра штриха: не больше 64 точек за кадр, три числа на точку. */
export const INK_DELTA_NUMBERS = 64 * 3;

/** Чужие данные не доверенные: возвращаем очищенное сообщение или `null`. */
export function sanitizeEphemeral(raw: unknown): Ephemeral | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (value.k === "cur") {
    if (!finite(value.x) || !finite(value.y)) return null;
    return { k: "cur", x: value.x, y: value.y, d: value.d === 1 ? 1 : 0, s: value.s === 1 ? 1 : 0 };
  }
  if (value.k === "ink") {
    if (value.pts === null) return { k: "ink", pts: null, from: 0 };
    if (!Array.isArray(value.pts) || value.pts.length > INK_DELTA_NUMBERS || value.pts.length % 3 !== 0 || !value.pts.every((n) => finite(n))) return null;
    const from = value.from === undefined ? 0 : value.from;
    if (!Number.isInteger(from) || (from as number) < 0 || (from as number) > 2400 * 3) return null;
    return { k: "ink", pts: value.pts as number[], from: from as number, ...(typeof value.color === "string" && COLOR.test(value.color) ? { color: value.color } : {}) };
  }
  if (value.k === "field") {
    if (value.field === null) return { k: "field", field: null };
    const field = value.field as Record<string, unknown> | undefined;
    if (!field || typeof field !== "object") return null;
    if (![field.objectId, field.field, field.row, field.value].every((item) => text(item, 400))) return null;
    const point = field.point as { x?: unknown; y?: unknown } | undefined;
    if (point !== undefined && (!point || !finite(point.x) || !finite(point.y))) return null;
    if (field.title !== undefined && !text(field.title, 80)) return null;
    const clean: Record<string, unknown> = { objectId: field.objectId, field: field.field, row: field.row, value: field.value };
    if (point) clean.point = { x: point.x, y: point.y };
    if (field.latex === true) clean.latex = true;
    if (typeof field.title === "string") clean.title = field.title;
    return { k: "field", field: clean };
  }
  if (value.k === "pres") return { k: "pres", speaking: value.speaking === true };
  return null;
}

export function sanitizeVoice(value: unknown): VoiceState | null {
  return value === "off" || value === "listen" || value === "talk" ? value : null;
}

/** Описание WebRTC для голосовой пары: только SDP или ICE-кандидат ограниченного размера. */
export function sanitizeSignal(raw: unknown): { description?: { type: "offer" | "answer" | "rollback"; sdp?: string }; candidate?: Record<string, unknown> | null } | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (value.description && typeof value.description === "object") {
    const description = value.description as Record<string, unknown>;
    if (!["offer", "answer", "rollback"].includes(String(description.type))) return null;
    if (description.sdp !== undefined && !text(description.sdp, 12_000)) return null;
    return { description: { type: description.type as "offer" | "answer" | "rollback", ...(description.sdp !== undefined ? { sdp: description.sdp as string } : {}) } };
  }
  if (value.candidate === null) return { candidate: null };
  if (value.candidate && typeof value.candidate === "object") {
    const candidate = value.candidate as Record<string, unknown>;
    if (!text(candidate.candidate, 1000)) return null;
    if (candidate.sdpMid !== undefined && candidate.sdpMid !== null && !text(candidate.sdpMid, 64)) return null;
    if (candidate.sdpMLineIndex !== undefined && candidate.sdpMLineIndex !== null && !Number.isInteger(candidate.sdpMLineIndex)) return null;
    return { candidate: { candidate: candidate.candidate, sdpMid: candidate.sdpMid ?? null, sdpMLineIndex: candidate.sdpMLineIndex ?? null } };
  }
  return null;
}

export type ClientMessage =
  | { type: "join"; ticket: string; resume?: { epoch: string; seq: number } }
  | { type: "propose"; opId: string; patch: BoardPatch }
  | { type: "eph"; msg: Ephemeral }
  | { type: "hb"; active: boolean }
  | { type: "voice"; state: VoiceState }
  | { type: "rtc"; to: number; data: NonNullable<ReturnType<typeof sanitizeSignal>> }
  | { type: "lock"; locked: boolean }
  | { type: "mute-request"; to: number | null }
  | { type: "sync" }
  | { type: "leave" };

/** Разбор входящего кадра. Ошибки формата → `null` (сервер отбрасывает кадр и считает нарушение). */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  switch (value.type) {
    case "join": {
      if (!text(value.ticket, 200)) return null;
      const resume = value.resume as { epoch?: unknown; seq?: unknown } | undefined;
      if (resume !== undefined) {
        if (!resume || !text(resume.epoch, 64) || !Number.isInteger(resume.seq) || (resume.seq as number) < 0) return null;
        return { type: "join", ticket: value.ticket as string, resume: { epoch: resume.epoch as string, seq: resume.seq as number } };
      }
      return { type: "join", ticket: value.ticket as string };
    }
    case "propose":
      if (typeof value.opId !== "string" || !OP_ID.test(value.opId) || !Array.isArray(value.patch) || value.patch.length > 20000) return null;
      return { type: "propose", opId: value.opId, patch: value.patch as BoardPatch };
    case "eph": {
      const msg = sanitizeEphemeral(value.msg ?? value);
      return msg ? { type: "eph", msg } : null;
    }
    case "hb": return { type: "hb", active: value.active === true };
    case "voice": { const state = sanitizeVoice(value.state); return state ? { type: "voice", state } : null; }
    case "rtc": {
      const data = sanitizeSignal(value.data);
      return Number.isInteger(value.to) && data ? { type: "rtc", to: value.to as number, data } : null;
    }
    case "lock": return typeof value.locked === "boolean" ? { type: "lock", locked: value.locked } : null;
    case "mute-request":
      return value.to === null || Number.isInteger(value.to) ? { type: "mute-request", to: (value.to as number | null) ?? null } : null;
    case "sync": return { type: "sync" };
    case "leave": return { type: "leave" };
    default: return null;
  }
}

/** Кодов закрытия достаточно, чтобы клиент отличил «не пытайся снова» от обрыва сети. */
export const CLOSE_CODES = {
  /** Сессия завершена по бездействию: автоповтор запрещён до действия пользователя. */
  idle: 4001,
  /** Сессия закрыта правилами (нет ведущего, лимит времени, смена прав): повтор бесполезен. */
  ended: 4002,
  /** Вытеснено новым подключением этого же аккаунта. */
  takeover: 4003,
  /** Сервер перезапускается: можно переподключаться с разбросом. */
  restarting: 4004,
  /** Исключён (доступ отозван). */
  kicked: 4005,
  /** Слишком много нарушений протокола или лимитов. */
  abuse: 4006,
} as const;

export function isTerminalClose(code: number) {
  return code === CLOSE_CODES.idle || code === CLOSE_CODES.ended || code === CLOSE_CODES.takeover || code === CLOSE_CODES.kicked || code === CLOSE_CODES.abuse;
}
