import assert from "node:assert/strict";
import test from "node:test";
import { normalizeTaskSolutionData } from "../../scripts/physics/task-solution-model.ts";
import { applyHomeworkDraft, homeworkDraftFromSolution, parseHomeworkDraft } from "./local-draft.ts";

function sample() {
  return normalizeTaskSolutionData({
    mode: "guided",
    givenRows: [{ id: "mass", symbol: "m", value: "", unit: "" }],
    findRows: [{ id: "force", symbol: "F" }],
    siRows: [{ sourceId: "mass", coefficient: "", exponent: 0, unit: "" }],
    blocks: [
      { id: "law", content: "F=ma", kind: "formula" },
      { id: "calc", content: "Подставим\nзначения", kind: "text" },
    ],
    solutionSteps: [{ id: "law-step", prompt: "Запишем закон", expectedBlockId: "law" }],
    expected: {
      given: [{ symbol: "m", value: "2", unit: "кг" }],
      find: ["F"],
      solutionBlockIds: ["law"],
      answer: { value: "4", unit: "Н" },
    },
  });
}

test("черновик возвращает заполненные поля на ту же задачу", () => {
  const base = sample();
  const filled = applyHomeworkDraft(base, {
    siMode: "scientific",
    givenRows: [{ id: "mass", value: "2", unit: "кг" }],
    siRows: [{ sourceId: "mass", coefficient: "2", exponent: 0, unit: "кг" }],
    assembledBlockIds: ["law", "missing"],
    answer: { value: "4", unit: "Н" },
  });
  assert.equal(filled.givenRows[0]?.value, "2");
  assert.equal(filled.siMode, "scientific");
  assert.deepEqual(filled.assembledBlockIds, ["law"]);
  assert.equal(filled.answer.unit, "Н");
  assert.equal(base.givenRows[0]?.value, "");
});

test("битый черновик не читается как решение", () => {
  assert.equal(parseHomeworkDraft("нет"), null);
  const parsed = parseHomeworkDraft({ givenRows: [{ id: "mass", value: 2 }], assembledBlockIds: ["law"] });
  assert.equal(parsed?.givenRows[0]?.value, "");
  assert.deepEqual(homeworkDraftFromSolution(sample()).assembledBlockIds, []);
});
