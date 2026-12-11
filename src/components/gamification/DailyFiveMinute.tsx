import { useEffect, useMemo, useState } from "react";
import { graphNodeById, graphNodes } from "../../data/intensiveGraph.ts";
import { singleById, singleQuestions } from "../../lib/bank/published.ts";
import { generateFiveMinute } from "../../lib/gamification/dailyGenerator.ts";
import { dailyQuests, ECONOMY, streakStatus } from "../../lib/gamification/economy.ts";
import { hasFeatureAccess, resolveEntitlementConfig } from "../../lib/gamification/entitlements.ts";
import { computeNodeStatuses, currentNodeIds } from "../../lib/gamification/graph.ts";
import { FlameIcon } from "./PlayerHud.tsx";
import { usePlayer, usePlayerStore } from "./usePlayer.ts";
import { Currency } from "./Currency.tsx";

/** Вопросы, которым нужна иллюстрация, в быстрой пятиминутке не используем. */
const dailyBank = singleQuestions.filter((question) => !question.visual);

const LETTERS = ["А", "Б", "В", "Г", "Д"];

interface Feedback {
  questionId: string;
  selected: number;
}

export default function DailyFiveMinute({ base }: { base: string }) {
  const player = usePlayer();
  const store = usePlayerStore();
  const [mounted, setMounted] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  useEffect(() => setMounted(true), []);

  const now = store.now();
  const config = resolveEntitlementConfig();
  const fullAccess = hasFeatureAccess(player.profile, "intensive_full_graph", config, now);
  const statuses = useMemo(
    () => computeNodeStatuses(player.progress, fullAccess, now),
    // Состояние меняется только через стор; дата обновляется при каждом изменении.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [player.progress, fullAccess],
  );
  const currentNodes = useMemo(() => currentNodeIds(statuses), [statuses]);
  const quests = dailyQuests(player.progress);
  const streak = streakStatus(player.progress, now);
  const five = player.progress.daily.fiveMinute;
  const currentTitle = graphNodeById.get(currentNodes[0] ?? "")?.title;

  if (!mounted) {
    return <section className="daily-card is-placeholder" aria-busy="true" aria-label="Пятиминутка дня" />;
  }

  const start = () => {
    const allowed = graphNodes
      .filter((node) => ["available", "completed", "needs_refresh"].includes(statuses[node.id]))
      .map((node) => node.id);
    const ids = generateFiveMinute({ bank: dailyBank, state: player, now, currentNodes, allowedNodes: allowed });
    store.startFiveMinute(ids);
    setFeedback(null);
  };

  const answered = five ? five.questionIds.filter((id) => id in five.results).length : 0;
  const total = ECONOMY.fiveMinute.questions;
  const nextId = five?.questionIds.find((id) => !(id in five.results));
  const shownId = feedback?.questionId ?? nextId;
  const question = shownId ? singleById.get(shownId) : undefined;
  const finished = Boolean(five?.rewarded) && !feedback;
  const rightAnswers = five ? five.questionIds.filter((id) => five.results[id]).length : 0;

  const choose = (index: number) => {
    if (!question || feedback) return;
    setFeedback({ questionId: question.id, selected: index });
    store.recordAnswer({ source: "daily", questionId: question.id, skill: question.skill, correct: index === question.answer });
  };

  return (
    <section className="daily-card" aria-label="Пятиминутка дня">
      <header className="daily-head">
        <div>
          <p className="eyebrow">Для тебя сегодня</p>
          <h2>Пятиминутка дня</h2>
        </div>
        <div className={`daily-streak is-${streak.state}`} title="Серия дней">
          <FlameIcon />
          <b>{streak.current}</b>
          <span>дн.</span>
        </div>
      </header>

      {!five && (
        <div className="daily-start">
          <p>
            Пять коротких вопросов под твой уровень: разогрев, повторение слабых мест и {currentTitle ? <>тема «{currentTitle}»</> : "текущая тема"}.
            Займёт около трёх минут.
          </p>
          <button className="primary-button" type="button" onClick={start}>Начать <span>→</span></button>
        </div>
      )}

      {five && question && !finished && (
        <div className="daily-question">
          <div className="daily-dots" aria-label={`Вопрос ${Math.min(answered + (feedback ? 0 : 1), total)} из ${total}`}>
            {five.questionIds.map((id) => (
              <i key={id} className={id in five.results ? (five.results[id] ? "is-right" : "is-wrong") : id === shownId ? "is-current" : ""} />
            ))}
          </div>
          <p className="daily-skill">{question.skill}</p>
          {question.formula && <p className="daily-formula">{question.formula}</p>}
          <h3>{question.prompt}</h3>
          <div className="daily-options">
            {question.options.map((option, index) => {
              const isAnswer = feedback && index === question.answer;
              const isWrong = feedback && feedback.selected === index && index !== question.answer;
              return (
                <button
                  key={option}
                  type="button"
                  className={isAnswer ? "correct" : isWrong ? "wrong" : ""}
                  disabled={Boolean(feedback)}
                  onClick={() => choose(index)}
                >
                  <span>{LETTERS[index]}</span>{option}
                </button>
              );
            })}
          </div>
          {feedback && (
            <div className="daily-feedback">
              <strong>{feedback.selected === question.answer ? "Верно" : "Проверь рассуждение"}</strong>
              <p>{question.explanation}</p>
              <button className="primary-button" type="button" onClick={() => setFeedback(null)}>
                {answered >= total ? "Завершить" : "Дальше"} <span>→</span>
              </button>
            </div>
          )}
        </div>
      )}

      {five && finished && (
        <div className="daily-finish">
          <p className="daily-score"><b>{rightAnswers}</b> из {total}</p>
          <p>
            {rightAnswers === total
              ? "Чистый результат! Награда начислена. Возвращайся завтра, чтобы не потерять серию."
              : "Готово. Ошибки вернутся в повторении через день, три и неделю — так навык закрепляется надёжнее."}
          </p>
          <a className="secondary-button" href={`${base}intensive/`}>Открыть карту подготовки</a>
        </div>
      )}

      <ul className="daily-quests" aria-label="Задания дня">
        {quests.map((quest) => (
          <li key={quest.id} className={quest.done ? "is-done" : ""}>
            <span className="quest-title">{quest.title}</span>
            <span className="quest-meter" aria-hidden="true"><i style={{ width: `${(quest.progress / quest.goal) * 100}%` }} /></span>
            <span className="quest-reward">{quest.done ? "Готово" : <>{quest.progress}/{quest.goal} · <Currency kind="lumens" amount={quest.rewardLumens} sign /></>}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
