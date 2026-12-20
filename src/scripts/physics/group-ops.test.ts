import assert from "node:assert/strict";
import test from "node:test";
import { applyBoardPatchInPlace, applyBoardPatchLww, checkPatchShape, diffBoard, indexBoard } from "../../lib/boards/operations.ts";
import { BoardReplica } from "../../lib/boards/replica.ts";
import { GROUP_LIMITS, isTerminalClose, CLOSE_CODES, parseClientMessage, sanitizeEphemeral, sanitizeSignal } from "../../lib/boards/group-protocol.ts";
import { createBoardDocument } from "./scene-storage.ts";

const initial = () => createBoardDocument([{ id: "a", kind: "block", x: 0, y: 0, color: "#ffffff" }, { id: "b", kind: "block", x: 5, y: 5, color: "#ffffff" }], []);
const edit = (doc: ReturnType<typeof initial>, change: (copy: ReturnType<typeof initial>) => void) => { const copy = structuredClone(doc); change(copy); return diffBoard(doc, copy); };

test("lww: same-field edits both apply in server order, effective patch carries actual before", () => {
  const server = initial(), base = structuredClone(server), index = indexBoard(server);
  const first = applyBoardPatchInPlace(server, edit(base, (d) => { d.objects[0].x = 4; }), index);
  const second = applyBoardPatchInPlace(server, edit(base, (d) => { d.objects[0].x = 9; d.objects[0].y = 2; }), index);
  assert.equal(server.objects[0].x, 9); assert.equal(server.objects[0].y, 2);
  assert.deepEqual(first[0].fields, [{ path: ["x"], before: 0, after: 4 }]);
  // before второй правки подменён актуальным значением, поэтому клиенты в strict-режиме тоже её примут.
  assert.deepEqual(second[0].fields?.find((f) => f.path[0] === "x"), { path: ["x"], before: 4, after: 9 });
});

test("lww: edit of a deleted object is skipped, delete wins, duplicate add is ignored, nothing throws", () => {
  const server = initial(), base = structuredClone(server), index = indexBoard(server);
  const removal = applyBoardPatchInPlace(server, edit(base, (d) => { d.objects.splice(0, 1); }), index);
  assert.equal(removal.length, 1); assert.equal(server.objects.length, 1);
  assert.deepEqual(applyBoardPatchInPlace(server, edit(base, (d) => { d.objects[0].x = 3; }), index), []);
  // Удаление, пока объект изменён другим участником: удаление всё равно применяется.
  const changed = applyBoardPatchInPlace(server, edit(base, (d) => { d.objects[1].x = 7; }), index);
  assert.equal(changed.length, 1);
  const kill = applyBoardPatchInPlace(server, [{ collection: "objects", id: "b", kind: "remove", value: { id: "b", stale: true } }], index);
  assert.equal(kill.length, 1); assert.equal(server.objects.length, 0);
  const add = { collection: "ink" as const, id: "s1", kind: "add" as const, value: { id: "s1", pts: [1, 2, .5] } };
  assert.equal(applyBoardPatchInPlace(server, [add], index).length, 1);
  assert.equal(applyBoardPatchInPlace(server, [add], index).length, 0, "повтор операции идемпотентен");
  assert.equal(applyBoardPatchInPlace(server, [{ ...add, value: { id: "s1", pts: [9] } }], index).length, 0);
  assert.deepEqual(server.ink, [{ id: "s1", pts: [1, 2, .5] }]);
});

test("lww: malformed patches are rejected before anything is mutated", () => {
  assert.throws(() => checkPatchShape([{ collection: "objects", id: "a", kind: "update", fields: [{ path: ["__proto__", "x"], after: 1 }] }]), /путь/);
  assert.throws(() => checkPatchShape([{ collection: "x", id: "a", kind: "remove" }]), /Некорректный/);
  assert.throws(() => checkPatchShape("nope"));
  assert.throws(() => checkPatchShape([{ collection: "objects", id: "a", kind: "add", value: { id: "other" } }]), /добавление/);
  const doc = initial();
  assert.throws(() => applyBoardPatchLww(doc, [{ collection: "objects", id: "a", kind: "update", fields: [{ path: ["id"], after: "z" }] }]), /путь/);
  assert.equal(doc.objects[0].id, "a");
});

test("group replica: concurrent edits of one field converge to server order without conflicts", () => {
  const base = initial();
  const server = structuredClone(base), serverIndex = indexBoard(server);
  const alice = new BoardReplica(base, 1, "group"), bob = new BoardReplica(base, 1, "group");
  const mine = structuredClone(alice.visible); mine.objects[0].x = 4;
  const aliceOp = alice.change(mine)!;
  const theirs = structuredClone(bob.visible); theirs.objects[0].x = 8; theirs.objects[1].y = 1;
  const bobOp = bob.change(theirs)!;
  const receipts = [aliceOp, bobOp].map((op, index) => ({ ...op, seq: index + 1, patch: applyBoardPatchInPlace(server, op.patch, serverIndex) }));
  for (const replica of [alice, bob]) for (const receipt of receipts) replica.committed(receipt);
  for (const replica of [alice, bob]) {
    assert.equal(replica.visible.objects[0].x, 8); assert.equal(replica.visible.objects[1].y, 1);
    assert.equal(replica.pending.length, 0); assert.equal(replica.recovery, null);
  }
  assert.deepEqual(alice.visible.objects, server.objects);
});

test("group replica: pending edits survive remote delete of their target, gaps demand sync", () => {
  const base = initial(), replica = new BoardReplica(base, 1, "group");
  const mine = structuredClone(replica.visible); mine.objects[0].x = 4;
  replica.change(mine);
  const removal = edit(base, (d) => { d.objects.splice(0, 1); });
  const effective = replica.committed({ opId: "other", patch: removal, seq: 1 });
  assert.equal(effective.length, 1);
  assert.equal(replica.visible.objects.some((o) => o.id === "a"), false);
  assert.equal(replica.pending.length, 1);
  assert.throws(() => replica.committed({ opId: "gap", patch: [], seq: 5 }), /синхронизация/);
  assert.equal(replica.seq, 1);
  assert.deepEqual(replica.committed({ opId: "old", patch: removal, seq: 1 }), []);
});

test("group replica: lost ack is deduplicated by snapshot receipts and visible aliases confirmed when idle", () => {
  const base = initial(), replica = new BoardReplica(base, 1, "group");
  const mine = structuredClone(replica.visible); mine.objects[0].x = 4;
  const op = replica.change(mine)!;
  replica.snapshot({ document: mine, revision: 2, seq: 1, receipts: [op.opId] });
  assert.equal(replica.pending.length, 0); assert.equal(replica.visible.objects[0].x, 4);
  assert.equal(replica.visible, replica.confirmed);
});

test("protocol: ephemeral and signaling messages are sanitized", () => {
  assert.deepEqual(sanitizeEphemeral({ k: "cur", x: 1, y: 2, d: 1, s: 5, extra: "x" }), { k: "cur", x: 1, y: 2, d: 1, s: 0 });
  assert.equal(sanitizeEphemeral({ k: "cur", x: 1e9, y: 0 }), null);
  assert.equal(sanitizeEphemeral({ k: "cur", x: NaN, y: 0 }), null);
  assert.equal(sanitizeEphemeral({ k: "ink", pts: [1, 2], from: 0 }), null, "кратно трём");
  assert.equal(sanitizeEphemeral({ k: "ink", pts: Array(300).fill(1), from: 0 }), null, "не больше 64 точек за кадр");
  assert.deepEqual(sanitizeEphemeral({ k: "ink", pts: [1, 2, .5], from: 3, color: "#ff0000" }), { k: "ink", pts: [1, 2, .5], from: 3, color: "#ff0000" });
  assert.equal((sanitizeEphemeral({ k: "ink", pts: [1, 2, .5], color: "red" }) as { color?: string }).color, undefined);
  assert.equal(sanitizeEphemeral({ k: "field", field: { objectId: "a", field: "f", row: "", value: "x".repeat(401) } }), null);
  assert.equal(sanitizeEphemeral({ k: "boom" }), null);
  assert.equal(sanitizeSignal({ description: { type: "hack" } }), null);
  assert.deepEqual(sanitizeSignal({ candidate: { candidate: "a", extra: 1 } }), { candidate: { candidate: "a", sdpMid: null, sdpMLineIndex: null } });
  assert.equal(sanitizeSignal({ description: { type: "offer", sdp: "v".repeat(20_000) } }), null);
});

test("protocol: client messages are validated and terminal close codes disable auto-retry", () => {
  assert.equal(parseClientMessage({ type: "propose", opId: "bad id!", patch: [] }), null);
  assert.deepEqual(parseClientMessage({ type: "propose", opId: "op-1", patch: [] }), { type: "propose", opId: "op-1", patch: [] });
  assert.equal(parseClientMessage({ type: "join", ticket: "t", resume: { epoch: "e", seq: -1 } }), null);
  assert.equal(parseClientMessage({ type: "rtc", to: 1, data: { description: { type: "nope" } } }), null);
  assert.equal(parseClientMessage({ type: "voice", state: "shout" }), null);
  assert.deepEqual(parseClientMessage({ type: "mute-request", to: null }), { type: "mute-request", to: null });
  assert.equal(parseClientMessage({ type: "whatever" }), null);
  assert.equal(isTerminalClose(CLOSE_CODES.idle), true); assert.equal(isTerminalClose(CLOSE_CODES.restarting), false);
  assert.ok(GROUP_LIMITS.maxMembers === 8 && GROUP_LIMITS.idleMs > GROUP_LIMITS.idleWarnMs);
});
