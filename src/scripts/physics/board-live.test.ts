import assert from "node:assert/strict";
import test from "node:test";
import { applyBoardPatch, diffBoard, equalValue } from "../../lib/boards/operations.ts";
import { BoardReplica } from "../../lib/boards/replica.ts";
import { boardDataChannel } from "../../lib/boards/data-channel.ts";
import { createBoardDocument } from "./scene-storage.ts";
import { SavedBoardLive } from "../../lib/boards/live.ts";
import type { ApiClient } from "../../lib/gamification/api.ts";
import type { SavedBoard } from "../../types/boards.ts";

const initial = () => createBoardDocument([{ id: "a", kind: "block", x: 0, y: 0, color: "#ffffff" }], []);
test("live: independent fields merge; same-field conflict is atomic and preserves input", () => {
  const base = initial(), a = structuredClone(base), b = structuredClone(base);
  a.objects[0].x = 4; b.objects[0].y = 8;
  const result = applyBoardPatch(applyBoardPatch(base, diffBoard(base, a)), diffBoard(base, b));
  assert.equal(result.objects[0].x, 4); assert.equal(result.objects[0].y, 8);
  b.objects[0].x = 10;
  assert.throws(() => applyBoardPatch(result, diffBoard(base, b)), /поле/);
  assert.equal(result.objects[0].x, 4); assert.equal(base.objects[0].x, 0);
});
test("live: JSONB key order is irrelevant; deleted/changed objects and prototype paths are protected", () => {
  assert.ok(equalValue({ a: 1, b: { x: 2, y: 3 } }, { b: { y: 3, x: 2 }, a: 1 }));
  const base = initial(), changed = structuredClone(base); changed.objects[0].x = 9;
  assert.throws(() => applyBoardPatch(changed, diffBoard(base, createBoardDocument([]))), /изменён/);
  assert.throws(() => applyBoardPatch(base, [{ collection: "objects", id: "a", kind: "update", fields: [{ path: ["__proto__", "polluted"], after: true }] }]), /путь/);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});
test("live: pending local edits rebase over remote edits, then durable ack clears pending", () => {
  const base = initial(), replica = new BoardReplica(base, 1);
  const own = structuredClone(base); own.objects[0].x = 4;
  const op = replica.change(own)!;
  const remote = structuredClone(base); remote.objects[0].y = 8;
  replica.committed({ opId: "other", patch: diffBoard(base, remote), revision: 2, seq: 1 });
  assert.equal(replica.visible.objects[0].x, 4); assert.equal(replica.visible.objects[0].y, 8);
  replica.committed({ ...op, revision: 3, seq: 2 });
  assert.equal(replica.pending.length, 0);
  replica.committed({ ...op, revision: 3, seq: 2 });
  assert.equal(replica.seq, 2);
});
test("live: reconnect snapshot deduplicates an ack lost in transport", () => {
  const base = initial(), replica = new BoardReplica(base, 1), own = structuredClone(base);
  own.objects[0].x = 4; const op = replica.change(own)!;
  replica.snapshot({ document: own, revision: 2, seq: 1, receipts: [op.opId] });
  assert.equal(replica.pending.length, 0); assert.equal(replica.visible.objects[0].x, 4);
});
test("live: conflicting edit keeps recoverable local work and refuses further edits", () => {
  const base = initial(), replica = new BoardReplica(base, 1), own = structuredClone(base), remote = structuredClone(base);
  own.objects[0].x = 4; replica.change(own); remote.objects[0].x = 8;
  assert.throws(() => replica.committed({ opId: "other", patch: diffBoard(base, remote), seq: 1, revision: 2 }));
  assert.equal(replica.recovery?.objects[0].x, 4); assert.equal(replica.confirmed.objects[0].x, 8);
  assert.equal(replica.change(base), null);
});
test("live: sequence gaps do not silently apply out-of-order state", () => {
  const replica = new BoardReplica(initial(), 1);
  assert.throws(() => replica.committed({ opId: "gap", patch: [], revision: 3, seq: 2 }), /синхронизация/);
  assert.equal(replica.seq, 0);
});
test("live: ink operations preserve concurrent strokes", () => {
  const base = initial();
  const a = { id: "ink-a", pts: [1, 2, .5] }, b = { id: "ink-b", pts: [3, 4, .5] };
  const first = applyBoardPatch(base, [{ collection: "ink", id: a.id, kind: "add", value: a }]);
  const second = applyBoardPatch(first, [{ collection: "ink", id: b.id, kind: "add", value: b }]);
  assert.deepEqual(second.ink?.map((s) => s.id), [a.id, b.id]);
});
test("live: large Unicode messages are chunked and reassembled with backpressure", () => {
  const frames: string[] = [], values: unknown[] = [];
  const channel = { readyState: "open", bufferedAmount: 200000, send: (value: string) => frames.push(value), onmessage: null, onbufferedamountlow: null } as unknown as RTCDataChannel;
  const send = boardDataChannel(channel, (value) => values.push(value), () => assert.fail("channel failed"));
  const payload = { text: 'физика \\"🙂'.repeat(20000) };
  send(payload); assert.equal(frames.length, 0);
  Object.assign(channel, { bufferedAmount: 0 }); channel.onbufferedamountlow?.call(channel, new Event("bufferedamountlow"));
  assert.ok(frames.length > 10); assert.ok(frames.every((frame) => Buffer.byteLength(frame) < 16384));
  for (const data of frames) channel.onmessage?.call(channel, { data } as MessageEvent);
  assert.deepEqual(values, [payload]);
});

test("live client: P2P proposals, lost ack reconnect, conflict recovery and identity guard", async (t) => {
  const original = Object.fromEntries(["window", "localStorage", "WebSocket", "RTCPeerConnection"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const storage = new Map<string, string>(), clients: SavedBoardLive[] = [];
  class Socket {
    static OPEN = 1;
    static all: Socket[] = [];
    readyState = 1;
    sent: Record<string, unknown>[] = [];
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    constructor() { Socket.all.push(this); queueMicrotask(() => this.onopen?.()); }
    send(raw: string) { this.sent.push(JSON.parse(raw)); }
    emit(value: unknown) { this.onmessage?.({ data: JSON.stringify(value) }); }
    close() { this.readyState = 3; this.onclose?.(); }
  }
  class Channel {
    readyState = "open"; bufferedAmount = 0; frames: string[] = [];
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    send(raw: string) { this.frames.push(raw); }
  }
  class Peer {
    static all: Peer[] = [];
    ondatachannel: ((event: { channel: Channel }) => void) | null = null;
    localDescription = { type: "offer", sdp: "test" };
    constructor() { Peer.all.push(this); }
    close() {}
    createDataChannel() { return new Channel(); }
    async createOffer() { return this.localDescription; }
    async setLocalDescription() {}
  }
  Object.assign(globalThis, { window: { addEventListener() {} }, localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) }, WebSocket: Socket, RTCPeerConnection: Peer });
  t.after(() => {
    clients.forEach((client) => client.dispose());
    for (const [key, value] of Object.entries(original)) { if (value) Object.defineProperty(globalThis, key, value); else Reflect.deleteProperty(globalThis, key); }
  });
  const base = initial(); let rendered = base, status = "", busy = false;
  const api = { base: "https://example.test", boardLiveTicket: async () => ({ ticket: "one-use", iceServers: [] }) } as unknown as ApiClient;
  const board: SavedBoard = { id: "board", ownerId: "owner", role: "editor", title: "Test", taskId: null, taskRevision: null, document: base, revision: 1, updatedAt: "" };
  const client = new SavedBoardLive(api, board, "guest", { capture: () => rendered, render: (doc) => { rendered = structuredClone(doc); }, status: (text) => { status = text; }, busy: () => busy });
  clients.push(client);
  async function join(snapshot = { document: base, revision: 1, seq: 0, receipts: [] as string[] }, epoch = "session") {
    await client.connect();
    const ws = Socket.all.at(-1)!;
    ws.emit({ type: "joined", host: false, role: "editor", userId: "guest", epoch, ...snapshot });
    ws.emit({ type: "ready", peer: { userId: "owner", role: "owner" } });
    const channel = new Channel(); Peer.all.at(-1)!.ondatachannel?.({ channel }); channel.onopen?.();
    ws.emit({ type: "snapshot", ...snapshot });
    return { ws, channel };
  }
  const first = await join(); assert.equal(client.editable(), true);
  rendered = structuredClone(rendered); rendered.objects[0].x = 7; client.queue(rendered);
  const proposals: Array<{ opId: string; patch: unknown }> = [];
  const receiver = new Channel(); boardDataChannel(receiver as unknown as RTCDataChannel, (value) => proposals.push(value as typeof proposals[number]), () => assert.fail());
  for (const data of first.channel.frames) receiver.onmessage?.({ data });
  assert.equal(proposals.length, 1); assert.ok(client.recovery);
  // Сервер записал правку, но ACK потерялся: после reconnect её нельзя применить второй раз.
  first.ws.close(); assert.equal(client.editable(), false);
  const second = await join({ document: rendered, revision: 2, seq: 1, receipts: [proposals[0].opId] });
  assert.equal([client.recovery][0], null); assert.equal(second.channel.frames.length, 0);
  assert.match(status, /всё сохранено/);
  // Пакет с изменением другого поля не перерисовывает сцену посреди жеста.
  const remote = structuredClone(rendered); remote.objects[0].y = 9;
  const sender = new Channel(); const relay = boardDataChannel(sender as unknown as RTCDataChannel, () => {}, () => assert.fail());
  busy = true;
  relay({ type: "committed", opId: "remote", patch: diffBoard(rendered, remote), seq: 2, revision: 3 });
  for (const data of sender.frames.splice(0)) second.channel.onmessage?.({ data });
  assert.equal(rendered.objects[0].y, 0);
  busy = false; await new Promise((resolve) => setTimeout(resolve, 65)); assert.equal(rendered.objects[0].y, 9);
  // Более новый RTC ACK может обогнать старый WS snapshot: это не должно заморозить редактор.
  second.channel.onopen?.(); assert.equal(client.editable(), false);
  relay({ type: "committed", opId: "overtook-sync", patch: [{ collection: "objects", id: "a", kind: "update", fields: [{ path: ["y"], before: 9, after: 10 }] }], seq: 3, revision: 4 });
  for (const data of sender.frames.splice(0)) second.channel.onmessage?.({ data });
  second.ws.emit({ type: "snapshot", document: remote, seq: 2, revision: 3, receipts: [] });
  assert.equal(client.editable(), true); assert.equal(rendered.objects[0].y, 10);
  rendered.objects[0].x = 11; client.queue(rendered);
  relay({ type: "committed", opId: "conflicting", patch: [{ collection: "objects", id: "a", kind: "update", fields: [{ path: ["x"], before: 7, after: 12 }] }], seq: 4, revision: 5 });
  for (const data of sender.frames.splice(0)) second.channel.onmessage?.({ data });
  assert.equal(client.editable(), false); assert.equal(client.recovery?.objects[0].x, 11); assert.match(status, /копию/);
  const socketCount = Socket.all.length; await client.connect(); assert.equal(Socket.all.length, socketCount);
  // Другой аккаунт не может продолжить черновик, сохранённый под старым userId.
  const other = new SavedBoardLive(api, { ...board, id: "other" }, "guest", { capture: () => base, render() {}, status: (text) => { status = text; }, busy: () => false });
  clients.push(other); await other.connect();
  Socket.all.at(-1)!.emit({ type: "joined", userId: "different", host: true, role: "owner", epoch: "new", document: base, revision: 1, seq: 0, receipts: [] });
  assert.equal(other.editable(), false); assert.match(status, /Аккаунт/);
  client.useLatest(); client.stop();
  assert.equal(storage.has("physics-board-live:guest:board"), false);
  assert.ok([...storage.keys()].some((key) => key.startsWith("physics-board-live:guest:board:backup:")));
});
