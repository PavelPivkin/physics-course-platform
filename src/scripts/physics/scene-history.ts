import type { BoardObject } from "./model";

export class SceneHistory {
  private readonly undoStack: string[] = [];
  private readonly futureStack: string[] = [];
  private readonly limit: number;

  constructor(limit = 80) {
    this.limit = limit;
  }

  push(objects: BoardObject[]) {
    this.undoStack.push(JSON.stringify(objects));
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.futureStack.length = 0;
  }

  undo(current: BoardObject[]) {
    const state = this.undoStack.pop();
    if (!state) return null;
    this.futureStack.push(JSON.stringify(current));
    return JSON.parse(state) as unknown;
  }

  redo(current: BoardObject[]) {
    const state = this.futureStack.pop();
    if (!state) return null;
    this.undoStack.push(JSON.stringify(current));
    return JSON.parse(state) as unknown;
  }
}
