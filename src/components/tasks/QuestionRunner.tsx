import { useEffect, useRef } from "react";
import { mountRunner } from "../../lib/assessment/runner.ts";
import type { QuestionItem } from "../../types/assessment.ts";

/**
 * Разметка вопроса для `mountRunner`.
 * `solo` — как в банке: проверка, «дальше», экран итога.
 * `hosted` — только условие и поле ответа; листание снаружи.
 */
export function QuestionRunner({
  question,
  trainerId,
  context,
  base,
  mode,
  onClose,
}: {
  question: QuestionItem;
  trainerId: string;
  context: string;
  base: string;
  mode: "solo" | "hosted";
  onClose?: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const hosted = mode === "hosted";

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    return mountRunner(node, { trainerId, context, base, questions: [question] });
  }, [base, context, question, trainerId]);

  return (
    <div ref={root} className="question-trainer bank-task-player" data-question-trainer={trainerId}>
      {!hosted && (
        <div className="trainer-progress" role="progressbar" aria-label="Прогресс" data-progress-bar>
          <span data-progress />
        </div>
      )}
      <div className="question-shell">
        <div className="question-topline">
          {!hosted && <span className="question-counter" data-question-number>01 / 01</span>}
          <span className="question-timer" data-timer hidden />
        </div>
        <div className="question-body">
          <div className="question-stage">
            {!hosted && <p className="question-skill" data-skill />}
            <div className="question-visual" data-visual hidden />
            <p className="question-formula" data-formula hidden />
            <p className="visual-need" data-visual-need hidden />
            <h2 data-prompt />
            <div className="answer-area" data-answer-area />
          </div>
        </div>
        <div className="question-bar">
          {!hosted && <button className="secondary-button" type="button" data-skip>Пропустить</button>}
          <button className="question-help" type="button" data-help hidden aria-haspopup="dialog" aria-label="Показать подсказку" title="Показать подсказку">?</button>
          <div className="question-bar-right">
            <span className="question-check-slot" data-check-slot />
            {!hosted && <button className="primary-button" type="button" data-next hidden>Дальше <span>→</span></button>}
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
      {!hosted && (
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
      )}
    </div>
  );
}
