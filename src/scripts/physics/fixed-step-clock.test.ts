import assert from "node:assert/strict";
import test from "node:test";
import { FixedStepClock, PHYSICS_STEP_MS } from "./fixed-step-clock.ts";

test("выдаёт фиксированные шаги независимо от частоты кадров", () => {
  const clock = new FixedStepClock();
  clock.reset(0);

  assert.equal(clock.consume(PHYSICS_STEP_MS / 2), 0);
  assert.equal(clock.consume(PHYSICS_STEP_MS), 1);
  assert.equal(clock.consume(PHYSICS_STEP_MS * 3), 2);
});

test("масштабирует число шагов скоростью времени", () => {
  const slow = new FixedStepClock();
  slow.reset(0);
  assert.equal(slow.consume(PHYSICS_STEP_MS * 4, 0.25), 1);

  const fast = new FixedStepClock();
  fast.reset(0);
  assert.equal(fast.consume(PHYSICS_STEP_MS, 2), 2);
});

test("ограничивает догоняющие шаги после зависшего кадра", () => {
  const clock = new FixedStepClock(5);
  clock.reset(0);

  assert.equal(clock.consume(10_000), 5);
  assert.equal(clock.consume(10_000 + PHYSICS_STEP_MS), 1);
});
