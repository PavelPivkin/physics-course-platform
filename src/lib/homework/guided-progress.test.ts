import assert from "node:assert/strict";
import test from "node:test";
import { createTaskSolutionData, normalizeTaskSolutionData } from "../../scripts/physics/task-solution-model.ts";
import {
  allRequiredFieldsFilled,
  isSolutionStepCorrect,
  placeSolutionBlock,
  visibleSolutionStepCount,
} from "./guided-progress.ts";

function sample() {
  return normalizeTaskSolutionData({
    mode: "guided",
    givenRows: [{ id: "mass", symbol: "m", value: "", unit: "" }],
    findRows: [{ id: "force", symbol: "F" }],
    siRows: [{ sourceId: "mass", coefficient: "", exponent: 0, unit: "" }],
    blocks: [
      { id: "law", content: "F=ma", kind: "formula" },
      { id: "calc", content: "Подставим значения", kind: "text" },
      { id: "decoy", content: "F=mg", kind: "formula" },
    ],
    solutionSteps: [
      { id: "model", prompt: "Выберем систему отсчёта" },
      { id: "law-step", prompt: "Запишем закон", expectedBlockId: "law" },
      { id: "calc-step", prompt: "Подставим числа", expectedBlockId: "calc" },
    ],
    expected: {
      given: [{ symbol: "m", value: "2", unit: "кг", siValue: 2, siUnit: "кг" }],
      find: ["F"],
      solutionBlockIds: ["law", "calc"],
      answer: { value: "4,9", unit: "Н" },
    },
  });
}

test("сначала открыт только первый пункт решения", () => {
  const data = sample();
  data.solutionSteps = [
    { id: "law-step", prompt: "Запишем закон", expectedBlockId: "law" },
    { id: "calc-step", prompt: "Подставим числа", expectedBlockId: "calc" },
  ];
  assert.equal(visibleSolutionStepCount(data), 1);
  assert.equal(isSolutionStepCorrect(data, 0), false);
});

test("неверный блок не открывает следующий пункт", () => {
  const data = sample();
  data.solutionSteps = [
    { id: "law-step", prompt: "Запишем закон", expectedBlockId: "law" },
    { id: "calc-step", prompt: "Подставим числа", expectedBlockId: "calc" },
  ];
  placeSolutionBlock(data, "decoy", 0);
  assert.equal(visibleSolutionStepCount(data), 1);
  assert.equal(isSolutionStepCorrect(data, 0), false);
});

test("верные пропуски текущего пункта открывают следующий", () => {
  const data = sample();
  data.solutionSteps = [
    { id: "law-step", prompt: "Запишем закон", expectedBlockId: "law" },
    { id: "calc-step", prompt: "Подставим числа", expectedBlockId: "calc" },
  ];
  placeSolutionBlock(data, "law", 0);
  assert.equal(visibleSolutionStepCount(data), 2);
  placeSolutionBlock(data, "calc", 1);
  assert.equal(visibleSolutionStepCount(data), 2);
  assert.equal(isSolutionStepCorrect(data, 1), true);
});

test("пункт без пропусков не стопорит сценарий", () => {
  const data = sample();
  assert.equal(data.solutionSteps[0]?.expectedBlockId, undefined);
  assert.equal(visibleSolutionStepCount(data), 2);
});

test("все поля заполнены учитывает Дано, СИ, Найти, пропуски и ответ", () => {
  const data = sample();
  assert.equal(allRequiredFieldsFilled(data), false);
  data.givenRows[0]!.value = "2";
  data.givenRows[0]!.unit = "кг";
  data.assembledBlockIds = ["law", "calc"];
  data.answer = { value: "1", unit: "Н" };
  assert.equal(allRequiredFieldsFilled(data), true);
  data.answer = { value: "", unit: "Н" };
  assert.equal(allRequiredFieldsFilled(data), false);
});

test("перевод в СИ обязателен, если исходная единица ещё не совпадает с эталоном", () => {
  const data = createTaskSolutionData();
  data.mode = "guided";
  data.givenRows = [{ id: "mass", symbol: "m", value: "500", unit: "г" }];
  data.findRows = [{ id: "force", symbol: "F" }];
  data.siRows = [{ sourceId: "mass", coefficient: "", exponent: 0, unit: "" }];
  data.expected = {
    given: [{ symbol: "m", value: "500", unit: "г", siValue: 0.5, siUnit: "кг" }],
    find: ["F"],
    solutionBlockIds: [],
    answer: { value: "4,9", unit: "Н" },
  };
  data.answer = { value: "4,9", unit: "Н" };
  assert.equal(allRequiredFieldsFilled(data), false);
  data.siRows[0] = { sourceId: "mass", coefficient: "0,5", exponent: 0, unit: "кг" };
  assert.equal(allRequiredFieldsFilled(data), true);
});
