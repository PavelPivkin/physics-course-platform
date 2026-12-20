import type { ApiClient } from "../gamification/api.ts";
import type { SavedBoard } from "../../types/boards.ts";
import type { BoardDocument } from "../../scripts/physics/scene-storage.ts";
import { BoardReplica, type Proposal, type Snapshot } from "./replica.ts";
import { applyBoardPatch, equalValue, type BoardPatch } from "./operations.ts";
import { LiveUndo, invertPatch, pruneBackups } from "./live-undo.ts";
import { Reconnector, describeWait } from "./reconnect.ts";
import { CLOSE_CODES, isTerminalClose, type Ephemeral, type GroupMember, type VoiceState } from "./group-protocol.ts";

/** Состояние комнаты, которое сервер присылает при входе и при каждом изменении. */
export interface GroupRoomState {
  locked: boolean;
  /** Когда закроется комната без ведущего (мс сервера); `null`, если ведущий на месте. */
  orphanUntil: number | null;
  /** До этого момента отсутствие ведущего считается кратким обрывом, а не уходом. */
  orphanGraceUntil: number | null;
  endsAt: number;
  /** Разница часов сервера и клиента: прибавьте к `Date.now()`, чтобы получить время сервера. */
  clockOffset: number;
}

export type GroupEnd = { code: number; message: string; retry: boolean };

export interface GroupHooks {
  capture: () => BoardDocument;
  render: (document: BoardDocument) => void;
  status: (message: string) => void;
  /** Идёт жест (перетаскивание, рисование, ввод): входящие правки подождут, чтобы не прыгал курсор и фокус. */
  busy: () => boolean;
  session?: (active: boolean) => void;
  connecting?: (active: boolean) => void;
  roster?: (members: GroupMember[], self: { slot: number; userId: string }) => void;
  /** Эфемерные данные другого участника: курсор, предпросмотр штриха, поле ввода, признак речи. */
  ephemeral?: (slot: number, message: Ephemeral) => void;
  state?: (state: GroupRoomState) => void;
  idleWarning?: (at: number | null) => void;
  ended?: (end: GroupEnd) => void;
  signal?: (from: number, data: unknown) => void;
  muteRequest?: (from: number) => void;
  /** Правка не принята сервером (права, блокировка, размер): локальный результат уже откатан. */
  notice?: (message: string) => void;
}

/** Всё, что нужно от окружения, вынесено в зависимости: клиент проверяется без браузера. */
export interface GroupDeps {
  createSocket: (url: string) => GroupSocket;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem" | "length" | "key"> | null;
  now: () => number;
  /** `false`, если вкладка скрыта: автоповторы тогда откладываются до возвращения пользователя. */
  visible: () => boolean;
  /** Был ли пользователь активен недавно (ввод, жесты): уходит в heartbeat как `active`. */
  recentlyActive: () => boolean;
  random: () => number;
}

export interface GroupSocket {
  readyState: number;
  bufferedAmount: number;
  binaryType: string;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

type Msg = { type: string } & Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Held = { opId: string; patch: BoardPatch; seq: number };
const OPEN = 1;
const MAX_INFLIGHT = 20;
const HEARTBEAT_MS = 15_000;
const EPHEMERAL_INTERVAL = { cur: 60, ink: 60, field: 120, pres: 0 } as const;
const DROP_BUFFER = 64 * 1024;

async function gunzip(data: ArrayBuffer): Promise<string> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

export function browserGroupDeps(): GroupDeps {
  let lastTouch = Date.now();
  for (const name of ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"]) window.addEventListener(name, () => { lastTouch = Date.now(); }, { passive: true, capture: true });
  return {
    createSocket: (url) => new WebSocket(url) as unknown as GroupSocket,
    storage: typeof localStorage === "undefined" ? null : localStorage,
    now: () => Date.now(),
    visible: () => document.visibilityState !== "hidden",
    recentlyActive: () => document.visibilityState !== "hidden" && Date.now() - lastTouch < 60_000,
    random: Math.random,
  };
}

/**
 * Группа до 8 человек. Каждый участник отправляет правки прямо на сервер; сервер задаёт порядок (`seq`),
 * применяет их по полям (последний писатель выигрывает) и возвращает фактически применённую правку.
 *
 * Клиент хранит:
 *  - `replica` (режим `group`): подтверждённую версию и свои ещё не подтверждённые правки;
 *  - `held`: собственные подтверждённые, но ещё не записанные в БД правки — после перезапуска сервера их нужно повторить;
 *  - epoch + seq, чтобы после обрыва сети продолжить с места (резюме) без полного снимка.
 *
 * Внешний интерфейс повторяет `SavedBoardLive` (queue, stepHistory, recovery, stop, useLatest…), поэтому доска
 * переключается между парным и групповым режимом, не зная деталей.
 */
export class GroupBoardLive {
  private replica: BoardReplica;
  private ws: GroupSocket | null = null;
  private epoch = "";
  private joined = false;
  private synced = false;
  private failed = false;
  private awaitingSnapshot = false;
  private connecting = false;
  private generation = 0;
  private ownsDraft = false;
  private self: { slot: number; userId: string } | null = null;
  private members: GroupMember[] = [];
  private locked = false;
  private durableSeq = 0;
  private held: Held[] = [];
  private sent = new Set<string>();
  private inbox: Msg[] = [];
  private chain: Promise<void> = Promise.resolve();
  private lastLoss = "";
  private reconnectOnVisible = false;
  private terminal = false;
  private ended = false;
  private endCode = 0;
  private restartDelay = 0;
  private lastEphemeral = new Map<string, number>();
  private clockOffset = 0;
  private timer: ReturnType<typeof setInterval>;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private retry: Reconnector;
  private undo = new LiveUndo();
  private readonly key: string;
  private readonly onVisibility: () => void;
  private readonly api: Pick<ApiClient, "base" | "boardLiveTicket">;
  private readonly board: SavedBoard;
  private readonly userId: string;
  private readonly hooks: GroupHooks;
  private readonly deps: GroupDeps;

  constructor(api: Pick<ApiClient, "base" | "boardLiveTicket">, board: SavedBoard, userId: string, hooks: GroupHooks, deps: GroupDeps = browserGroupDeps()) {
    this.api = api; this.board = board; this.userId = userId; this.hooks = hooks; this.deps = deps;
    this.key = `physics-board-group:${userId}:${board.id}`;
    this.replica = new BoardReplica(board.document, board.revision, "group");
    this.retry = new Reconnector({
      run: () => this.autoReconnect(),
      waiting: (wait) => this.hooks.status(`${this.lastLoss} ${describeWait(wait)}`),
      exhausted: () => this.hooks.status(`${this.lastLoss} Автоматические попытки закончились. Подтверждённое сохранено: нажмите «Переподключиться».`),
      random: deps.random,
    });
    this.restoreDraft();
    this.timer = setInterval(() => this.drain(), 50);
    this.onVisibility = () => {
      if (this.deps.visible() && this.reconnectOnVisible) { this.reconnectOnVisible = false; void this.connect(true); }
    };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.onVisibility);
    if (typeof window !== "undefined") {
      window.addEventListener("beforeunload", (event) => { if (this.replica.pending.length || this.held.length) event.preventDefault(); });
      window.addEventListener("pagehide", () => this.stop());
    }
  }

  /* ---------- Состояние ---------- */

  private get me() { return this.members.find((member) => member.userId === this.userId) ?? null; }
  get role() { return this.me?.boardRole ?? this.board.role; }
  get active() { return this.joined; }
  get slot() { return this.self?.slot ?? -1; }
  get roster() { return this.members; }
  get isLocked() { return this.locked; }
  get moderator() { return Boolean(this.me?.moderator); }
  get recovery() { return this.replica.recovery || (this.replica.pending.length || this.held.length ? this.replica.visible : null); }
  /** Нужно показать «Подключиться»: сессия остановлена пользователем, простоем или правилами, автоповтор не идёт. */
  get needsManualConnect() { return this.terminal || (!this.joined && !this.retry.pending && !this.connecting); }
  editable = () => this.joined && this.synced && !this.failed && this.role !== "viewer" && (!this.locked || this.moderator);

  /* ---------- Подключение ---------- */

  async connect(auto = false) {
    if (this.connecting) return;
    if (!auto) { this.retry.reset(); this.terminal = false; this.reconnectOnVisible = false; }
    if (this.replica.recovery || (this.failed && !this.ws)) { this.hooks.status("Есть правки, которые не удалось применить к актуальной доске. Нажмите «Открыть актуальную версию»: копия останется в браузере."); return; }
    this.connecting = true;
    this.capture();
    this.disconnect(); this.connecting = true; this.failed = false; this.inbox = []; this.sent.clear(); this.ended = false;
    const generation = this.generation;
    this.hooks.status("Подключаемся к групповой доске…");
    this.hooks.connecting?.(true);
    try {
      const ticket = await this.api.boardLiveTicket(this.board.id, "group");
      if (this.generation !== generation) return;
      const url = new URL(`${this.api.base}/api/boards/live`); url.protocol = url.protocol === "https:" ? "wss:" : "ws:"; url.searchParams.set("mode", "group");
      const ws = this.deps.createSocket(url.toString()); this.ws = ws; ws.binaryType = "arraybuffer";
      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.send({ type: "join", ticket: ticket.ticket, ...(this.epoch ? { resume: { epoch: this.epoch, seq: this.replica.seq } } : {}) });
      };
      ws.onmessage = (event) => { if (this.ws === ws) this.receive(event.data); };
      ws.onclose = (event) => { if (this.ws === ws) this.lost(event.code); };
      ws.onerror = () => { if (this.ws === ws) this.lost(1006); };
    } catch (error) {
      if (this.generation !== generation) return;
      // Обрыв сети и 5xx лечатся повтором; отказ в доступе, «не вы ведущий» (403/404/409/503-флаг) — нет.
      const status = (error as { status?: unknown })?.status;
      const transient = status === 0 || status === 429 || (typeof status === "number" && status >= 500 && status !== 503);
      this.pause(error instanceof Error ? error.message : "Не удалось подключиться", transient);
    } finally { if (this.generation === generation) this.connecting = false; }
  }

  /** Автоповтор: скрытую вкладку не оживляем (она могла просто уснуть), вернёмся, когда пользователь вернётся. */
  private autoReconnect() {
    if (this.terminal) return;
    if (!this.deps.visible()) { this.reconnectOnVisible = true; this.hooks.status(`${this.lastLoss} Вернитесь на вкладку, чтобы подключиться снова.`); return; }
    // После перезапуска сервера все клиенты возвращаются разом: разводим входы по времени.
    const delay = this.restartDelay; this.restartDelay = 0;
    if (delay) setTimeout(() => { if (!this.terminal && !this.joined) void this.connect(true); }, delay);
    else void this.connect(true);
  }

  private receive(data: unknown) {
    // Сообщения обрабатываются строго по порядку (снимок может прийти сжатым и разворачивается асинхронно).
    this.chain = this.chain.then(async () => {
      try {
        if (typeof data !== "string") {
          if (!this.awaitingSnapshot) return;
          const snapshot = JSON.parse(await gunzip(data as ArrayBuffer)) as Snapshot & { durable?: number };
          this.awaitingSnapshot = false;
          this.installSnapshot(snapshot);
          return;
        }
        const message = JSON.parse(data) as Msg;
        this.dispatch(message);
      } catch (error) {
        this.conflict(error instanceof Error ? error.message : "Ошибка обмена");
      }
    });
  }

  private dispatch(message: Msg) {
    switch (message.type) {
      case "joined": this.onJoined(message); return;
      case "error": this.pause(String(message.message ?? "Ошибка сервера"), message.status === undefined ? false : message.status >= 500 && message.status !== 503); return;
      case "ended": this.onEnded(message); return;
      case "roster": this.members = message.members as GroupMember[]; this.hooks.roster?.(this.members, this.self!); this.status(); return;
      case "state": this.onState(message); return;
      case "lock": this.locked = Boolean(message.locked); this.hooks.state?.(this.roomState()); this.status(); return;
      case "eph": this.onEphemeral(message); return;
      case "durable": this.onDurable(Number(message.seq)); return;
      case "idle-warning": this.hooks.idleWarning?.(typeof message.at === "number" ? message.at - this.clockOffset : null); return;
      case "rtc": this.hooks.signal?.(Number(message.from), message.data); return;
      case "mute-request": this.hooks.muteRequest?.(Number(message.from)); return;
      case "committed": case "noop": case "rejected":
        if (this.inbox.length > 3000) { this.resync(); return; }
        this.inbox.push(message); this.drain(); return;
    }
  }

  private roomState(): GroupRoomState { return { ...this.roomStateRaw, locked: this.locked, clockOffset: this.clockOffset }; }
  private roomStateRaw = { orphanUntil: null as number | null, orphanGraceUntil: null as number | null, endsAt: 0 };
  private onState(message: Msg) {
    if (typeof message.serverNow === "number") this.clockOffset = message.serverNow - this.deps.now();
    if (typeof message.locked === "boolean") this.locked = message.locked;
    this.roomStateRaw = { orphanUntil: message.orphanUntil ?? null, orphanGraceUntil: message.orphanGraceUntil ?? null, endsAt: Number(message.endsAt) || 0 };
    this.hooks.state?.(this.roomState()); this.status();
  }

  private onJoined(message: Msg) {
    if (message.you.userId !== this.userId) { this.pause("Аккаунт изменился. Обновите страницу."); return; }
    this.hooks.connecting?.(false); this.hooks.session?.(true);
    this.ownsDraft = true; this.self = { slot: message.you.slot, userId: message.you.userId };
    this.members = message.roster as GroupMember[];
    const newEpoch = this.epoch !== message.epoch;
    this.epoch = message.epoch; this.joined = true; this.sent.clear();
    this.onState(message.state ?? {});
    this.retry.healthy();
    if (message.snapshot || message.snapshotFrame) {
      if (newEpoch) {
        // Комната началась заново (перезапуск сервера, ведущий начал новую сессию): свои ещё не записанные правки повторяем.
        const known = new Set(this.replica.pending.map((op) => op.opId));
        const again: Proposal[] = this.held.filter((item) => !known.has(item.opId)).map(({ opId, patch }) => ({ opId, patch }));
        this.replica.pending = [...again, ...this.replica.pending];
        this.held = [];
        this.replica.seq = 0;
      }
      if (message.snapshot) this.installSnapshot(message.snapshot);
      else { this.awaitingSnapshot = true; this.synced = false; }
    } else {
      // Резюме: пропущенные правки придут следующими кадрами `committed` по порядку.
      this.durableSeq = Number(message.durable ?? this.durableSeq);
      this.synced = true; this.flush(); this.status();
    }
    this.hooks.roster?.(this.members, this.self);
    this.startHeartbeat();
  }

  private installSnapshot(value: Snapshot & { durable?: number }) {
    this.replica.snapshot(value);
    this.durableSeq = Number(value.durable ?? 0);
    this.held = this.held.filter((item) => item.seq > this.durableSeq);
    this.synced = true; this.sent.clear();
    this.present(true); this.flush();
  }

  private onDurable(seq: number) {
    if (!Number.isFinite(seq) || seq <= this.durableSeq) return;
    this.durableSeq = seq;
    this.held = this.held.filter((item) => item.seq > seq);
    this.persist(); this.status();
  }

  private onEphemeral(message: Msg) {
    if (!Array.isArray(message.items)) return;
    for (const [slot, value] of message.items as [number, Ephemeral][]) if (slot !== this.self?.slot) this.hooks.ephemeral?.(slot, value);
  }

  private onEnded(message: Msg) {
    const code = Number(message.code ?? CLOSE_CODES.ended);
    this.ended = true; this.endCode = code;
    this.terminal = isTerminalClose(code);
    if (code === CLOSE_CODES.restarting) this.restartDelay = Math.round(this.deps.random() * 6000);
    this.lastLoss = String(message.message ?? "Сессия завершена.");
    // Закрытие сокета придёт следом; решение о повторе принимаем здесь, чтобы не перепутать причины.
    this.pause(this.lastLoss, !this.terminal);
  }

  private lost(code: number) {
    if (this.ended) return;
    this.endCode = code;
    this.terminal = isTerminalClose(code);
    this.pause(this.terminal ? "Соединение закрыто сервером." : "Связь с сервером потеряна.", !this.terminal);
  }

  /* ---------- Правки ---------- */

  queue(document: BoardDocument) {
    if (!this.editable()) return;
    try {
      const op = this.replica.change(document);
      if (op) { this.undo.record(op.patch); this.persist(); this.flush(); this.status(); }
    } catch { this.conflict("Не удалось подготовить изменение. Скачайте локальную копию.", document); }
  }

  /** Отмена и повтор собственных правок: обратная операция уходит как обычная правка, чужое не откатывается. */
  stepHistory(direction: "undo" | "redo"): "done" | "empty" | "conflict" | "unavailable" {
    if (!this.editable()) return "unavailable";
    this.capture();
    for (let guard = 0; guard < 100; guard++) {
      const forward = this.undo.peek(direction);
      if (!forward) return "empty";
      let next: BoardDocument;
      try { next = applyBoardPatch(this.replica.visible, direction === "undo" ? invertPatch(forward) : forward); }
      catch { this.undo.drop(direction); return "conflict"; }
      const op = this.replica.change(next);
      if (!op) { this.undo.drop(direction); continue; }
      this.undo.settle(direction, direction === "undo" ? invertPatch(op.patch) : op.patch);
      this.present(true); this.flush();
      return "done";
    }
    return "empty";
  }

  /** Отправляет ожидающие правки; в пути не больше `MAX_INFLIGHT`, порядок сохраняется (сокет упорядочен). */
  flush() {
    if (!this.editable()) return;
    for (const op of this.replica.pending) {
      if (this.sent.size >= MAX_INFLIGHT) return;
      if (this.sent.has(op.opId)) continue;
      this.sent.add(op.opId);
      this.send({ type: "propose", opId: op.opId, patch: op.patch });
    }
  }

  private drain() {
    if (!this.inbox.length || this.hooks.busy()) return;
    let changed = false;
    while (this.inbox.length && !this.failed) {
      const message = this.inbox.shift()!;
      try { changed = this.apply(message) || changed; }
      catch (error) {
        // Разрыв в нумерации не ошибка пользователя: просим свежий снимок.
        if (error instanceof Error && /синхронизац/.test(error.message)) { this.inbox = []; this.resync(); return; }
        this.conflict(error instanceof Error ? error.message : "Конфликт правок."); return;
      }
    }
    if (changed) this.present(true);
    this.flush();
  }

  private apply(message: Msg): boolean {
    if (message.type === "committed") {
      const mine = this.replica.pending.find((op) => op.opId === message.opId);
      const effective = this.replica.committed({ opId: message.opId, patch: message.patch, seq: message.seq });
      this.sent.delete(message.opId);
      if (message.authorId === this.userId && message.seq > this.durableSeq && !this.held.some((item) => item.opId === message.opId)) this.held.push({ opId: message.opId, patch: message.patch, seq: message.seq });
      // Подтверждение своей правки в том же виде, как она уже показана, перерисовки не требует (выделение остаётся).
      return effective.length > 0 && !(mine && equalValue(mine.patch, message.patch));
    }
    if (message.type === "noop") { this.sent.delete(message.opId); return this.replica.settle(message.opId); }
    if (message.type === "rejected") {
      this.sent.delete(message.opId);
      const removed = this.replica.settle(message.opId);
      if (removed) this.hooks.notice?.(String(message.message ?? "Правка отклонена"));
      return removed;
    }
    return false;
  }

  private resync() {
    this.synced = false; this.inbox = [];
    this.send({ type: "sync" });
  }

  private present(render: boolean) {
    this.persist();
    if (render) this.hooks.render(this.replica.visible);
    this.status();
  }

  /* ---------- Эфемерные данные, голос, управление ---------- */

  /** Курсор, предпросмотр штриха и т. п. Частота ограничена по видам, при медленной сети кадры отбрасываются. */
  sendEphemeral(message: Ephemeral, force = false) {
    const ws = this.ws;
    if (!this.joined || !ws || ws.readyState !== OPEN) return false;
    const now = this.deps.now();
    const interval = EPHEMERAL_INTERVAL[message.k];
    const last = this.lastEphemeral.get(message.k) ?? 0;
    if (!force && now - last < interval) return false;
    if (ws.bufferedAmount > DROP_BUFFER) return false;
    this.lastEphemeral.set(message.k, now);
    this.send({ type: "eph", msg: message });
    return true;
  }
  sendVoice(state: VoiceState) { this.send({ type: "voice", state }); }
  sendSignal(to: number, data: unknown) { this.send({ type: "rtc", to, data }); }
  setLocked(locked: boolean) { if (this.moderator) this.send({ type: "lock", locked }); }
  requestMute(to: number | null) { if (this.moderator) this.send({ type: "mute-request", to }); }

  private startHeartbeat() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    const beat = () => this.send({ type: "hb", active: this.deps.recentlyActive() });
    beat();
    this.heartbeat = setInterval(beat, HEARTBEAT_MS);
  }

  /* ---------- Остановка, сохранение, ошибки ---------- */

  stop() {
    this.retry.cancel(); this.capture(); this.persist();
    if (this.ws?.readyState === OPEN) this.send({ type: "leave" });
    this.disconnect();
    this.hooks.status("Групповая сессия остановлена. Подтверждённые изменения сохранены.");
  }
  dispose() { this.stop(); clearInterval(this.timer); if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.onVisibility); }
  useLatest() {
    this.stop(); clearInterval(this.timer);
    const raw = this.deps.storage?.getItem(this.key);
    if (raw && this.deps.storage) { this.deps.storage.setItem(`${this.key}:backup:${this.deps.now()}`, raw); pruneBackups(this.deps.storage, this.key); }
    this.deps.storage?.removeItem(this.key);
    this.replica.pending = []; this.replica.recovery = null; this.held = [];
  }

  private send(value: unknown) { if (this.ws?.readyState === OPEN) this.ws.send(JSON.stringify(value)); }

  private disconnect() {
    this.generation++; this.connecting = false;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null; this.awaitingSnapshot = false; this.chain = Promise.resolve(); this.inbox = [];
    this.hooks.connecting?.(false); this.hooks.session?.(false);
    this.joined = false; this.synced = false;
    const ws = this.ws; this.ws = null;
    if (ws && ws.readyState <= OPEN) { try { ws.close(); } catch { /* уже закрыт */ } }
    this.members = []; this.lastEphemeral.clear();
    this.hooks.roster?.([], { slot: -1, userId: this.userId });
  }

  private capture() {
    if (!this.editable()) return;
    try { const op = this.replica.change(this.hooks.capture()); if (op) this.undo.record(op.patch); }
    catch { this.replica.recovery = this.hooks.capture(); }
  }

  /** `retryable` — обрыв сети или перезапуск сервера; остальное требует решения пользователя. */
  private pause(message: string, retryable = false) {
    this.capture(); this.persist(); this.disconnect();
    this.lastLoss = message;
    if (this.ended || this.terminal) this.hooks.ended?.({ code: this.endCode, message, retry: retryable });
    if (retryable && !this.failed && !this.replica.recovery && !this.terminal) {
      // Перезапуск сервера: клиенты возвращаются не одновременно, иначе новая комната получит залп входов.
      this.retry.schedule();
      return;
    }
    this.hooks.status(message);
  }

  private conflict(message: string, document = this.replica.visible) {
    this.replica.recovery ||= structuredClone(document); this.failed = true;
    this.pause(`${message} Нажмите «Открыть актуальную версию»: копия останется в браузере.`);
  }

  private persist() {
    // Отклонённая дублирующая вкладка не трогает копию работающего участника.
    if (!this.ownsDraft || !this.deps.storage) return;
    try {
      if (this.replica.pending.length || this.held.length || this.replica.recovery) {
        this.deps.storage.setItem(this.key, JSON.stringify({ epoch: this.epoch, pending: this.replica.pending, held: this.held, document: this.replica.recovery ?? this.replica.visible, conflict: Boolean(this.replica.recovery) }));
      } else this.deps.storage.removeItem(this.key);
    } catch { this.hooks.status("Не хватает места для резервной копии. Скачайте доску перед закрытием."); }
  }

  private restoreDraft() {
    try {
      const raw = this.deps.storage?.getItem(this.key);
      if (!raw) return;
      const saved = JSON.parse(raw) as { epoch: string; pending: Proposal[]; held?: Held[]; document: BoardDocument; conflict?: boolean };
      if (!Array.isArray(saved.pending) || !Array.isArray(saved.document?.objects)) throw new Error();
      // Эпоху не восстанавливаем: после перезагрузки вкладки резюме не нужно, а пустая эпоха заставит вход
      // считаться «новой комнатой» и повторить ещё не записанные правки на свежем снимке.
      this.replica.pending = saved.pending; this.held = Array.isArray(saved.held) ? saved.held : [];
      this.replica.visible = saved.document;
      if (saved.conflict) this.replica.recovery = saved.document;
    } catch { this.failed = true; this.hooks.status("Не удалось прочитать копию групповой сессии. Скачайте её или откройте сохранённую версию."); }
  }

  private status() {
    if (!this.joined || this.failed) return;
    const online = this.members.filter((member) => member.online).length;
    const saving = this.replica.pending.length || this.replica.seq > this.durableSeq;
    const rights = this.role === "viewer" ? "только просмотр" : this.locked && !this.moderator ? "редактирует преподаватель" : saving ? "сохраняется…" : "всё сохранено";
    this.hooks.status(`Группа · ${online} на доске · ${rights}`);
  }
}
