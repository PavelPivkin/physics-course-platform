import { useEffect, useMemo, useRef } from "react";
import { mountRunner } from "../../lib/assessment/runner.ts";
import { bankItemToQuestion } from "../../lib/bank/convert.ts";
import type { BankItem } from "../../lib/bank/types.ts";
import { boardTaskHref } from "../../data/boardTasks.ts";

/**
 * Решение задачи прямо в окне банка. Разметка совпадает с `QuestionTrainer.astro`, чтобы раннер и стили были общими;
 * заголовок и закрытие живут в рамке окна, поэтому верхняя строка тренажёра здесь скрыта (`.bank-task-player`).
 */
export function TaskPlayer({ item, base, onClose }: { item: BankItem; base: string; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const question = useMemo(() => (item.kind === "board" ? null : bankItemToQuestion(item)), [item]);

  useEffect(() => {
    const node = root.current;
    if (!node || !question) return;
    mountRunner(node, {
      trainerId: `bank-${item.id}`,
      context: "bank",
      base,
      questions: [question],
    });
  }, [item.id, base, question]);

  if (item.kind === "board") {
    const canBoard = Boolean(item.sceneKind);
    return (
      <div className="grid gap-5">
        <p className="whitespace-pre-wrap text-base leading-relaxed">{item.statement}</p>
        {canBoard ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <a className="btn btn-primary" href={`${base}${boardTaskHref(item.id, "guided")}`}>Решать с подсказками</a>
            <a className="btn btn-outline" href={`${base}${boardTaskHref(item.id, "template")}`}>Решать без подсказок</a>
          </div>
        ) : (
          <div className="alert" role="status"><span>Эту задачу пока нельзя открыть на доске: нет подготовленной сцены.</span></div>
        )}
      </div>
    );
  }

  if (!question) return <p>Этот тип пока нельзя пройти здесь.</p>;

  return (
    <div ref={root} className="question-trainer bank-task-player" data-question-trainer={`bank-${item.id}`}>
      <div className="trainer-progress" role="progressbar" aria-label="Прогресс" data-progress-bar>
        <span data-progress />
      </div>
      <div className="question-shell">
        <div className="question-topline">
          <span className="question-counter" data-question-number>01 / 01</span>
          <span className="question-timer" data-timer hidden />
        </div>
        <div className="question-body">
          <div className="question-stage">
            <p className="question-skill" data-skill />
            <div className="question-visual" data-visual hidden />
            <p className="question-formula" data-formula hidden />
            <p className="visual-need" data-visual-need hidden />
            <h2 data-prompt />
            <div className="answer-area" data-answer-area />
          </div>
        </div>
        <div className="question-bar">
          <button className="secondary-button" type="button" data-skip>Пропустить</button>
          <button className="question-help" type="button" data-help hidden aria-haspopup="dialog" aria-label="Показать подсказку" title="Показать подсказку">?</button>
          <div className="question-bar-right">
            <span className="question-check-slot" data-check-slot />
            <button className="primary-button" type="button" data-next hidden>Дальше <span>→</span></button>
          </div>
        </div>
      </div>
      <dialog className="question-dialog" data-help-dialog>
        <form method="dialog">
          <p className="eyebrow" data-help-label>Подсказка</p>
          <p className="feedback-correct" data-correct-answer hidden />
          <p className="help-text" data-explanation />
          <a className="theory-link" data-feedback-theory target="_blank" rel="noopener" hidden>Вспомнить модель в теории →</a>
          <button className="primary-button" type="submit">Понятно</button>
        </form>
      </dialog>
      <div className="trainer-finish" data-finish hidden>
        <p className="eyebrow">Готово</p>
        <h2><span data-final-score /> / <span data-final-total>1</span></h2>
        <p data-final-message />
        <div data-final-skills />
        <div className="trainer-finish-actions">
          <button className="secondary-button" type="button" data-restart>Ещё раз</button>
          <a className="secondary-button" data-final-theory hidden>Теория по теме</a>
          <button className="primary-button" type="button" onClick={onClose}>К списку</button>
        </div>
      </div>
    </div>
  );
}
