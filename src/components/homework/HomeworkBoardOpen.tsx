import { useEffect } from "react";
import { HOMEWORK_BOARD_PAUSE_KEY } from "../../data/boardTasks.ts";
import { getAccount } from "../../lib/gamification/account.ts";
import { LoadingScreen } from "../gamification/LoadingScreen.tsx";
import { MIN_LOADING_MS } from "../gamification/useLoadingGate.ts";

export function HomeworkBoardOpen({
  taskId,
  assignmentId,
  itemId,
  canvasHref,
  userId,
  onCancel,
}: {
  taskId: string;
  assignmentId: string;
  itemId: string;
  canvasHref: string;
  userId: string | null;
  onCancel: (message: string) => void;
}) {
  useEffect(() => {
    let cancelled = false;
    const started = Date.now();
    try { sessionStorage.setItem(HOMEWORK_BOARD_PAUSE_KEY, String(started)); } catch { /* ignore quota */ }
    void (async () => {
      try {
        const account = getAccount();
        await account.init();
        const api = account.client;
        if (!api) throw new Error("Для домашней работы нужно войти в аккаунт");
        const board = await api.createBoard({ taskId, assignmentId, itemId });
        if (cancelled) return;
        const url = new URL(canvasHref, window.location.origin);
        url.search = "";
        url.searchParams.set("board", board.id);
        const wait = Math.max(0, MIN_LOADING_MS - (Date.now() - started));
        window.setTimeout(() => {
          if (!cancelled) window.location.assign(`${url.pathname}${url.search}`);
        }, wait);
      } catch (error) {
        if (!cancelled) onCancel(error instanceof Error ? error.message : "Не удалось открыть задачу");
      }
    })();
    return () => { cancelled = true; };
  }, [assignmentId, canvasHref, itemId, onCancel, taskId]);

  return <LoadingScreen label="Открываем задачу" userId={userId} />;
}
