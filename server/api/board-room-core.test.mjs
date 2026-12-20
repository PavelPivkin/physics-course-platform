import assert from "node:assert/strict";
import test from "node:test";
import { FLUSH, TokenBucket, createDbScheduler, createKeyedLock, createRecheckCoalescer, planFlush } from "./board-room-core.mjs";

const idle = { elu: 0.05, p99Ms: 5 };
const dirty = (extra = {}) => ({ dirtyAt: 1000, lastOpAt: 1000, opsSinceFlush: 3, bytesSinceFlush: 2000, docBytes: 50_000, ...extra });

test("planFlush: пишет при тишине и простое, иначе ждёт, принудительно по порогам", () => {
  assert.equal(planFlush({ dirtyAt: 0 }, 5000, idle), "none");
  assert.equal(planFlush(dirty(), 1500, idle), "wait", "правки идут прямо сейчас");
  assert.equal(planFlush(dirty({ lastOpAt: 3500 }), 4000, idle), "wait");
  assert.equal(planFlush(dirty(), 3500, idle), "soft", "тихо ≥2 с и процессор свободен");
  assert.equal(planFlush(dirty(), 3500, { elu: 0.7, p99Ms: 5 }), "wait", "процессор занят — не пишем в тишине");
  assert.equal(planFlush(dirty({ lastOpAt: 10_900 }), 11_000, { elu: 0.7, p99Ms: 5 }), "now", "10 с без записи");
  assert.equal(planFlush(dirty({ lastOpAt: 10_900 }), 11_000, { elu: 0.95, p99Ms: 5 }), "wait", "перегрузка откладывает запись");
  assert.equal(planFlush(dirty({ lastOpAt: 60_900 }), 61_000, { elu: 0.99, p99Ms: 500 }), "now", "жёсткий предел 60 с");
  assert.equal(planFlush(dirty({ docBytes: 2 * 1024 * 1024, lastOpAt: 11_500 }), 11_900, { elu: 0.7, p99Ms: 5 }), "wait", "большой документ — до 30 с");
  assert.equal(planFlush(dirty({ docBytes: 2 * 1024 * 1024, lastOpAt: 30_900 }), 31_000, { elu: 0.7, p99Ms: 5 }), "now");
  assert.equal(planFlush(dirty({ opsSinceFlush: FLUSH.opsThreshold, lastOpAt: 1100 }), 1200, { elu: 0.95, p99Ms: 5 }), "now");
  assert.equal(planFlush(dirty({ bytesSinceFlush: FLUSH.bytesThreshold }), 1200, idle), "now");
  assert.equal(planFlush(dirty({ forceFlush: true }), 1200, { elu: 1, p99Ms: 999 }), "now");
  assert.equal(planFlush(dirty(), 3500, idle, { waiting: 3 }), "wait", "пул соединений занят");
});

test("TokenBucket: всплеск, затем скорость", () => {
  const bucket = new TokenBucket(10, 20, 0);
  for (let index = 0; index < 20; index++) assert.equal(bucket.take(1, 0), true);
  assert.equal(bucket.take(1, 0), false);
  assert.equal(bucket.take(1, 100), true, "за 100 мс вернулся один токен");
  assert.equal(bucket.take(1, 100), false);
  assert.equal(bucket.take(30, 10_000), false, "всплеск ограничен burst");
});

test("DbScheduler: приоритеты, слияние по ключу, ключ не выполняется параллельно", async () => {
  const scheduler = createDbScheduler({ concurrency: 1 });
  const order = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const first = scheduler.submit(async () => { order.push("first"); await gate; return 1; });
  const low = scheduler.submit(async () => { order.push("low"); }, { priority: 2 });
  const urgent = scheduler.submit(async () => { order.push("urgent"); }, { priority: 0 });
  const flushA = scheduler.submit(async () => { order.push("flush"); return "x"; }, { key: "room-1", priority: 2 });
  const flushB = scheduler.submit(async () => { order.push("never"); }, { key: "room-1", priority: 1 });
  assert.equal(flushA, flushB, "повторная заявка с тем же ключом сливается");
  assert.deepEqual(scheduler.stats(), { queued: 3, active: 1 });
  release();
  await Promise.all([first, low, urgent, flushA]);
  assert.deepEqual(order, ["first", "urgent", "flush", "low"]);
  await scheduler.drain();
  assert.deepEqual(scheduler.stats(), { queued: 0, active: 0 });

  const parallel = createDbScheduler({ concurrency: 4 });
  let running = 0, peak = 0;
  const work = async () => { running++; peak = Math.max(peak, running); await new Promise((resolve) => setTimeout(resolve, 10)); running--; };
  await Promise.all([parallel.submit(work, { key: "a" }), parallel.submit(work, { key: "b" })]);
  assert.equal(peak, 2);
  running = 0; peak = 0;
  const same = parallel.submit(work, { key: "a" });
  await new Promise((resolve) => setTimeout(resolve, 1));
  const again = parallel.submit(work, { key: "a" });
  await Promise.all([same, again]);
  assert.equal(peak, 1, "пока ключ выполняется, следующая заявка ждёт");
});

test("DbScheduler: ошибка задачи не ломает очередь", async () => {
  const scheduler = createDbScheduler({ concurrency: 1 });
  await assert.rejects(scheduler.submit(async () => { throw new Error("boom"); }), /boom/);
  assert.equal(await scheduler.submit(async () => "ok"), "ok");
});

test("KeyedLock: один ключ последовательно, разные параллельно, ошибка не блокирует", async () => {
  const lock = createKeyedLock();
  const events = [];
  const slow = lock.run("a", async () => { events.push("a1"); await new Promise((resolve) => setTimeout(resolve, 15)); events.push("a1-end"); });
  const next = lock.run("a", async () => { events.push("a2"); });
  const other = lock.run("b", async () => { events.push("b"); });
  await Promise.all([slow, next, other]);
  assert.deepEqual(events, ["a1", "b", "a1-end", "a2"]);
  await assert.rejects(lock.run("c", async () => { throw new Error("x"); }), /x/);
  assert.equal(await lock.run("c", async () => "fine"), "fine");
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(lock.size(), 0);
});

test("RecheckCoalescer: события за окно сливаются в один вызов", async () => {
  const calls = [];
  const coalescer = createRecheckCoalescer((ids) => calls.push(ids ? [...ids].sort() : null), 20);
  coalescer.add("b1"); coalescer.add("b2"); coalescer.add("b1");
  await new Promise((resolve) => setTimeout(resolve, 40));
  coalescer.add("b3"); coalescer.add(null);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(calls, [["b1", "b2"], null]);
});
