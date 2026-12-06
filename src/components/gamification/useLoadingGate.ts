import { useEffect, useState } from "react";

/** Минимальная длительность учебной паузы: короткую фразу нужно успеть спокойно прочитать. */
export const MIN_LOADING_MS = 4000;

/** Лоадер фонового действия: короткие ответы не должны мигать индикатором. */
export const DELAYED_PENDING_MS = 400;

/**
 * Экран загрузки уходит, когда данные готовы **и** прошла минимальная пауза. Если загрузка
 * идёт дольше, экран остаётся до её окончания. Таймер стартует при показе экрана.
 */
export function useLoadingGate(ready: boolean, minMs: number = MIN_LOADING_MS): boolean {
  const [elapsed, setElapsed] = useState(minMs <= 0);
  useEffect(() => {
    if (minMs <= 0) return;
    const timer = window.setTimeout(() => setElapsed(true), minMs);
    return () => window.clearTimeout(timer);
  }, [minMs]);
  return ready && elapsed;
}

/**
 * Показывает pending-состояние только если действие длится дольше `delayMs`.
 * Быстрый ответ оставляем оптимистичным: текущий экран не мигает лоадером.
 */
export function useDelayedPending(pending: boolean, delayMs: number = DELAYED_PENDING_MS): boolean {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!pending) {
      setShow(false);
      return;
    }
    const timer = window.setTimeout(() => setShow(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [pending, delayMs]);
  return show;
}
