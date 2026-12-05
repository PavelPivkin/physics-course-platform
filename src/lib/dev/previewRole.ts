/**
 * ВРЕМЕННЫЙ ПРЕДПРОСМОТР РОЛИ. Удалить перед выкладкой в прод.
 *
 * Нужен, чтобы смотреть одни и те же страницы глазами преподавателя и ученика.
 * Роль в базе не меняется: подменяется только то, что рисует интерфейс
 * (`me.role` и роль в группе). Запросы на сервер идут с настоящей ролью,
 * поэтому чужие действия (создать группу, выйти из своей) сервер по-прежнему отклонит.
 *
 * Как включить: открыть любую страницу с `?mode=teacher` или `?mode=student`.
 * Значение пишется в localStorage и живёт на следующих страницах уже без параметра.
 * Выключить: `?mode=off` или кнопка на жёлтой плашке.
 *
 * Вместе с этим файлом убрать:
 * - обёртку `withPreviewRole` в `src/lib/gamification/account.ts`;
 * - вызовы в `src/lib/gamification/bridge.ts`;
 * - стили `.preview-role-banner` в `src/styles/gamification.css`;
 * - `src/lib/dev/previewRole.test.ts` и хвост `src/lib/dev/*.test.ts` в `package.json`.
 */

import type { ApiClient } from "../gamification/api.ts";
import type { Group, Me } from "../../types/social.ts";

export const PREVIEW_ROLE_STORAGE_KEY = "physics-preview-role:v1";

export type PreviewRole = "teacher" | "student";

export interface PreviewRoleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function readPreviewRole(storage: PreviewRoleStorage | null): PreviewRole | null {
  if (!storage) return null;
  try {
    const value = storage.getItem(PREVIEW_ROLE_STORAGE_KEY);
    return value === "teacher" || value === "student" ? value : null;
  } catch {
    return null;
  }
}

/** `teacher` / `student` запоминает роль, `off` стирает, остальное не трогает уже сохранённое. */
export function storePreviewRole(mode: string | null, storage: PreviewRoleStorage | null): PreviewRole | null {
  if (!storage) return null;
  try {
    if (mode === "teacher" || mode === "student") {
      storage.setItem(PREVIEW_ROLE_STORAGE_KEY, mode);
      return mode;
    }
    if (mode === "off") {
      storage.removeItem(PREVIEW_ROLE_STORAGE_KEY);
      return null;
    }
  } catch {
    return readPreviewRole(storage);
  }
  return readPreviewRole(storage);
}

export function modeFromSearch(search: string): PreviewRole | "off" | null {
  const mode = new URLSearchParams(search).get("mode");
  return mode === "teacher" || mode === "student" || mode === "off" ? mode : null;
}

export function applyPreviewMe(me: Me, role: PreviewRole | null): Me {
  if (!role || me.role === role) return me;
  return { ...me, role };
}

export function applyPreviewGroup(group: Group, role: PreviewRole | null): Group {
  if (!role || group.role === role) return group;
  return { ...group, role };
}

function browserStorage(): PreviewRoleStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function currentPreviewRole(): PreviewRole | null {
  return readPreviewRole(browserStorage());
}

/** Читает `mode` из адреса, кладёт в localStorage и убирает параметр, чтобы ссылка не тащила его дальше. */
export function syncPreviewRoleFromUrl(): void {
  if (typeof window === "undefined") return;
  const mode = modeFromSearch(window.location.search);
  if (!mode) return;
  storePreviewRole(mode, browserStorage());
  const params = new URLSearchParams(window.location.search);
  params.delete("mode");
  const search = params.toString();
  const next = `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`;
  window.history.replaceState(window.history.state, "", next);
}

/** Подменяет роль в ответах, из которых интерфейс решает, чей экран рисовать. */
export function withPreviewRole(api: ApiClient): ApiClient {
  return {
    ...api,
    me: () => api.me().then((me) => applyPreviewMe(me, currentPreviewRole())),
    updateMe: (patch) => api.updateMe(patch).then((me) => applyPreviewMe(me, currentPreviewRole())),
    unlink: (channel) => api.unlink(channel).then((me) => applyPreviewMe(me, currentPreviewRole())),
    groups: () => api.groups().then((result) => ({ groups: result.groups.map((group) => applyPreviewGroup(group, currentPreviewRole())) })),
    group: (id) => api.group(id).then((group) => applyPreviewGroup(group, currentPreviewRole())),
    createGroup: (input) => api.createGroup(input).then((group) => applyPreviewGroup(group, currentPreviewRole())),
    updateGroup: (id, patch) => api.updateGroup(id, patch).then((group) => applyPreviewGroup(group, currentPreviewRole())),
    joinInvite: (token) => api.joinInvite(token).then((group) => applyPreviewGroup(group, currentPreviewRole())),
  };
}

const BANNER_LABEL: Record<PreviewRole, string> = {
  teacher: "преподавателя",
  student: "ученика",
};

/** Жёлтая плашка сверху: напоминает, что режим временный, и даёт переключить роль. */
export function mountPreviewRoleBanner(): void {
  if (typeof document === "undefined") return;
  const role = currentPreviewRole();
  const existing = document.querySelector<HTMLElement>("[data-preview-role-banner]");
  if (!role) {
    existing?.remove();
    return;
  }
  if (existing) return;

  const banner = document.createElement("div");
  banner.className = "preview-role-banner";
  banner.dataset.previewRoleBanner = role;
  banner.setAttribute("role", "note");

  const text = document.createElement("p");
  text.textContent = `Временно: страницы как у ${BANNER_LABEL[role]}. Перед выкладкой в прод этот переключатель нужно убрать.`;

  const actions = document.createElement("div");
  const other: PreviewRole = role === "teacher" ? "student" : "teacher";
  const switchButton = document.createElement("button");
  switchButton.type = "button";
  switchButton.textContent = other === "teacher" ? "Как преподаватель" : "Как ученик";
  switchButton.addEventListener("click", () => {
    storePreviewRole(other, browserStorage());
    window.location.reload();
  });
  const offButton = document.createElement("button");
  offButton.type = "button";
  offButton.textContent = "Выключить";
  offButton.addEventListener("click", () => {
    storePreviewRole("off", browserStorage());
    window.location.reload();
  });
  actions.append(switchButton, offButton);
  banner.append(text, actions);
  document.body.prepend(banner);
}
