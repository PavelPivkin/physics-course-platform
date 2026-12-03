import assert from "node:assert/strict";
import test from "node:test";
import type { ClozeQuestion, MatchQuestion, MultiQuestion, NumberQuestion, SingleQuestion } from "../../types/assessment.ts";
import {
  BASE_INSTANCE,
  gradeQuestion,
  instanceIds,
  instantiateQuestion,
  optionIdOf,
  optionIndexOf,
  parseNumberInput,
  registerCustomGrader,
} from "./grading.ts";

const base = {
  revision: 1,
  node: "friction",
  level: 1 as const,
  skill: "Навык",
  skillIds: ["navyk"],
  topicIds: ["friction"],
  tags: [],
  explanation: "",
};

const single: SingleQuestion = { ...base, id: "s", kind: "single", prompt: "?", options: ["a", "b", "c"], answer: 1 };
const multi: MultiQuestion = { ...base, id: "m", kind: "multi", prompt: "?", options: ["a", "b", "c", "d"], answers: [0, 2] };
const number: NumberQuestion = {
  ...base, id: "n", kind: "number", prompt: "?", value: 20, unit: "Н",
  variants: [{ id: "v1", value: 12, prompt: "другое условие" }],
};
const cloze: ClozeQuestion = {
  ...base, id: "c", kind: "cloze", prompt: "?",
  parts: [{ blank: "b1" }, " и ", { blank: "b2" }],
  terms: [{ id: "x", label: "x" }, { id: "y", label: "y" }, { id: "z", label: "z" }],
  blanks: [{ id: "b1", correct: "x" }, { id: "b2", correct: "y" }],
};

test("идентификаторы вариантов стабильны и привязаны к авторскому порядку", () => {
  assert.equal(optionIdOf(0), "o1");
  assert.equal(optionIndexOf("o3", 3), 2);
  assert.equal(optionIndexOf("o4", 3), -1, "вне диапазона");
  assert.equal(optionIndexOf("x1", 3), -1);
});

test("single: верно только выбранный вариант по id", () => {
  assert.equal(gradeQuestion(single, "o2")?.correct, true);
  assert.equal(gradeQuestion(single, "o1")?.correct, false);
  assert.equal(gradeQuestion(single, "1")?.correct, false, "индекс вместо id не принимается");
  assert.equal(gradeQuestion(single, null)?.correct, false);
});

test("multi: балл = верные минус лишние, полный ответ только при точном совпадении", () => {
  assert.deepEqual(gradeQuestion(multi, ["o1", "o3"]), { correct: true, score: 2, maxScore: 2 });
  assert.deepEqual(gradeQuestion(multi, ["o1"]), { correct: false, score: 1, maxScore: 2 });
  assert.deepEqual(gradeQuestion(multi, ["o1", "o2"]), { correct: false, score: 0, maxScore: 2 });
  assert.deepEqual(gradeQuestion(multi, ["o1", "o3", "o4"]), { correct: false, score: 1, maxScore: 2 });
  assert.equal(gradeQuestion(multi, ["o1", "o1", "o3"])?.correct, true, "повтор не меняет ответ");
});

test("number: запятая, степени десяти, единицы и допуск", () => {
  assert.equal(parseNumberInput("1,5"), 1.5);
  assert.equal(parseNumberInput("1.5 м/с"), 1.5);
  assert.equal(parseNumberInput("6·10²"), 600);
  assert.equal(parseNumberInput("7,2*10^-4"), 7.2e-4);
  assert.equal(parseNumberInput("6e2"), 600);
  assert.equal(parseNumberInput("7,2·10⁻⁴"), 7.2e-4);
  assert.equal(parseNumberInput("10^-3"), 1e-3);
  assert.ok(Number.isNaN(parseNumberInput("много")));
  assert.ok(Number.isNaN(parseNumberInput("")));

  assert.equal(gradeQuestion(number, "20")?.correct, true);
  assert.equal(gradeQuestion(number, "20 Н")?.correct, true);
  assert.equal(gradeQuestion(number, "2·10^1")?.correct, true);
  assert.equal(gradeQuestion(number, "20,05")?.correct, true, "в пределах 0,5%");
  assert.equal(gradeQuestion(number, "21")?.correct, false);
  assert.equal(gradeQuestion(number, "abc")?.correct, false);
  assert.equal(gradeQuestion({ ...number, absTolerance: 1 }, "21")?.correct, true, "явный абсолютный допуск");
});

test("number: экземпляр шаблона подменяет ответ, неизвестный экземпляр — базовый вопрос", () => {
  assert.deepEqual(instanceIds(number), [BASE_INSTANCE, "v1"]);
  assert.equal(gradeQuestion(number, "12", "v1")?.correct, true);
  assert.equal(gradeQuestion(number, "20", "v1")?.correct, false);
  assert.equal(instantiateQuestion(number, "v1").prompt, "другое условие");
  assert.equal(instantiateQuestion(number, "none"), number);
});

test("cloze: балл — число верных пропусков", () => {
  assert.deepEqual(gradeQuestion(cloze, { b1: "x", b2: "y" }), { correct: true, score: 2, maxScore: 2 });
  assert.deepEqual(gradeQuestion(cloze, { b1: "x", b2: "z" }), { correct: false, score: 1, maxScore: 2 });
  assert.deepEqual(gradeQuestion(cloze, null), { correct: false, score: 0, maxScore: 2 });
});

const match: MatchQuestion = {
  ...base, id: "p", kind: "match", prompt: "?",
  left: [{ id: "A", label: "явление" }, { id: "B", label: "величина" }],
  right: [{ id: "1", label: "сила" }, { id: "2", label: "кипение" }, { id: "3", label: "мензурка" }],
  answers: { A: "2", B: "1" },
};

test("match: балл — число верных пунктов, повтор варианта справа допустим", () => {
  assert.deepEqual(gradeQuestion(match, { A: "2", B: "1" }), { correct: true, score: 2, maxScore: 2 });
  assert.deepEqual(gradeQuestion(match, { A: "2", B: "3" }), { correct: false, score: 1, maxScore: 2 });
  assert.deepEqual(gradeQuestion(match, { A: "1", B: "1" }), { correct: false, score: 1, maxScore: 2 });
  assert.deepEqual(gradeQuestion(match, null), { correct: false, score: 0, maxScore: 2 });
});

test("custom: без зарегистрированной проверки ответ проверить нельзя", () => {
  const custom = { ...base, id: "x", kind: "custom" as const, prompt: "?", mechanicId: "demo-mechanic" };
  assert.equal(gradeQuestion(custom, "что угодно"), null);
  registerCustomGrader("demo-mechanic", (_question, response) => ({ correct: response === "ok", score: response === "ok" ? 1 : 0, maxScore: 1 }));
  assert.equal(gradeQuestion(custom, "ok")?.correct, true);
  assert.equal(gradeQuestion(custom, "no")?.correct, false);
});
