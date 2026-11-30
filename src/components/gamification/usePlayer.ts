import { useSyncExternalStore } from "react";
import { getStore, SERVER_STATE } from "../../lib/gamification/client.ts";
import { DEFAULT_ENTITLEMENT_CONFIG, hasFeatureAccess, type Feature } from "../../lib/gamification/entitlements.ts";
import type { PlayerState } from "../../types/gamification.ts";
import type { GamificationStore } from "../../lib/gamification/store.ts";

/** Реактивное состояние игрока для React-островов. До гидратации возвращает пустое состояние гостя. */
export function usePlayer(): PlayerState {
  const store = getStore();
  return useSyncExternalStore(store.subscribe, store.getState, () => SERVER_STATE);
}

export function usePlayerStore(): GamificationStore {
  return getStore();
}

export function useFeatureAccess(feature: Feature): boolean {
  const player = usePlayer();
  return hasFeatureAccess(player.profile, feature, DEFAULT_ENTITLEMENT_CONFIG, getStore().now());
}
