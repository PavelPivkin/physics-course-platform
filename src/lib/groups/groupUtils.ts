import type { GroupKind, GroupMember } from "../../types/social.ts";
import { dateKey, daysBetween, isoWeekKey } from "../gamification/dates.ts";
import { pluralRu } from "../gamification/currency.ts";
import { streakStatus } from "../gamification/economy.ts";
import type { ProgressState } from "../../types/gamification.ts";

export const groupKindLabel = (kind: GroupKind): string => (kind === "cohort" ? "Когорта интенсива" : "Группа");

/**
 * Достаёт токен приглашения из ссылки вида `…/join/?c=TOKEN` или из самого токена.
 * Возвращает пустую строку, если ввод не похож на токен.
 */
export function parseInviteToken(input: string): string {
  const value = input.trim();
  if (!value) return "";
  let token = value;
  try {
    const url = new URL(value);
    token = url.searchParams.get("c") ?? "";
  } catch {
    // Не ссылка: считаем введённое самим токеном.
  }
  token = token.trim();
  return /^[A-Za-z0-9_-]{16,100}$/.test(token) ? token : "";
}

/** Когда ученик последний раз открывал платформу: «сегодня», «вчера», «5 дн. назад». */
export function lastActiveLabel(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "ещё не заходил(а)";
  const gap = daysBetween(dateKey(new Date(iso)), dateKey(now));
  if (gap <= 0) return "сегодня";
  if (gap === 1) return "вчера";
  if (gap < 60) return `${gap} ${pluralRu(gap, "день", "дня", "дней")} назад`;
  return "давно не заходил(а)";
}

export interface MemberSummary {
  streak: number;
  streakState: "none" | "safe" | "at_risk";
  /** Импульс за текущую неделю; прошлую неделю не показываем как свежую. */
  weeklyImpulse: number;
  doneToday: boolean;
}

/** Сводка ученика для состава группы на основе серверного среза прогресса. */
export function memberSummary(member: Pick<GroupMember, "progress">, now: Date = new Date()): MemberSummary {
  const progress = member.progress;
  if (!progress) return { streak: 0, streakState: "none", weeklyImpulse: 0, doneToday: false };
  const status = streakStatus(progress as unknown as ProgressState, now);
  const today = dateKey(now);
  return {
    streak: status.current,
    streakState: status.state,
    weeklyImpulse: progress.weekKey === isoWeekKey(today) ? progress.weeklyImpulse : 0,
    doneToday: progress.lastCompletedOn === today,
  };
}

/** Имя в составе: личная подпись преподавателя важнее имени из профиля. */
export function memberTitle(member: Pick<GroupMember, "label" | "displayName">): { title: string; subtitle: string | null } {
  return member.label
    ? { title: member.label, subtitle: member.label === member.displayName ? null : `В профиле: ${member.displayName}` }
    : { title: member.displayName, subtitle: null };
}
