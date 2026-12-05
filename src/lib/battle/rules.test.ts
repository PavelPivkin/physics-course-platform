import assert from "node:assert/strict";
import test from "node:test";
import type { NumberQuestion, QuestionItem, SingleQuestion } from "../../types/assessment.ts";
import {
  availableTopics,
  answeredInTime,
  matchStatus,
  nextAction,
  offerTopics,
  pickRoundQuestions,
  rankForWins,
  roundStarter,
  roundWinner,
  timeLimitSec,
  winsToNextRank,
  type RoundScore,
} from "./rules.ts";

const normal = (no: number, a: number, b: number): RoundScore => ({ no, kind: "normal", a, b });

test("roundWinner: больше верных выигрывает, равенство — ничья", () => {
  assert.equal(roundWinner(3, 1), "a");
  assert.equal(roundWinner(0, 2), "b");
  assert.equal(roundWinner(2, 2), "draw");
});

test("roundStarter: нечётные раунды начинает вызвавший, чётные — соперник", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(roundStarter), ["a", "b", "a", "b", "a", "b", "a"]);
});

test("matchStatus: 3:0 после трёх раундов ещё не конец, 4:0 после четырёх — конец", () => {
  const three = matchStatus([normal(1, 3, 0), normal(2, 3, 0), normal(3, 2, 0)]);
  assert.equal(three.phase, "inProgress");
  const four = matchStatus([normal(1, 3, 0), normal(2, 3, 0), normal(3, 2, 0), normal(4, 3, 1)]);
  assert.equal(four.phase, "finished");
  assert.ok(four.phase === "finished" && four.winner === "a" && four.reason === "early");
});

test("matchStatus: 4:1 после пяти раундов — конец, 3:2 после пяти — нет", () => {
  const early = matchStatus([normal(1, 3, 0), normal(2, 3, 0), normal(3, 0, 3), normal(4, 3, 0), normal(5, 2, 1)]);
  assert.ok(early.phase === "finished" && early.winner === "a" && early.reason === "early");
  const open = matchStatus([normal(1, 3, 0), normal(2, 3, 0), normal(3, 0, 3), normal(4, 0, 3), normal(5, 2, 1)]);
  assert.equal(open.phase, "inProgress");
});

test("matchStatus: ничьи раундов не дают победы", () => {
  const status = matchStatus([normal(1, 2, 2), normal(2, 1, 1), normal(3, 3, 3), normal(4, 2, 2)]);
  assert.ok(status.phase === "inProgress" && status.winsA === 0 && status.winsB === 0);
});

test("matchStatus: после шести раундов побеждает тот, у кого больше выигранных", () => {
  const rounds = [normal(1, 3, 0), normal(2, 0, 3), normal(3, 3, 0), normal(4, 0, 3), normal(5, 3, 0), normal(6, 2, 2)];
  const status = matchStatus(rounds);
  assert.ok(status.phase === "finished" && status.winner === "a" && status.reason === "score");
});

test("matchStatus: равенство побед после шести ведёт к дополнительному раунду", () => {
  const rounds = [normal(1, 3, 0), normal(2, 0, 3), normal(3, 3, 0), normal(4, 0, 3), normal(5, 2, 2), normal(6, 1, 1)];
  const status = matchStatus(rounds);
  assert.ok(status.phase === "extraRound" && status.nextRound === 7);
});

test("matchStatus: исход дополнительного раунда решает матч, равенство — ничья", () => {
  const six = [normal(1, 3, 0), normal(2, 0, 3), normal(3, 3, 0), normal(4, 0, 3), normal(5, 2, 2), normal(6, 1, 1)];
  const won = matchStatus([...six, { no: 7, kind: "extra", a: 1, b: 2 }]);
  assert.ok(won.phase === "finished" && won.winner === "b" && won.reason === "extra");
  const draw = matchStatus([...six, { no: 7, kind: "extra", a: 2, b: 2 }]);
  assert.ok(draw.phase === "finished" && draw.winner === "draw" && draw.reason === "draw");
});

test("nextAction: тему выбирает и первым играет начинающий; второй ждёт его", () => {
  const fresh = { no: 1, kind: "normal" as const, topicChosen: false, done: { a: false, b: false } };
  assert.equal(nextAction("a", false, fresh), "pick");
  assert.equal(nextAction("b", false, fresh), "wait");
  const picked = { ...fresh, topicChosen: true };
  assert.equal(nextAction("a", false, picked), "play");
  assert.equal(nextAction("b", false, picked), "wait");
  const starterDone = { ...picked, done: { a: true, b: false } };
  assert.equal(nextAction("a", false, starterDone), "wait");
  assert.equal(nextAction("b", false, starterDone), "play");
  // Чётный раунд: наоборот.
  const even = { no: 2, kind: "normal" as const, topicChosen: false, done: { a: false, b: false } };
  assert.equal(nextAction("b", false, even), "pick");
  assert.equal(nextAction("a", false, even), "wait");
});

test("nextAction: в дополнительном раунде оба играют сразу; матч окончен — результат", () => {
  const extra = { no: 7, kind: "extra" as const, topicChosen: true, done: { a: false, b: false } };
  assert.equal(nextAction("a", false, extra), "play");
  assert.equal(nextAction("b", false, extra), "play");
  assert.equal(nextAction("a", true, null), "result");
});

const base = { revision: 1, level: 1 as const, skill: "s", skillIds: [], topicIds: [], tags: [], explanation: "" };
const single = (id: string, node: string, extra: Partial<SingleQuestion> = {}): SingleQuestion => ({
  ...base, id, node, kind: "single", prompt: "?", options: ["a", "b"], answer: 0, ...extra,
});
const number = (id: string, node: string, extra: Partial<NumberQuestion> = {}): NumberQuestion => ({
  ...base, id, node, kind: "number", prompt: "?", value: 1, ...extra,
});

test("availableTopics: нужны два теста и одна задача без рисунков, тема и вопросы не повторяются", () => {
  const bank: QuestionItem[] = [
    single("a1", "alpha"), single("a2", "alpha"), number("a3", "alpha"),
    single("b1", "beta"), number("b2", "beta"),
    single("c1", "gamma"), single("c2", "gamma", { visual: "vectors" }), single("c3", "gamma"), number("c4", "gamma"),
    single("d1", "delta"), single("d2", "delta"), number("d3", "delta", { needsVisual: "graph" }),
  ];
  const topics = availableTopics(bank).map((pool) => pool.node).sort();
  assert.deepEqual(topics, ["alpha", "gamma"]);
  assert.deepEqual(availableTopics(bank, ["a1"], []).map((pool) => pool.node), ["gamma"]);
  assert.deepEqual(availableTopics(bank, [], ["gamma"]).map((pool) => pool.node), ["alpha"]);
});

test("offerTopics и pickRoundQuestions: до трёх тем, 2 теста + 1 число", () => {
  const bank: QuestionItem[] = ["t1", "t2", "t3", "t4"].flatMap((node) => [
    single(`${node}-1`, node), single(`${node}-2`, node), single(`${node}-3`, node), number(`${node}-n`, node),
  ]);
  const pools = availableTopics(bank);
  assert.equal(offerTopics(pools).length, 3);
  assert.equal(offerTopics(pools.slice(0, 2)).length, 2);
  const picked = pickRoundQuestions(pools[0]);
  assert.equal(picked.length, 3);
  assert.deepEqual(picked.map((item) => item.questionId.endsWith("-n")), [false, false, true]);
  assert.equal(new Set(picked.map((item) => item.questionId)).size, 3);
});

test("timeLimitSec: тесты 30–45 с, числа 120–180 с", () => {
  assert.equal(timeLimitSec({ kind: "single" }), 30);
  assert.equal(timeLimitSec({ kind: "single", timeLimitSec: 90 }), 45);
  assert.equal(timeLimitSec({ kind: "single", timeLimitSec: 40 }), 40);
  assert.equal(timeLimitSec({ kind: "number" }), 120);
  assert.equal(timeLimitSec({ kind: "number", timeLimitSec: 300 }), 180);
});

test("answeredInTime: допуск на сеть около двух секунд", () => {
  assert.equal(answeredInTime(0, 31_000, 30), true);
  assert.equal(answeredInTime(0, 32_000, 30), true);
  assert.equal(answeredInTime(0, 32_001, 30), false);
});

test("лестница побед: ранги и остаток до следующей ступени", () => {
  assert.equal(rankForWins(0), 0);
  assert.equal(rankForWins(1), 1);
  assert.equal(rankForWins(9), 1);
  assert.equal(rankForWins(10), 2);
  assert.equal(rankForWins(200), 6);
  assert.equal(winsToNextRank(0), 1);
  assert.equal(winsToNextRank(38), 12);
  assert.equal(winsToNextRank(200), null);
});
