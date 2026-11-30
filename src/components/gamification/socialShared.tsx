import { useCallback, useEffect, useRef, useState } from "react";
import { defaultAvatar } from "../../data/avatarCatalog.ts";
import type { AvatarConfig } from "../../types/gamification.ts";
import { AvatarRenderer } from "./AvatarRenderer.tsx";

export type SocialSection = "friends" | "duels" | "league";

const TABS: Array<{ id: SocialSection; label: string; path: string }> = [
  { id: "friends", label: "Друзья", path: "friends/" },
  { id: "duels", label: "Дуэли", path: "duels/" },
  { id: "league", label: "Лига", path: "league/" },
];

export function SocialTabs({ base, active }: { base: string; active: SocialSection }) {
  return (
    <nav className="social-tabs" aria-label="Раздел">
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

export function plural(count: number, one: string, few: string, many: string): string {
  const n = Math.abs(count) % 100;
  const last = n % 10;
  if (n > 10 && n < 20) return many;
  if (last > 1 && last < 5) return few;
  if (last === 1) return one;
  return many;
}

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
