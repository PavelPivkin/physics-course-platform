import type { BoardObject, Point } from "./model";

export type ConnectionState = "offline" | "waiting" | "online" | "error";

type CollaborationOptions = {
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

  constructor(private readonly options: CollaborationOptions) {}

  active() {
    const state = this.socket?.readyState;
    return state === WebSocket.OPEN || state === WebSocket.CONNECTING;
  }

  connect(room: string, signalUrl: string, creating = false) {
    if (!signalUrl || !/^wss?:\/\//i.test(signalUrl)) {
      this.options.onDialogStatus("Совместная доска сейчас недоступна.", true);
      return false;
    }

    this.disconnect();
    this.options.onConnectionStatus("waiting", "Подключение");
    this.options.onDialogStatus(creating ? "Создаём ссылку…" : "Подключаемся…");

    try {
      this.socket = new WebSocket(signalUrl);
    } catch {
      this.options.onDialogStatus("Не удалось связаться с сервером знакомства. Проверьте сеть и попробуйте ещё раз.", true);
      this.options.onConnectionStatus("error", "Ошибка");
      return false;
    }

    this.socket.addEventListener("open", () => {
      this.socket?.send(JSON.stringify({ type: "join", room }));
      this.options.onDialogStatus(creating ? "Ждём ученика" : "Подключаемся…");
      if (creating) this.options.onShareLink(room);
    });

    this.socket.addEventListener("message", (event) => void this.handleSignalMessage(event));
    this.socket.addEventListener("error", () => {
      this.options.onDialogStatus("Не удалось связаться с сервером знакомства. Проверьте сеть и попробуйте ещё раз.", true);
      this.options.onConnectionStatus("error", "Нет сервера");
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
    if (!strokeStart && drawing && now - this.lastCursorSent < 45) return;
    this.lastCursorSent = now;
    this.channel.send(JSON.stringify({ type: "cursor", x: point.x, y: point.y, drawing, strokeStart }));
  }

  disconnect() {
    this.channel?.close();
    this.peer?.close();
    this.socket?.close();
    this.channel = null;
    this.peer = null;
    this.socket = null;
    this.peerRole = "";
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
      this.peerRole = message.role === "host" ? "host" : "guest";
      this.options.onConnectionStatus("waiting", this.peerRole === "host" ? "Ждём ученика" : "Подключаемся");
    }
    if (message.type === "ready") await this.preparePeer(message.role === "host");
    if (message.type === "signal") await this.acceptSignal(message.data || {});
    if (message.type === "peer-left") {
      this.options.onConnectionStatus("waiting", "Ученик вышел");
      this.options.onCursor(null, false, false);
      this.options.onPeerLeft?.();
    }
    if (message.type === "error") {
      this.options.onDialogStatus(typeof message.message === "string" ? message.message : "Ошибка signaling-сервера", true);
      this.options.onConnectionStatus("error", "Ошибка");
    }
  }

  private async preparePeer(isHost: boolean) {
    if (this.peer) return;
    this.peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
    this.peer.addEventListener("icecandidate", (event) => {
      if (event.candidate) this.sendSignal({ candidate: event.candidate });
    });
    this.peer.addEventListener("connectionstatechange", () => {
      if (this.peer?.connectionState === "connected") {
        this.options.onConnectionStatus("online", "Ученик на доске");
        this.options.onDialogStatus("Ученик на доске");
        this.options.onConnected();
      } else if (["failed", "disconnected", "closed"].includes(this.peer?.connectionState || "")) {
        this.options.onConnectionStatus("error", "Связь потеряна");
      }
    });
    this.peer.addEventListener("datachannel", (event) => this.setupDataChannel(event.channel));

    if (isHost) {
      this.setupDataChannel(this.peer.createDataChannel("physics-board", { ordered: true }));
      const offer = await this.peer.createOffer();
      await this.peer.setLocalDescription(offer);
      this.sendSignal({ description: this.peer.localDescription });
    }
  }

  private async acceptSignal(data: SignalData) {
    if (!this.peer) await this.preparePeer(false);
    if (!this.peer) return;
    if (data.description) {
      await this.peer.setRemoteDescription(data.description);
      if (data.description.type === "offer") {
        const answer = await this.peer.createAnswer();
        await this.peer.setLocalDescription(answer);
        this.sendSignal({ description: this.peer.localDescription });
      }
    }
    if (data.candidate) {
      try { await this.peer.addIceCandidate(data.candidate); } catch {}
    }
  }

  private setupDataChannel(channel: RTCDataChannel) {
    this.channel = channel;
    channel.addEventListener("open", () => {
      this.options.onConnectionStatus("online", "Ученик на доске");
      this.options.onChannelOpen?.();
      if (this.peerRole === "host") {
        this.sendState();
        this.options.onHostChannelOpen?.();
      }
    });
    channel.addEventListener("message", (event) => {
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
