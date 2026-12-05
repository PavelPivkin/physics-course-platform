import assert from "node:assert/strict";
import test from "node:test";
import type { BattleVerdict, RoundPackage } from "../../types/battle.ts";
import { clockOffset, correctInRound, createRoundFlow, reduceRoundFlow, remainingMs } from "./flow.ts";

const verdict = (correct: boolean): BattleVerdict => ({ correct, timedOut: false, correctText: "x", explanation: "y" });

function pack(statuses: Array<"new" | "open" | "done"> = ["new", "new", "new"]): RoundPackage {
  return {
    battleId: "b",
    round: 1,
    kind: "normal",
    topic: "math",
    topicTitle: "Математика",
    serverNow: "2026-12-05T10:00:00.000Z",
    questions: statuses.map((_, index) => ({
      index,
      id: `q${index}`,
      instanceId: "base",
      kind: index === 2 ? "number" : "single",
      skill: "s",
      prompt: "p",
      formula: null,
      options: index === 2 ? null : ["a", "b"],
      unit: null,
      format: null,
      limitSec: 30,
    })),
    progress: statuses.map((status, index) => ({
      index,
      status,
      ...(status === "open" ? { deadlineAt: "2026-12-05T10:00:30.000Z" } : {}),
      ...(status === "done" ? { verdict: verdict(true) } : {}),
    })),
  };
}

test("раунд проходится по порядку: открыть, ответить, вердикт, дальше", () => {
  let flow = createRoundFlow(pack());
  assert.equal(flow.phase, "ready");
  flow = reduceRoundFlow(flow, { type: "opening" });
  flow = reduceRoundFlow(flow, { type: "opened", deadlineAt: "2026-12-05T10:00:30.000Z" });
  assert.equal(flow.phase, "answering");
  assert.equal(flow.deadlineMs, Date.parse("2026-12-05T10:00:30.000Z"));
  flow = reduceRoundFlow(flow, { type: "submitting", response: "o1" });
  assert.equal(flow.phase, "submitting");
  flow = reduceRoundFlow(flow, { type: "verdict", verdict: verdict(true), roundComplete: false });
  assert.equal(flow.phase, "feedback");
  flow = reduceRoundFlow(flow, { type: "next" });
  assert.equal(flow.index, 1);
  assert.equal(flow.phase, "ready");
  assert.equal(flow.deadlineMs, null);
});

test("последний вердикт завершает раунд, «дальше» после него ничего не меняет", () => {
  let flow = createRoundFlow(pack(["done", "done", "open"]));
  assert.equal(flow.index, 2);
  assert.equal(flow.phase, "answering", "перезагрузка возвращает в открытый вопрос");
  flow = reduceRoundFlow(flow, { type: "submitting", response: "5" });
  flow = reduceRoundFlow(flow, { type: "verdict", verdict: verdict(false), roundComplete: true });
  assert.equal(flow.finished, true);
  assert.equal(correctInRound(flow), 3 - 1);
  assert.equal(reduceRoundFlow(flow, { type: "next" }), flow);
});

test("перезагрузка после ответа начинает со следующего непройденного вопроса", () => {
  const flow = createRoundFlow(pack(["done", "new", "new"]));
  assert.equal(flow.index, 1);
  assert.equal(flow.phase, "ready");
  assert.equal(createRoundFlow(pack(["done", "done", "done"])).finished, true);
});

test("ошибка старта таймера возвращает вопрос в ожидание", () => {
  let flow = reduceRoundFlow(createRoundFlow(pack()), { type: "opening" });
  flow = reduceRoundFlow(flow, { type: "openFailed" });
  assert.equal(flow.phase, "ready");
});

test("недопустимые переходы игнорируются", () => {
  const flow = createRoundFlow(pack());
  assert.equal(reduceRoundFlow(flow, { type: "submitting", response: "o1" }), flow);
  assert.equal(reduceRoundFlow(flow, { type: "next" }), flow);
  assert.equal(reduceRoundFlow(flow, { type: "verdict", verdict: verdict(true), roundComplete: false }), flow);
});

test("таймер идёт по серверным часам с учётом сдвига", () => {
  const offset = clockOffset("2026-12-05T10:00:10.000Z", Date.parse("2026-12-05T10:00:00.000Z"));
  assert.equal(offset, 10_000);
  const deadline = Date.parse("2026-12-05T10:00:30.000Z");
  assert.equal(remainingMs(deadline, offset, Date.parse("2026-12-05T10:00:05.000Z")), 15_000);
  assert.equal(remainingMs(deadline, offset, Date.parse("2026-12-05T10:01:00.000Z")), 0);
  assert.equal(remainingMs(null, 0, 0), 0);
});
