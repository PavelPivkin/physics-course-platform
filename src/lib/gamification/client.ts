import type { PlayerState } from "../../types/gamification.ts";
import { createInitialState } from "./economy.ts";
import { GamificationStore, STORAGE_KEY, type StorageLike } from "./store.ts";

let store: GamificationStore | null = null;

/** Состояние, которое видит сервер при сборке и первый рендер при гидратации. */
export const SERVER_STATE: PlayerState = createInitialState(new Date(0));

function browserStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Единый на страницу стор игрока. Создаётся лениво и подписывается на события вкладки. */
export function getStore(): GamificationStore {
  if (store) return store;
  store = new GamificationStore(browserStorage());
  if (typeof window !== "undefined") {
    window.addEventListener("storage", (event) => {
      if (event.key === STORAGE_KEY) store?.refresh();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") store?.tick();
    });
  }
  return store;
}
