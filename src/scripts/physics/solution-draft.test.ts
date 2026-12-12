import assert from "node:assert/strict";
import test from "node:test";
import { dataFromDraft, draftFromData, draftSignature } from "../../components/tasks/solutionDraft.ts";
import { createTaskSolutionData, normalizeTaskSolutionData } from "./task-solution-model.ts";

test("черновик: пробелы, пустые этапы и блоки живут в редакторе, на доску уходит чистое", () => {
  const base = createTaskSolutionData();
  const draft = draftFromData(base);
  draft.steps = [
    { id: "s1", prompt: "Запишем закон [[b1]]. Он верен, пока $F=0$. [[b9]]" },
    { id: "s2", prompt: "" },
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
  assert.match(draft.steps[0]!.prompt, /\[\[b9\]\]/, "в черновике пропуск на несуществующий блок сохраняется");
  assert.equal(out.solutionSteps[0]!.prompt, "Запишем закон [[b1]]. Он верен, пока $F=0$.", "на доске лишний пропуск убран");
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

test("пропуски внутри текста: порядок слотов, повторы и старый «пропуск после текста»", async () => {
  const { parsePrompt, promptSlotIds } = await import("./task-solution-text.ts");
  const { solutionSlotIds } = await import("./task-solution-model.ts");
  const lines = parsePrompt("Сила $F_1$ равна [[a]] при \\$5\n[[b]]");
  assert.equal(lines[0]!.block, false);
  assert.equal(lines[1]!.block, true, "строка только с пропуском занимает всю ширину");
  assert.deepEqual(lines[0]!.segments.map((s) => s.type), ["text", "math", "text", "slot", "text"]);
  assert.deepEqual(promptSlotIds("[[a]] и [[b]]"), ["a", "b"]);

  const data = normalizeTaskSolutionData({
    ...createTaskSolutionData(),
    blocks: [{ id: "a", kind: "formula", content: "x" }, { id: "b", kind: "text", content: "y" }, { id: "c", kind: "text", content: "z" }],
    solutionSteps: [
      { id: "s1", prompt: "Раз [[a]] и два [[b]], снова [[a]]" },
      { id: "s2", prompt: "Старый этап", expectedBlockId: "c" },
      { id: "s3", prompt: "Дубль [[b]] и ghost [[zzz]]" },
    ],
    assembledBlockIds: ["a", "b", "c"],
  });
  assert.equal(data.solutionSteps[0]!.prompt, "Раз [[a]] и два [[b]], снова");
  assert.equal(data.solutionSteps[2]!.prompt, "Дубль  и ghost");
  assert.deepEqual(solutionSlotIds(data.solutionSteps), ["a", "b", "c"]);
  assert.deepEqual(data.assembledBlockIds, ["a", "b", "c"]);

  // старый этап в редакторе превращается в строку с пропуском и на доске выглядит так же
  const draft = draftFromData(data);
  assert.equal(draft.steps[1]!.prompt, "Старый этап\n[[c]]");
  assert.deepEqual(dataFromDraft(draft, data).expected.solutionBlockIds, ["a", "b", "c"]);
});
