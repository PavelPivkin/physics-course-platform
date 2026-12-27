import { promptSlotIds } from "../../scripts/physics/task-solution-text.ts";
import {
  siConversionRequired,
  solutionSlotIds,
  type SolutionStep,
  type TaskSolutionData,
} from "../../scripts/physics/task-solution-model.ts";

const normalizedSymbol = (value: string) => value.replace(/[\s_{}\\]/g, "");

/** Пропуски одного пункта: сначала слоты в тексте, иначе старый пропуск после текста. */
export function stepSlotIds(step: SolutionStep): string[] {
  const inline = promptSlotIds(step.prompt);
  return inline.length ? inline : step.expectedBlockId ? [step.expectedBlockId] : [];
}

export function stepSlotRange(steps: readonly SolutionStep[], stepIndex: number) {
  let start = 0;
  for (let index = 0; index < stepIndex; index += 1) start += stepSlotIds(steps[index]!).length;
  const ids = stepSlotIds(steps[stepIndex]!);
  return { start, ids };
}

/** Пункт без пропусков не держит сценарий. Иначе все его слоты должны совпасть с эталоном. */
export function isSolutionStepCorrect(data: TaskSolutionData, stepIndex: number): boolean {
  const step = data.solutionSteps[stepIndex];
  if (!step) return false;
  const { start, ids } = stepSlotRange(data.solutionSteps, stepIndex);
  if (!ids.length) return true;
  return ids.every((expectedId, offset) => (data.assembledBlockIds[start + offset] || "") === expectedId);
}

/**
 * Сколько пунктов решения видно ученику.
 * Первый открыт сразу; следующий появляется только после верного текущего.
 * Пункты без пропусков открывают следующий сами.
 */
export function visibleSolutionStepCount(data: TaskSolutionData): number {
  const steps = data.solutionSteps;
  if (!steps.length) return 0;
  let visible = 1;
  for (let index = 0; index < steps.length; index += 1) {
    if (!isSolutionStepCorrect(data, index)) break;
    visible = Math.min(steps.length, index + 2);
  }
  return visible;
}

export function solutionStepsComplete(data: TaskSolutionData): boolean {
  if (!data.expected.solutionBlockIds.length) return true;
  return data.solutionSteps.length
    ? data.solutionSteps.every((_, index) => isSolutionStepCorrect(data, index))
    : data.assembledBlockIds.length > 0;
}

function givenRowFilled(data: TaskSolutionData, symbol: string, needValue: boolean, needUnit: boolean) {
  const row = data.givenRows.find((item) => normalizedSymbol(item.symbol) === normalizedSymbol(symbol));
  if (!row) return false;
  if (needValue && !row.value.trim()) return false;
  if (needUnit && !row.unit.trim()) return false;
  return true;
}

/** Все обязательные поля заполнены, даже если часть ответов неверна. */
export function allRequiredFieldsFilled(data: TaskSolutionData): boolean {
  const expected = data.expected;
  if (expected.given.length && !expected.given.every((item) => givenRowFilled(data, item.symbol, Boolean(item.value), Boolean(item.unit)))) {
    return false;
  }
  for (const item of expected.given.filter(siConversionRequired)) {
    const row = data.givenRows.find((candidate) => normalizedSymbol(candidate.symbol) === normalizedSymbol(item.symbol));
    const si = row ? data.siRows.find((candidate) => candidate.sourceId === row.id) : undefined;
    if (!si?.coefficient.trim() || (item.siUnit && !si.unit.trim())) return false;
  }
  if (expected.find.length) {
    const actual = new Set(data.findRows.filter((row) => row.symbol).map((row) => normalizedSymbol(row.symbol)));
    if (!expected.find.every((symbol) => actual.has(normalizedSymbol(symbol)))) return false;
  }
  const slots = solutionSlotIds(data.solutionSteps);
  if (expected.solutionBlockIds.length) {
    if (slots.length) {
      if (slots.some((_, index) => !data.assembledBlockIds[index])) return false;
    } else if (!data.assembledBlockIds.length) {
      return false;
    }
  }
  if (expected.answer.value && !data.answer.value.trim()) return false;
  if (expected.answer.unit && !data.answer.unit.trim()) return false;
  return true;
}

export function firstEmptySolutionSlot(data: TaskSolutionData) {
  const emptyIndex = data.assembledBlockIds.findIndex((id) => !id);
  return emptyIndex >= 0 ? emptyIndex : data.assembledBlockIds.length;
}

export function placeSolutionBlock(data: TaskSolutionData, blockId: string, targetIndex: number) {
  const slotCount = solutionSlotIds(data.solutionSteps).length;
  if (!slotCount) {
    if (!data.assembledBlockIds.includes(blockId)) data.assembledBlockIds.push(blockId);
    return;
  }
  if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= slotCount) return;
  while (data.assembledBlockIds.length <= targetIndex) data.assembledBlockIds.push("");
  const source = data.assembledBlockIds.indexOf(blockId);
  if (source === targetIndex) return;
  const displaced = data.assembledBlockIds[targetIndex] || "";
  data.assembledBlockIds[targetIndex] = blockId;
  if (source >= 0) data.assembledBlockIds[source] = displaced;
  trimEmptySolutionSlots(data);
}

export function removeSolutionBlock(data: TaskSolutionData, index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= data.assembledBlockIds.length) return;
  if (solutionSlotIds(data.solutionSteps).length) data.assembledBlockIds[index] = "";
  else data.assembledBlockIds.splice(index, 1);
  trimEmptySolutionSlots(data);
}

function trimEmptySolutionSlots(data: TaskSolutionData) {
  while (data.assembledBlockIds.at(-1) === "") data.assembledBlockIds.pop();
}
