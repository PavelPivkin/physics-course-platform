import assert from "node:assert/strict";
import test from "node:test";
import { examPointsForAttempt, markFromPrimary, ogeTaskFromAnalogId } from "../../data/ogeExam.ts";
import { ogeTaskOfItemId } from "./items.ts";
import { parentOgeSnapshot, projectStudentOge, type OgeAttemptRow } from "./project.ts";

const at = (day: string, rest: Omit<OgeAttemptRow, "createdAt">): OgeAttemptRow => ({
  ...rest,
  createdAt: `${day}T12:00:00.000Z`,
});

test("v2-01 — задание №1, пара величин и единиц — №2", () => {
  assert.equal(ogeTaskFromAnalogId("v2-01"), 1);
  assert.equal(ogeTaskOfItemId("v2-01"), 1);
  assert.equal(ogeTaskOfItemId("v2-16"), 16);
  assert.equal(ogeTaskOfItemId("v2-22"), 22);
  assert.equal(ogeTaskOfItemId("unit-match:force"), 2);
  assert.equal(ogeTaskOfItemId("term-sorter:Диффузия"), 1);
  assert.equal(ogeTaskOfItemId("device-principles:generator"), 1);
  assert.equal(ogeTaskOfItemId("b1"), undefined);
});

test("первичный балл: одна ошибка в соответствии даёт 1, две — 0", () => {
  assert.equal(examPointsForAttempt(1, 3, 3), 2);
  assert.equal(examPointsForAttempt(1, 2, 3), 1);
  assert.equal(examPointsForAttempt(1, 1, 3), 0);
  assert.equal(examPointsForAttempt(1, 0, 3), 0);
  assert.equal(examPointsForAttempt(1, 0, 1), 0);
  assert.equal(examPointsForAttempt(1, 1, 1), 2);
  assert.equal(examPointsForAttempt(6, 1, 1), 1);
  assert.equal(examPointsForAttempt(6, 0, 1), 0);
  assert.equal(examPointsForAttempt(17, 1, 1), 0);
});

test("шкала отметки: границы 9/10, 19/20, 29/30", () => {
  assert.equal(markFromPrimary(9), 2);
  assert.equal(markFromPrimary(10), 3);
  assert.equal(markFromPrimary(19), 3);
  assert.equal(markFromPrimary(20), 4);
  assert.equal(markFromPrimary(29), 4);
  assert.equal(markFromPrimary(30), 5);
  assert.equal(markFromPrimary(39), 5);
});

test("пустой номер даёт 0, несданные не поднимают отметку", () => {
  const projection = projectStudentOge([], [], new Date("2026-12-04T12:00:00.000Z"));
  assert.equal(projection.tasks[0].projected, 0);
  assert.equal(projection.primary, 0);
  assert.equal(projection.mark, 2);
  assert.equal(projection.hasAutoAttempts, false);
  assert.equal(parentOgeSnapshot(projection).available, false);
});

test("последняя попытка поднимает балл номера, первая ошибка остаётся в стабильности", () => {
  const projection = projectStudentOge([
    at("2026-12-01", { questionId: "v2-01", correct: false, score: 1, maxScore: 3, firstTry: true }),
    at("2026-12-02", { questionId: "v2-01", correct: true, score: 3, maxScore: 3, firstTry: false }),
    at("2026-12-02", { questionId: "unit-match:force", correct: true, score: 1, maxScore: 1, firstTry: true }),
  ], [], new Date("2026-12-04T12:00:00.000Z"));
  assert.equal(projection.tasks[0].projected, 2);
  assert.equal(projection.tasks[1].projected, 2);
  assert.equal(projection.firstTryCorrect, 1);
  assert.equal(projection.firstTryTotal, 2);
  assert.equal(projection.hasAutoAttempts, true);
  assert.ok(projection.primary >= 4);
});

test("родительский снимок не содержит номеров бланка и id вопросов", () => {
  const projection = projectStudentOge([
    at("2026-12-03", { questionId: "v2-06", correct: true, score: 1, maxScore: 1, firstTry: true }),
  ], [], new Date("2026-12-04T12:00:00.000Z"));
  const snapshot = parentOgeSnapshot(projection);
  const packed = JSON.stringify(snapshot);
  assert.equal(snapshot.available, true);
  assert.equal(snapshot.mark, 2);
  assert.equal(snapshot.primaryMax, 39);
  assert.equal(snapshot.scaleYear, 2026);
  assert.doesNotMatch(packed, /v2-06/);
  assert.doesNotMatch(packed, /№/);
  assert.doesNotMatch(packed, /"tasks"/);
  assert.doesNotMatch(packed, /ogeTask/);
});
