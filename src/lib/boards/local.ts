import type { BoardSummary, SavedBoard } from "../../types/boards.ts";
import { createTaskDocument } from "../../scripts/physics/task-scenes.ts";
import { createBoardDocument, readBoardPayload, STORAGE_KEY, type BoardDocument } from "../../scripts/physics/scene-storage.ts";
import { INK_STORAGE_KEY, parseInk } from "../../scripts/physics/ink/ink-store.ts";
import { localTaskBoardId, parseBoardTaskOpenMode, type BoardTaskOpenMode } from "../../data/boardTasks.ts";
import { publishedBoardTaskById } from "../bank/published.ts";

export interface BoardStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
const INDEX = "physics-boards:guest:index:v1";
const key = (id: string) => `physics-boards:guest:${id}`;

/** Только гостевые доски; облачные черновики используют отдельное пространство userId. */
export class LocalBoards {
  private storage: BoardStorage;
  constructor(storage: BoardStorage) { this.storage = storage; }
  list(): BoardSummary[] {
    const items = JSON.parse(this.storage.getItem(INDEX) || "[]") as BoardSummary[];
    return items.filter((item) => !JSON.parse(this.storage.getItem(key(item.id)) || "{}").deletedAt);
  }
  read(id: string): SavedBoard {
    const raw = this.storage.getItem(key(id));
    if (!raw) throw new Error("Локальная доска не найдена в этом браузере");
    const board = JSON.parse(raw) as SavedBoard;
    if ((board as SavedBoard & { deletedAt?: string }).deletedAt) throw new Error("Доска удалена");
    readBoardPayload(board.document);
    return board;
  }
  create(input: { taskId?: string; title?: string; statement?: string; sceneKind?: "friction-spring" | "momentum-skater-recoil" | "statement" | null; taskRevision?: number | null; legacy?: boolean; mode?: BoardTaskOpenMode; scene?: BoardDocument | null } = {}): SavedBoard {
    const mode = parseBoardTaskOpenMode(input.mode);
    const taskBoard = input.taskId
      ? this.list().find((board) => board.id === localTaskBoardId(input.taskId!, mode) || (mode === "guided" && board.taskId === input.taskId && !board.id.endsWith("-seminar") && !board.id.endsWith("-template")))
      : null;
    if (taskBoard) return this.read(taskBoard.id);
    let id = input.taskId ? localTaskBoardId(input.taskId, mode) : input.legacy ? "local-legacy" : `local-${crypto.randomUUID()}`;
    const existing = this.storage.getItem(key(id));
    if (existing && !(JSON.parse(existing) as { deletedAt?: string }).deletedAt) return this.read(id);
    if (existing) id = `local-${crypto.randomUUID()}`;
    const task = input.taskId ? publishedBoardTaskById.get(input.taskId) : null;
    let document = createTaskDocument(input.taskId || null, { mode, scene: input.scene, statement: input.statement, title: input.title ?? task?.title, sceneKind: input.sceneKind ?? task?.scene });
    if (input.legacy) {
      const previous = this.storage.getItem(STORAGE_KEY);
      if (previous) {
        const parsed = JSON.parse(previous) as BoardDocument;
        readBoardPayload(parsed);
        document = createBoardDocument(parsed.objects, parsed.ink ?? parseInk(this.storage.getItem(INK_STORAGE_KEY)));
      }
    }
    const taskTitle = input.title?.trim() || task?.title;
    const title = taskTitle
      ? (mode === "seminar" ? `${taskTitle} · семинар` : mode === "template" ? `${taskTitle} · без подсказок` : taskTitle)
      : input.title?.trim().slice(0, 160) || "Моя доска";
    const board: SavedBoard = { id, ownerId: null, title,
      taskId: input.taskId || task?.id || null, taskRevision: input.taskRevision ?? task?.revision ?? null, revision: 0, role: "owner", updatedAt: new Date().toISOString(), document };
    return this.save(board, document);
  }
  save(board: SavedBoard, document: BoardDocument): SavedBoard {
    const raw = this.storage.getItem(key(board.id));
    if (raw && (JSON.parse(raw) as { deletedAt?: string }).deletedAt) throw new Error("Доска удалена. Сохраните локальную копию решения.");
    if (raw && (JSON.parse(raw) as SavedBoard).revision !== board.revision) throw new Error("Доска изменена в другой вкладке. Сохраните копию и откройте актуальную версию.");
    const next = { ...board, revision: board.revision + 1, updatedAt: new Date().toISOString(), document };
    const { document: _, ...summary } = next;
    const index = [summary, ...this.list().filter((item) => item.id !== board.id)];
    // Сначала документ; индекс можно восстановить повторным открытием доски по URL.
    this.storage.setItem(key(board.id), JSON.stringify(next));
    this.storage.setItem(INDEX, JSON.stringify(index));
    return next;
  }

  delete(id: string) {
    const board = this.read(id);
    // Сначала резервная копия: при нехватке места удаление не выполняется.
    this.storage.setItem(`${key(id)}:deleted:${Date.now()}`, JSON.stringify(board));
    this.storage.setItem(key(id), JSON.stringify({ ...board, deletedAt: new Date().toISOString() }));
    this.storage.setItem(INDEX, JSON.stringify(this.list().filter((item) => item.id !== id)));
  }
}
