import { useMemo } from "react";
import { bankItemToQuestion } from "../../lib/bank/convert.ts";
import type { BankItem } from "../../lib/bank/types.ts";
import { boardTaskHref } from "../../data/boardTasks.ts";
import { QuestionRunner } from "./QuestionRunner.tsx";

/**
 * Решение задачи прямо в окне банка. Вопрос идёт через общий `QuestionRunner`;
 * заголовок и закрытие живут в рамке окна.
 */
export function TaskPlayer({ item, base, onClose }: { item: BankItem; base: string; onClose: () => void }) {
  const question = useMemo(() => (item.kind === "board" ? null : bankItemToQuestion(item)), [item]);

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
    <QuestionRunner
      question={question}
      trainerId={`bank-${item.id}`}
      context="bank"
      base={base}
      mode="solo"
      onClose={onClose}
    />
  );
}
