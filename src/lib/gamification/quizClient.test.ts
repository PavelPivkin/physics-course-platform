import assert from "node:assert/strict";
import test from "node:test";
import { initialQuizState, reduceQuiz, secondsLeft } from "./quizClient.ts";

const players = [
  { id: "a", name: "Анна", avatar: {}, score: 0, correct: 0, connected: true },
  { id: "b", name: "Борис", avatar: {}, score: 0, correct: 0, connected: true },
];

test("reducer комнаты: лобби → вопрос → ответ → раскрытие → финал", () => {
  let state = reduceQuiz(initialQuizState, { type: "quiz:joined", code: "ABCDE", mode: "coop", you: "a", hostId: "a", players }, 1000);
  assert.equal(state.phase, "lobby");
  assert.equal(state.code, "ABCDE");
  assert.equal(state.mode, "coop");

  state = reduceQuiz(state, { type: "quiz:lobby", hostId: "b", players: [players[1]] }, 1100);
  assert.equal(state.hostId, "b");
  assert.equal(state.players.length, 1);

  const question = { id: "q1", skill: "S", prompt: "?", formula: null, options: ["1", "2"] };
  state = reduceQuiz(state, { type: "quiz:question", index: 0, total: 8, seconds: 20, question }, 5000);
  assert.equal(state.phase, "question");
  assert.equal(secondsLeft(state, 5000), 20);
  assert.equal(secondsLeft(state, 15_000), 10);
  assert.equal(secondsLeft(state, 99_000), 0, "отсчёт не уходит в минус");

  state = reduceQuiz(state, { type: "quiz:answered", playerId: "b" }, 5100);
  state = reduceQuiz(state, { type: "quiz:answered", playerId: "b" }, 5200);
  assert.deepEqual(state.answered, ["b"], "повторное уведомление не дублируется");

  state = reduceQuiz(state, { type: "quiz:reveal", answer: 1, explanation: "потому что", results: [], players, teamCorrect: 1 }, 6000);
  assert.equal(state.phase, "reveal");
  assert.equal(state.reveal?.answer, 1);
  assert.equal(secondsLeft(state, 6000), 0);

  state = reduceQuiz(state, { type: "quiz:question", index: 1, total: 8, seconds: 20, question }, 10_000);
  assert.deepEqual(state.answered, [], "новый вопрос сбрасывает отметки ответов");
  assert.equal(state.reveal, null);

  state = reduceQuiz(state, { type: "quiz:finished", total: 8, ranking: players }, 12_000);
  assert.equal(state.phase, "finished");
  assert.equal(state.ranking.length, 2);
});

test("reducer комнаты: ошибка и неизвестные сообщения не ломают состояние", () => {
  const state = reduceQuiz(initialQuizState, { type: "quiz:error", message: "Комната не найдена" }, 0);
  assert.equal(state.error, "Комната не найдена");
  assert.equal(state.phase, "idle");
  assert.equal(reduceQuiz(state, { type: "что-то-новое" }, 0), state);
});
