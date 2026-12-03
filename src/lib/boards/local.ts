import type { BoardSummary, SavedBoard } from "../../types/boards.ts";
import { createTaskDocument } from "../../scripts/physics/task-scenes.ts";
import { createBoardDocument, readBoardPayload, STORAGE_KEY, type BoardDocument } from "../../scripts/physics/scene-storage.ts";
import { INK_STORAGE_KEY, parseInk } from "../../scripts/physics/ink/ink-store.ts";
import { boardTaskById } from "../../data/boardTasks.ts";

export interface BoardStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
const INDEX = "physics-boards:guest:index:v1";
const key = (id: string) => `physics-boards:guest:${id}`;

/** Только гостевые доски; облачные черновики используют отдельное пространство userId. */
export class LocalBoards {
  private storage: BoardStorage;
  constructor(storage: BoardStorage) { this.storage = storage; }
  list(): BoardSummary[] { return JSON.parse(this.storage.getItem(INDEX) || "[]"); }
  read(id: string): SavedBoard {
    const raw = this.storage.getItem(key(id));
    if (!raw) throw new Error("Локальная доска не найдена в этом браузере");
    const board = JSON.parse(raw) as SavedBoard;
    readBoardPayload(board.document);
    return board;
  }
  create(input: { taskId?: string; title?: string; legacy?: boolean } = {}): SavedBoard {
    const id = input.taskId ? `local-task-${input.taskId}` : input.legacy ? "local-legacy" : `local-${crypto.randomUUID()}`;
    if (this.storage.getItem(key(id))) return this.read(id);
    const task = input.taskId ? boardTaskById.get(input.taskId) : null;
    let document = createTaskDocument(input.taskId || null);
    if (input.legacy) {
      const previous = this.storage.getItem(STORAGE_KEY);
      if (previous) {
        const parsed = JSON.parse(previous) as BoardDocument;
        readBoardPayload(parsed);
        document = createBoardDocument(parsed.objects, parsed.ink ?? parseInk(this.storage.getItem(INK_STORAGE_KEY)));
      }
    }
    const board: SavedBoard = { id, ownerId: null, title: task?.title || input.title?.trim().slice(0, 160) || "Моя доска",
      taskId: task?.id || null, taskRevision: task?.revision || null, revision: 0, role: "owner", updatedAt: new Date().toISOString(), document };
    return this.save(board, document);
  }
  save(board: SavedBoard, document: BoardDocument): SavedBoard {
    const raw = this.storage.getItem(key(board.id));
    if (raw && (JSON.parse(raw) as SavedBoard).revision !== board.revision) throw new Error("Доска изменена в другой вкладке. Сохраните копию и откройте актуальную версию.");
    const next = { ...board, revision: board.revision + 1, updatedAt: new Date().toISOString(), document };
    const { document: _, ...summary } = next;
    const index = [summary, ...this.list().filter((item) => item.id !== board.id)];
    // Сначала документ; индекс можно восстановить повторным открытием доски по URL.
    this.storage.setItem(key(board.id), JSON.stringify(next));
    this.storage.setItem(INDEX, JSON.stringify(index));
    return next;
  }
}
