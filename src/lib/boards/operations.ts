import type { BoardDocument } from "../../scripts/physics/scene-storage.ts";

export type FieldChange = { path: string[]; before?: unknown; after?: unknown };
export type BoardChange = { collection: "objects" | "ink"; id: string; kind: "add" | "remove" | "update"; value?: unknown; fields?: FieldChange[] };
export type BoardPatch = BoardChange[];
const forbidden = new Set(["__proto__", "prototype", "constructor"]);
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
export function equalValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equalValue(v, b[i]));
  if (plain(a) && plain(b)) return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((key) => Object.hasOwn(b, key) && equalValue(a[key], b[key]));
  return false;
}

function fields(before: Record<string, unknown>, after: Record<string, unknown>, path: string[] = []): FieldChange[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key) => {
    if (forbidden.has(key)) throw new Error("Недопустимое поле");
    if (equalValue(before[key], after[key])) return [];
    if (plain(before[key]) && plain(after[key])) return fields(before[key], after[key], [...path, key]);
    return [{ path: [...path, key], before: before[key], after: after[key] }];
  });
}

/** ID объектов и штрихов сохраняются; независимые поля можно менять одновременно. */
export function diffBoard(before: BoardDocument, after: BoardDocument): BoardPatch {
  const changes: BoardPatch = [];
  for (const collection of ["objects", "ink"] as const) {
    const old = new Map((before[collection] || []).map((item) => [item.id, item]));
    const next = new Map((after[collection] || []).map((item) => [item.id, item]));
    for (const [id, value] of old) if (!next.has(id)) changes.push({ collection, id, kind: "remove", value });
    for (const [id, value] of next) {
      if (!old.has(id)) changes.push({ collection, id, kind: "add", value });
      else {
        const delta = fields(old.get(id)! as unknown as Record<string, unknown>, value as unknown as Record<string, unknown>);
        if (delta.length) changes.push({ collection, id, kind: "update", fields: delta });
      }
    }
  }
  return changes;
}

/** Атомарное применение: конфликт не оставляет частично изменённый документ. */
export function applyBoardPatch(document: BoardDocument, patch: unknown): BoardDocument {
  if (!Array.isArray(patch) || patch.length > 20000) throw new Error("Некорректная операция");
  const next = structuredClone(document);
  for (const change of patch as BoardPatch) {
    if (!change || !["objects", "ink"].includes(change.collection) || typeof change.id !== "string" || !change.id || change.id.length > 128) throw new Error("Некорректный объект операции");
    const items = (next[change.collection] ||= []) as unknown as Record<string, unknown>[];
    const index = items.findIndex((item) => item.id === change.id);
    if (change.kind === "add") {
      if (!plain(change.value) || change.value.id !== change.id) throw new Error("Некорректное добавление");
      if (index >= 0) { if (!equalValue(items[index], change.value)) throw new Error("Конфликт добавления объекта"); }
      else items.push(structuredClone(change.value));
    } else if (change.kind === "remove") {
      if (index < 0) continue;
      if (!equalValue(items[index], change.value)) throw new Error("Объект изменён другим участником перед удалением");
      items.splice(index, 1);
    } else if (change.kind === "update") {
      if (index < 0) throw new Error("Объект уже удалён другим участником");
      if (!Array.isArray(change.fields) || change.fields.length > 10000) throw new Error("Некорректные поля операции");
      for (const field of change.fields) {
        if (!field || !Array.isArray(field.path) || !field.path.length || field.path.length > 20 || field.path.some((key) => typeof key !== "string" || forbidden.has(key)) || field.path[0] === "id") throw new Error("Недопустимый путь поля");
        let target = items[index];
        for (const key of field.path.slice(0, -1)) {
          if (!Object.hasOwn(target, key) || !plain(target[key])) throw new Error("Структура объекта изменена другим участником");
          target = target[key];
        }
        const key = field.path.at(-1)!;
        if (equalValue(target[key], field.after)) continue;
        if (!equalValue(target[key], field.before)) throw new Error("Это поле уже изменено другим участником");
        if (field.after === undefined) delete target[key];
        else target[key] = structuredClone(field.after);
      }
    } else throw new Error("Неизвестная операция");
  }
  next.savedAt = new Date().toISOString();
  return next;
}
