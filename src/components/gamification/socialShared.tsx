import { useCallback, useEffect, useRef, useState } from "react";
import { defaultAvatar } from "../../data/avatarCatalog.ts";
import { readPreviewRole } from "../../lib/dev/previewRole.ts";
import { pluralRu } from "../../lib/gamification/currency.ts";
import { applyProfileAudience, resolveProfileAudience } from "../../lib/gamification/profileNav.ts";
import type { AvatarConfig } from "../../types/gamification.ts";
import { AvatarRenderer } from "./AvatarRenderer.tsx";
import { useAccount } from "./useAccount.ts";
import { usePlayer } from "./usePlayer.ts";

export type { ProfileAudience, ProfileSection } from "../../lib/gamification/profileNav.ts";

/** Чья навигация профиля: предпросмотр роли, затем сервер, затем локальный профиль. */
export function useProfileAudience() {
  const player = usePlayer();
  const { state } = useAccount();
  const preview = typeof window === "undefined" ? null : readPreviewRole(window.localStorage);
  const audience = resolveProfileAudience({ preview, meRole: state.me?.role, playerRole: player.profile.role });
  useEffect(() => {
    applyProfileAudience(audience);
  }, [audience]);
  return audience;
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
