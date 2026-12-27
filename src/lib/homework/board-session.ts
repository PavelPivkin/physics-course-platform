import { getAccount } from "../gamification/account.ts";
import { ApiClientError } from "../gamification/api.ts";
import { createBoardDocument, type BoardDocument } from "../../scripts/physics/scene-storage.ts";
import { normalizeTaskSolutionData, type TaskSolutionData } from "../../scripts/physics/task-solution-model.ts";
import type { BoardObject } from "../../scripts/physics/model.ts";
import type { SavedBoard } from "../../types/boards.ts";

export type HomeworkBoardParts = {
  card: BoardObject | null;
  template: BoardObject | null;
  frame: BoardObject | null;
  solution: TaskSolutionData | null;
};

export function homeworkBoardParts(document: BoardDocument): HomeworkBoardParts {
  const objects = Array.isArray(document.objects) ? document.objects : [];
  const template = objects.find((object) => object.kind === "solution-template" && normalizeTaskSolutionData(object.solution).mode === "guided") ?? null;
  const card = objects.find((object) => object.kind === "task-card") ?? null;
  const frame = template
    ? objects.find((object) => object.kind === "frame" && object.parentId === template.id) ?? null
    : objects.find((object) => object.kind === "frame") ?? null;
  return {
    card,
    template,
    frame,
    solution: template ? normalizeTaskSolutionData(template.solution) : null,
  };
}

export function documentWithSolution(document: BoardDocument, templateId: string, solution: TaskSolutionData): BoardDocument {
  return createBoardDocument(
    document.objects.map((object) => (object.id === templateId ? { ...object, solution } : object)),
    document.ink,
  );
}

export type HomeworkBoardSession = {
  board: SavedBoard;
  queue: (document: BoardDocument) => void;
  flush: () => Promise<SavedBoard>;
  check: () => Promise<{ ok: boolean; status: string; complete: boolean }>;
};

/** Личная доска пункта ДЗ: открыть, сохранить решение и проверить на сервере. */
export async function openHomeworkBoardSession(input: {
  taskId: string;
  assignmentId: string;
  itemId: string;
}): Promise<HomeworkBoardSession> {
  const account = getAccount();
  await account.init();
  const api = account.client;
  if (!api) throw new Error("Для домашней работы нужно войти в аккаунт");

  let board = await api.createBoard({
    taskId: input.taskId,
    assignmentId: input.assignmentId,
    itemId: input.itemId,
  });
  let pending: BoardDocument | null = null;
  let timer = 0;
  let saving: Promise<SavedBoard> | null = null;
  let blocked = false;

  const flush = async (): Promise<SavedBoard> => {
    window.clearTimeout(timer);
    if (saving) await saving;
    if (!pending || blocked) return board;
    const document = pending;
    pending = null;
    saving = (async () => {
      try {
        board = await api.saveBoard(board.id, board.revision, document);
        return board;
      } catch (error) {
        pending ??= document;
        if (error instanceof ApiClientError && [401, 403, 404, 409].includes(error.status)) blocked = true;
        throw error;
      } finally {
        saving = null;
      }
    })();
    return saving;
  };

  return {
    get board() { return board; },
    queue(document) {
      if (blocked) return;
      pending = structuredClone(document);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { void flush().catch(() => undefined); }, 500);
    },
    flush,
    async check() {
      await flush();
      return api.checkHomeworkBoard(input.assignmentId, input.itemId);
    },
  };
}
