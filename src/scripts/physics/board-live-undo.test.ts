import assert from "node:assert/strict";
import test from "node:test";
import { LiveUndo, composePatches, invertPatch, pruneBackups } from "../../lib/boards/live-undo.ts";
import { applyBoardPatch, diffBoard } from "../../lib/boards/operations.ts";
import { createBoardDocument } from "./scene-storage.ts";

const base = () => createBoardDocument([{ id: "a", kind: "block", x: 0, y: 0, color: "#ffffff" }], [{ id: "s", pts: [0, 0, 1] }]);

test("invertPatch: обратная операция возвращает документ для add, remove и update", () => {
  const before = base(), after = structuredClone(before);
  after.objects[0].x = 5; after.objects.push({ id: "b", kind: "block", x: 1, y: 1, color: "#000000" }); after.ink = [];
  const patch = diffBoard(before, after);
  assert.deepEqual(applyBoardPatch(after, invertPatch(patch)).objects, before.objects);
  assert.deepEqual(applyBoardPatch(after, invertPatch(patch)).ink, before.ink);
  assert.deepEqual(applyBoardPatch(before, invertPatch(invertPatch(patch))).objects, after.objects);
});

test("composePatches: склеивает правки тех же полей и отказывает при разных наборах", () => {
  const a = base(), b = structuredClone(a), c = structuredClone(a);
  b.objects[0].x = 1; c.objects[0].x = 2;
  const merged = composePatches(diffBoard(a, b), diffBoard(b, c))!;
  assert.deepEqual(merged, [{ collection: "objects", id: "a", kind: "update", fields: [{ path: ["x"], before: 0, after: 2 }] }]);
  const d = structuredClone(c); d.objects[0].y = 4;
  assert.equal(composePatches(diffBoard(a, b), diffBoard(c, d)), null);
  assert.equal(composePatches(diffBoard(a, b), [{ collection: "ink", id: "s", kind: "remove", value: {} }]), null);
});

test("LiveUndo: склейка во временном окне, сброс повтора, лимит и drop", () => {
  const undo = new LiveUndo(2, 1000);
  const field = (after: number) => [{ collection: "objects" as const, id: "a", kind: "update" as const, fields: [{ path: ["x"], before: after - 1, after }] }];
  undo.record(field(1), 0); undo.record(field(2), 500); assert.equal(undo.peek("undo")?.[0].fields?.[0].before, 0, "склеено");
  undo.record(field(3), 5000); undo.record([{ collection: "ink", id: "i", kind: "remove", value: {} }], 6000);
  assert.equal(undo.canUndo, true);
  undo.settle("undo", field(9)); assert.equal(undo.canRedo, true);
  undo.record(field(4), 7000); assert.equal(undo.canRedo, false, "новая правка сбрасывает повтор");
  undo.drop("undo"); undo.drop("undo"); assert.equal(undo.peek("undo"), null);
  undo.record(field(1), 0); undo.clear(); assert.equal(undo.canUndo, false);
});

test("pruneBackups: остаются три самые свежие копии нужного ключа", () => {
  const items = new Map<string, string>(["k:backup:100", "k:backup:300", "k:backup:200", "k:backup:400", "other:backup:1", "k"].map((key) => [key, "x"]));
  const storage = { get length() { return items.size; }, key: (i: number) => [...items.keys()][i] ?? null, removeItem: (key: string) => items.delete(key) };
  pruneBackups(storage, "k");
  assert.deepEqual([...items.keys()].sort(), ["k", "k:backup:200", "k:backup:300", "k:backup:400", "other:backup:1"]);
});
