import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FEATURE_LABELS, hasFeatureAccess, resolveEntitlementConfig } from "../../lib/gamification/entitlements.ts";
import {
  initialQuizState,
  QuizConnection,
  reduceQuiz,
  secondsLeft,
  type QuizMode,
  type QuizPlayer,
  type QuizState,
} from "../../lib/gamification/quizClient.ts";
import type { AvatarConfig } from "../../types/gamification.ts";
import { AvatarRenderer } from "./AvatarRenderer.tsx";
import { defaultAvatar } from "../../data/avatarCatalog.ts";
import { usePlayer, usePlayerStore } from "./usePlayer.ts";

const LETTERS = ["А", "Б", "В", "Г", "Д"];

function avatarOf(player: QuizPlayer): AvatarConfig {
  return { ...defaultAvatar, ...player.avatar } as AvatarConfig;
}

function defaultSignalUrl(): string {
  const configured = import.meta.env.PUBLIC_SIGNAL_URL as string | undefined;
  if (configured) return configured;
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1" ? `ws://${host}:8787` : "";
}

function PlayerBadge({ player, you, host, status }: { player: QuizPlayer; you: boolean; host: boolean; status?: "answered" | "right" | "wrong" }) {
  return (
    <li className={`quiz-player${you ? " is-you" : ""}${player.connected ? "" : " is-away"}${status ? ` is-${status}` : ""}`}>
      <AvatarRenderer config={avatarOf(player)} size={52} shape="circle" label={player.name} />
      <span className="quiz-player-name">{player.name}{host ? " ★" : ""}</span>
      {status && <span className="quiz-player-mark" aria-hidden="true">{status === "wrong" ? "×" : "✓"}</span>}
    </li>
  );
}

export default function QuizRoom({ base }: { base: string }) {
  const player = usePlayer();
  const store = usePlayerStore();
  const [state, setState] = useState<QuizState>(initialQuizState);
  const [now, setNow] = useState(() => Date.now());
  const [status, setStatus] = useState<"idle" | "connecting" | "connected">("idle");
  const [problem, setProblem] = useState("");
  const [mode, setMode] = useState<QuizMode>("blitz");
  const [codeInput, setCodeInput] = useState("");
  const [signalUrl, setSignalUrl] = useState("");
  const connection = useRef<QuizConnection | null>(null);
  const reported = useRef<{ question: string; round: boolean }>({ question: "", round: false });
  const stateRef = useRef(state);
  stateRef.current = state;

  const canCreate = hasFeatureAccess(player.profile, "custom_quiz_rooms", resolveEntitlementConfig(), store.now());

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setSignalUrl(params.get("signal") || defaultSignalUrl());
    const code = params.get("code");
    if (code) setCodeInput(code.toUpperCase().slice(0, 5));
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => () => connection.current?.close(), []);

  const onMessage = useCallback((message: { type: string } & Record<string, any>) => {
    setState((current) => reduceQuiz(current, message, Date.now()));
  }, []);

  const connect = (first: Record<string, unknown>) => {
    setProblem("");
    setStatus("connecting");
    const client = new QuizConnection(onMessage, (reason) => {
      setStatus("idle");
      if (reason) setProblem(reason);
      else if (stateRef.current.phase !== "finished") setProblem("Соединение с комнатой прервалось");
    });
    connection.current = client;
    client.open(signalUrl.trim(), () => {
      setStatus("connected");
      client.send({ ...first, name: player.profile.displayName, avatar: player.avatar });
    });
  };

  const create = () => connect({ type: "quiz:create", mode });
  const join = () => connect({ type: "quiz:join", code: codeInput.trim().toUpperCase() });
  const send = (payload: Record<string, unknown>) => connection.current?.send(payload);

  const leave = () => {
    connection.current?.send({ type: "quiz:leave" });
    connection.current?.close();
    connection.current = null;
    setState(initialQuizState);
    setStatus("idle");
    reported.current = { question: "", round: false };
  };

  // Ответы и итог раунда попадают в обычную систему наград: Импульс, навыки, серия.
  useEffect(() => {
    if (state.phase === "reveal" && state.question && state.reveal && reported.current.question !== state.question.id + state.index) {
      reported.current.question = state.question.id + state.index;
      const mine = state.reveal.results.find((item) => item.playerId === state.you);
      if (mine && mine.choice !== null) {
        window.dispatchEvent(new CustomEvent("physics:answer", {
          detail: { source: `quiz-room-${state.mode}`, questionId: state.question.id, skill: state.question.skill, correct: mine.correct },
        }));
      }
    }
    if (state.phase === "finished" && !reported.current.round) {
      reported.current.round = true;
      const me = state.ranking.find((item) => item.id === state.you);
      window.dispatchEvent(new CustomEvent("physics:round-complete", {
        detail: { source: `quiz-room-${state.mode}`, correct: me?.correct ?? 0, total: state.total },
      }));
    }
  }, [state]);

  const answer = (index: number) => {
    if (state.phase !== "question" || state.myChoice !== null) return;
    setState((current) => ({ ...current, myChoice: index }));
    send({ type: "quiz:answer", questionIndex: state.index, answerIndex: index });
  };

  const isHost = state.hostId === state.you;
  const left = secondsLeft(state, now);
  const link = useMemo(() => {
    if (typeof window === "undefined" || !state.code) return "";
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set("code", state.code);
    if (signalUrl) url.searchParams.set("signal", signalUrl);
    return url.toString();
  }, [state.code, signalUrl]);
  const [copied, setCopied] = useState(false);
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setProblem("Не удалось скопировать ссылку: выделите и скопируйте её вручную.");
    }
  };

  const notice = (problem || state.error) && <p className="room-error" role="alert">{problem || state.error}</p>;

  if (state.phase === "idle") {
    return (
      <div className="quiz-room">
        <section className="quiz-card">
          <p className="eyebrow">Живая комната</p>
          <h1>Квиз с друзьями</h1>
          <p className="panel-text">
            Все отвечают на одни и те же вопросы одновременно. «Блиц» — каждый сам за себя, быстрее ответил — больше очков.
            «Команда» — общий счёт, верные ответы друзей складываются.
          </p>

          <div className="mode-switch" role="group" aria-label="Режим игры">
            <button type="button" className={mode === "blitz" ? "is-active" : ""} onClick={() => setMode("blitz")}>Блиц</button>
            <button type="button" className={mode === "coop" ? "is-active" : ""} onClick={() => setMode("coop")}>Команда</button>
          </div>

          <div className="quiz-actions">
            {canCreate ? (
              <button className="primary-button" type="button" disabled={status === "connecting"} onClick={create}>Создать комнату <span>→</span></button>
            ) : (
              <p className="sheet-lock quiz-lock">
                <strong>{FEATURE_LABELS.custom_quiz_rooms.title}</strong>
                {FEATURE_LABELS.custom_quiz_rooms.text} Присоединиться к чужой комнате можно бесплатно.
              </p>
            )}
          </div>

          <form className="quiz-join" onSubmit={(event) => { event.preventDefault(); join(); }}>
            <label>
              <span>Код комнаты</span>
              <input value={codeInput} onChange={(event) => setCodeInput(event.target.value.toUpperCase().slice(0, 5))} placeholder="ABCDE" maxLength={5} autoCapitalize="characters" autoComplete="off" />
            </label>
            <button className="secondary-button" type="submit" disabled={codeInput.length < 5 || status === "connecting"}>Войти</button>
          </form>

          <details className="quiz-server">
            <summary>Адрес сервера комнат</summary>
            <input type="url" value={signalUrl} onChange={(event) => setSignalUrl(event.target.value)} placeholder="wss://…" autoComplete="off" />
            <p className="panel-text small">Для локальной проверки запусти <code>npm run signal</code> — сервер слушает порт 8787.</p>
          </details>
          {notice}
          <p className="panel-text small">Играешь как «{player.profile.displayName}». Имя и аватар меняются <a href={`${base}profile/`}>в профиле</a>.</p>
        </section>
      </div>
    );
  }

  if (state.phase === "lobby") {
    return (
      <div className="quiz-room">
        <section className="quiz-card">
          <p className="eyebrow">{state.mode === "coop" ? "Команда" : "Блиц"} · лобби</p>
          <h1 className="quiz-code">{state.code}</h1>
          <div className="quiz-share">
            <button className="secondary-button" type="button" onClick={copyLink}>{copied ? "Скопировано" : "Скопировать ссылку"}</button>
          </div>
          <ul className="quiz-players" aria-label="Игроки">
            {state.players.map((item) => <PlayerBadge key={item.id} player={item} you={item.id === state.you} host={item.id === state.hostId} />)}
          </ul>
          {isHost ? (
            <button className="primary-button" type="button" onClick={() => send({ type: "quiz:start" })}>Начать игру <span>→</span></button>
          ) : (
            <p className="panel-text">Ждём, пока ведущий начнёт игру…</p>
          )}
          <button className="secondary-button" type="button" onClick={leave}>Выйти</button>
          {notice}
        </section>
      </div>
    );
  }

  if (state.phase === "finished") {
    const me = state.ranking.findIndex((item) => item.id === state.you);
    return (
      <div className="quiz-room">
        <section className="quiz-card">
          <p className="eyebrow">Игра окончена</p>
          <h1>{state.mode === "coop" ? `Команда: ${state.ranking[0]?.score ?? 0} очк.` : me === 0 ? "Ты победил!" : `Твоё место — ${me + 1}`}</h1>
          <ol className="quiz-ranking">
            {state.ranking.map((item, index) => (
              <li key={item.id} className={item.id === state.you ? "is-you" : ""}>
                <b>{index + 1}</b>
                <AvatarRenderer config={avatarOf(item)} size={40} shape="circle" label={item.name} />
                <span>{item.name}</span>
                <em>{state.mode === "coop" ? `${item.correct}/${state.total}` : `${item.score}`}</em>
              </li>
            ))}
          </ol>
          <button className="primary-button" type="button" onClick={leave}>Новая игра <span>→</span></button>
        </section>
      </div>
    );
  }

  const question = state.question!;
  const reveal = state.reveal;
  const myResult = reveal?.results.find((item) => item.playerId === state.you);
  const resultOf = (id: string) => reveal?.results.find((item) => item.playerId === id);

  return (
    <div className="quiz-room">
      <section className="quiz-card">
        <header className="quiz-head">
          <span>Вопрос {state.index + 1} из {state.total}</span>
          {state.phase === "question" && <b className={left <= 5 ? "is-urgent" : ""}>{left} с</b>}
        </header>
        <div className="meter" aria-hidden="true">
          <i style={{ width: `${state.phase === "question" ? (left / state.seconds) * 100 : 0}%`, transition: "width 250ms linear" }} />
        </div>
        <p className="daily-skill">{question.skill}</p>
        {question.formula && <p className="daily-formula">{question.formula}</p>}
        <h2 className="quiz-prompt">{question.prompt}</h2>
        <div className="daily-options">
          {question.options.map((option, index) => {
            const isAnswer = reveal && index === reveal.answer;
            const isWrong = reveal && state.myChoice === index && index !== reveal.answer;
            const isMine = !reveal && state.myChoice === index;
            return (
              <button
                key={option}
                type="button"
                className={isAnswer ? "correct" : isWrong ? "wrong" : isMine ? "is-picked" : ""}
                disabled={state.phase !== "question" || state.myChoice !== null}
                onClick={() => answer(index)}
              >
                <span>{LETTERS[index]}</span>{option}
              </button>
            );
          })}
        </div>

        {reveal && (
          <div className="daily-feedback" role="status">
            <strong>
              {myResult?.choice === null ? "Время вышло" : myResult?.correct ? `Верно${state.mode === "blitz" ? ` · +${myResult.points}` : ""}` : "Не угадал"}
            </strong>
            <p>{reveal.explanation}</p>
            {state.mode === "coop" && <p>Команда ответила верно: {reveal.teamCorrect} из {state.players.length}.</p>}
          </div>
        )}

        <ul className="quiz-players is-compact" aria-label="Игроки">
          {state.players.map((item) => {
            const result = resultOf(item.id);
            const marker = reveal ? (result?.choice === null ? undefined : result?.correct ? "right" : "wrong") : state.answered.includes(item.id) ? "answered" : undefined;
            return <PlayerBadge key={item.id} player={item} you={item.id === state.you} host={item.id === state.hostId} status={marker} />;
          })}
        </ul>
        {notice}
      </section>
    </div>
  );
}
