import assert from "node:assert/strict";
import test from "node:test";
import { questionBank } from "../../data/questionBank.ts";
import { tests } from "../../data/tests.ts";
import { buildFixedSession, buildTestSession, hashString, mulberry32, seededShuffle, testCandidates } from "./session.ts";

test("mulberry32 и hashString детерминированы", () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
  assert.equal(hashString("abc"), hashString("abc"));
  assert.notEqual(hashString("abc"), hashString("abd"));
  assert.deepEqual(seededShuffle([1, 2, 3, 4, 5], mulberry32(7)), seededShuffle([1, 2, 3, 4, 5], mulberry32(7)));
});

for (const definition of tests) {
  test(`тест ${definition.id}: один seed — одна и та же сессия`, () => {
    const first = buildTestSession(definition, questionBank, 123);
    const again = buildTestSession(definition, questionBank, 123);
    assert.deepEqual(first.items.map((item) => [item.questionId, item.instanceId, item.part]), again.items.map((item) => [item.questionId, item.instanceId, item.part]));
    assert.equal(first.sessionId, again.sessionId);
  });

  test(`тест ${definition.id}: ядро идёт первым и в заданном порядке, вопросы не повторяются`, () => {
    const session = buildTestSession(definition, questionBank, 99);
    const core = session.items.filter((item) => item.part === "core").map((item) => item.questionId);
    assert.deepEqual(core, definition.coreQuestionIds);
    assert.deepEqual(session.items.slice(0, core.length).map((item) => item.part), core.map(() => "core"));
    assert.equal(new Set(session.items.map((item) => item.questionId)).size, session.items.length);
    const expectedVariable = definition.variablePools.reduce((sum, pool) => sum + pool.count, 0);
    assert.equal(session.items.length - core.length, expectedVariable, "пулы достаточно большие, чтобы выдать запрошенное число вопросов");
  });

  if (definition.variablePools.length > 0) {
    test(`тест ${definition.id}: seed меняет вариативную часть хотя бы на некоторых запусках`, () => {
      const signatures = new Set<string>();
      for (let seed = 1; seed <= 40; seed += 1) {
        signatures.add(buildTestSession(definition, questionBank, seed).items.map((item) => `${item.questionId}:${item.instanceId}`).join("|"));
      }
      assert.ok(signatures.size > 1, "наборы должны различаться");
    });
  }

  test(`тест ${definition.id}: кандидаты включают ядро`, () => {
    const ids = new Set(testCandidates(definition, questionBank).map((question) => question.id));
    for (const id of definition.coreQuestionIds) assert.ok(ids.has(id));
  });
}

test("фиксированная сессия узла выбирает экземпляры по seed", () => {
  const questions = questionBank.filter((question) => question.node === "friction");
  const first = buildFixedSession("node-friction", questions, 5);
  const again = buildFixedSession("node-friction", questions, 5);
  assert.equal(first.items.length, questions.length);
  assert.deepEqual(first.items.map((item) => item.instanceId), again.items.map((item) => item.instanceId));
});
