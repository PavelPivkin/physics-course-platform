import { isTeachingRole } from "../account/roles.ts";
import { PREVIEW_ROLE_STORAGE_KEY, readPreviewRole, type PreviewRoleStorage } from "../dev/previewRole.ts";
import { duelsEnabled } from "./features.ts";
import { STORAGE_KEY } from "./store.ts";

export type ProfileSection = "profile" | "groups" | "students" | "friends" | "duels" | "battle" | "league";
export type ProfileAudience = "student" | "teacher";
export type TabAudience = "both" | ProfileAudience;

export interface ProfileTab {
  id: ProfileSection;
  label: string;
  path: string;
  audience: TabAudience;
}

/** Подменю профиля: у ученика нет «Групп» и «Учеников», у преподавателя нет игровых вкладок и «Друзей». */
export const PROFILE_TABS: readonly ProfileTab[] = [
  { id: "profile", label: "Профиль", path: "profile/", audience: "both" },
  { id: "groups", label: "Группы", path: "groups/", audience: "teacher" },
  { id: "students", label: "Ученики", path: "students/", audience: "teacher" },
  { id: "friends", label: "Друзья", path: "friends/", audience: "student" },
  { id: "duels", label: "Дуэли", path: "duels/", audience: "student" },
  { id: "battle", label: "Борьба умов", path: "battle/", audience: "student" },
  { id: "league", label: "Лига", path: "league/", audience: "student" },
];

export function audienceFromRole(role: string | null | undefined): ProfileAudience {
  return isTeachingRole(role) ? "teacher" : "student";
}

/** Все вкладки, которые можно показать. «Дуэли» есть только при `PUBLIC_DUELS=true`. */
export function visibleProfileTabs(includeDuels = duelsEnabled()): ProfileTab[] {
  return PROFILE_TABS.filter((tab) => tab.id !== "duels" || includeDuels);
}

export function tabsForAudience(audience: ProfileAudience, includeDuels = duelsEnabled()): ProfileTab[] {
  return visibleProfileTabs(includeDuels).filter((tab) => tab.audience === "both" || tab.audience === audience);
}

export function resolveProfileAudience(input: {
  preview?: string | null;
  meRole?: string | null;
  playerRole?: string | null;
}): ProfileAudience {
  if (input.preview === "teacher" || input.preview === "student") return input.preview;
  if (input.meRole) return audienceFromRole(input.meRole);
  return audienceFromRole(input.playerRole);
}

export function readStoredAudience(storage: PreviewRoleStorage | null): ProfileAudience {
  const preview = readPreviewRole(storage);
  if (preview) return preview;
  if (!storage) return "student";
  try {
    const raw = storage.getItem(STORAGE_KEY);
    const role = raw ? (JSON.parse(raw) as { profile?: { role?: string } }).profile?.role : null;
    return audienceFromRole(role);
  } catch {
    return "student";
  }
}

/** Пишет выбранную аудиторию в `html[data-profile-audience]`, чтобы вкладки не ждали React. */
export function applyProfileAudience(audience: ProfileAudience, root: HTMLElement | null = typeof document === "undefined" ? null : document.documentElement): void {
  if (!root) return;
  root.dataset.profileAudience = audience;
}

export { PREVIEW_ROLE_STORAGE_KEY };
