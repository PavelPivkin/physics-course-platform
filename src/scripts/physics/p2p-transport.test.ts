import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { CollaborationController } from "./collaboration-controller.ts";
import { BoardAudio } from "./rtc-audio.ts";
import { RealtimeChannel } from "./realtime-channel.ts";
import { previewPoints, readPreviewPoints } from "./preview-points.ts";
import { BoardPresence, participantLabel } from "./board-presence.ts";
import { SavedBoardLive } from "../../lib/boards/live.ts";
import { boardDataChannel } from "../../lib/boards/data-channel.ts";
import { createBoardDocument } from "./scene-storage.ts";
import type { ApiClient } from "../../lib/gamification/api.ts";
import type { SavedBoard } from "../../types/boards.ts";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
function emit(target: EventTarget, name: string, fields = {}) { target.dispatchEvent(Object.assign(new Event(name), fields)); }
class Channel extends EventTarget {
  label: string; readyState = "open"; bufferedAmount = 0; frames: string[] = [];
  onmessage: ((event: { data: string }) => void) | null = null;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(label = "data") { super(); this.label = label; }
  send(raw: string) { this.frames.push(raw); }
  receive(value: unknown) { const data = JSON.stringify(value); this.onmessage?.({ data }); emit(this, "message", { data }); }
  open() { this.onopen?.(); emit(this, "open"); }
  close() { this.readyState = "closed"; this.onclose?.(); emit(this, "close"); }
}
class Socket extends EventTarget {
  static OPEN = 1; static CONNECTING = 0; static all: Socket[] = [];
  readyState = 1; sent: any[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() { super(); Socket.all.push(this); queueMicrotask(() => { this.onopen?.(); emit(this, "open"); }); }
  send(raw: string) { this.sent.push(JSON.parse(raw)); }
  receive(value: unknown) { const data = JSON.stringify(value); this.onmessage?.({ data }); emit(this, "message", { data }); }
  close() { this.readyState = 3; this.onclose?.(); emit(this, "close"); }
}
class Peer extends EventTarget {
  static all: Peer[] = [];
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  connectionState = "new";
  channels: Channel[] = []; candidates: RTCIceCandidateInit[] = [];
  transceivers: any[] = [];
  ondatachannel: ((event: { channel: Channel }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  config?: RTCConfiguration;
  constructor(config?: RTCConfiguration) { super(); this.config = config; Peer.all.push(this); }
  createDataChannel(label: string) { const c = new Channel(label); this.channels.push(c); return c; }
  addTransceiver() {
    const item = { direction: "sendrecv", receiver: { track: { kind: "audio" } }, codecs: [] as unknown[], setCodecPreferences(codecs: unknown[]) { this.codecs = codecs; }, sender: { track: null as unknown, async replaceTrack(track: unknown) { this.track = track; } } };
    this.transceivers.push(item); return item;
  }
  getTransceivers() { return this.transceivers; }
  async createOffer() { return { type: "offer" as const, sdp: "offer" }; }
  async createAnswer() { return { type: "answer" as const, sdp: "answer" }; }
  async setLocalDescription(value: RTCSessionDescriptionInit) { this.localDescription = value; }
  async setRemoteDescription(value: RTCSessionDescriptionInit) { this.remoteDescription = value; if (!this.transceivers.length) this.addTransceiver(); }
  async addIceCandidate(value: RTCIceCandidateInit) { assert.ok(this.remoteDescription, "ICE must wait for SDP"); this.candidates.push(value); }
  close() { this.connectionState = "closed"; this.channels.forEach((c) => c.close()); }
  receiveChannel(channel: Channel) { this.ondatachannel?.({ channel }); emit(this, "datachannel", { channel }); }
  change(state: string) { this.connectionState = state; this.onconnectionstatechange?.(); emit(this, "connectionstatechange"); }
}
function environment(t: TestContext) {
  Socket.all = []; Peer.all = [];
  const storage = new Map<string, string>();
  const values = { WebSocket: Socket, RTCPeerConnection: Peer, RTCRtpSender: { getCapabilities: () => ({ codecs: [{ mimeType: "audio/PCMU" }, { mimeType: "audio/opus" }] }) }, window: { addEventListener() {} }, localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) } };
  const old = Object.fromEntries(Object.keys(values).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, values);
  t.after(() => { for (const [key, descriptor] of Object.entries(old)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key); } });
}
function legacy(t: TestContext) {
  const status: string[] = [], events: Record<string, unknown>[] = [];
  const client = new CollaborationController({ schemaVersion: 1, getState: () => [], onState() {}, onCursor() {}, onConnectionStatus: (_, value) => status.push(value), onDialogStatus() {}, onConnected() {}, onShareLink() {}, onRealtime: (message) => events.push(message) });
  t.after(() => client.disconnect());
  return { client, status, events };
}

test("legacy: early ICE is queued; departed guest can rejoin; stale socket cannot kill new session", async (t) => {
  environment(t); const { client } = legacy(t);
  client.connect("room", "wss://example.test"); await tick();
  const socket = Socket.all.at(-1)!;
  socket.receive({ type: "joined", role: "guest" });
  socket.receive({ type: "ready", role: "guest" });
  socket.receive({ type: "signal", data: { candidate: { candidate: "early" } } });
  socket.receive({ type: "signal", data: { description: { type: "offer", sdp: "offer" } } });
  await tick(); const first = Peer.all.at(-1)!;
  assert.equal(first.candidates.length, 1);
  assert.equal(socket.sent.at(-1).data.description.type, "answer");
  socket.receive({ type: "peer-left" }); socket.receive({ type: "ready", role: "guest" }); await tick();
  assert.equal(first.connectionState, "closed"); assert.equal(Peer.all.length, 2);
  assert.equal(Peer.all.at(-1)!.localDescription?.type, "offer", "remaining guest becomes offerer after original host leaves");
  client.connect("new", "wss://example.test"); await tick();
  emit(socket, "error"); socket.close();
  assert.equal(client.active(), true);
});

test("legacy: ICE servers (TURN) come from the server and peer waits for them", async (t) => {
  environment(t);
  const turn: RTCIceServer[] = [{ urls: "stun:s.test:3478" }, { urls: ["turn:s.test:3478?transport=tcp"], username: "u", credential: "c" }];
  let release!: (value: RTCIceServer[]) => void;
  const status: string[] = [];
  const client = new CollaborationController({
    schemaVersion: 1, getState: () => [], onState() {}, onCursor() {}, onConnectionStatus: (_, value) => status.push(value), onDialogStatus() {}, onConnected() {}, onShareLink() {},
    getIceServers: () => new Promise((resolve) => { release = resolve; }),
  });
  t.after(() => client.disconnect());
  client.connect("room", "wss://example.test"); await tick();
  const socket = Socket.all.at(-1)!;
  socket.receive({ type: "joined", role: "host" }); socket.receive({ type: "ready", role: "host" }); await tick();
  assert.equal(Peer.all.length, 0, "peer is not created before ICE servers arrive");
  release(turn); await tick();
  assert.equal(Peer.all.length, 1);
  assert.deepEqual(Peer.all[0].config?.iceServers, turn);
  assert.equal(socket.sent.at(-1).data.description.type, "offer");
});

test("legacy: failed ICE request falls back to STUN and connection still starts", async (t) => {
  environment(t);
  const client = new CollaborationController({
    schemaVersion: 1, getState: () => [], onState() {}, onCursor() {}, onConnectionStatus() {}, onDialogStatus() {}, onConnected() {}, onShareLink() {},
    getIceServers: () => Promise.reject(new Error("offline")),
  });
  t.after(() => client.disconnect());
  client.connect("room", "wss://example.test"); await tick();
  Socket.all.at(-1)!.receive({ type: "joined", role: "host" }); Socket.all.at(-1)!.receive({ type: "ready", role: "host" }); await tick();
  assert.equal(Peer.all.length, 1);
  assert.match(JSON.stringify(Peer.all[0].config?.iceServers), /stun:/);
});

test("legacy: connection timeout is bounded, but waiting alone is not a failure", async (t) => {
  environment(t); t.mock.timers.enable({ apis: ["setTimeout"] }); const { client, status } = legacy(t);
  client.connect("room", "wss://example.test"); await tick();
  Socket.all.at(-1)!.receive({ type: "joined", role: "host" }); await tick();
  t.mock.timers.tick(60000); assert.equal(client.active(), true);
  Socket.all.at(-1)!.receive({ type: "ready", role: "host" }); await tick();
  t.mock.timers.tick(8000); assert.match(status.at(-1)!, /больше времени/);
  t.mock.timers.tick(22000); assert.equal(client.active(), false); assert.match(status.at(-1)!, /Переподключаемся · попытка 1 из 5/);
});

/** Ждёт повторное подключение секундными шагами и возвращает паузу в секундах. */
function waitForNewSocket(t: TestContext, before: number) {
  for (let seconds = 1; seconds <= 40; seconds++) { t.mock.timers.tick(1000); if (Socket.all.length > before) return seconds; }
  return null;
}

test("legacy: involuntary drop retries at most 5 times with growing pauses, then waits for a page reload", async (t) => {
  environment(t); t.mock.timers.enable({ apis: ["setTimeout"] }); const { client, status } = legacy(t);
  client.connect("room", "wss://example.test"); await tick();
  Socket.all.at(-1)!.receive({ type: "joined", role: "guest" }); await tick();
  const pauses: number[] = [];
  for (let attempt = 1; attempt <= 5; attempt++) {
    const before = Socket.all.length;
    Socket.all.at(-1)!.close();
    assert.match(status.at(-1)!, new RegExp(`попытка ${attempt} из 5`));
    const seconds = waitForNewSocket(t, before); assert.ok(seconds, `attempt ${attempt} must start`); pauses.push(seconds!);
    await tick();
  }
  assert.ok(pauses.every((value, index) => index === 0 || value > pauses[index - 1]), `pauses grow: ${pauses}`);
  assert.equal(Socket.all.length, 6);
  Socket.all.at(-1)!.close();
  assert.match(status.at(-1)!, /обновите страницу/);
  t.mock.timers.tick(600_000); await tick();
  assert.equal(Socket.all.length, 6, "no automatic attempts after the limit");
});

test("legacy: leaving cancels pending retry; a stable connection restores the retry budget", async (t) => {
  environment(t); t.mock.timers.enable({ apis: ["setTimeout"] }); const { client } = legacy(t);
  client.connect("room", "wss://example.test"); await tick();
  Socket.all.at(-1)!.receive({ type: "joined", role: "guest" }); Socket.all.at(-1)!.close();
  client.disconnect(); t.mock.timers.tick(120_000); await tick();
  assert.equal(Socket.all.length, 1, "manual disconnect cancels the retry");
  client.connect("room", "wss://example.test"); await tick();
  Socket.all.at(-1)!.receive({ type: "joined", role: "guest" }); await tick();
  for (let round = 1; round <= 8; round++) {
    t.mock.timers.tick(21_000); // подключение продержалось дольше 20 с — попытки снова доступны
    const known: number = Socket.all.length;
    Socket.all.at(-1)!.close();
    assert.ok(waitForNewSocket(t, known), `round ${round} still retries`); await tick();
    Socket.all.at(-1)!.receive({ type: "joined", role: "guest" }); await tick();
  }
});

test("saved board: server loss is retried up to 5 times with backoff; refusals and manual stop are not", async (t) => {
  environment(t); t.mock.timers.enable({ apis: ["setTimeout"] });
  const doc = createBoardDocument([], []), status: string[] = [];
  let tickets = 0, fail: unknown = null;
  const api = { base: "https://example.test", boardLiveTicket: async () => { tickets++; if (fail) throw fail; return { ticket: "t", iceServers: [] }; } } as unknown as ApiClient;
  const board = { id: "board", document: doc, revision: 1, role: "editor" } as SavedBoard;
  const client = new SavedBoardLive(api, board, "me", { capture: () => doc, render() {}, busy: () => false, status: (value) => status.push(value) });
  t.after(() => client.dispose());
  await client.connect();
  const join = () => Socket.all.at(-1)!.receive({ type: "joined", userId: "me", host: true, role: "editor", epoch: "e", document: doc, revision: 1, seq: 0, receipts: [] });
  join();
  for (let attempt = 1; attempt <= 5; attempt++) {
    Socket.all.at(-1)!.close();
    assert.match(status.at(-1)!, new RegExp(`Связь с сервером потеряна\\. .*попытка ${attempt} из 5`));
    const before = tickets;
    for (let seconds = 0; seconds < 40 && tickets === before; seconds++) { t.mock.timers.tick(1000); await tick(); }
    assert.equal(tickets, before + 1, `attempt ${attempt} asks for a new ticket`); await tick();
  }
  Socket.all.at(-1)!.close();
  assert.match(status.at(-1)!, /Автоматические попытки закончились/);
  const total = tickets; t.mock.timers.tick(600_000); await tick(); assert.equal(tickets, total);
  await client.connect(); assert.equal(tickets, total + 1, "manual reconnect still works and restarts the budget");
  join(); Socket.all.at(-1)!.close(); assert.match(status.at(-1)!, /попытка 1 из 5/);
  client.stop(); t.mock.timers.tick(600_000); await tick(); assert.equal(tickets, total + 1, "stop cancels the retry");
  fail = Object.assign(new Error("Нет доступа"), { status: 403 });
  await client.connect(); assert.equal(status.at(-1), "Нет доступа"); t.mock.timers.tick(600_000); await tick();
  assert.equal(tickets, total + 2, "403 is not retried");
  fail = Object.assign(new Error("Сервер недоступен"), { status: 0 });
  await client.connect(); assert.match(status.at(-1)!, /попытка 1 из 5/);
});

test("audio: reserve Opus before offer; replace microphone without renegotiation; detach ignores old tracks", async (t) => {
  environment(t); const remote: unknown[] = [];
  const audio = new BoardAudio((stream) => remote.push(stream), () => assert.fail("audio error"));
  const peer = new Peer(), mic = { getAudioTracks: () => ["microphone"] } as unknown as MediaStream;
  audio.attach(peer as unknown as RTCPeerConnection, true); await audio.setStream(mic);
  assert.equal(peer.transceivers.length, 1); assert.equal(peer.transceivers[0].codecs[0].mimeType, "audio/opus");
  assert.equal(peer.transceivers[0].sender.track, "microphone");
  await audio.setStream(null); assert.equal(peer.transceivers[0].sender.track, null);
  const incoming = {} as MediaStream;
  emit(peer, "track", { track: { kind: "audio" }, streams: [incoming] }); assert.equal(remote.at(-1), incoming);
  audio.detach(); emit(peer, "track", { track: { kind: "audio" }, streams: [incoming] }); assert.equal(remote.at(-1), null);
  const guest = new Peer(); audio.attach(guest as unknown as RTCPeerConnection, false);
  await audio.setStream(mic); assert.equal(guest.transceivers.length, 0);
  await guest.setRemoteDescription({ type: "offer" }); await audio.sync();
  assert.equal(guest.transceivers[0].sender.track, "microphone");
});

test("realtime: bounded packets/backpressure; invalid messages and retired channels ignored", () => {
  const received: unknown[] = []; const transport = new RealtimeChannel((value) => received.push(value));
  const first = new Channel(); transport.attach(first as unknown as RTCDataChannel);
  first.bufferedAmount = 100000; assert.equal(transport.send({ type: "cursor" }), false);
  first.bufferedAmount = 0; assert.equal(transport.send({ text: "я".repeat(9000) }), false);
  assert.equal(transport.send({ type: "cursor", x: 1, y: 2 }), true);
  first.receive(null); first.receive([]); first.receive({ type: "ink-preview", points: [1, 2, .5] });
  assert.equal(received.length, 1);
  transport.attach(new Channel() as unknown as RTCDataChannel); first.receive({ type: "stale" }); assert.equal(received.length, 1); transport.close();
});

test("ink preview: long strokes stay bounded, preserve endpoints, reject malformed coordinates", () => {
  const pts = Array.from({ length: 5000 }, (_, i) => [i / 10, i / 20, .5]).flat();
  const packed = previewPoints(pts); assert.equal(packed.length, 720);
  assert.deepEqual(packed.slice(0, 3), pts.slice(0, 3)); assert.equal(packed.at(-3), pts.at(-3));
  assert.ok(readPreviewPoints(packed));
  for (const value of [[1, 2], [Infinity, 2, .5], [1, 2, 5], "points", Array(723).fill(1)]) assert.equal(readPreviewPoints(value), null);
});

test("presence: teacher label follows account role, not host/guest order", () => {
  const presence = new BoardPresence({ send: () => true, emit() {}, profile: () => ({ name: "Павел", role: "teacher", avatar: {} }) });
  presence.channelOpened(); presence.handleMessage({ type: "presence", name: "Учитель", role: "teacher" });
  assert.equal(participantLabel(presence.participants()[1]), "Учитель");
  presence.handleMessage({ type: "presence", name: "Анна", role: "student" }); assert.equal(participantLabel(presence.participants()[1]), "Ученик");
  presence.handleMessage({ type: "presence", name: "Гость", role: "unknown" }); assert.equal(participantLabel(presence.participants()[1]), "Гость");
});

test("saved board: live input bypasses edit lock without mutating document; presence and audio share session lifecycle", async (t) => {
  environment(t); t.mock.timers.enable({ apis: ["setTimeout"] });
  const doc = createBoardDocument([], []), previews: unknown[] = [], cursors: unknown[] = [], status: string[] = [];
  let busy = false, opens = 0;
  const audio = new BoardAudio(() => {}, () => assert.fail());
  const api = { base: "https://example.test", boardLiveTicket: async () => ({ ticket: "ticket", iceServers: [] }) } as unknown as ApiClient;
  const board = { id: "board", document: doc, revision: 1, role: "editor" } as SavedBoard;
  const client = new SavedBoardLive(api, board, "guest", { audio, capture: () => doc, render() {}, busy: () => busy, realtime: (value) => previews.push(value), cursor: (value) => cursors.push(value), channelOpen: () => opens++, status: (value) => status.push(value) });
  t.after(() => client.dispose());
  await client.connect(); const socket = Socket.all.at(-1)!;
  socket.receive({ type: "joined", userId: "guest", host: false, role: "editor", epoch: "e", document: doc, revision: 1, seq: 0, receipts: [] });
  socket.receive({ type: "ready", peer: { userId: "host", role: "owner" } });
  const peer = Peer.all.at(-1)!, data = new Channel("saved-board"), realtime = new Channel("board-realtime");
  peer.receiveChannel(data); peer.receiveChannel(realtime); data.open();
  socket.receive({ type: "snapshot", document: doc, revision: 1, seq: 0, receipts: [] });
  assert.equal(opens, 1); assert.equal(client.editable(), true);
  busy = true;
  realtime.receive({ type: "field-preview", field: { value: "12" } });
  realtime.receive({ type: "cursor", point: { x: 12, y: 8 } });
  const tx = new Channel(); const send = boardDataChannel(tx as unknown as RTCDataChannel, () => {}, () => assert.fail());
  send({ type: "presence", name: "Павел", role: "teacher" });
  for (const raw of tx.frames) data.onmessage?.({ data: raw });
  assert.equal(previews.length, 2); assert.deepEqual(cursors.at(-1), { x: 12, y: 8 }); assert.equal(client.recovery, null);
  assert.equal(client.sendMessage({ type: "ink-preview", points: [1, 2, .5] }), true);
  assert.equal(JSON.parse(realtime.frames.at(-1)!).type, "ink-preview");
  peer.change("disconnected"); t.mock.timers.tick(7000); peer.change("connected"); t.mock.timers.tick(2000);
  assert.equal(client.active, true); assert.equal(client.editable(), true);
  peer.change("disconnected"); t.mock.timers.tick(8000); assert.equal(client.active, false);
  assert.match(status.at(-1)!, /прервана/);
});

test("microphone: one stream feeds audio and meter; stop and setup failure release device", async (t) => {
  environment(t);
  const { startMicMeter } = await import("./speaker-detector.ts");
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  let stopped = 0, closed = 0;
  const stream = { getTracks: () => [{ stop: () => stopped++ }] } as unknown as MediaStream;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { mediaDevices: { getUserMedia: async () => stream } } });
  t.after(() => { if (descriptor) Object.defineProperty(globalThis, "navigator", descriptor); else Reflect.deleteProperty(globalThis, "navigator"); });
  class Context {
    async resume() {}
    createAnalyser() { return { fftSize: 512, getByteTimeDomainData: (array: Uint8Array) => array.fill(128) }; }
    createMediaStreamSource(value: MediaStream) { assert.equal(value, stream); return { connect() {} }; }
    async close() { closed++; }
  }
  Object.assign(window, { AudioContext: Context, setInterval, clearInterval });
  const meter = await startMicMeter(() => {});
  assert.equal(meter.stream, stream); meter.stop();
  assert.equal(stopped, 1); assert.equal(closed, 1);
  class FailingContext extends Context { createAnalyser(): never { throw new Error("AudioContext failed"); } }
  Object.assign(window, { AudioContext: FailingContext });
  await assert.rejects(startMicMeter(() => {}), /AudioContext failed/);
  assert.equal(stopped, 2); assert.equal(closed, 2);
});

function hostSession(t: TestContext, documentFor = () => createBoardDocument([{ id: "a", kind: "block", x: 0, y: 0, color: "#ffffff" }], [])) {
  environment(t);
  const base = documentFor(), status: string[] = [];
  let rendered = structuredClone(base);
  const api = { base: "https://example.test", boardLiveTicket: async () => ({ ticket: "t", iceServers: [] }) } as unknown as ApiClient;
  const board = { id: "board", document: base, revision: 1, role: "owner" } as SavedBoard;
  const client = new SavedBoardLive(api, board, "me", { capture: () => rendered, render: (doc) => { rendered = structuredClone(doc); }, busy: () => false, status: (value) => status.push(value) });
  t.after(() => client.dispose());
  const join = async (document = base, epoch = "e1", revision = 1) => {
    await client.connect();
    const socket = Socket.all.at(-1)!;
    socket.receive({ type: "joined", userId: "me", host: true, role: "owner", epoch, document, revision, seq: 0, receipts: [] });
    return socket;
  };
  const edit = (change: (doc: ReturnType<typeof createBoardDocument>) => void) => { const next = structuredClone(rendered); change(next); rendered = next; client.queue(next); };
  const commits = (socket: Socket) => socket.sent.filter((item) => item.type === "commit");
  return { client, status, join, edit, commits, doc: () => rendered };
}

test("saved board: undo/redo revert only own edits and are sent as ordinary operations", async (t) => {
  const { client, join, edit, commits, doc } = hostSession(t);
  const socket = await join();
  edit((d) => { d.objects[0].x = 5; });
  const first = commits(socket).at(-1)!;
  socket.receive({ type: "committed", opId: first.opId, authorId: "me", patch: first.patch, revision: 2, seq: 1 });
  // Собеседник меняет другое поле: отмена моей правки его не затрагивает.
  socket.receive({ type: "committed", opId: "peer", authorId: "peer", patch: [{ collection: "objects", id: "a", kind: "update", fields: [{ path: ["y"], before: 0, after: 9 }] }], revision: 3, seq: 2 });
  assert.equal(doc().objects[0].y, 9);
  assert.equal(client.stepHistory("undo"), "done");
  assert.equal(doc().objects[0].x, 0); assert.equal(doc().objects[0].y, 9, "peer edit survives my undo");
  const undoOp = commits(socket).at(-1)!; assert.notEqual(undoOp.opId, first.opId);
  socket.receive({ type: "committed", opId: undoOp.opId, authorId: "me", patch: undoOp.patch, revision: 4, seq: 3 });
  assert.equal(client.stepHistory("redo"), "done"); assert.equal(doc().objects[0].x, 5); assert.equal(doc().objects[0].y, 9);
  const redoOp = commits(socket).at(-1)!;
  socket.receive({ type: "committed", opId: redoOp.opId, authorId: "me", patch: redoOp.patch, revision: 5, seq: 4 });
  assert.equal(client.stepHistory("redo"), "empty");
  // Новая правка сбрасывает «повтор».
  assert.equal(client.stepHistory("undo"), "done");
  const op2 = commits(socket).at(-1)!; socket.receive({ type: "committed", opId: op2.opId, authorId: "me", patch: op2.patch, revision: 6, seq: 5 });
  edit((d) => { d.objects[0].x = 3; });
  assert.equal(client.stepHistory("redo"), "empty");
});

test("saved board: undo of a field already changed by the peer is refused without damaging the board", async (t) => {
  const { client, join, edit, commits, doc } = hostSession(t);
  const socket = await join();
  edit((d) => { d.objects[0].x = 5; });
  const own = commits(socket).at(-1)!;
  socket.receive({ type: "committed", opId: own.opId, authorId: "me", patch: own.patch, revision: 2, seq: 1 });
  socket.receive({ type: "committed", opId: "peer", authorId: "peer", patch: [{ collection: "objects", id: "a", kind: "update", fields: [{ path: ["x"], before: 5, after: 20 }] }], revision: 3, seq: 2 });
  assert.equal(client.stepHistory("undo"), "conflict"); assert.equal(doc().objects[0].x, 20);
  assert.equal(client.stepHistory("undo"), "empty");
  assert.equal(client.editable(), true, "a refused undo is not a session conflict");
});

test("saved board: rapid edits of one field merge into one undo step; ink strokes undo one by one", async (t) => {
  const { client, join, edit, commits, doc } = hostSession(t);
  const socket = await join();
  for (const x of [1, 2, 3]) { edit((d) => { d.objects[0].x = x; }); const op = commits(socket).at(-1)!; socket.receive({ type: "committed", opId: op.opId, authorId: "me", patch: op.patch, revision: 1 + x, seq: x }); }
  assert.equal(client.stepHistory("undo"), "done"); assert.equal(doc().objects[0].x, 0);
  assert.equal(client.stepHistory("undo"), "empty");
  let seq = 3;
  const flush = () => { const op = commits(socket).at(-1)!; seq++; socket.receive({ type: "committed", opId: op.opId, authorId: "me", patch: op.patch, revision: seq + 1, seq }); };
  edit((d) => { d.ink = [{ id: "s1", pts: [0, 0, .5, 1, 1, .5] }]; }); flush();
  edit((d) => { d.ink = [...(d.ink || []), { id: "s2", pts: [2, 2, .5, 3, 3, .5] }]; }); flush();
  assert.equal(client.stepHistory("undo"), "done"); assert.deepEqual(doc().ink?.map((s) => s.id), ["s1"]);
  assert.equal(client.stepHistory("undo"), "done"); assert.deepEqual(doc().ink ?? [], []);
});

test("saved board: unconfirmed edits survive a new session epoch; only a real conflict blocks", async (t) => {
  const { client, status, join, edit, commits, doc } = hostSession(t);
  let socket = await join();
  edit((d) => { d.objects[0].x = 5; });
  const lost = commits(socket).at(-1)!; // ACK не дошёл: сервер мог записать правку, мог и нет
  socket.close();
  // Сервер записал: правка уже в снимке новой сессии, повторно она не применяется и не конфликтует.
  const applied = createBoardDocument([{ id: "a", kind: "block", x: 5, y: 0, color: "#ffffff" }], []);
  socket = await join(applied, "e2", 2);
  assert.equal(client.editable(), true); assert.equal(doc().objects[0].x, 5);
  assert.equal(commits(socket).at(-1)?.opId, lost.opId, "the pending edit is re-sent into the new session");
  socket.close();
  // Не записал: снимок старый, правка накладывается поверх.
  socket = await join(createBoardDocument([{ id: "a", kind: "block", x: 0, y: 0, color: "#ffffff" }], []), "e3", 1);
  assert.equal(client.editable(), true); assert.equal(doc().objects[0].x, 5);
  socket.close();
  // Настоящий конфликт: за это время поле изменил другой участник.
  socket = await join(createBoardDocument([{ id: "a", kind: "block", x: 9, y: 0, color: "#ffffff" }], []), "e4", 3);
  assert.equal(client.editable(), false); assert.match(status.at(-1)!, /не совпали/);
  assert.match(status.at(-1)!, /Открыть актуальную версию/); assert.doesNotMatch(status.at(-1)!, /Скачайте/);
});
