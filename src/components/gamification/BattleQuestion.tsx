import { useEffect, useRef, useState } from "react";
import { optionIdOf } from "../../lib/assessment/grading.ts";
import { FEEDBACK_AUTO_MS, remainingMs, type RoundFlow } from "../../lib/battle/flow.ts";

const LETTERS = ["А", "Б", "В", "Г", "Д"];

/** Текущее время с шагом `stepMs`, пока `active`: нужно для таймера и полосы времени. */
function useNow(active: boolean, stepMs = 100): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), stepMs);
    return () => window.clearInterval(timer);
  }, [active, stepMs]);
  return now;
}

interface Props {
  flow: RoundFlow;
  offsetMs: number;
  error: string;
  onSubmit: (response: string) => void;
  onNext: () => void;
  onRetry: () => void;
}

/**
 * Один вопрос раунда на весь экран: условие, ответ и разбор. Вся высота — flex-колонка: условие
 * прокручивается внутри, кнопка действия всегда видна. Время идёт по серверному дедлайну.
 */
export function BattleQuestion({ flow, offsetMs, error, onSubmit, onNext, onRetry }: Props) {
  const question = flow.round.questions[flow.index];
  const verdict = flow.verdicts[flow.index];
  const [selected, setSelected] = useState<number | null>(null);
  const [text, setText] = useState("");
  const expiredFor = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const timing = flow.phase === "answering";
  const now = useNow(timing);
  const left = remainingMs(flow.deadlineMs, offsetMs, now);
  const limitMs = question.limitSec * 1000;
  const answerNow = question.kind === "single" ? (selected === null ? "" : optionIdOf(selected)) : text.trim();

  useEffect(() => {
    setSelected(null);
    setText("");
    expiredFor.current = null;
  }, [flow.index, flow.round.round]);

  // Время вышло: отправляем то, что успели выбрать или ввести.
  useEffect(() => {
    if (!timing || flow.deadlineMs === null || left > 0 || expiredFor.current === flow.index) return;
    expiredFor.current = flow.index;
    onSubmit(answerNow);
  }, [timing, left, flow.deadlineMs, flow.index, answerNow, onSubmit]);

  // После верного ответа следующий вопрос открывается сам: игра не должна стоять.
  useEffect(() => {
    if (flow.phase !== "feedback" || !verdict?.correct) return;
    const timer = window.setTimeout(onNext, FEEDBACK_AUTO_MS.correct);
    return () => window.clearTimeout(timer);
  }, [flow.phase, flow.index, verdict?.correct, onNext]);

  useEffect(() => {
    if (flow.phase === "answering" && question.kind === "number") inputRef.current?.focus({ preventScroll: true });
  }, [flow.phase, flow.index, question.kind]);

  const canAnswer = flow.phase === "answering";
  const canSubmit = canAnswer && answerNow !== "";
  const correctIndex = verdict && question.options ? question.options.indexOf(verdict.correctText) : -1;
  const urgent = timing && left <= 5000;
  const fraction = timing && limitMs > 0 ? Math.min(1, left / limitMs) : flow.phase === "feedback" ? 0 : 1;
  const last = flow.index === flow.round.questions.length - 1;
  const total = flow.round.questions.length;

  return (
    <div className="battle-question" data-phase={flow.phase}>
      <div className={`battle-timer${urgent ? " is-urgent" : ""}`} role="timer" aria-label="Оставшееся время">
        <span className="battle-timer-bar" style={{ transform: `scaleX(${fraction})` }} />
      </div>
      <div className="battle-qhead">
        <span className="battle-dots" aria-label={`Вопрос ${flow.index + 1} из ${total}`}>
          {flow.round.questions.map((_, index) => {
            const done = flow.verdicts[index];
            return <i key={index} className={done ? (done.correct ? "is-right" : "is-wrong") : index === flow.index ? "is-now" : ""} />;
          })}
        </span>
        <span className="battle-skill">{question.skill}</span>
        <b className={`battle-seconds${urgent ? " is-urgent" : ""}`} aria-hidden={!timing}>
          {timing ? Math.ceil(left / 1000) : flow.phase === "feedback" ? "" : question.limitSec}
        </b>
      </div>

      <div className="battle-qbody">
        <h2 className="battle-prompt">{question.prompt}</h2>
        {question.formula && <p className="battle-formula">{question.formula}</p>}

        {question.kind === "single" ? (
          <div className="battle-options" role="group" aria-label="Варианты ответа">
            {(question.options ?? []).map((option, index) => {
              const className = [
                selected === index ? "is-picked" : "",
                flow.phase === "feedback" && correctIndex === index ? "correct" : "",
                flow.phase === "feedback" && selected === index && correctIndex !== index ? "wrong" : "",
              ].filter(Boolean).join(" ");
              return (
                <button key={index} type="button" className={className} aria-pressed={selected === index} disabled={!canAnswer} onClick={() => setSelected(index)}>
                  <span>{LETTERS[index] ?? index + 1}</span> {option}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="battle-number">
            <label>
              <span>Ваш ответ{question.unit ? `, ${question.unit}` : ""}</span>
              <input
                ref={inputRef}
                type="text"
                inputMode="decimal"
                enterKeyHint="done"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                value={text}
                disabled={!canAnswer}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && canSubmit) onSubmit(answerNow);
                }}
                onFocus={(event) => event.currentTarget.scrollIntoView({ block: "center" })}
              />
            </label>
            {question.format && <p className="battle-format">{question.format}</p>}
            {flow.phase === "feedback" && verdict && !verdict.correct && !verdict.timedOut && flow.responses[flow.index] && (
              <p className="battle-your">Вы ввели: {flow.responses[flow.index]}</p>
            )}
          </div>
        )}

        {flow.phase === "feedback" && verdict && (
          <div className={`battle-feedback ${verdict.correct ? "is-right" : "is-wrong"}`} role="status">
            <strong>{verdict.correct ? "Верно!" : verdict.timedOut ? "Время вышло" : "Не совсем"}</strong>
            {!verdict.correct && <p>Правильный ответ: <b>{verdict.correctText}</b></p>}
            {verdict.explanation && <p>{verdict.explanation}</p>}
          </div>
        )}
        {error && <p className="room-error" role="alert">{error}</p>}
      </div>

      <div className="battle-qfoot">
        {error && (flow.phase === "ready" || flow.phase === "submitting") ? (
          <button className="primary-button" type="button" onClick={onRetry}>Повторить</button>
        ) : flow.phase === "feedback" ? (
          <button className="primary-button" type="button" onClick={onNext}>{last ? "Итог раунда" : "Дальше"}</button>
        ) : (
          <button className="primary-button" type="button" disabled={!canSubmit} onClick={() => onSubmit(answerNow)}>
            {flow.phase === "submitting" ? "Проверяем…" : flow.phase === "opening" || flow.phase === "ready" ? "Готовим вопрос…" : "Ответить"}
          </button>
        )}
      </div>
    </div>
  );
}
