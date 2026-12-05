import { useEffect, useState } from "react";

/** Минимальная длительность учебной паузы: короткую фразу нужно успеть спокойно прочитать. */
export const MIN_LOADING_MS = 4000;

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
