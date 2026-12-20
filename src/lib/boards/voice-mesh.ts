import type { VoiceState } from "./group-protocol.ts";
import { hasRelayServer } from "./ice.ts";

/**
 * Голос группы. Интерфейс `VoiceTransport` не знает, как именно звук доходит до участников:
 * сейчас это сетка WebRTC «каждый с каждым» (`VoiceMesh`, до 8 человек, серверу достаются только сигналы),
 * позже его можно заменить клиентом SFU (LiveKit) без правок доски и интерфейса участников.
 */
export interface VoicePeerInfo { slot: number; userId: string; voice: VoiceState; online: boolean }

export interface VoiceTransport {
  /** `off` — не в голосе; `listen` — слышу остальных; `talk` — ещё и говорю (микрофон передаётся). */
  setMode(mode: VoiceState): void;
  /** Состав комнаты изменился (раз в изменение ростера). */
  update(self: { slot: number; userId: string }, members: readonly VoicePeerInfo[]): void;
  /** Звуковая дорожка микрофона или `null`. Дорожка подменяется без новых переговоров. */
  setLocalTrack(track: MediaStreamTrack | null): void;
  /** Сигнал от участника, пришедший через сервер доски. */
  signal(from: number, data: unknown): void;
  dispose(): void;
}

/** Подмножество RTCPeerConnection, которое нужно сетке: проверяется без браузера на подставной реализации. */
export interface PeerLike {
  signalingState: string;
  iceConnectionState: string;
  localDescription: { type: string; sdp?: string } | null;
  onicecandidate: ((event: { candidate: { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null } | null }) => void) | null;
  onnegotiationneeded: (() => void) | null;
  ontrack: ((event: { track: unknown; streams: readonly unknown[] }) => void) | null;
  oniceconnectionstatechange: (() => void) | null;
  setLocalDescription(description?: unknown): Promise<void>;
  setRemoteDescription(description: unknown): Promise<void>;
  addIceCandidate(candidate?: unknown): Promise<void>;
  addTransceiver(kind: "audio", init?: unknown): TransceiverLike;
  getTransceivers(): TransceiverLike[];
  setConfiguration(configuration: unknown): void;
  restartIce(): void;
  close(): void;
}
export interface TransceiverLike {
  direction: string;
  sender: { replaceTrack(track: unknown): Promise<void>; getParameters?(): { encodings?: Array<{ maxBitrate?: number }> }; setParameters?(parameters: unknown): Promise<void> };
  receiver: { track: { kind: string } };
  setCodecPreferences?(codecs: unknown[]): void;
}

export interface MeshOptions {
  /** Отправить сигнал участнику (уже с учётом лимитов; ограничение скорости — внутри сетки). */
  send: (to: number, data: unknown) => void;
  /** Входящий звук участника или `null`, когда он закончился. */
  remote: (slot: number, stream: unknown | null) => void;
  /** Полный список ICE-серверов; TURN включается только если без него не вышло. */
  iceServers: () => Promise<RTCIceServer[]>;
  createPeer?: (configuration: RTCConfiguration) => PeerLike;
  createStream?: (track: unknown) => unknown;
  /** Пауза между исходящими сигналами: сервер ограничивает их частоту. 0 — без паузы (тесты). */
  paceMs?: number;
  timers?: { setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (id: unknown) => void };
  /** Звук не удалось наладить даже через ретранслятор. */
  problem?: (slot: number, reason: "unreachable") => void;
  maxBitrate?: number;
}

const ICE_TTL_MS = 10 * 60_000;
const DISCONNECT_GRACE_MS = 5000;
const CONNECT_MS = 15_000;
const RETRY_MS = 3000;
const MAX_RESTARTS = 3;
const MAX_PENDING = 30;
const PENDING_TTL_MS = 10_000;

const stunOnly = (servers: RTCIceServer[]) => servers.filter((server) => !hasRelayServer([server]));

type Signal = { description?: { type: "offer" | "answer" | "rollback"; sdp?: string }; candidate?: { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null } | null };

/** Одна пара «я — участник»: идеальные переговоры (perfect negotiation), чтобы одновременные offer не ломали связь. */
class PeerLink {
  private pc: PeerLike;
  private makingOffer = false;
  private ignoreOffer = false;
  private chain: Promise<void> = Promise.resolve();
  private closed = false;
  private restarts = 0;
  private relay = false;
  private timer: unknown = null;
  private transceiver: TransceiverLike | null = null;
  readonly slot: number;
  readonly userId: string;
  private readonly polite: boolean;
  private readonly mesh: VoiceMesh;

  constructor(mesh: VoiceMesh, slot: number, userId: string, polite: boolean, servers: RTCIceServer[]) {
    this.mesh = mesh; this.slot = slot; this.userId = userId; this.polite = polite;
    const configuration: RTCConfiguration = { iceServers: stunOnly(servers), bundlePolicy: "max-bundle" };
    this.pc = mesh.createPeer(configuration);
    this.pc.onicecandidate = ({ candidate }) => { if (candidate) mesh.emit(slot, { candidate: { candidate: candidate.candidate, sdpMid: candidate.sdpMid, sdpMLineIndex: candidate.sdpMLineIndex } }); };
    this.pc.onnegotiationneeded = () => void this.offer();
    this.pc.ontrack = (event) => { if ((event.track as { kind?: string }).kind === "audio") mesh.remoteStream(slot, event.streams[0] ?? mesh.streamOf(event.track)); };
    this.pc.oniceconnectionstatechange = () => this.iceChanged();
    // Предлагает соединение сторона с меньшим userId (невежливая): у пары один инициатор, встречные offer бывают только при перезапуске ICE.
    if (!polite) {
      this.transceiver = this.pc.addTransceiver("audio", { direction: "sendrecv" });
      this.preferOpus(this.transceiver);
      void this.sync();
    }
    this.arm(CONNECT_MS);
  }

  private preferOpus(transceiver: TransceiverLike) {
    const codecs = (globalThis as { RTCRtpSender?: { getCapabilities?: (kind: string) => { codecs: Array<{ mimeType: string }> } | null } }).RTCRtpSender?.getCapabilities?.("audio")?.codecs;
    if (codecs && transceiver.setCodecPreferences) transceiver.setCodecPreferences([...codecs].sort((a, b) => Number(b.mimeType.toLowerCase() === "audio/opus") - Number(a.mimeType.toLowerCase() === "audio/opus")));
  }

  private async offer() {
    if (this.closed) return;
    try {
      this.makingOffer = true;
      await this.pc.setLocalDescription();
      if (!this.closed && this.pc.localDescription) this.mesh.emit(this.slot, { description: { type: this.pc.localDescription.type, sdp: this.pc.localDescription.sdp } });
    } catch { /* повторится при следующем negotiationneeded или через перезапуск ICE */ }
    finally { this.makingOffer = false; }
  }

  /** Сигналы одной пары обрабатываются строго по очереди. */
  receive(signal: Signal) {
    this.chain = this.chain.then(() => this.handle(signal)).catch(() => { /* устаревший сигнал: связь проверит сторож соединения */ });
    return this.chain;
  }

  private async handle(signal: Signal) {
    if (this.closed) return;
    const { description, candidate } = signal;
    if (description) {
      const collision = description.type === "offer" && (this.makingOffer || this.pc.signalingState !== "stable");
      this.ignoreOffer = !this.polite && collision;
      if (this.ignoreOffer) return;
      await this.pc.setRemoteDescription(description);
      if (description.type === "offer") {
        await this.sync();
        await this.pc.setLocalDescription();
        if (!this.closed && this.pc.localDescription) this.mesh.emit(this.slot, { description: { type: this.pc.localDescription.type, sdp: this.pc.localDescription.sdp } });
      }
    } else if (candidate !== undefined && candidate !== null) {
      try { await this.pc.addIceCandidate(candidate); }
      catch (error) { if (!this.ignoreOffer) throw error; }
    }
  }

  /** Подставляет текущую дорожку микрофона и ограничивает битрейт: сетка из 7 исходящих потоков должна уложиться в мобильный канал. */
  async sync() {
    if (this.closed) return;
    const transceiver = this.transceiver ?? this.pc.getTransceivers().find((item) => item.receiver.track.kind === "audio") ?? null;
    if (!transceiver) return;
    this.transceiver = transceiver;
    if (transceiver.direction !== "sendrecv") transceiver.direction = "sendrecv";
    try {
      await transceiver.sender.replaceTrack(this.mesh.track);
      const parameters = transceiver.sender.getParameters?.();
      if (parameters && transceiver.sender.setParameters) {
        if (!parameters.encodings?.length) parameters.encodings = [{}];
        if (parameters.encodings[0].maxBitrate !== this.mesh.maxBitrate) { parameters.encodings[0].maxBitrate = this.mesh.maxBitrate; await transceiver.sender.setParameters(parameters); }
      }
    } catch { /* дорожка подставится при следующей синхронизации */ }
  }

  private iceChanged() {
    if (this.closed) return;
    const state = this.pc.iceConnectionState;
    if (state === "connected" || state === "completed") { this.clearTimer(); this.restarts = 0; return; }
    if (state === "failed") { this.clearTimer(); void this.restart(); return; }
    if (state === "disconnected" && !this.timer) this.arm(DISCONNECT_GRACE_MS);
  }
  /** Сторож: если к сроку звук не пошёл, пробуем перезапустить ICE (и подключить TURN). */
  private arm(ms: number) {
    this.clearTimer();
    this.timer = this.mesh.timers.setTimeout(() => { this.timer = null; const state = this.pc.iceConnectionState; if (!this.closed && state !== "connected" && state !== "completed") void this.restart(); }, ms);
  }
  private clearTimer() { if (this.timer) { this.mesh.timers.clearTimeout(this.timer); this.timer = null; } }

  /** Сначала перезапуск ICE по прямому пути; если не помогло — подключаем TURN-ретранслятор (выдаём его только по необходимости). */
  async restart() {
    if (this.closed) return;
    if (this.restarts >= MAX_RESTARTS) { this.mesh.problem?.(this.slot, "unreachable"); return; }
    this.restarts += 1;
    try {
      if (this.restarts > 1 && !this.relay) {
        const servers = await this.mesh.fetchServers(true);
        if (this.closed) return;
        if (hasRelayServer(servers)) { this.relay = true; this.pc.setConfiguration({ iceServers: servers, bundlePolicy: "max-bundle" }); }
      }
      this.pc.restartIce();
    } catch { /* следующая попытка по таймеру */ }
    this.arm(RETRY_MS * this.restarts);
  }

  close() {
    this.closed = true; this.clearTimer();
    this.pc.onicecandidate = this.pc.onnegotiationneeded = this.pc.ontrack = this.pc.oniceconnectionstatechange = null;
    try { this.pc.close(); } catch { /* уже закрыт */ }
    this.mesh.remoteStream(this.slot, null);
  }
  get usesRelay() { return this.relay; }
}

export class VoiceMesh implements VoiceTransport {
  track: unknown = null;
  readonly maxBitrate: number;
  readonly timers: NonNullable<MeshOptions["timers"]>;
  readonly problem: MeshOptions["problem"];
  private readonly options: MeshOptions;
  private mode: VoiceState = "off";
  private self: { slot: number; userId: string } | null = null;
  private members = new Map<number, VoicePeerInfo>();
  private links = new Map<number, PeerLink>();
  private pending = new Map<number, Array<{ at: number; signal: Signal }>>();
  private outbox: Array<{ to: number; data: unknown }> = [];
  private paceTimer: unknown = null;
  private ice: { at: number; servers: Promise<RTCIceServer[]> } | null = null;
  private disposed = false;

  constructor(options: MeshOptions) {
    this.options = options;
    this.maxBitrate = options.maxBitrate ?? 28_000;
    this.timers = options.timers ?? { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) };
    this.problem = options.problem;
  }

  get peers() { return [...this.links.keys()]; }
  relayFor(slot: number) { return this.links.get(slot)?.usesRelay ?? false; }
  createPeer(configuration: RTCConfiguration): PeerLike { return this.options.createPeer ? this.options.createPeer(configuration) : (new RTCPeerConnection(configuration) as unknown as PeerLike); }
  streamOf(track: unknown) { return this.options.createStream ? this.options.createStream(track) : new MediaStream([track as MediaStreamTrack]); }
  remoteStream(slot: number, stream: unknown | null) { this.options.remote(slot, stream); }
  fetchServers(fresh = false) {
    if (!fresh && this.ice && Date.now() - this.ice.at < ICE_TTL_MS) return this.ice.servers;
    const servers = this.options.iceServers();
    this.ice = { at: Date.now(), servers };
    return servers;
  }

  /* ---------- Исходящие сигналы с ограничением скорости ---------- */

  emit(to: number, data: unknown) {
    const pace = this.options.paceMs ?? 60;
    if (pace <= 0) { this.options.send(to, data); return; }
    this.outbox.push({ to, data });
    if (this.outbox.length > 200) this.outbox.splice(0, this.outbox.length - 200);
    this.drain(pace);
  }
  private drain(pace: number) {
    if (this.paceTimer || !this.outbox.length) return;
    const next = this.outbox.shift()!;
    if (this.links.has(next.to)) this.options.send(next.to, next.data);
    this.paceTimer = this.timers.setTimeout(() => { this.paceTimer = null; this.drain(pace); }, pace);
  }

  /* ---------- VoiceTransport ---------- */

  setMode(mode: VoiceState) {
    if (this.mode === mode || this.disposed) return;
    this.mode = mode;
    if (mode === "off") { this.closeAll(); this.pending.clear(); return; }
    this.reconcile();
  }

  setLocalTrack(track: unknown) {
    this.track = track;
    for (const link of this.links.values()) void link.sync();
  }

  update(self: { slot: number; userId: string }, members: readonly VoicePeerInfo[]) {
    this.self = self;
    this.members = new Map(members.map((member) => [member.slot, member]));
    this.reconcile();
  }

  signal(from: number, data: unknown) {
    if (this.mode === "off" || this.disposed) return;
    const signal = data as Signal;
    if (!signal || typeof signal !== "object") return;
    const link = this.links.get(from);
    if (link) { void link.receive(signal); return; }
    // Сигнал пришёл раньше состава комнаты: держим недолго, чтобы не потерять начало переговоров.
    const list = this.pending.get(from) ?? [];
    list.push({ at: Date.now(), signal });
    if (list.length > MAX_PENDING) list.shift();
    this.pending.set(from, list);
  }

  private closeLink(slot: number) { this.links.get(slot)?.close(); this.links.delete(slot); }
  private closeAll() { for (const slot of [...this.links.keys()]) this.closeLink(slot); this.outbox = []; }

  private reconcile() {
    if (this.mode === "off" || !this.self) return;
    const self = this.self;
    const wanted = new Map([...this.members.values()].filter((member) => member.slot !== self.slot && member.online && member.voice !== "off").map((member) => [member.slot, member]));
    for (const [slot, link] of this.links) if (wanted.get(slot)?.userId !== link.userId) this.closeLink(slot);
    for (const member of wanted.values()) if (!this.links.has(member.slot)) void this.open(member);
    // Просроченные ранние сигналы выбрасываем.
    const now = Date.now();
    for (const [slot, list] of this.pending) { const fresh = list.filter((item) => now - item.at < PENDING_TTL_MS); if (fresh.length) this.pending.set(slot, fresh); else this.pending.delete(slot); }
  }

  private async open(member: VoicePeerInfo) {
    const generation = this.mode;
    let servers: RTCIceServer[];
    try { servers = await this.fetchServers(); } catch { servers = []; }
    // За время загрузки ICE состав мог измениться: проверяем ещё раз.
    const current = this.members.get(member.slot);
    if (this.disposed || this.mode !== generation || !this.self || this.links.has(member.slot) || !current || current.userId !== member.userId || current.voice === "off" || !current.online) return;
    const link = new PeerLink(this, member.slot, member.userId, this.self.userId > member.userId, servers);
    this.links.set(member.slot, link);
    const early = this.pending.get(member.slot) ?? []; this.pending.delete(member.slot);
    for (const item of early) if (Date.now() - item.at < PENDING_TTL_MS) void link.receive(item.signal);
  }

  dispose() { this.disposed = true; this.closeAll(); this.pending.clear(); if (this.paceTimer) this.timers.clearTimeout(this.paceTimer); }
}
