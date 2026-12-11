import assert from "node:assert/strict";
import test from "node:test";
import { dataFromDraft, draftFromData, draftSignature } from "../../components/tasks/solutionDraft.ts";
import { createTaskSolutionData, normalizeTaskSolutionData } from "./task-solution-model.ts";

test("черновик: пробелы, пустые этапы и блоки живут в редакторе, на доску уходит чистое", () => {
  const base = createTaskSolutionData();
  const draft = draftFromData(base);
  draft.steps = [
    { id: "s1", prompt: "Запишем закон ", blockId: "b1" },
    { id: "s2", prompt: "", blockId: "" },
  ];
  draft.blocks = [
    { id: "b1", kind: "formula", content: "p_1=p_2" },
    { id: "b2", kind: "text", content: "" },
    { id: "b3", kind: "text", content: "лишний" },
  ];
  const out = dataFromDraft(draft, base);
  assert.equal(out.solutionSteps.length, 1);
  assert.deepEqual(out.blocks.map((block) => block.id), ["b1", "b3"]);
  assert.deepEqual(out.expected.solutionBlockIds, ["b1"], "порядок верных блоков выводится из пропусков");
  assert.equal(draft.steps[0]!.prompt, "Запишем закон ", "пробел в конце не потерян в черновике");
});

test("черновик: эхо собственной правки узнаётся по подписи, чужая правка — нет", () => {
  const base = createTaskSolutionData();
  const draft = draftFromData(base);
  draft.hints = "первая\nвторая";
  draft.answer = { value: "3", unit: "м/с" };
  const out = dataFromDraft(draft, base);
  assert.equal(draftSignature(out), draftSignature(normalizeTaskSolutionData(out)));
  assert.notEqual(draftSignature(out), draftSignature(base));
});

test("черновик: данные ученика и siValue не теряются при правке эталона", () => {
  const base = normalizeTaskSolutionData({
    ...createTaskSolutionData(),
    givenRows: [{ id: "r1", symbol: "m", value: "250", unit: "г" }],
    expected: { given: [{ symbol: "m", value: "250", unit: "г", siValue: 0.25, siUnit: "кг" }], find: [], solutionBlockIds: [], answer: { value: "", unit: "" } },
  });
  const draft = draftFromData(base);
  draft.answer = { value: "1", unit: "Н" };
  const out = dataFromDraft(draft, base);
  assert.equal(out.expected.given[0]?.siValue, 0.25);
  assert.equal(out.givenRows[0]?.value, "250");
});
