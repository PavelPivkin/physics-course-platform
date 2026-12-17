import assert from "node:assert/strict";
import test from "node:test";
import { MAX_RECONNECT_ATTEMPTS, Reconnector, describeWait, reconnectDelay } from "../../lib/boards/reconnect.ts";

test("reconnectDelay: 2, 4, 8, 16, 30 с с потолком и разбросом ±20 %", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => reconnectDelay(n, () => 0.5)), [2000, 4000, 8000, 16000, 30000, 30000]);
  assert.equal(reconnectDelay(3, () => 0), 6400);
  assert.equal(reconnectDelay(3, () => 1), 9600);
  assert.equal(describeWait({ attempt: 3, max: 5, delayMs: 8000 }), "Переподключаемся через 8 с · попытка 3 из 5.");
});

test("Reconnector: не больше пяти попыток подряд, затем exhausted и тишина до ручного сброса", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const log: string[] = [];
  const retry = new Reconnector({ random: () => 0.5, run: () => log.push("run"), waiting: (w) => log.push(`wait ${w.attempt}/${w.max} ${w.delayMs}`), exhausted: () => log.push("exhausted") });
  for (let i = 1; i <= MAX_RECONNECT_ATTEMPTS; i++) { assert.equal(retry.schedule(), true); t.mock.timers.tick(30_000); }
  assert.deepEqual(log, ["wait 1/5 2000", "run", "wait 2/5 4000", "run", "wait 3/5 8000", "run", "wait 4/5 16000", "run", "wait 5/5 30000", "run"]);
  assert.equal(retry.schedule(), false); assert.equal(log.at(-1), "exhausted");
  t.mock.timers.tick(600_000); assert.equal(log.filter((x) => x === "run").length, 5);
  retry.reset(); assert.equal(retry.schedule(), true); assert.equal(log.at(-1), "wait 1/5 2000");
});

test("Reconnector: повторный schedule не плодит таймеры; cancel сохраняет счётчик; стабильная связь его обнуляет", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let runs = 0;
  const retry = new Reconnector({ random: () => 0.5, run: () => runs++, waiting() {}, exhausted() {} });
  retry.schedule(); retry.schedule(); assert.equal(retry.attempts, 1); assert.equal(retry.pending, true);
  retry.cancel(); t.mock.timers.tick(60_000); assert.equal(runs, 0); assert.equal(retry.attempts, 1);
  retry.healthy(); t.mock.timers.tick(19_000); retry.suspect(); t.mock.timers.tick(60_000); assert.equal(retry.attempts, 1, "обрыв раньше 20 с не лечит");
  retry.healthy(); t.mock.timers.tick(20_000); assert.equal(retry.attempts, 0, "20 с без обрыва — счётчик сброшен");
});
