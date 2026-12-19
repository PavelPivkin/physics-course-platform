import { useEffect, useState } from "react";
import { HOMEWORK_BOARD_PAUSE_KEY } from "../../data/boardTasks.ts";
import { getAccount } from "../../lib/gamification/account.ts";
import { LoadingScreen } from "../gamification/LoadingScreen.tsx";
import { MIN_LOADING_MS, useLoadingGate } from "../gamification/useLoadingGate.ts";

function pauseStartedAt() {
  try {
    const raw = sessionStorage.getItem(HOMEWORK_BOARD_PAUSE_KEY);
    const started = raw ? Number(raw) : 0;
    return Number.isFinite(started) && started > 0 ? started : 0;
  } catch {
    return 0;
  }
}

export default function BoardOpenPause() {
  const [started] = useState(pauseStartedAt);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const remain = started ? Math.max(0, MIN_LOADING_MS - (Date.now() - started)) : 0;
  const open = useLoadingGate(ready, started ? remain : 0);
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    if (!started) return;
    const account = getAccount();
    void account.init().then(() => setUserId(account.getState().me?.id ?? null));
    const onReady = () => setReady(true);
    const onError = () => { setFailed(true); setReady(true); };
    window.addEventListener("physics:board-ready", onReady);
    window.addEventListener("physics:board-error", onError);
    if (document.querySelector<HTMLElement>("[data-board-loading]")?.hidden) setReady(true);
    return () => {
      window.removeEventListener("physics:board-ready", onReady);
      window.removeEventListener("physics:board-error", onError);
    };
  }, [started]);

  useEffect(() => {
    if (!started || !open) return;
    try { sessionStorage.removeItem(HOMEWORK_BOARD_PAUSE_KEY); } catch { /* ignore */ }
    const loading = document.querySelector<HTMLElement>("[data-board-loading]");
    if (loading && !failed) loading.hidden = true;
  }, [failed, open, started]);

  if (!started || failed || open) return null;
  return (
    <div className="board-open-pause">
      <LoadingScreen label="Открываем задачу" userId={userId} />
    </div>
  );
}
