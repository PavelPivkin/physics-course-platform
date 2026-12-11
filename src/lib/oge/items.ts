import { boardTaskHref } from "../../data/boardTasks.ts";
import { publishedBoardTasks, questionById } from "../bank/published.ts";
import { catalogItemById } from "../../data/itemCatalog.ts";
import {
  isOgeTaskNumber,
  isWrittenOgeTask,
  OGE_TRAINERS,
  ogeTrainerOfQuestionId,
  parseOgeTaskNumber,
  type OgeTaskNumber,
} from "../../data/ogeExam.ts";

export type OgePracticeKind = "question" | "board" | "trainer";

export interface OgePracticeItem {
  id: string;
  title: string;
  ogeTask: OgeTaskNumber;
  href: string;
  kind: OgePracticeKind;
  auto: boolean;
}

export function ogeTaskOfItemId(id: string): OgeTaskNumber | undefined {
  const question = questionById.get(id);
  if (question) return parseOgeTaskNumber(question.ogeTask);
  const board = publishedBoardTasks.find((task) => task.id === id);
  if (board) return parseOgeTaskNumber(board.ogeTask);
  return ogeTrainerOfQuestionId(id)?.ogeTask;
}

export function practiceIdOfAttempt(questionId: string): string {
  return ogeTrainerOfQuestionId(questionId)?.id ?? questionId;
}

function hrefFor(id: string, kind: OgePracticeKind, ogeTask: OgeTaskNumber): string {
  if (kind === "trainer") {
    return OGE_TRAINERS.find((trainer) => trainer.id === id && trainer.ogeTask === ogeTask)?.href ?? `practice/`;
  }
  if (kind === "board") {
    const task = publishedBoardTasks.find((item) => item.id === id);
    return task?.scene ? boardTaskHref(id) : `tasks/?item=${encodeURIComponent(id)}`;
  }
  const catalog = catalogItemById.get(id);
  if (catalog?.testId) return `practice/test/${catalog.testId}/`;
  return `tasks/?item=${encodeURIComponent(id)}`;
}

export function examPracticeItems(): OgePracticeItem[] {
  const items: OgePracticeItem[] = [];
  for (const question of questionById.values()) {
    if (!isOgeTaskNumber(question.ogeTask)) continue;
    items.push({
      id: question.id,
      title: question.skill,
      ogeTask: question.ogeTask,
      href: hrefFor(question.id, "question", question.ogeTask),
      kind: "question",
      auto: !isWrittenOgeTask(question.ogeTask),
    });
  }
  for (const task of publishedBoardTasks) {
    if (!isOgeTaskNumber(task.ogeTask)) continue;
    items.push({
      id: task.id,
      title: task.title,
      ogeTask: task.ogeTask,
      href: hrefFor(task.id, "board", task.ogeTask),
      kind: "board",
      auto: !isWrittenOgeTask(task.ogeTask),
    });
  }
  for (const trainer of OGE_TRAINERS) {
    items.push({
      id: trainer.id,
      title: trainer.title,
      ogeTask: trainer.ogeTask,
      href: trainer.href,
      kind: "trainer",
      auto: true,
    });
  }
  return items.sort((left, right) => left.ogeTask - right.ogeTask || left.id.localeCompare(right.id, "ru"));
}
