import { useCallback, useEffect, useRef, useState } from "react";
import { defaultAvatar } from "../../data/avatarCatalog.ts";
import { pluralRu } from "../../lib/gamification/currency.ts";
import type { AvatarConfig } from "../../types/gamification.ts";
import { AvatarRenderer } from "./AvatarRenderer.tsx";

export type ProfileSection = "profile" | "groups" | "friends" | "duels" | "battle" | "league";

const TABS: Array<{ id: ProfileSection; label: string; path: string }> = [
  { id: "profile", label: "Профиль", path: "profile/" },
  { id: "groups", label: "Группы", path: "groups/" },
  { id: "friends", label: "Друзья", path: "friends/" },
  { id: "duels", label: "Дуэли", path: "duels/" },
  { id: "battle", label: "Борьба умов", path: "battle/" },
  { id: "league", label: "Лига", path: "league/" },
];

/** Подменю раздела «Профиль»: сам профиль, группы, друзья, дуэли, Борьба умов и лига. */
export function ProfileTabs({ base, active }: { base: string; active: ProfileSection }) {
  return (
    <nav className="profile-tabs" aria-label="Раздел профиля">
      {TABS.map((tab) => (
        <a key={tab.id} href={`${base}${tab.path}`} className={tab.id === active ? "is-active" : ""} aria-current={tab.id === active ? "page" : undefined}>
          {tab.label}
        </a>
      ))}
    </nav>
  );
}

export function SocialAvatar({ avatar, name, size = 48 }: { avatar: Partial<AvatarConfig> | null | undefined; name: string; size?: number }) {
  return <AvatarRenderer config={{ ...defaultAvatar, ...(avatar ?? {}) } as AvatarConfig} size={size} shape="circle" label={name} />;
}

export const plural = pluralRu;

export interface Loaded<T> {
  data: T | null;
  loading: boolean;
  error: string;
  reload: () => Promise<void>;
}

/**
 * Загружает данные и обновляет их раз в `refreshMs` (пока вкладка видима) и при возвращении на вкладку.
 * Ошибка не стирает уже показанные данные: список остаётся на экране, пока сервер недоступен.
 */
export function useLoad<T>(load: () => Promise<T>, refreshMs = 0): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const loadRef = useRef(load);
  loadRef.current = load;

  const reload = useCallback(async () => {
    try {
      setData(await loadRef.current());
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось загрузить");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = refreshMs > 0 ? window.setInterval(() => document.visibilityState === "visible" && void reload(), refreshMs) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      if (timer) window.clearInterval(timer);
    };
  }, [reload, refreshMs]);

  return { data, loading, error, reload };
}
