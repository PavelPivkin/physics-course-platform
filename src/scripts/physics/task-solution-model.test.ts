import assert from "node:assert/strict";
import test from "node:test";
import katex from "katex";
import { createTaskSolutionData, identifierToLatex, normalizeTaskSolutionData, normalizeTaskSolutionLayout, siConversionRequired, taskSolutionCheckMessage, validateTaskSolution } from "./task-solution-model.ts";

test("преобразует цифровой суффикс физической величины в индекс KaTeX", () => {
  assert.equal(identifierToLatex("M1"), "M_{1}");
  assert.equal(identifierToLatex("M 1"), "M_{1}");
  assert.equal(identifierToLatex("v_0"), "v_0");
});

test("сохраняет пробел после команды LaTeX в обозначении величины", () => {
  assert.equal(identifierToLatex("\\Delta T"), "\\Delta T");
  assert.equal(identifierToLatex("\\Delta t"), "\\Delta t");
  assert.equal(identifierToLatex("\\Delta\\ell"), "\\Delta\\ell");
  assert.equal(identifierToLatex("  \\Delta   T  "), "\\Delta T");
  const html = katex.renderToString(identifierToLatex("\\Delta T"), { throwOnError: false, strict: false });
  assert.equal(html.includes("katex-error") || html.includes("\\DeltaT"), false);
  assert.match(html, /Δ/);
});

test("автоматически оставляет одну пустую строку в Дано и Найти", () => {
  const data = normalizeTaskSolutionData({
    givenRows: [{ id: "m", symbol: "m", value: "2", unit: "кг" }],
    findRows: [{ id: "f", symbol: "F" }],
  });
  assert.equal(data.givenRows.length, 2);
  assert.equal(data.findRows.length, 2);
  assert.equal(data.givenRows.at(-1)?.symbol, "");
});

test("удаляет пустые величины, сохраняет порядок остальных и переносит кнопку добавления в конец", () => {
  const data = normalizeTaskSolutionData({
    givenRows: [
      { id: "deleted", symbol: "", value: "5", unit: "кг" },
      { id: "speed", symbol: "v", value: "10", unit: "м/с" },
      { id: "time", symbol: "t", value: "2", unit: "с" },
    ],
    findRows: [
      { id: "deleted-find", symbol: "" },
      { id: "distance", symbol: "s" },
    ],
  });

  assert.deepEqual(data.givenRows.map((row) => row.symbol), ["v", "t", ""]);
  assert.deepEqual(data.findRows.map((row) => row.symbol), ["s", ""]);

  const normalizedAgain = normalizeTaskSolutionData(data);
  assert.equal(normalizedAgain.givenRows.at(-1)?.id, data.givenRows.at(-1)?.id);
  assert.equal(normalizedAgain.findRows.at(-1)?.id, data.findRows.at(-1)?.id);
});

test("ограничивает размеры внутренних колонок шаблона", () => {
  assert.deepEqual(normalizeTaskSolutionLayout({ givenWidth: 10, siWidth: 9999, givenHeight: 10, answerHeight: 9999 }, 900, 600), {
    givenWidth: 190,
    siWidth: 450,
    siCollapsed: false,
    givenHeight: 170,
    answerHeight: 370,
  });
});

test("сохраняет ширину СИ при сворачивании колонки", () => {
  const layout = normalizeTaskSolutionLayout({ siWidth: 260, siCollapsed: true });
  assert.equal(layout.siCollapsed, true);
  assert.equal(layout.siWidth, 260);
});

test("проверяет Дано, СИ, порядок блоков и ответ", () => {
  const data = createTaskSolutionData();
  data.mode = "guided";
  data.givenRows = [{ id: "mass", symbol: "m", value: "500", unit: "г" }, { id: "empty", symbol: "", value: "", unit: "" }];
  data.findRows = [{ id: "force", symbol: "F" }, { id: "empty-find", symbol: "" }];
  data.siRows = [{ sourceId: "mass", coefficient: "0.5", exponent: 0, unit: "кг" }];
  data.blocks = [{ id: "law", content: "F=ma", kind: "formula" }, { id: "calc", content: "Подставим значения", kind: "text" }];
  data.assembledBlockIds = ["law", "calc"];
  data.answer = { value: "4,9", unit: "Н" };
  data.expected = {
    given: [{ symbol: "m", value: "500", unit: "г", siValue: .5, siUnit: "кг" }],
    find: ["F"],
    solutionBlockIds: ["law", "calc"],
    answer: { value: "4.9", unit: "Н" },
  };
  const result = validateTaskSolution(data);
  assert.equal(result.complete, true);
  assert.equal(result.si.mass, "correct");
});

test("нормализует шаги решения и оставляет только существующие формульные блоки", () => {
  const data = normalizeTaskSolutionData({
    blocks: [{ id: "law", content: "F=ma", kind: "formula" }],
    solutionSteps: [
      { id: "model", prompt: "Выберем систему отсчёта" },
      { id: "law-step", prompt: "Запишем закон", expectedBlockId: "law" },
      { id: "missing", prompt: "Несуществующий блок", expectedBlockId: "missing" },
    ],
  });

  assert.deepEqual(data.solutionSteps, [
    { id: "model", prompt: "Выберем систему отсчёта", expectedBlockId: undefined },
    { id: "law-step", prompt: "Запишем закон", expectedBlockId: "law" },
    { id: "missing", prompt: "Несуществующий блок", expectedBlockId: undefined },
  ]);
});

test("сохраняет пустые слоты между перетаскиваемыми формулами", () => {
  const data = normalizeTaskSolutionData({
    blocks: [
      { id: "first", content: "F=ma", kind: "formula" },
      { id: "third", content: "N=mg", kind: "formula" },
    ],
    solutionSteps: [
      { id: "one", prompt: "Первый шаг", expectedBlockId: "first" },
      { id: "two", prompt: "Второй шаг", expectedBlockId: "first" },
      { id: "three", prompt: "Третий шаг", expectedBlockId: "third" },
    ],
    assembledBlockIds: ["first", "", "third"],
  });

  assert.deepEqual(data.assembledBlockIds, ["first", "", "third"]);
});

test("тост проверки называет неверные блоки решения", () => {
  const data = createTaskSolutionData();
  data.mode = "guided";
  data.givenRows = [{ id: "mass", symbol: "m", value: "500", unit: "г" }, { id: "empty", symbol: "", value: "", unit: "" }];
  data.findRows = [{ id: "force", symbol: "F" }, { id: "empty-find", symbol: "" }];
  data.siRows = [{ sourceId: "mass", coefficient: "0.5", exponent: 0, unit: "кг" }];
  data.blocks = [{ id: "law", content: "F=ma", kind: "formula" }];
  data.assembledBlockIds = ["law"];
  data.answer = { value: "1", unit: "Н" };
  data.expected = {
    given: [{ symbol: "m", value: "500", unit: "г", siValue: .5, siUnit: "кг" }],
    find: ["F"],
    solutionBlockIds: ["law"],
    answer: { value: "4.9", unit: "Н" },
  };
  assert.equal(taskSolutionCheckMessage(data), "Неверно: Ответ");
  data.givenRows[0].value = "400";
  data.siRows[0].coefficient = "1";
  assert.equal(taskSolutionCheckMessage(data), "Неверно: Дано, СИ, Ответ");
});

test("не требует СИ, если величины уже записаны в СИ", () => {
  const data = createTaskSolutionData();
  data.mode = "guided";
  data.givenRows = [{ id: "mass", symbol: "m", value: "10", unit: "кг" }, { id: "empty", symbol: "", value: "", unit: "" }];
  data.findRows = [{ id: "mu", symbol: "\\mu" }, { id: "empty-find", symbol: "" }];
  data.answer = { value: "0,4", unit: "" };
  data.expected = {
    given: [{ symbol: "m", value: "10", unit: "кг", siValue: 10, siUnit: "кг" }],
    find: ["\\mu"],
    solutionBlockIds: [],
    answer: { value: "0,4", unit: "" },
  };
  assert.equal(siConversionRequired(data.expected.given[0]!), false);
  assert.equal(validateTaskSolution(data).complete, true);
  assert.equal(taskSolutionCheckMessage(data), "Решение заполнено верно");
});

test("принимает Н/кг вместо м/с² в Дано, СИ и ответе", () => {
  const data = createTaskSolutionData();
  data.mode = "guided";
  data.givenRows = [{ id: "g", symbol: "g", value: "10", unit: "Н/кг" }, { id: "empty", symbol: "", value: "", unit: "" }];
  data.findRows = [{ id: "a", symbol: "a" }, { id: "empty-find", symbol: "" }];
  data.siRows = [{ sourceId: "g", coefficient: "10", exponent: 0, unit: "Н / кг" }];
  data.answer = { value: "10", unit: "Н/кг" };
  data.expected = {
    given: [{ symbol: "g", value: "10", unit: "м/с²", siValue: 10, siUnit: "м/с²" }],
    find: ["a"],
    solutionBlockIds: [],
    answer: { value: "10", unit: "м/с²" },
  };
  assert.equal(siConversionRequired(data.expected.given[0]!), false);
  assert.equal(validateTaskSolution(data).complete, true);
});

test("требует СИ только для величин, которые ещё нужно перевести", () => {
  const data = createTaskSolutionData();
  data.mode = "guided";
  data.givenRows = [
    { id: "mass", symbol: "m", value: "2", unit: "кг" },
    { id: "length", symbol: "a", value: "40", unit: "см" },
    { id: "empty", symbol: "", value: "", unit: "" },
  ];
  data.findRows = [{ id: "b", symbol: "b" }, { id: "empty-find", symbol: "" }];
  data.siRows = [
    { sourceId: "mass", coefficient: "", exponent: 0, unit: "" },
    { sourceId: "length", coefficient: "0,04", exponent: 0, unit: "м" },
  ];
  data.answer = { value: "30", unit: "см" };
  data.expected = {
    given: [
      { symbol: "m", value: "2", unit: "кг", siValue: 2, siUnit: "кг" },
      { symbol: "a", value: "40", unit: "см", siValue: 0.04, siUnit: "м" },
    ],
    find: ["b"],
    solutionBlockIds: [],
    answer: { value: "30", unit: "см" },
  };
  assert.equal(siConversionRequired(data.expected.given[0]!), false);
  assert.equal(siConversionRequired(data.expected.given[1]!), true);
  assert.equal(validateTaskSolution(data).complete, true);
  data.siRows[1]!.coefficient = "";
  assert.equal(taskSolutionCheckMessage(data), "Неверно: СИ");
});
