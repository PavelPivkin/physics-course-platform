import type { ApiClient } from "../gamification/api.ts";
import type { SavedBoard } from "../../types/boards.ts";
import type { BoardDocument } from "../../scripts/physics/scene-storage.ts";
import { BoardReplica, type Proposal, type Receipt, type Snapshot } from "./replica.ts";
import { boardDataChannel } from "./data-channel.ts";
import { diffBoard } from "./operations.ts";

type LiveMessage = Snapshot & Receipt & {
  type: string; epoch: string; host: boolean; role: string; userId: string; message: string;
  peer: { userId: string; role: string };
  data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
};
type Hooks = {
  capture: () => BoardDocument;
  cursor?: (point: { x: number; y: number } | null, drawing: boolean, strokeStart: boolean) => void;
  render: (document: BoardDocument) => void;
  status: (message: string) => void;
  busy: () => boolean;
};

/** Два участника; первый редактор координирует P2P и долговечные подтверждения API. */
export class SavedBoardLive {
  private replica: BoardReplica;
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private peerSend: ((value: unknown) => void) | null = null;
  private peer: { userId: string; role: string } | null = null;
  private epoch = "";
  private host = false;
  private joined = false;
  private synced = false;
  private failed = false;
  private role: string;
  private sent = new Set<string>();
  private inbox: LiveMessage[] = [];
  private ice: RTCIceServer[] = [];
  private candidates: RTCIceCandidateInit[] = [];
  private signalQueue = Promise.resolve();
  private key: string;
  private userId: string;
  private timer: ReturnType<typeof setInterval>;
  private connecting = false;
  private lastCursorAt = 0;
  private generation = 0;
  private ownsDraft = false;
  private api: ApiClient;
  private board: SavedBoard;
  private hooks: Hooks;

  constructor(api: ApiClient, board: SavedBoard, userId: string, hooks: Hooks) {
    this.api = api; this.board = board; this.hooks = hooks;
    this.userId = userId; this.role = board.role;
    this.replica = new BoardReplica(board.document, board.revision);
    this.key = `physics-board-live:${userId}:${board.id}`;
    try {
      const raw = localStorage.getItem(this.key);
      if (raw) {
        const saved = JSON.parse(raw) as { epoch: string; pending: Proposal[]; document: BoardDocument; conflict?: boolean };
        if (!Array.isArray(saved.pending) || !Array.isArray(saved.document.objects)) throw new Error();
        this.epoch = saved.epoch; this.replica.pending = saved.pending; this.replica.visible = saved.document;
        if (saved.conflict) this.replica.recovery = saved.document;
      }
    } catch { this.failed = true; hooks.status("Не удалось прочитать копию совместной сессии. Скачайте её или откройте сохранённую версию."); }
    this.timer = setInterval(() => this.drain(), 50);
    window.addEventListener("beforeunload", (event) => { if (this.replica.pending.length) event.preventDefault(); });
    window.addEventListener("pagehide", () => this.stop());
  }

  editable = () => this.joined && this.synced && !this.failed && this.role !== "viewer" && (this.host || this.channel?.readyState === "open");
  get recovery() { return this.replica.recovery || (this.replica.pending.length ? this.replica.visible : null); }
  get active() { return this.joined; }

  async connect() {
    if (this.connecting) return;
    if (this.replica.recovery || this.failed && !this.ws) { this.hooks.status("Сначала скачайте локальную копию и откройте сохранённую версию."); return; }
    this.connecting = true;
    this.capture();
    this.disconnect(); this.failed = false; this.inbox = []; this.sent.clear();
    const generation = this.generation;
    this.hooks.status("Подключаем совместную сессию…");
    try {
      const ticket = await this.api.boardLiveTicket(this.board.id);
      if (this.generation !== generation) return;
      this.ice = ticket.iceServers;
      const url = new URL(`${this.api.base}/api/boards/live`); url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(url); this.ws = ws;
      ws.onopen = () => this.send({ type: "join", ticket: ticket.ticket });
      ws.onmessage = (event) => {
        if (this.ws !== ws) return;
        try {
          const value = JSON.parse(String(event.data)) as LiveMessage;
          if (["joined", "ready", "peer-left"].includes(value.type)) this.handle(value);
          else if (value.type === "signal") {
            this.signalQueue = this.signalQueue.then(() => { if (this.ws === ws) return this.signal(value.data); }).catch(() => { if (this.ws === ws) this.pause("Не удалось установить P2P. Проверьте сеть и настройки TURN, затем подключитесь снова."); });
          } else if (["ended", "error"].includes(value.type)) this.pause(value.message);
          else { if (this.inbox.length > 500) throw new Error(); this.inbox.push(value); this.drain(); }
        } catch { this.pause("Ошибка обмена. Локальная копия сохранена."); }
      };
      ws.onclose = () => { if (this.ws === ws) this.pause("Связь с сервером потеряна. Подтверждённое сохранено; нажмите «Переподключиться»."); };
      ws.onerror = () => { if (this.ws === ws) this.pause("Сервер совместной работы недоступен. Проверьте подключение."); };
    } catch (error) { this.pause(error instanceof Error ? error.message : "Не удалось подключиться"); }
    finally { this.connecting = false; }
  }

  queue(document: BoardDocument) {
    if (!this.editable()) return;
    try { if (this.replica.change(document)) { this.persist(); this.flush(); this.status(); } }
    catch { this.conflict("Не удалось подготовить изменение. Скачайте локальную копию.", document); }
  }
  flush() {
    if (!this.editable() || !this.replica.pending.length) return;
    const op = this.replica.pending[0];
    if (this.sent.has(op.opId)) return;
    this.sent.add(op.opId);
    if (this.host) this.send({ type: "commit", authorId: this.userId, ...op });
    else this.peerSend?.({ type: "proposal", ...op });
  }
  sendCursor(point: { x: number; y: number }, drawing: boolean, strokeStart: boolean) {
    if (this.channel?.readyState !== "open" || Date.now() - this.lastCursorAt < 40 && !strokeStart) return;
    this.lastCursorAt = Date.now(); this.peerSend?.({ type: "cursor", point, drawing, strokeStart });
  }
  stop() { this.capture(); this.persist(); this.disconnect(); this.hooks.status("Совместная сессия остановлена. Подтверждённые изменения сохранены."); }
  dispose() { this.stop(); clearInterval(this.timer); }
  useLatest() {
    this.stop(); clearInterval(this.timer);
    const raw = localStorage.getItem(this.key);
    if (raw) localStorage.setItem(`${this.key}:backup:${Date.now()}`, raw);
    localStorage.removeItem(this.key);
    // pagehide не должен заново записать только что архивированный черновик.
    this.replica.pending = []; this.replica.recovery = null;
  }
  private send(value: unknown) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(value)); }
  private disconnect() {
    this.generation++;
    this.joined = false; this.synced = false;
    const ws = this.ws; this.ws = null; ws?.close(); this.closePeer();
  }
  private closePeer() {
    this.peerSend = null; this.peer = null; this.candidates = [];
    const pc = this.pc; this.pc = null; this.channel = null; pc?.close();
    this.hooks.cursor?.(null, false, false);
  }
  private capture() {
    if (this.editable()) {
      try { this.replica.change(this.hooks.capture()); } catch { this.replica.recovery = this.hooks.capture(); }
    }
  }
  private pause(message: string) { this.capture(); this.persist(); this.disconnect(); this.hooks.status(message); }
  private peerLost() {
    if (this.host) { this.closePeer(); this.send({ type: "drop-peer" }); this.status(); }
    else this.pause("P2P-связь прервана. Правки сохранены локально; переподключитесь.");
  }
  private conflict(message: string, document = this.replica.visible) {
    this.replica.recovery ||= structuredClone(document); this.failed = true;
    this.pause(`${message} Скачайте локальную копию, затем откройте сохранённую версию.`);
  }
  private persist() {
    // Отклонённая дублирующая вкладка не трогает копию работающего участника.
    if (!this.ownsDraft) return;
    try {
      if (this.replica.pending.length || this.replica.recovery) localStorage.setItem(this.key, JSON.stringify({ epoch: this.epoch, pending: this.replica.pending, document: this.recovery, conflict: Boolean(this.replica.recovery) }));
      else localStorage.removeItem(this.key);
    } catch { this.hooks.status("Не хватает места для резервной копии. Скачайте доску перед закрытием."); }
  }
  private status() {
    if (!this.joined || this.failed) return;
    this.hooks.status(this.replica.pending.length ? "Отправляем правки · ждём сохранения…" : this.channel?.readyState === "open" ? `Вдвоём · ${this.role === "viewer" ? "только просмотр" : "всё сохранено"}` : this.host ? "Совместная сессия · ждём второго участника · сохранено" : "Устанавливаем P2P-соединение…");
  }
  private drain() {
    if (this.hooks.busy()) return;
    while (this.inbox.length && !this.failed) {
      const value = this.inbox.shift()!;
      try { this.handle(value); }
      catch (error) { this.conflict(error instanceof Error ? error.message : "Конфликт правок."); }
    }
  }
  private handle(value: LiveMessage) {
    if (value.type === "joined") {
      if (value.userId !== this.userId) { this.pause("Аккаунт изменился. Обновите страницу."); return; }
      this.ownsDraft = true;
      if (this.replica.pending.length && this.epoch !== value.epoch) { this.conflict("Предыдущая сессия завершена; её неподтверждённые правки нельзя применить автоматически."); return; }
      if (this.epoch !== value.epoch) this.replica.seq = 0;
      this.epoch = value.epoch; this.host = value.host; this.role = value.role; this.joined = true;
      this.applySnapshot(value); return;
    }
    if (!this.joined) return;
    if (value.type === "ready") {
      this.closePeer(); this.peer = value.peer;
      const pc = new RTCPeerConnection({ iceServers: this.ice }); this.pc = pc;
      pc.onicecandidate = (event) => { if (event.candidate && this.pc === pc) this.send({ type: "signal", data: { candidate: event.candidate.toJSON() } }); };
      pc.onconnectionstatechange = () => { if (this.pc === pc && ["failed", "disconnected"].includes(pc.connectionState)) this.peerLost(); };
      pc.ondatachannel = (event) => { if (this.pc === pc) this.attach(event.channel); };
      if (this.host) {
        this.attach(pc.createDataChannel("saved-board", { ordered: true }));
        this.signalQueue = this.signalQueue.then(async () => {
          if (this.pc !== pc) return;
          await pc.setLocalDescription(await pc.createOffer());
          if (this.pc !== pc) return;
          this.send({ type: "signal", data: { description: pc.localDescription } });
        }).catch(() => this.pause("Не удалось начать P2P-соединение"));
      }
    } else if (value.type === "peer-left") { this.closePeer(); this.status(); }
    else if (value.type === "snapshot") this.applySnapshot(value);
    else if (value.type === "committed") {
      if (this.host) this.peerSend?.(value);
      if (value.seq > this.replica.seq + 1) { this.synced = false; this.send({ type: "sync" }); return; }
      const previous = this.replica.visible;
      this.replica.committed(value); this.present(diffBoard(previous, this.replica.visible).length > 0); this.flush();
    } else if (value.type === "rejected") {
      if (this.host) this.peerSend?.(value);
      if (this.replica.pending.some((op) => op.opId === value.opId)) this.conflict(value.message);
    }
  }
  private applySnapshot(value: Snapshot) {
    // P2P-подтверждение может обогнать ответ sync по WebSocket.
    if (value.seq < this.replica.seq) { this.synced = true; this.sent.clear(); this.status(); this.flush(); return; }
    this.replica.snapshot(value); this.synced = true; this.sent.clear(); this.present(); this.flush();
  }
  private present(render = true) { this.persist(); if (render) this.hooks.render(this.replica.visible); this.status(); }
  private attach(channel: RTCDataChannel) {
    this.channel = channel;
    this.peerSend = boardDataChannel(channel, (raw) => {
      if (this.channel !== channel || !this.joined || !raw || typeof raw !== "object") return;
      const message = raw as LiveMessage;
      if (message.type === "cursor") {
        const cursor = raw as { point?: { x: number; y: number }; drawing?: boolean; strokeStart?: boolean };
        if (cursor.point && Number.isFinite(cursor.point.x) && Number.isFinite(cursor.point.y) && Math.abs(cursor.point.x) < 1e7 && Math.abs(cursor.point.y) < 1e7) this.hooks.cursor?.(cursor.point, cursor.drawing === true, cursor.strokeStart === true);
        return;
      }
      if (this.host && message.type === "proposal" && this.peer?.role !== "viewer") this.send({ type: "commit", opId: message.opId, patch: message.patch, authorId: this.peer?.userId });
      else if (!this.host && ["committed", "rejected"].includes(message.type)) {
        if (this.inbox.length > 500) { this.pause("Слишком много входящих правок. Переподключитесь."); return; }
        this.inbox.push(message); this.drain();
      }
    }, () => this.pause("Ошибка P2P-канала. Скачайте копию и переподключитесь."));
    channel.onopen = () => { if (this.channel === channel) { this.synced = false; this.send({ type: "sync" }); } };
    channel.onclose = () => { if (this.channel === channel) this.peerLost(); };
    channel.onerror = () => { if (this.channel === channel) this.pause("Ошибка P2P-канала"); };
  }
  private async signal(data: LiveMessage["data"]) {
    // ready может ждать завершения жеста; сигнал не должен обгонять создание peer.
    if (!this.pc) { this.drain(); if (!this.pc) throw new Error("Нет участника"); }
    const pc = this.pc;
    if (data.description) {
      await pc.setRemoteDescription(data.description);
      if (this.pc !== pc) return;
      for (const candidate of this.candidates.splice(0)) await pc.addIceCandidate(candidate);
      if (data.description.type === "offer" && !this.host) {
        await pc.setLocalDescription(await pc.createAnswer());
        if (this.pc !== pc) return;
        this.send({ type: "signal", data: { description: pc.localDescription } });
      }
    } else if (data.candidate) {
      if (pc.remoteDescription) await pc.addIceCandidate(data.candidate);
      else { if (this.candidates.length >= 100) throw new Error(); this.candidates.push(data.candidate); }
    }
  }
}
