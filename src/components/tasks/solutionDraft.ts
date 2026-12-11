import { normalizeTaskSolutionData, type TaskSolutionData } from "../../scripts/physics/task-solution-model.ts";

/**
 * Черновик редактора шаблона. Он «мягче» TaskSolutionData: пустые строки и пробелы на краях живут здесь,
 * пока автор печатает. На доску уходит нормализованная копия, поэтому в поле никогда не «съедается» пробел.
 */
export type StepDraft = { id: string; prompt: string; blockId: string };
export type BlockDraft = { id: string; kind: "text" | "formula"; content: string };
export type GivenDraft = { key: string; symbol: string; value: string; unit: string; siValue?: number; siUnit?: string };
export type SolutionDraft = {
  given: GivenDraft[];
  find: string[];
  hints: string;
  steps: StepDraft[];
  blocks: BlockDraft[];
  answer: { value: string; unit: string };
};

export function draftFromData(value: TaskSolutionData): SolutionDraft {
  const data = normalizeTaskSolutionData(value);
  return {
    given: data.expected.given.map((row, index) => ({ key: `g${index}`, symbol: row.symbol, value: row.value ?? "", unit: row.unit ?? "", siValue: row.siValue, siUnit: row.siUnit })),
    find: data.expected.find,
    hints: data.hints.join("\n"),
    steps: data.solutionSteps.map((step) => ({ id: step.id, prompt: step.prompt, blockId: step.expectedBlockId ?? "" })),
    blocks: data.blocks.map((block) => ({ id: block.id, kind: block.kind, content: block.content })),
    answer: { ...data.expected.answer },
  };
}

/** Собирает данные для доски. Поля ученика (givenRows, assembled…) остаются из `base`. */
export function dataFromDraft(draft: SolutionDraft, base: TaskSolutionData): TaskSolutionData {
  const blocks = draft.blocks.filter((block) => block.content.trim());
  const blockIds = new Set(blocks.map((block) => block.id));
  const steps = draft.steps.filter((step) => step.prompt.trim());
  const slots = steps.map((step) => step.blockId).filter((id) => id && blockIds.has(id));
  return normalizeTaskSolutionData({
    ...base,
    hints: draft.hints.split("\n"),
    blocks,
    solutionSteps: steps.map((step) => ({ id: step.id, prompt: step.prompt, expectedBlockId: step.blockId || undefined })),
    expected: {
      ...base.expected,
      given: draft.given.filter((row) => row.symbol.trim()).map((row) => ({ symbol: row.symbol, value: row.value, unit: row.unit, siValue: row.siValue, siUnit: row.siUnit })),
      find: draft.find,
      // Порядок верных блоков — это порядок пропусков в тексте; руками его вести не нужно.
      solutionBlockIds: slots.length ? slots : base.expected.solutionBlockIds,
      answer: draft.answer,
    },
  });
}

/** Подпись редактируемых полей: по ней отличаем «эхо» своих правок от изменений на доске. */
export function draftSignature(value: TaskSolutionData): string {
  return JSON.stringify(draftFromData(value));
}

export function nextId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let n = 1;
  while (used.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}
