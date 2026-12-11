import assert from "node:assert/strict";
import test from "node:test";
import { duelQuestionPool, getBoardTask, getQuestion, publishedQuestions } from "./bank-cache.mjs";

test("серверный кеш банка поднимается из TS-снимка", () => {
  const questions = publishedQuestions();
  assert.ok(questions.length > 0);
  const first = questions[0];
  assert.equal(getQuestion(first.id)?.id, first.id);
  assert.ok(duelQuestionPool().every((question) => question.kind === "single" && !question.visual));
  assert.ok(getBoardTask("friction-spring")?.scene === "friction-spring");
});
