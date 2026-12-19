import type { UserRole } from "../../types/gamification.ts";

/** Роли аккаунта в `users.role`. Членство в учебной группе (`teacher` / `student`) сюда не входит. */
export const USER_ROLES = ["student", "teacher", "admin", "creator", "ai-creator"] as const satisfies readonly UserRole[];

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && (USER_ROLES as readonly string[]).includes(value);
}

/** Учитель, администратор и автор ведут группы и обходят ограничение подписки. */
export function isTeachingRole(role: string | null | undefined): boolean {
  return role === "teacher" || role === "admin" || role === "creator";
}

export function isCreatorRole(role: string | null | undefined): boolean {
  return role === "creator";
}

/** Автор и служебная роль нейросети правят банк задач и тесты. */
export function canEditLearningContent(role: string | null | undefined): boolean {
  return role === "creator" || role === "ai-creator";
}

/** Списки id мессенджера из `CREATOR_TELEGRAM_IDS` / `CREATOR_MAX_IDS`. */
export function parseCreatorIds(value: string | undefined | null): string[] {
  if (!value) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const part of value.split(",")) {
    const id = part.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

export function matchesCreatorMessenger(
  channel: string | null | undefined,
  providerUserId: string | number | null | undefined,
  lists: { telegram?: readonly string[]; max?: readonly string[] },
): boolean {
  const id = String(providerUserId ?? "").trim();
  if (!id) return false;
  const ids = channel === "telegram" ? lists.telegram : channel === "max" ? lists.max : undefined;
  return Boolean(ids?.includes(id));
}
