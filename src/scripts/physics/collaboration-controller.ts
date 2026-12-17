import type { BoardObject, Point } from "./model.ts";
import { RealtimeChannel } from "./realtime-channel.ts";
import type { BoardAudio } from "./rtc-audio.ts";
import { FALLBACK_ICE_SERVERS, hasRelayServer } from "../../lib/boards/ice.ts";
import { Reconnector, describeWait } from "../../lib/boards/reconnect.ts";

export type ConnectionState = "offline" | "waiting" | "online" | "error";

type CollaborationOptions = {
  audio?: BoardAudio;
  onRealtime?: (message: Record<string, unknown>) => void;
  schemaVersion: number;
  getState: () => BoardObject[];
  onState: (objects: unknown) => void;
  onCursor: (point: Point | null, drawing: boolean, strokeStart: boolean) => void;
  onConnectionStatus: (state: ConnectionState, text: string) => void;
  onDialogStatus: (text: string, isError?: boolean) => void;
  onConnected: () => void;
  onShareLink: (room: string) => void;
  /** Сообщения чернил (`ink-op`, `ink-state`): контроллер лишь передаёт их, формат знает доска. */
  onInk?: (message: Record<string, unknown>) => void;
  /** Канал открылся и мы — хозяин комнаты: можно отправить гостю чернила. */
  onHostChannelOpen?: () => void;
  /** Канал данных открылся (у любой из сторон). */
  onChannelOpen?: () => void;
  /** Сообщение `presence`: имя, аватар и признак «говорит сейчас». */
  onPresence?: (message: Record<string, unknown>) => void;
  /** Собеседник вышел из комнаты. */
  onPeerLeft?: () => void;
  /** STUN/TURN с сервера. Без опции используется только публичный STUN. */
  getIceServers?: () => Promise<RTCIceServer[]>;
};

type SignalData = {
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
};

export class CollaborationController {
  private socket: WebSocket | null = null;
  private peer: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private peerRole: "host" | "guest" | "" = "";
  private lastCursorSent = 0;
  private candidates: RTCIceCandidateInit[] = [];
  private signalQueue = Promise.resolve();
  private realtime = new RealtimeChannel((message) => {
    if (message.type === "cursor") this.receiveCursor(message);
    else this.options.onRealtime?.(message);
  });
  private connectionTimer: ReturnType<typeof setTimeout> | null = null;
  private slowTimer: ReturnType<typeof setTimeout> | null = null;
  private lostTimer: ReturnType<typeof setTimeout> | null = null;
  /** Список ICE загружается параллельно с подключением к signaling и ждёт peer. */
  private ice: Promise<RTCIceServer[]> | null = null;
  private relayAvailable = false;
  /** Параметры последнего подключения и автоповторы после непреднамеренного обрыва. */
  private target: { room: string; signalUrl: string } | null = null;
  private lossReason = "";
  private readonly retry = new Reconnector({
    run: () => { if (this.target) this.connect(this.target.room, this.target.signalUrl, false, true); },
    waiting: (wait) => {
      this.options.onConnectionStatus("waiting", `Переподключаемся · попытка ${wait.attempt} из ${wait.max}`);
      this.options.onDialogStatus(`${this.lossReason} ${describeWait(wait)}`);
    },
    exhausted: () => {
      this.options.onConnectionStatus("error", "Связь потеряна · обновите страницу");
      this.options.onDialogStatus(`${this.lossReason} Автоматические попытки закончились: обновите страницу и подключитесь снова.`, true);
    },
  });

  private clearTimers() {
    if (this.connectionTimer) clearTimeout(this.connectionTimer);
    if (this.slowTimer) clearTimeout(this.slowTimer);
    if (this.lostTimer) clearTimeout(this.lostTimer);
    this.connectionTimer = this.slowTimer = this.lostTimer = null;
  }
  private startTimer() {
    this.clearTimers();
    this.slowTimer = setTimeout(() => this.options.onConnectionStatus("waiting", this.peer && !this.relayAvailable
      ? "Соединение занимает больше времени · ретранслятор TURN недоступен"
      : "Соединение занимает больше времени…"), 8000);
    this.connectionTimer = setTimeout(() => {
      this.lose(this.relayAvailable
        ? "Нет связи за 30 секунд даже через ретранслятор. Проверьте сеть или отключите VPN."
        : "Нет связи за 30 секунд: ретранслятор TURN недоступен, а прямой путь между сетями не открылся.");
    }, 30000);
  }
  private closePeer() {
    this.clearTimers();
    const channel = this.channel, peer = this.peer;
    this.channel = null; this.peer = null; this.candidates = [];
    this.realtime.close(); channel?.close(); peer?.close();
    this.options.audio?.detach(); this.options.onCursor(null, false, false); this.options.onPeerLeft?.();
  }
  private receiveCursor(message: Record<string, unknown>) {
    if (Number.isFinite(message.x) && Number.isFinite(message.y) && Math.abs(Number(message.x)) < 1e7 && Math.abs(Number(message.y)) < 1e7) {
      this.options.onCursor({ x: Number(message.x), y: Number(message.y) }, message.drawing === true, message.strokeStart === true);
    }
  }

  private readonly options: CollaborationOptions;
  constructor(options: CollaborationOptions) { this.options = options; }

  active() {
    const state = this.socket?.readyState;
    return state === WebSocket.OPEN || state === WebSocket.CONNECTING;
  }

  connect(room: string, signalUrl: string, creating = false, auto = false) {
    if (!signalUrl || !/^wss?:\/\//i.test(signalUrl)) {
      this.options.onDialogStatus("Совместная доска сейчас недоступна.", true);
      return false;
    }

    this.disconnect();
    if (!auto) this.retry.reset();
    this.target = { room, signalUrl };
    this.options.onConnectionStatus("waiting", "Связываемся с сервером…");
    this.startTimer();
    this.ice = this.options.getIceServers ? this.options.getIceServers().catch(() => FALLBACK_ICE_SERVERS) : null;
    this.options.onDialogStatus(creating ? "Создаём ссылку…" : "Подключаемся…");

    try {
      this.socket = new WebSocket(signalUrl);
    } catch {
      this.disconnect();
      this.options.onDialogStatus("Не удалось связаться с сервером знакомства. Проверьте сеть и попробуйте ещё раз.", true);
      this.options.onConnectionStatus("error", "Ошибка");
      return false;
    }

    const socket = this.socket;
    socket.addEventListener("close", () => {
      if (this.socket !== socket) return;
      this.lose("Связь с сервером потеряна.");
    });
    this.socket.addEventListener("open", () => {
      if (this.socket !== socket) return;
      this.socket?.send(JSON.stringify({ type: "join", room }));
      this.options.onDialogStatus(creating ? "Ждём ученика" : "Подключаемся…");
      if (creating) this.options.onShareLink(room);
    });

    this.socket.addEventListener("message", (event) => {
      this.signalQueue = this.signalQueue.then(() => { if (this.socket === socket) return this.handleSignalMessage(event); }).catch(() => {
        if (this.socket !== socket) return;
        this.lose("Не удалось установить связь.");
      });
    });
    this.socket.addEventListener("error", () => {
      if (this.socket !== socket) return;
      this.lose("Не удалось связаться с сервером знакомства.");
    });
    return true;
  }

  sendState() {
    if (this.channel?.readyState !== "open") return;
    this.channel.send(JSON.stringify({ type: "state", schemaVersion: this.options.schemaVersion, objects: this.options.getState() }));
  }

  /** Отправляет произвольное сообщение, если канал открыт. Возвращает false, если отправить нельзя. */
  sendMessage(message: Record<string, unknown>) {
    if (this.channel?.readyState !== "open") return false;
    try {
      this.channel.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  sendCursor(point: Point, drawing = false, strokeStart = false) {
    if (this.channel?.readyState !== "open") return;
    const now = performance.now();
    if (!strokeStart && now - this.lastCursorSent < 40) return;
    this.lastCursorSent = now;
    this.realtime.send({ type: "cursor", x: point.x, y: point.y, drawing, strokeStart });
  }

  sendRealtime(message: Record<string, unknown>) { return this.realtime.send(message); }
  /** Преднамеренный выход: автоповторы отменяются. */
  disconnect() {
    this.retry.cancel();
    this.teardown();
  }

  private teardown() {
    this.signalQueue = Promise.resolve();
    const socket = this.socket; this.socket = null;
    this.closePeer(); socket?.close(); this.peerRole = "";
  }

  /** Непреднамеренный обрыв: закрываем всё и по расписанию пробуем подключиться заново (не больше 5 раз). */
  private lose(reason: string) {
    this.lossReason = reason;
    this.teardown();
    this.retry.schedule();
  }

  private async handleSignalMessage(event: MessageEvent) {
    let message: Record<string, any>;
    try {
      message = JSON.parse(String(event.data));
    } catch {
      this.options.onDialogStatus("Signaling-сервер прислал некорректное сообщение.", true);
      return;
    }
    if (message.type === "joined") {
      this.clearTimers();
      this.retry.healthy(); // участник, ждущий собеседника, тоже считается подключённым
      this.peerRole = message.role === "host" ? "host" : "guest";
      this.options.onConnectionStatus("waiting", this.peerRole === "host" ? "Ждём участника" : "Подключаемся");
    }
    if (message.type === "ready") { this.retry.suspect(); await this.preparePeer(this.peerRole === "host"); }
    if (message.type === "signal") await this.acceptSignal(message.data || {});
    if (message.type === "peer-left") {
      // Оставшийся участник становится координатором следующего подключения.
      this.peerRole = "host";
      this.closePeer();
      this.options.onConnectionStatus("waiting", "Участник вышел · ждём подключения");
    }
    if (message.type === "error") {
      this.disconnect();
      this.options.onDialogStatus(typeof message.message === "string" ? message.message : "Ошибка signaling-сервера", true);
      this.options.onConnectionStatus("error", "Ошибка");
    }
  }

  private async preparePeer(isHost: boolean) {
    if (this.peer) return;
    this.startTimer();
    this.options.onConnectionStatus("waiting", "Устанавливаем защищённое соединение…");
    // Сообщения signaling идут по очереди, поэтому ожидание списка ICE не создаст второй peer.
    let iceServers = FALLBACK_ICE_SERVERS;
    if (this.ice) {
      const socket = this.socket;
      iceServers = await this.ice;
      if (this.peer || !socket || this.socket !== socket) return;
    }
    this.relayAvailable = hasRelayServer(iceServers);
    this.peer = new RTCPeerConnection({ iceServers });
    const peer = this.peer;
    this.options.audio?.attach(peer, isHost);
    this.peer.addEventListener("icecandidate", (event) => {
      if (this.peer === peer && event.candidate) this.sendSignal({ candidate: event.candidate });
    });
    this.peer.addEventListener("connectionstatechange", () => {
      if (this.peer !== peer) return;
      if (peer.connectionState === "connected") {
        if (this.lostTimer) clearTimeout(this.lostTimer);
        this.lostTimer = null;
        if (this.channel?.readyState === "open") this.options.onConnectionStatus("online", "Участник на доске");
      } else if (peer.connectionState === "failed") {
        this.lose("P2P-связь прервана.");
      } else if (peer.connectionState === "disconnected" && !this.lostTimer) {
        this.options.onConnectionStatus("waiting", "Восстанавливаем связь…");
        this.lostTimer = setTimeout(() => {
          if (this.peer !== peer || peer.connectionState !== "disconnected") return;
          this.lose("P2P-связь прервана.");
        }, 8000);
      }
    });
    this.peer.addEventListener("datachannel", (event) => {
      if (this.peer !== peer) return;
      if (event.channel.label === "board-realtime") this.realtime.attach(event.channel);
      else this.setupDataChannel(event.channel);
    });

    if (isHost) {
      this.realtime.attach(peer.createDataChannel("board-realtime", { ordered: true }));
      this.setupDataChannel(this.peer.createDataChannel("physics-board", { ordered: true }));
      const offer = await peer.createOffer();
      if (this.peer !== peer) return;
      await peer.setLocalDescription(offer);
      if (this.peer === peer) this.sendSignal({ description: peer.localDescription });
    }
  }

  private async acceptSignal(data: SignalData) {
    if (!this.peer) await this.preparePeer(false);
    if (!this.peer) return;
    const peer = this.peer;
    if (data.description) {
      await peer.setRemoteDescription(data.description);
      if (this.peer !== peer) return;
      await this.options.audio?.sync();
      for (const candidate of this.candidates.splice(0)) await peer.addIceCandidate(candidate);
      if (data.description.type === "offer") {
        await peer.setLocalDescription(await peer.createAnswer());
        if (this.peer === peer) this.sendSignal({ description: peer.localDescription });
      }
    }
    if (data.candidate) {
      if (peer.remoteDescription) await peer.addIceCandidate(data.candidate);
      else if (this.candidates.length < 100) this.candidates.push(data.candidate);
    }
  }

  private setupDataChannel(channel: RTCDataChannel) {
    this.channel = channel;
    channel.addEventListener("open", () => {
      if (this.channel !== channel) return;
      this.clearTimers();
      this.retry.healthy();
      this.options.onConnectionStatus("online", "Участник на доске");
      this.options.onDialogStatus("Участник на доске");
      this.options.onConnected();
      this.options.onChannelOpen?.();
      if (this.peerRole === "host") {
        this.sendState();
        this.options.onHostChannelOpen?.();
      }
    });
    channel.addEventListener("close", () => { if (this.channel === channel) this.lose("P2P-канал закрыт."); });
    channel.addEventListener("message", (event) => {
      if (this.channel !== channel) return;
      let message: Record<string, any>;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (message.type === "state") {
        if (message.schemaVersion !== this.options.schemaVersion) {
          this.options.onDialogStatus(`Несовместимая версия сцены: ${String(message.schemaVersion)}`, true);
          return;
        }
        this.options.onState(message.objects);
      }
      if (message.type === "presence" && this.options.onPresence) {
        this.options.onPresence(message);
        return;
      }
      if ((message.type === "ink-op" || message.type === "ink-state") && this.options.onInk) {
        this.options.onInk(message);
        return;
      }
      if (message.type === "cursor" && Number.isFinite(message.x) && Number.isFinite(message.y)) {
        this.options.onCursor({ x: message.x, y: message.y }, message.drawing === true, message.strokeStart === true);
      }
    });
  }

  private sendSignal(data: unknown) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: "signal", data }));
  }
}
