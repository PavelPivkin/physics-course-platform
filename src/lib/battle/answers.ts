import type { QuestionItem } from "../../types/assessment.ts";
import type { BattleQuestionPublic } from "../../types/battle.ts";
import { BASE_INSTANCE, instantiateQuestion } from "../assessment/grading.ts";
import { timeLimitSec } from "./rules.ts";

/** Читаемый верный ответ для разбора ошибки (тест и число; остальные механики в квиз не попадают). */
export function correctText(question: QuestionItem): string {
  if (question.kind === "single") return question.options[question.answer] ?? "";
  if (question.kind === "number") return `${String(question.value).replace(".", ",")}${question.unit ? ` ${question.unit}` : ""}`;
  return "";
}

/** Публичный вид вопроса: без верного ответа и объяснения. */
export function publicQuestion(question: QuestionItem, index: number, instanceId: string = BASE_INSTANCE): BattleQuestionPublic | null {
  const item = instantiateQuestion(question, instanceId);
  if (item.kind !== "single" && item.kind !== "number") return null;
  return {
    index,
    id: item.id,
    instanceId,
    kind: item.kind,
    skill: item.skill,
    prompt: item.prompt,
    formula: item.formula ?? null,
    options: item.kind === "single" ? item.options : null,
    unit: item.kind === "number" ? item.unit ?? null : null,
    format: item.kind === "number" ? item.format ?? null : null,
    limitSec: timeLimitSec(item),
  };
}
