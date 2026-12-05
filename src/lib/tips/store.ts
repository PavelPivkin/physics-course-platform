import { microTips, type MicroTip } from "../../data/microTips.ts";
import { pickTip, recordShown, type TipHistory } from "./schedule.ts";

/**
 * История показов микрокарточек в браузере. Ключ зависит от пользователя: для гостя — общий
 * локальный профиль, для вошедшего — `userId`. Позже историю можно синхронизировать с сервером.
 */

const PREFIX = "physics-tips:v1:";

export function tipsStorageKey(userId?: string | null): string {
  return `${PREFIX}${userId || "guest"}`;
}

export function loadHistory(userId?: string | null, storage: Pick<Storage, "getItem"> | null = safeStorage()): TipHistory {
  try {
    const raw = storage?.getItem(tipsStorageKey(userId));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as TipHistory) : {};
  } catch {
    return {};
  }
}

export function saveHistory(history: TipHistory, userId?: string | null, storage: Pick<Storage, "setItem"> | null = safeStorage()) {
  try {
    storage?.setItem(tipsStorageKey(userId), JSON.stringify(history));
  } catch {
    // Хранилище недоступно: карточки просто не будут повторяться по расписанию.
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Выбирает карточку по теме текущей сессии (без записи показа). */
export function chooseTip(userId?: string | null, nodeId?: string, now: number = Date.now()): MicroTip | null {
  return pickTip(microTips, loadHistory(userId), now, nodeId);
}

/** Записывает, что карточка действительно показана ученику. */
export function markTipShown(tipId: string, userId?: string | null, now: number = Date.now()) {
  saveHistory(recordShown(loadHistory(userId), tipId, now), userId);
}
