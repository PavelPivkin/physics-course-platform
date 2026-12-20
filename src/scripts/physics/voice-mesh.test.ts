import assert from "node:assert/strict";
import test from "node:test";
import { VoiceMesh, type PeerLike, type TransceiverLike, type VoicePeerInfo } from "../../lib/boards/voice-mesh.ts";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const settle = async () => { for (let index = 0; index < 12; index++) await tick(); };

/** Подставной RTCPeerConnection: повторяет правила состояний signalingState, включая неявный rollback при встречном offer. */
class FakePc implements PeerLike {
  signalingState = "stable"; iceConnectionState = "new"; localDescription: { type: string; sdp?: string } | null = null;
  onicecandidate: PeerLike["onicecandidate"] = null; onnegotiationneeded: (() => void) | null = null; ontrack: PeerLike["ontrack"] = null; oniceconnectionstatechange: (() => void) | null = null;
  transceivers: TransceiverLike[] = []; configs: unknown[] = []; restarts = 0; closed = false; sdpCounter = 0; announced = false; tracks: unknown[] = [];
  readonly configuration: RTCConfiguration; readonly name: string;
  constructor(configuration: RTCConfiguration, name: string) { this.configuration = configuration; this.name = name; }
  private negotiate() { queueMicrotask(() => { if (this.signalingState === "stable" && !this.closed) this.onnegotiationneeded?.(); }); }
  addTransceiver(): TransceiverLike {
    const transceiver: TransceiverLike = { direction: "sendrecv", receiver: { track: { kind: "audio" } }, sender: { replaceTrack: async (track) => { this.tracks.push(track); } } };
    this.transceivers.push(transceiver); this.negotiate(); return transceiver;
  }
  getTransceivers() { return this.transceivers; }
  async setLocalDescription() {
    if (this.signalingState === "have-remote-offer") { this.localDescription = { type: "answer", sdp: `${this.name}-answer-${++this.sdpCounter}` }; this.signalingState = "stable"; this.connect(); }
    else { this.localDescription = { type: "offer", sdp: `${this.name}-offer-${++this.sdpCounter}` }; this.signalingState = "have-local-offer"; }
  }
  async setRemoteDescription(description: unknown) {
    const { type } = description as { type: string };
    if (type === "offer") {
      if (this.signalingState === "have-local-offer") this.signalingState = "stable"; // неявный rollback
      if (!this.transceivers.length) this.addTransceiverSilently();
      this.signalingState = "have-remote-offer";
    } else if (type === "answer") {
      if (this.signalingState !== "have-local-offer") throw new Error("InvalidStateError");
      this.signalingState = "stable"; this.connect();
    }
    if (!this.announced) { this.announced = true; this.ontrack?.({ track: { kind: "audio" }, streams: [] }); }
  }
  private addTransceiverSilently() { this.transceivers.push({ direction: "recvonly", receiver: { track: { kind: "audio" } }, sender: { replaceTrack: async (track) => { this.tracks.push(track); } } }); }
  async addIceCandidate() {}
  setConfiguration(configuration: unknown) { this.configs.push(configuration); }
  restartIce() { this.restarts++; this.negotiate(); }
  close() { this.closed = true; }
  connect() { this.iceConnectionState = "connected"; this.oniceconnectionstatechange?.(); }
  fail() { this.iceConnectionState = "failed"; this.oniceconnectionstatechange?.(); }
}

const ICE: RTCIceServer[] = [{ urls: "stun:stun.example.org" }, { urls: "turn:turn.example.org", username: "u", credential: "c" }];
const info = (slot: number, userId: string, voice: VoicePeerInfo["voice"] = "listen", online = true): VoicePeerInfo => ({ slot, userId, voice, online });

function pair() {
  const pcs: Record<string, FakePc[]> = { a: [], b: [] };
  const remotes: Record<string, Array<[number, unknown]>> = { a: [], b: [] };
  const timers = { fns: [] as Array<() => void>, setTimeout: (fn: () => void) => { timers.fns.push(fn); return timers.fns.length; }, clearTimeout: () => {} };
  const make = (id: "a" | "b") => new VoiceMesh({
    send: (to, data) => { const target = id === "a" ? b : a; void to; queueMicrotask(() => target.signal(id === "a" ? 1 : 2, data)); },
    remote: (slot, stream) => remotes[id].push([slot, stream]),
    iceServers: async () => ICE, paceMs: 0, timers,
    createPeer: (configuration) => { const pc = new FakePc(configuration, id); pcs[id].push(pc); return pc; },
    createStream: (track) => ({ track }),
  });
  const a: VoiceMesh = make("a"), b: VoiceMesh = make("b");
  return { a, b, pcs, remotes, timers };
}

test("two participants connect: the smaller userId offers, both end stable, sound arrives on both sides", async () => {
  const { a, b, pcs, remotes } = pair();
  a.update({ slot: 1, userId: "a" }, [info(1, "a"), info(2, "b")]); b.update({ slot: 2, userId: "b" }, [info(1, "a"), info(2, "b")]);
  a.setMode("listen"); b.setMode("listen"); await settle();
  assert.equal(pcs.a.length, 1); assert.equal(pcs.b.length, 1);
  assert.equal(pcs.a[0].signalingState, "stable"); assert.equal(pcs.b[0].signalingState, "stable");
  assert.equal(pcs.a[0].iceConnectionState, "connected"); assert.equal(pcs.b[0].iceConnectionState, "connected");
  assert.ok(remotes.a.some(([slot, stream]) => slot === 2 && stream), "A слышит B"); assert.ok(remotes.b.some(([slot, stream]) => slot === 1 && stream), "B слышит A");
  assert.deepEqual(pcs.a[0].configuration.iceServers, [{ urls: "stun:stun.example.org" }], "TURN по умолчанию не запрашивается");
  const track = { kind: "audio" }; a.setLocalTrack(track); await settle();
  assert.ok(pcs.a[0].tracks.includes(track), "микрофон подставляется без новых переговоров");
});

test("simultaneous renegotiation (glare) is resolved by perfect negotiation", async () => {
  const { a, b, pcs } = pair();
  a.update({ slot: 1, userId: "a" }, [info(1, "a"), info(2, "b")]); b.update({ slot: 2, userId: "b" }, [info(1, "a"), info(2, "b")]);
  a.setMode("listen"); b.setMode("listen"); await settle();
  pcs.a[0].restartIce(); pcs.b[0].restartIce(); await settle();
  assert.equal(pcs.a[0].signalingState, "stable"); assert.equal(pcs.b[0].signalingState, "stable");
  assert.equal(pcs.a[0].closed, false);
});

test("roster drives links: voice off or offline closes the link and stops the sound; early signals wait for the roster", async () => {
  const { a, b, pcs, remotes } = pair();
  const both = [info(1, "a"), info(2, "b")];
  a.update({ slot: 1, userId: "a" }, both); a.setMode("listen"); await settle();
  assert.equal(pcs.a.length, 1, "A уже предложил соединение, B ещё не в голосе");
  b.setMode("listen"); b.update({ slot: 2, userId: "b" }, both); await settle();
  assert.equal(pcs.b[0].signalingState, "stable", "ранний offer дождался состава комнаты");
  a.update({ slot: 1, userId: "a" }, [info(1, "a"), info(2, "b", "off")]); await settle();
  assert.equal(pcs.a[0].closed, true); assert.deepEqual(remotes.a.at(-1), [2, null]);
  a.update({ slot: 1, userId: "a" }, [info(1, "a"), info(2, "x")]); await settle();
  assert.equal(pcs.a.length, 2, "в том же слоте другой человек — новая связь");
  a.setMode("off"); assert.equal(pcs.a[1].closed, true);
  a.signal(2, { description: { type: "offer", sdp: "s" } }); await settle();
  assert.equal(pcs.a.length, 2, "вне голоса сигналы игнорируются");
});

test("connection trouble: direct ICE restart first, TURN relay only on the second attempt, then give up and report", async () => {
  const { a, b, pcs, timers } = pair();
  const problems: number[] = [];
  const both = [info(1, "a"), info(2, "b")];
  const mesh = new VoiceMesh({ send: () => {}, remote: () => {}, iceServers: async () => ICE, paceMs: 0, timers, createPeer: (configuration) => { const pc = new FakePc(configuration, "x"); pcs.a.push(pc); return pc; }, problem: (slot) => problems.push(slot) });
  void a; void b;
  mesh.update({ slot: 1, userId: "a" }, both); mesh.setMode("listen"); await settle();
  const pc = pcs.a.at(-1)!;
  pc.fail(); await settle();
  assert.equal(pc.restarts, 1); assert.equal(pc.configs.length, 0, "первая попытка — без ретранслятора");
  pc.fail(); await settle();
  assert.equal(pc.restarts, 2); assert.equal(pc.configs.length, 1, "вторая — с TURN");
  assert.equal(mesh.relayFor(2), true);
  pc.fail(); await settle(); pc.fail(); await settle();
  assert.deepEqual(problems, [2], "после трёх попыток звук признан недоступным и об этом сообщается");
});

test("signals are paced and never exceed the configured rate", async () => {
  const sent: number[] = [];
  const scheduled: Array<() => void> = [];
  const mesh = new VoiceMesh({
    send: (to) => sent.push(to), remote: () => {}, iceServers: async () => ICE, paceMs: 60,
    timers: { setTimeout: (fn) => { scheduled.push(fn); return scheduled.length; }, clearTimeout: () => {} },
    createPeer: (configuration) => new FakePc(configuration, "p"),
  });
  mesh.update({ slot: 1, userId: "a" }, [info(1, "a"), info(2, "b"), info(3, "c")]); mesh.setMode("listen"); await settle();
  for (let index = 0; index < 10; index++) mesh.emit(2, { candidate: { candidate: `c${index}`, sdpMid: "0", sdpMLineIndex: 0 } });
  assert.ok(sent.length <= 2, "за один тик уходит не больше одного сигнала (плюс предложение)");
  while (scheduled.length) scheduled.shift()!();
  assert.ok(sent.length >= 10);
});
