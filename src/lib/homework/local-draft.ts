import type { SiDisplayMode, TaskSolutionData } from "../../scripts/physics/task-solution-model.ts";

export type HomeworkDraft = {
  siMode: SiDisplayMode;
  givenRows: Array<{ id: string; value: string; unit: string }>;
  siRows: Array<{ sourceId: string; coefficient: string; exponent: number; unit: string }>;
  assembledBlockIds: string[];
  answer: { value: string; unit: string };
};

const KEY_PREFIX = "homework-guided:";

export function homeworkDraftKey(assignmentId: string, itemId: string) {
  return `${KEY_PREFIX}${assignmentId}:${itemId}`;
}

export function homeworkDraftFromSolution(data: TaskSolutionData): HomeworkDraft {
  return {
    siMode: data.siMode,
    givenRows: data.givenRows.map((row) => ({ id: row.id, value: row.value, unit: row.unit })),
    siRows: data.siRows.map((row) => ({
      sourceId: row.sourceId,
      coefficient: row.coefficient,
      exponent: row.exponent,
      unit: row.unit,
    })),
    assembledBlockIds: [...data.assembledBlockIds],
    answer: { value: data.answer.value, unit: data.answer.unit },
  };
}

function asString(value: unknown) {
  return typeof value === "string" ? value : "";
}

export function parseHomeworkDraft(value: unknown): HomeworkDraft | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  const givenRows = Array.isArray(source.givenRows) ? source.givenRows : [];
  const siRows = Array.isArray(source.siRows) ? source.siRows : [];
  const assembled = Array.isArray(source.assembledBlockIds) ? source.assembledBlockIds : [];
  const answer = source.answer && typeof source.answer === "object" ? source.answer as Record<string, unknown> : {};
  return {
    siMode: source.siMode === "scientific" ? "scientific" : "decimal",
    givenRows: givenRows.flatMap((row) => {
      if (!row || typeof row !== "object") return [];
      const item = row as Record<string, unknown>;
      const id = asString(item.id);
      return id ? [{ id, value: asString(item.value), unit: asString(item.unit) }] : [];
    }),
    siRows: siRows.flatMap((row) => {
      if (!row || typeof row !== "object") return [];
      const item = row as Record<string, unknown>;
      const sourceId = asString(item.sourceId);
      const exponent = typeof item.exponent === "number" && Number.isFinite(item.exponent) ? item.exponent : 0;
      return sourceId ? [{ sourceId, coefficient: asString(item.coefficient), exponent, unit: asString(item.unit) }] : [];
    }),
    assembledBlockIds: assembled.map((id) => asString(id)),
    answer: { value: asString(answer.value), unit: asString(answer.unit) },
  };
}

export function solutionHasProgress(data: TaskSolutionData) {
  return data.givenRows.some((row) => row.value.trim() || row.unit.trim())
    || data.siRows.some((row) => row.coefficient.trim() || row.unit.trim())
    || data.assembledBlockIds.some(Boolean)
    || Boolean(data.answer.value.trim() || data.answer.unit.trim());
}

/** Накладывает сохранённые поля ученика на эталон задачи. Чужие id блоков отбрасываются. */
export function applyHomeworkDraft(base: TaskSolutionData, draft: HomeworkDraft): TaskSolutionData {
  const next = structuredClone(base);
  next.siMode = draft.siMode;
  for (const row of next.givenRows) {
    const saved = draft.givenRows.find((item) => item.id === row.id);
    if (!saved) continue;
    row.value = saved.value;
    row.unit = saved.unit;
  }
  for (const saved of draft.siRows) {
    const target = next.siRows.find((row) => row.sourceId === saved.sourceId);
    if (target) {
      target.coefficient = saved.coefficient;
      target.exponent = saved.exponent;
      target.unit = saved.unit;
    } else if (next.givenRows.some((row) => row.id === saved.sourceId)) {
      next.siRows.push({ ...saved });
    }
  }
  const known = new Set(next.blocks.map((block) => block.id));
  next.assembledBlockIds = draft.assembledBlockIds.map((id) => (id && known.has(id) ? id : ""));
  while (next.assembledBlockIds.at(-1) === "") next.assembledBlockIds.pop();
  next.answer = { value: draft.answer.value, unit: draft.answer.unit };
  return next;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readHomeworkDraft(assignmentId: string, itemId: string, store: Storage | null = storage()): HomeworkDraft | null {
  if (!store) return null;
  try {
    const raw = store.getItem(homeworkDraftKey(assignmentId, itemId));
    return raw ? parseHomeworkDraft(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function writeHomeworkDraft(assignmentId: string, itemId: string, data: TaskSolutionData, store: Storage | null = storage()) {
  if (!store) return;
  try {
    store.setItem(homeworkDraftKey(assignmentId, itemId), JSON.stringify(homeworkDraftFromSolution(data)));
  } catch {
    /* квота или приватный режим не должны ломать слайд */
  }
}

export function clearHomeworkDraft(assignmentId: string, itemId: string, store: Storage | null = storage()) {
  if (!store) return;
  try {
    store.removeItem(homeworkDraftKey(assignmentId, itemId));
  } catch {
    /* ignore */
  }
}
