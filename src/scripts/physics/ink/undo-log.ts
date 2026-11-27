// Общий порядок отмены для сцены и чернил: Ctrl+Z отменяет то, что сделано последним.
// История сцены хранит снимки, история чернил — операции; журнал лишь помнит, в какой очерёдности они шли.

export type UndoKind = "scene" | "ink" | "both";

export class UndoLog {
  private readonly past: UndoKind[] = [];
  private readonly future: UndoKind[] = [];
  private readonly limit: number;

  constructor(limit = 400) {
    this.limit = limit;
  }

  /** Новое действие: «повторить» после него невозможно. */
  push(kind: UndoKind) {
    this.past.push(kind);
    if (this.past.length > this.limit) this.past.shift();
    this.future.length = 0;
  }

  /** Что отменить следующим; запись переходит в «будущее». */
  undo(): UndoKind | null {
    const kind = this.past.pop();
    if (!kind) return null;
    this.future.push(kind);
    return kind;
  }

  redo(): UndoKind | null {
    const kind = this.future.pop();
    if (!kind) return null;
    this.past.push(kind);
    return kind;
  }

  /** Последнюю отмену выполнить не удалось (снимок выпал из истории): забываем запись, чтобы не зациклиться. */
  discardUndone() { this.future.pop(); }

  /** То же для повтора. */
  discardRedone() { this.past.pop(); }

  clear() {
    this.past.length = 0;
    this.future.length = 0;
  }

  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
}
