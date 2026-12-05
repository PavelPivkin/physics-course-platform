import { questionById } from "../../data/questionBank.ts";
import { boardTaskById } from "../../data/boardTasks.ts";
import { catalogItemById, formatIdOfQuestion, type CatalogFormatId } from "../../data/itemCatalog.ts";
import type { QuestionKind } from "../../types/assessment.ts";

export {
  HOMEWORK_DUE_KIND,
  HOMEWORK_PUBLISHED_KIND,
  homeworkAttemptContext,
  isHomeworkDueTomorrow,
  parseHomeworkAttemptContext,
  shouldSendHomeworkDue,
} from "./homework-context.ts";

export type HomeworkSourceKind = "question" | "board_task" | "offline";
export type HomeworkMode = "auto" | "board_guided" | "offline";
export type HomeworkStatus = "draft" | "published" | "closed";
export type HomeworkProgressStatus = "open" | "submitted" | "confirmed" | "returned";

const QUESTION_KIND_ORDER: Record<string, number> = {
  single: 0,
  multi: 1,
  number: 2,
  cloze: 3,
  match: 4,
  custom: 30,
};

export function homeworkItemSortKey(item: { sourceKind: HomeworkSourceKind; questionKind?: string | null }): number {
  if (item.sourceKind === "offline") return 50;
  if (item.sourceKind === "board_task") return 40;
  return QUESTION_KIND_ORDER[item.questionKind ?? ""] ?? 20;
}

export function sortHomeworkDraftItems<T extends { sourceKind: HomeworkSourceKind; sourceId: string }>(items: T[]): T[] {
  return [...items].sort((left, right) => {
    const delta = homeworkItemSortKey(describeHomeworkSource(left)) - homeworkItemSortKey(describeHomeworkSource(right));
    if (delta) return delta;
    return left.sourceId.localeCompare(right.sourceId, "ru");
  });
}

export function describeHomeworkSource(item: { sourceKind: HomeworkSourceKind; sourceId: string }): {
  sourceKind: HomeworkSourceKind;
  title: string;
  statement: string;
  formatId: CatalogFormatId | "offline";
  questionKind: QuestionKind | null;
  mode: HomeworkMode;
} {
  if (item.sourceKind === "offline") {
    return { sourceKind: "offline", title: item.sourceId, statement: item.sourceId, formatId: "offline", questionKind: null, mode: "offline" };
  }
  if (item.sourceKind === "board_task") {
    const task = boardTaskById.get(item.sourceId);
    const catalog = catalogItemById.get(item.sourceId);
    return {
      sourceKind: "board_task",
      title: task?.title ?? catalog?.title ?? item.sourceId,
      statement: task?.statement ?? catalog?.statement ?? "",
      formatId: "written",
      questionKind: null,
      mode: "board_guided",
    };
  }
  const question = questionById.get(item.sourceId);
  const catalog = catalogItemById.get(item.sourceId);
  const questionKind = question?.kind ?? null;
  return {
    sourceKind: "question",
    title: question?.skill ?? catalog?.title ?? item.sourceId,
    statement: question?.prompt ?? catalog?.statement ?? "",
    formatId: question ? formatIdOfQuestion(question.kind) : (catalog?.formatId ?? "choice"),
    questionKind,
    mode: "auto",
  };
}

export function defaultModeForSource(sourceKind: HomeworkSourceKind): HomeworkMode {
  if (sourceKind === "board_task") return "board_guided";
  if (sourceKind === "offline") return "offline";
  return "auto";
}

export function homeworkStatusLabel(status: HomeworkStatus): string {
  if (status === "published") return "Опубликована";
  if (status === "closed") return "Закрыта";
  return "Черновик";
}

export function homeworkProgressLabel(status: HomeworkProgressStatus): string {
  if (status === "submitted") return "Ждёт проверки";
  if (status === "confirmed") return "Принято";
  if (status === "returned") return "Вернули";
  return "Не сделано";
}

/** Короткая подпись для ячейки таблицы сдачи. */
export function homeworkCellLabel(status: HomeworkProgressStatus): string {
  if (status === "submitted") return "ждёт";
  if (status === "confirmed") return "да";
  if (status === "returned") return "вернули";
  return "—";
}

export function summarizeHomeworkProgress(
  students: Array<{ completed: boolean; items: Array<{ itemId: string; status: string }> }>,
  itemIds: string[],
): { studentCount: number; completedCount: number; waitingCount: number; itemConfirmed: number[] } {
  const studentCount = students.length;
  const completedCount = students.filter((student) => student.completed).length;
  const waitingCount = students.reduce(
    (sum, student) => sum + student.items.filter((item) => item.status === "submitted").length,
    0,
  );
  const itemConfirmed = itemIds.map(
    (id) => students.filter((student) => student.items.find((item) => item.itemId === id)?.status === "confirmed").length,
  );
  return { studentCount, completedCount, waitingCount, itemConfirmed };
}

export function formatHomeworkDue(iso: string | null | undefined): string {
  if (!iso) return "без срока";
  return new Date(iso).toLocaleString("ru", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}
