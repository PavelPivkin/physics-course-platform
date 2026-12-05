import assert from "node:assert/strict";
import test from "node:test";
import { topics } from "../../data/catalog.ts";
import { graphNodeById, graphNodes } from "../../data/intensiveGraph.ts";
import { presentationDecks } from "../../data/presentations.ts";
import { boardTaskRegistry } from "../../data/boardTasks.ts";
import { ogeTaskFromAnalogId } from "../../data/ogeExam.ts";
import { questionBank, questionById } from "../../data/questionBank.ts";
import { testById, testForTopic, tests } from "../../data/tests.ts";
import { instanceIds } from "./grading.ts";

const topicSlugs = new Set(topics.map((topic) => topic.slug));

test("вопросы банка: уникальные id, стабильные метаданные и корректные ответы", () => {
  assert.equal(new Set(questionBank.map((question) => question.id)).size, questionBank.length);
  for (const question of questionBank) {
    assert.ok(graphNodeById.has(question.node), `${question.id}: неизвестный узел ${question.node}`);
    assert.ok(question.revision >= 1);
    assert.ok(question.skillIds.length > 0, `${question.id}: нет skillIds`);
    assert.ok(question.explanation, `${question.id}: нет объяснения`);
    if (question.ogeTask !== undefined) {
      assert.ok(question.ogeTask >= 1 && question.ogeTask <= 22, `${question.id}: номер ОГЭ ${question.ogeTask}`);
    }
    const analog = ogeTaskFromAnalogId(question.id);
    if (analog) assert.equal(question.ogeTask, analog, `${question.id}: номер бланка не совпадает с id`);
    for (const topicId of question.topicIds) assert.ok(topicSlugs.has(topicId), `${question.id}: нет темы ${topicId}`);
    if (question.kind === "single") {
      assert.ok(question.answer >= 0 && question.answer < question.options.length, `${question.id}: ответ вне диапазона`);
    }
    if (question.kind === "multi") {
      assert.ok(question.answers.length > 0 && question.answers.every((index) => index >= 0 && index < question.options.length), `${question.id}: ответы multi`);
    }
    if (question.kind === "number") assert.ok(Number.isFinite(question.value), `${question.id}: нет числа`);
    if (question.kind === "cloze") {
      const termIds = new Set(question.terms.map((term) => term.id));
      const inText = question.parts.flatMap((part) => (typeof part === "string" ? [] : [part.blank]));
      assert.deepEqual([...inText].sort(), question.blanks.map((blank) => blank.id).sort(), `${question.id}: пропуски в тексте и в blanks`);
      for (const blank of question.blanks) {
        assert.ok(termIds.has(blank.correct), `${question.id}: ответ ${blank.correct} не из набора терминов`);
        for (const choice of blank.choices ?? []) assert.ok(termIds.has(choice), `${question.id}: вариант ${choice} не из набора терминов`);
        if (blank.choices) assert.ok(blank.choices.includes(blank.correct), `${question.id}: среди вариантов нет верного`);
      }
    }
    if (question.kind === "match") {
      const rightIds = new Set(question.right.map((item) => item.id));
      assert.ok(question.left.length > 0 && question.right.length > 0, `${question.id}: пустое соответствие`);
      assert.equal(new Set(question.left.map((item) => item.id)).size, question.left.length, `${question.id}: повторяющиеся id слева`);
      assert.equal(new Set(question.right.map((item) => item.id)).size, question.right.length, `${question.id}: повторяющиеся id справа`);
      for (const left of question.left) {
        const rightId: string | undefined = question.answers[left.id];
        assert.ok(rightId, `${question.id}: нет ответа для ${left.id}`);
        assert.ok(rightIds.has(rightId), `${question.id}: ответ ${rightId} не из вариантов справа`);
      }
    }
    assert.equal(new Set(instanceIds(question)).size, instanceIds(question).length, `${question.id}: повторяющиеся id вариантов`);
  }
  for (const task of boardTaskRegistry) {
    const analog = ogeTaskFromAnalogId(task.id);
    if (analog) assert.equal(task.ogeTask, analog, `${task.id}: номер бланка не совпадает с id`);
    if (task.ogeTask !== undefined) assert.ok(task.ogeTask >= 1 && task.ogeTask <= 22, `${task.id}: номер ОГЭ ${task.ogeTask}`);
  }
});

test("тесты: ядро и теория существуют, пулы наполнены, id уникальны", () => {
  assert.equal(new Set(tests.map((test) => test.id)).size, tests.length);
  for (const definition of tests) {
    for (const id of definition.coreQuestionIds) assert.ok(questionById.has(id), `${definition.id}: нет вопроса ${id}`);
    for (const topicId of definition.topicIds) assert.ok(topicSlugs.has(topicId), `${definition.id}: нет темы ${topicId}`);
    assert.ok(topicSlugs.has(definition.theoryRef.topicSlug), `${definition.id}: нет темы теории`);
    assert.ok(definition.passRatio > 0 && definition.passRatio <= 1);
    if (definition.showOnTopicPage !== false) {
      assert.ok(testForTopic(definition.topicIds[0]), `${definition.id}: тест не находится по теме`);
    }
  }
});

test("узлы карты, лекции и вопросы ссылаются на существующие тесты и темы", () => {
  for (const node of graphNodes) {
    if (node.testId) assert.ok(testById.has(node.testId), `${node.id}: нет теста ${node.testId}`);
    if (node.topicSlug) assert.ok(topicSlugs.has(node.topicSlug), `${node.id}: нет темы ${node.topicSlug}`);
  }
  for (const deck of presentationDecks) {
    if (deck.testId) assert.ok(testById.has(deck.testId), `${deck.slug}: нет теста ${deck.testId}`);
    for (const slide of deck.slides) {
      if (!slide.clozeQuestionId) continue;
      const question = questionById.get(slide.clozeQuestionId);
      assert.ok(question, `${deck.slug}: нет вопроса ${slide.clozeQuestionId}`);
      assert.equal(question.kind, "cloze", `${deck.slug}: слайд cloze ссылается не на cloze`);
    }
  }
});
