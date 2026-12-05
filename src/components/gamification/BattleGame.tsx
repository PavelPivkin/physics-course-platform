import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clockOffset, createRoundFlow, reduceRoundFlow, type RoundFlow, type RoundFlowAction } from "../../lib/battle/flow.ts";
import type { BattleReward, BattleState, RoundPackage } from "../../types/battle.ts";
import { AuthGate } from "./AccountPanel.tsx";
import { BattleQuestion } from "./BattleQuestion.tsx";
import { MatchResult, MatchReview, RoundIntro, RoundSummary, TopicPicker, WaitScreen, roundLabel } from "./BattleScreens.tsx";
import { CornerLoader } from "./OrbitLoader.tsx";
import { LoadingScreen } from "./LoadingScreen.tsx";
import { MIN_LOADING_MS, useLoadingGate } from "./useLoadingGate.ts";
import { useAccount } from "./useAccount.ts";
import { usePlayer } from "./usePlayer.ts";

type Screen = "main" | "play" | "roundEnd" | "review";

const message = (reason: unknown, fallback: string) => (reason instanceof Error ? reason.message : fallback);

/** Показывает учебную паузу, пока раунд не загружен и не прошло минимальное время; затем — содержимое. */
function PrepGate({ ready, detail, nodeId, userId, children }: { ready: boolean; detail: string; nodeId?: string; userId: string | null; children: React.ReactNode }) {
  const open = useLoadingGate(ready, MIN_LOADING_MS);
  return open ? <>{children}</> : <LoadingScreen label="Готовим раунд" detail={detail} nodeId={nodeId} userId={userId} />;
}

/**
 * На iOS клавиатура уменьшает только визуальную область: подгоняем высоту игры под неё,
 * чтобы поле ввода и кнопка «Ответить» оставались на экране, а страница не прокручивалась.
 */
function useKeyboardFit(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const apply = () => {
      const root = ref.current;
      if (!root) return;
      const shrunk = window.innerHeight - viewport.height > 120;
      root.style.height = shrunk ? `${viewport.height}px` : "";
      root.style.flex = shrunk ? "none" : "";
      if (shrunk) window.scrollTo(0, 0);
    };
    viewport.addEventListener("resize", apply);
    viewport.addEventListener("scroll", apply);
    return () => {
      viewport.removeEventListener("resize", apply);
      viewport.removeEventListener("scroll", apply);
    };
  }, [ref]);
}

function BattleGameContent({ base }: { base: string }) {
  const { account, state: accountState } = useAccount();
  const player = usePlayer();
  const api = account.client!;
  const userId = accountState.me?.id ?? null;
  const battleId = useMemo(() => new URLSearchParams(window.location.search).get("id") ?? "", []);
  const listHref = `${base}battle/`;

  const rootRef = useRef<HTMLDivElement | null>(null);
  useKeyboardFit(rootRef);

  const [battle, setBattle] = useState<BattleState | null>(null);
  const [problem, setProblem] = useState("");
  const [screen, setScreen] = useState<Screen>("main");
  const [pack, setPack] = useState<RoundPackage | null>(null);
  const [flow, setFlow] = useState<RoundFlow | null>(null);
  const [offsetMs, setOffsetMs] = useState(0);
  const [openError, setOpenError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [pickBusy, setPickBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reward, setReward] = useState<BattleReward | null>(null);
  const [lastRound, setLastRound] = useState<number | null>(null);
  const [confirmExit, setConfirmExit] = useState(false);

  const flowRef = useRef<RoundFlow | null>(null);
  flowRef.current = flow;
  const loadingPack = useRef<number | null>(null);
  const openKey = useRef("");

  const dispatch = useCallback((action: RoundFlowAction) => setFlow((current) => (current ? reduceRoundFlow(current, action) : current)), []);

  const refresh = useCallback(async (): Promise<BattleState | null> => {
    try {
      const next = await api.battle(battleId);
      setBattle(next);
      setOffsetMs(clockOffset(next.serverNow, Date.now()));
      setProblem("");
      return next;
    } catch (reason) {
      setProblem(message(reason, "Не удалось загрузить матч"));
      return null;
    }
  }, [api, battleId]);

  useEffect(() => {
    if (!battleId) {
      setProblem("Не указан матч. Откройте его из списка.");
      return;
    }
    void refresh();
  }, [battleId, refresh]);

  // Ждём соперника: страница сама узнаёт, что пошёл его ход.
  const waiting = screen === "main" && battle?.status === "open" && battle.nextAction === "wait";
  useEffect(() => {
    if (!waiting) return;
    const tick = () => document.visibilityState === "visible" && void refresh();
    const timer = window.setInterval(tick, 10_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [waiting, refresh]);

  // Награда показывается один раз: забираем её из ответа сервера и сообщаем, что игрок её увидел.
  useEffect(() => {
    if (!battle?.reward || reward) return;
    setReward(battle.reward);
    void api.battleSeen(battle.id).catch(() => undefined);
    void account.refreshState();
  }, [battle?.reward, battle?.id, reward, api, account]);

  // Вопросы раунда загружаются заранее: пока игрок читает тему и правила, весь пакет уже у нас.
  const currentRound = battle?.currentRound ?? null;
  const needPack = battle?.status === "open" && battle.nextAction === "play" && currentRound !== null && screen === "main";
  useEffect(() => {
    if (!needPack || currentRound === null || pack?.round === currentRound || loadingPack.current === currentRound) return;
    loadingPack.current = currentRound;
    api
      .battleRound(battleId, currentRound)
      .then((loaded) => {
        setPack(loaded);
        setOffsetMs(clockOffset(loaded.serverNow, Date.now()));
        setProblem("");
      })
      .catch((reason) => {
        setProblem(message(reason, "Не удалось загрузить раунд"));
      })
      .finally(() => {
        loadingPack.current = null;
      });
  }, [needPack, currentRound, pack?.round, api, battleId]);

  // Старт таймера вопроса на сервере.
  useEffect(() => {
    if (screen !== "play" || !flow || flow.phase !== "ready" || openError) return;
    const key = `${flow.round.round}:${flow.index}`;
    if (openKey.current === key) return;
    openKey.current = key;
    dispatch({ type: "opening" });
    api
      .openBattleQuestion(battleId, flow.round.round, flow.index)
      .then((opened) => {
        setOffsetMs(clockOffset(opened.serverNow, Date.now()));
        dispatch({ type: "opened", deadlineAt: opened.deadlineAt });
      })
      .catch((reason) => {
        openKey.current = "";
        setOpenError(message(reason, "Не удалось открыть вопрос"));
        dispatch({ type: "openFailed" });
      });
  }, [screen, flow, openError, api, battleId, dispatch]);

  // Выход из раунда: кнопка «назад» и закрытие вкладки не должны случайно бросать матч.
  useEffect(() => {
    if (screen !== "play") return;
    window.history.pushState({ battle: true }, "");
    const onPop = () => {
      window.history.pushState({ battle: true }, "");
      setConfirmExit(true);
    };
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("popstate", onPop);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [screen]);

  const startRound = () => {
    if (!pack) return;
    openKey.current = "";
    setOpenError("");
    setSubmitError("");
    setFlow(createRoundFlow(pack));
    setScreen("play");
  };

  const resync = useCallback(async () => {
    const current = flowRef.current;
    if (!current) return;
    setSubmitError("");
    try {
      const loaded = await api.battleRound(battleId, current.round.round);
      openKey.current = "";
      setFlow(createRoundFlow(loaded));
    } catch {
      // Раунд уже закончился на сервере (например, истёк срок): возвращаемся к состоянию матча.
      setFlow(null);
      setPack(null);
      await refresh();
      setScreen("main");
    }
  }, [api, battleId, refresh]);

  const submit = useCallback(
    async (response: string) => {
      const current = flowRef.current;
      if (!current || current.phase !== "answering") return;
      dispatch({ type: "submitting", response });
      try {
        const result = await api.answerBattleQuestion(battleId, current.round.round, current.index, response);
        setSubmitError("");
        dispatch({ type: "verdict", verdict: result.verdict, roundComplete: result.roundComplete });
      } catch (reason) {
        setSubmitError(message(reason, "Не удалось отправить ответ"));
      }
    },
    [api, battleId, dispatch],
  );

  const finishRound = useCallback(async () => {
    const current = flowRef.current;
    if (!current) return;
    setBusy(true);
    setLastRound(current.round.round);
    setFlow(null);
    setPack(null);
    await refresh();
    setBusy(false);
    setScreen("roundEnd");
  }, [refresh]);

  const next = useCallback(() => {
    const current = flowRef.current;
    if (!current || current.phase !== "feedback") return;
    if (current.finished || current.index >= current.round.questions.length - 1) void finishRound();
    else dispatch({ type: "next" });
  }, [dispatch, finishRound]);

  const retry = useCallback(() => {
    const current = flowRef.current;
    if (!current) return;
    if (current.phase === "submitting") void resync();
    else setOpenError("");
  }, [resync]);

  const pickTopic = async (node: string) => {
    if (!battle || battle.currentRound === null) return;
    setPickBusy(node);
    setProblem("");
    try {
      await api.pickBattleTopic(battle.id, battle.currentRound, node);
      await refresh();
    } catch (reason) {
      setProblem(message(reason, "Не удалось выбрать тему"));
      await refresh();
    } finally {
      setPickBusy(null);
    }
  };

  const manualRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  const leave = () => {
    window.location.href = listHref;
  };
  const askLeave = () => {
    if (screen === "play" && flow && !flow.finished) setConfirmExit(true);
    else leave();
  };

  const myAvatar = player.avatar;
  const myName = player.profile.displayName || "Вы";

  let body: React.ReactNode;
  if (!battle) {
    body = problem ? (
      <section className="battle-stage" role="alert">
        <header className="battle-stage-head">
          <h1>Матч не загрузился</h1>
          <p className="battle-lead">{problem}</p>
        </header>
        <footer className="battle-stage-foot">
          <button className="primary-button" type="button" onClick={() => void refresh()}>Повторить</button>
          <a className="secondary-button" href={listHref}>К списку матчей</a>
        </footer>
      </section>
    ) : (
      <LoadingScreen label="Загружаем матч" userId={userId} />
    );
  } else if (screen === "review") {
    body = <MatchReview battle={battle} onBack={() => setScreen("main")} />;
  } else if (screen === "roundEnd") {
    const round = battle.rounds.find((item) => item.no === lastRound);
    body = round?.mine ? <RoundSummary battle={battle} round={round} onContinue={() => setScreen("main")} /> : (
      <LoadingScreen label="Считаем раунд" userId={userId} />
    );
  } else if (screen === "play" && flow) {
    body = <BattleQuestion flow={flow} offsetMs={offsetMs} error={flow.phase === "ready" ? openError : submitError} onSubmit={submit} onNext={next} onRetry={retry} />;
  } else if (battle.status !== "open") {
    body = <MatchResult battle={battle} reward={reward} base={base} myAvatar={myAvatar} myName={myName} onReview={() => setScreen("review")} onExit={leave} />;
  } else if (battle.nextAction === "pick") {
    const round = battle.rounds.find((item) => item.no === battle.currentRound);
    body = <TopicPicker battle={battle} choices={round?.choices ?? []} busyNode={pickBusy} onPick={(node) => void pickTopic(node)} />;
  } else if (battle.nextAction === "play") {
    const round = battle.rounds.find((item) => item.no === battle.currentRound);
    body = round ? (
      <PrepGate key={round.no} ready={pack?.round === round.no} detail={round.topicTitle ?? ""} nodeId={round.topic ?? undefined} userId={userId}>
        <RoundIntro battle={battle} round={round} resumed={Boolean(pack?.progress.some((item) => item.status !== "new"))} onStart={startRound} />
      </PrepGate>
    ) : null;
  } else {
    body = <WaitScreen battle={battle} myAvatar={myAvatar} myName={myName} onExit={leave} onRefresh={() => void manualRefresh()} refreshing={refreshing} />;
  }

  const showBar = battle !== null && !(screen === "main" && battle.status !== "open") && !(screen === "main" && battle.nextAction === "play" && pack?.round !== battle.currentRound);
  const currentView = battle?.rounds.find((item) => item.no === battle.currentRound);

  return (
    <div className="battle-game" ref={rootRef}>
      {showBar && battle && (
        <header className="battle-top">
          <button className="battle-exit" type="button" aria-label="Выйти из матча" onClick={askLeave}>✕</button>
          <p className="battle-title">
            <span>против {battle.opponent.name}</span>
            {currentView && screen !== "review" && <b>{roundLabel(currentView)}{currentView.topicTitle ? ` · ${currentView.topicTitle}` : ""}</b>}
          </p>
          <span className="battle-chip" aria-label={`Счёт по раундам ${battle.score.me}:${battle.score.them}`}>{battle.score.me}:{battle.score.them}</span>
        </header>
      )}
      <div className="battle-main">{body}</div>
      {busy && <CornerLoader label="Загрузка" />}
      {problem && battle && <p className="battle-toast room-error" role="alert">{problem}</p>}
      {confirmExit && (
        <div className="battle-confirm" role="dialog" aria-modal="true" aria-label="Выйти из раунда">
          <div>
            <h2>Выйти из раунда?</h2>
            <p>Время открытого вопроса продолжит идти на сервере. Вернуться можно, пока не вышел срок хода.</p>
            <div className="battle-confirm-actions">
              <button className="primary-button" type="button" onClick={() => setConfirmExit(false)}>Остаться</button>
              <button className="secondary-button" type="button" onClick={leave}>Выйти</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function BattleGame({ base }: { base: string }) {
  return (
    <AuthGate title="Войдите, чтобы играть в «Борьбу умов»">
      <BattleGameContent base={base} />
    </AuthGate>
  );
}
