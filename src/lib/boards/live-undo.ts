import type { BoardChange, BoardPatch, FieldChange } from "./operations.ts";

/** Обратная операция: порядок меняется на обратный, add ↔ remove, у полей меняются before и after. */
export function invertPatch(patch: BoardPatch): BoardPatch {
  return [...patch].reverse().map((change): BoardChange => {
    if (change.kind === "add") return { collection: change.collection, id: change.id, kind: "remove", value: change.value };
    if (change.kind === "remove") return { collection: change.collection, id: change.id, kind: "add", value: change.value };
    return {
      collection: change.collection, id: change.id, kind: "update",
      fields: [...(change.fields || [])].reverse().map((field): FieldChange => ({ path: field.path, before: field.after, after: field.before })),
    };
  });
}

const fieldKey = (change: BoardChange, field: FieldChange) => `${change.collection}\u0000${change.id}\u0000${field.path.join("\u0001")}`;

/**
 * Склеивает подряд идущие правки одних и тех же полей (набор текста, подгонка значения в инспекторе):
 * `before` берётся у первой, `after` у последней. Если наборы полей различаются, склейки нет.
 */
export function composePatches(first: BoardPatch, second: BoardPatch): BoardPatch | null {
  const later = new Map<string, FieldChange>();
  for (const change of second) {
    if (change.kind !== "update") return null;
    for (const field of change.fields || []) later.set(fieldKey(change, field), field);
  }
  const seen = new Set<string>();
  const result: BoardPatch = [];
  for (const change of first) {
    if (change.kind !== "update") return null;
    const fields: FieldChange[] = [];
    for (const field of change.fields || []) {
      const key = fieldKey(change, field);
      const next = later.get(key);
      if (!next) return null;
      seen.add(key);
      fields.push({ path: field.path, before: field.before, after: next.after });
    }
    result.push({ collection: change.collection, id: change.id, kind: "update", fields });
  }
  return seen.size === later.size ? result : null;
}

type Entry = { patch: BoardPatch; at: number };

/** Личная история участника совместной сессии: откатываются только его собственные операции. */
export class LiveUndo {
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private readonly limit: number;
  private readonly mergeMs: number;

  constructor(limit = 100, mergeMs = 1500) { this.limit = limit; this.mergeMs = mergeMs; }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  /** Новая собственная правка: повтор сбрасывается, близкие правки одних полей склеиваются. */
  record(patch: BoardPatch, now = Date.now()) {
    this.redoStack = [];
    const last = this.undoStack.at(-1);
    const merged = last && now - last.at <= this.mergeMs ? composePatches(last.patch, patch) : null;
    if (merged) { last!.patch = merged; last!.at = now; return; }
    this.undoStack.push({ patch, at: now });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
  }

  /** Следующая запись для отката в нужную сторону; она остаётся в стеке до `settle`. */
  peek(direction: "undo" | "redo") { return (direction === "undo" ? this.undoStack : this.redoStack).at(-1)?.patch ?? null; }

  /** Откат удался: запись переезжает в противоположный стек (уже с реально применённой операцией). */
  settle(direction: "undo" | "redo", applied: BoardPatch) {
    const from = direction === "undo" ? this.undoStack : this.redoStack;
    const to = direction === "undo" ? this.redoStack : this.undoStack;
    from.pop(); to.push({ patch: applied, at: 0 });
    if (to.length > this.limit) to.shift();
  }

  /** Запись нельзя применить (объект изменён другим участником или операция уже выполнена): убираем её. */
  drop(direction: "undo" | "redo") { (direction === "undo" ? this.undoStack : this.redoStack).pop(); }

  clear() { this.undoStack = []; this.redoStack = []; }
}

/** Резервные копии остаются в браузере, но не копятся бесконечно: хранятся три последние. */
export function pruneBackups(storage: Pick<Storage, "length" | "key" | "removeItem">, key: string, keep = 3) {
  const prefix = `${key}:backup:`;
  const names: string[] = [];
  for (let index = 0; index < storage.length; index++) { const name = storage.key(index); if (name?.startsWith(prefix)) names.push(name); }
  names.sort((a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)));
  for (const name of names.slice(keep)) storage.removeItem(name);
}
