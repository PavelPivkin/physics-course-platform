import { useEffect, useRef, useState } from "react";
import type { Duel, DuelAnswer, DuelQuestion, DuelResult } from "../../types/social.ts";
import { AuthGate } from "./AccountPanel.tsx";
import { Currency } from "./Currency.tsx";
import { ProfileTabs, useLoad } from "./socialShared.tsx";
import { useAccount } from "./useAccount.ts";

const LETTERS = ["А", "Б", "В", "Г", "Д"];
const MAX_QUESTION_MS = 60_000;

function hoursLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "время вышло";
  const hours = Math.ceil(ms / 3_600_000);
  return hours >= 24 ? `ещё ${Math.floor(hours / 24)} дн.` : `ещё ${hours} ч`;
}

function verdictLabel(duel: Duel): string {
  if (duel.winner === "me") return "Победа";
  if (duel.winner === "them") return "Поражение";
  return "Ничья";
}

interface PlayProps {
  duel: Duel;
  onSubmit: (answers: DuelAnswer[]) => Promise<DuelResult>;
  onClose: () => void;
}

/** Прохождение дуэли: те же вопросы, что и у соперника; правильность и время считает сервер. */
function DuelPlay({ duel, onSubmit, onClose }: PlayProps) {
  const questions: DuelQuestion[] = duel.questions ?? [];
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [answers, setAnswers] = useState<DuelAnswer[]>([]);
  const [result, setResult] = useState<DuelResult | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const shownAt = useRef(performance.now());

  useEffect(() => {
    shownAt.current = performance.now();
    setPicked(null);
  }, [index]);

  const question = questions[index];
  const last = index === questions.length - 1;

  const pick = (optionIndex: number) => {
    if (picked !== null) return;
    setPicked(optionIndex);
  };

  const submit = async (all: DuelAnswer[]) => {
    setSending(true);
    setError("");
    try {
      setResult(await onSubmit(all));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось отправить ответы");
    } finally {
      setSending(false);
    }
  };

  const next = () => {
    if (picked === null || !question) return;
    const ms = Math.min(MAX_QUESTION_MS, Math.max(0, Math.round(performance.now() - shownAt.current)));
    const all = [...answers, { questionId: question.id, answerIndex: picked, ms }];
    setAnswers(all);
    if (last) void submit(all);
    else setIndex(index + 1);
  };

  if (result) {
    return (
      <section className="social-card duel-play" aria-label="Итог дуэли">
        {result.finished ? (
          <>
            <p className="eyebrow">Дуэль завершена</p>
            <h2 className={`duel-verdict is-${result.winner}`}>{result.winner === "me" ? "Победа!" : result.winner === "them" ? "В этот раз соперник быстрее" : "Ничья"}</h2>
            <p className="social-lead">Ваш результат: {result.myCorrect} из {questions.length}. Соперник: {result.theirCorrect} из {questions.length}. При равенстве побеждает тот, кто ответил быстрее.</p>
          </>
        ) : (
          <>
            <p className="eyebrow">Ответы отправлены</p>
            <h2>Вы набрали {result.myCorrect} из {questions.length}</h2>
            <p className="social-lead">Соперник ещё не ответил. Итог придёт в бота, а здесь появится в списке дуэлей.</p>
          </>
        )}
        <button className="primary-button" type="button" onClick={onClose}>К списку дуэлей</button>
      </section>
    );
  }

  if (!question) {
    return (
      <section className="social-card duel-play">
        <p className="social-empty">В этой дуэли нет вопросов.</p>
        <button className="secondary-button" type="button" onClick={onClose}>Назад</button>
      </section>
    );
  }

  return (
    <section className="social-card duel-play" aria-label={`Дуэль с ${duel.opponentName}`}>
      <div className="quiz-head">
        <span>Дуэль с {duel.opponentName}</span>
        <span>Вопрос <b>{index + 1}</b> / {questions.length}</span>
      </div>
      {question.skill && <p className="daily-skill">{question.skill}</p>}
      <h2 className="quiz-prompt">{question.prompt}</h2>
      {question.formula && <p className="daily-formula">{question.formula}</p>}
      <div className="daily-options" role="group" aria-label="Варианты ответа">
        {(question.options ?? []).map((option, optionIndex) => (
          <button key={optionIndex} type="button" className={picked === optionIndex ? "is-picked" : ""} aria-pressed={picked === optionIndex} disabled={sending} onClick={() => pick(optionIndex)}>
            <span>{LETTERS[optionIndex] ?? optionIndex + 1}</span> {option}
          </button>
        ))}
      </div>
      {error && <p className="room-error" role="alert">{error}</p>}
      <div className="quiz-actions">
        <button className="primary-button" type="button" disabled={picked === null || sending} onClick={next}>
          {sending ? "Отправляем…" : last ? "Отправить ответы" : "Дальше"}
        </button>
        <button className="secondary-button" type="button" disabled={sending} onClick={onClose}>Выйти без ответа</button>
      </div>
      <p className="social-hint">Правильность не показываем до конца: так честнее для обоих. Время ответа тоже учитывается.</p>
    </section>
  );
}

function DuelRow({ duel, action }: { duel: Duel; action?: { label: string; onClick: () => void } }) {
  return (
    <li className="duel-row">
      <div className="duel-main">
        <strong>{duel.opponentName}</strong>
        <p className="friend-meta">
          {duel.status === "finished" && (
            <>
              <span className={`social-chip is-${duel.winner}`}>{verdictLabel(duel)}</span>
              <span>{duel.myCorrect ?? 0} : {duel.theirCorrect ?? 0}</span>
            </>
          )}
          {duel.status === "open" && duel.mySubmitted && <span>Ваш результат: {duel.myCorrect}. Ждём соперника, {hoursLeft(duel.expiresAt)}.</span>}
          {duel.status === "open" && !duel.mySubmitted && <span>Ждёт вашего ответа, {hoursLeft(duel.expiresAt)}.</span>}
          {duel.status === "expired" && <span>Не состоялась: время вышло.</span>}
        </p>
      </div>
      {action && <button className="primary-button" type="button" onClick={action.onClick}>{action.label}</button>}
    </li>
  );
}

function DuelsContent({ base }: { base: string }) {
  const { account, state } = useAccount();
  const api = account.client!;
  const list = useLoad(() => api.duels().then((result) => result.duels), 15_000);
  const [playing, setPlaying] = useState<Duel | null>(null);
  const [problem, setProblem] = useState("");
  const autoPlay = useRef(new URLSearchParams(window.location.search).get("play"));

  const duels = list.data ?? [];

  useEffect(() => {
    if (!autoPlay.current || !list.data) return;
    const target = list.data.find((duel) => duel.id === autoPlay.current && duel.questions);
    autoPlay.current = null;
    if (target) setPlaying(target);
    const url = new URL(window.location.href);
    url.searchParams.delete("play");
    window.history.replaceState({}, "", url.toString());
  }, [list.data]);

  const challengeFromBot = async () => {
    setProblem("");
    try {
      await api.devChallenge();
      await list.reload();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось создать вызов");
    }
  };

  const submit = async (duel: Duel, answers: DuelAnswer[]) => {
    const result = await api.submitDuel(duel.id, answers);
    void account.refreshState();
    return result;
  };

  if (playing) {
    return (
      <DuelPlay
        key={playing.id}
        duel={playing}
        onSubmit={(answers) => submit(playing, answers)}
        onClose={() => {
          setPlaying(null);
          void list.reload();
        }}
      />
    );
  }

  const waitingMe = duels.filter((duel) => duel.status === "open" && !duel.mySubmitted);
  const waitingThem = duels.filter((duel) => duel.status === "open" && duel.mySubmitted);
  const done = duels.filter((duel) => duel.status === "finished");

  return (
    <>
      <section className="social-card" aria-label="Правила дуэли">
        <h2>Как работает дуэль</h2>
        <p className="social-lead">Вы и друг отвечаете на одни и те же 5 вопросов, когда вам удобно: в течение 24 часов. Побеждает тот, кто ответил правильнее, а при равенстве — быстрее. За победу — <Currency kind="lumens" amount={10} />.</p>
        <div className="quiz-actions">
          <a className="primary-button" href={`${base}friends/`}>Выбрать соперника среди друзей</a>
          {state.dev && (
            <button className="secondary-button" type="button" onClick={() => void challengeFromBot()} title="Режим разработки: бот-друг вызывает вас на дуэль">
              Бот вызывает меня
            </button>
          )}
        </div>
        {problem && <p className="room-error" role="alert">{problem}</p>}
      </section>

      {list.loading && <p className="social-empty" role="status">Загружаем…</p>}
      {list.error && <p className="room-error" role="alert">{list.error}</p>}

      {waitingMe.length > 0 && (
        <section className="social-card" aria-label="Ждут вашего ответа">
          <h2>Ждут вашего ответа</h2>
          <ul className="duel-list">
            {waitingMe.map((duel) => (
              <DuelRow key={duel.id} duel={duel} action={{ label: "Играть", onClick: () => setPlaying(duel) }} />
            ))}
          </ul>
        </section>
      )}

      {waitingThem.length > 0 && (
        <section className="social-card" aria-label="Ждём соперника">
          <h2>Ждём соперника</h2>
          <ul className="duel-list">{waitingThem.map((duel) => <DuelRow key={duel.id} duel={duel} />)}</ul>
        </section>
      )}

      {done.length > 0 && (
        <section className="social-card" aria-label="Завершённые дуэли">
          <h2>Завершённые</h2>
          <ul className="duel-list">{done.map((duel) => <DuelRow key={duel.id} duel={duel} />)}</ul>
        </section>
      )}

      {!list.loading && !list.error && !duels.length && <p className="social-empty">Дуэлей пока нет. Вызовите друга: это занимает пару минут.</p>}
    </>
  );
}

export default function DuelsPage({ base }: { base: string }) {
  return (
    <div className="social-page">
      <ProfileTabs base={base} active="duels" />
      <header className="social-head">
        <h1>Дуэли</h1>
      </header>
      <AuthGate title="Войдите, чтобы играть дуэли">
        <DuelsContent base={base} />
      </AuthGate>
    </div>
  );
}
