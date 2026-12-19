import assert from "node:assert/strict";
import test from "node:test";
import { tests } from "../../data/tests.ts";
import { questionById } from "../../data/questionBank.ts";
import { hydratePublishedTests, publishedTestById, publishedTestForTopic } from "./published.ts";
import { validateTestInput } from "./validate.ts";

test("seed-тесты проходят валидатор", () => {
  const known = new Set(questionById.keys());
  for (const definition of tests) {
    const stored = validateTestInput({ ...definition, status: "published", revision: 1 }, { knownQuestionIds: known });
    assert.equal(stored.id, definition.id);
    assert.equal(stored.coreQuestionIds.length, definition.coreQuestionIds.length);
  }
});

test("валидатор отвергает неизвестный вопрос ядра и пустой тест", () => {
  const known = new Set(["f1"]);
  assert.throws(() => validateTestInput({ ...tests[0], coreQuestionIds: ["missing"] }, { knownQuestionIds: known }));
  assert.throws(() => validateTestInput({ ...tests[0], coreQuestionIds: [], variablePools: [] }));
});

test("гидрация тестов обновляет поиск по теме", () => {
  hydratePublishedTests([{ ...tests[0], title: "Новое имя", topicIds: ["math-foundations"] }]);
  assert.equal(publishedTestById.get("math-si")?.title, "Новое имя");
  assert.equal(publishedTestForTopic("math-foundations")?.title, "Новое имя");
  hydratePublishedTests(tests);
});
