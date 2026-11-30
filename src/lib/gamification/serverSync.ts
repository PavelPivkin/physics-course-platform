import type { PlayerState } from "../../types/gamification.ts";
import { ApiClientError, type ApiClient } from "./api.ts";
import type { EventSink, ServerEvent } from "./store.ts";

/**
 * Отправка игровых событий на сервер для вошедшего игрока.
 * Локальный стор остаётся «быстрым» (награды видны сразу), а сервер — источником истины:
 * после каждой отправки локальное состояние заменяется ответом сервера.
 * Очередь хранится в `localStorage`, поэтому события не теряются при закрытии вкладки и обрыве связи.
 */

export const OUTBOX_KEY = "physics-outbox:v1";
const BATCH = 50;
const FLUSH_DELAY_MS = 800;
const RETRY_DELAY_MS = 8000;

type QueuedEvent = ServerEvent & { id: string };

export interface OutboxStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SyncStoreLike {
  getState(): PlayerState;
  replaceState(state: PlayerState): void;
  setEventSink(sink: EventSink | null): void;
}

export interface ServerSyncOptions {
  api: Pick<ApiClient, "sendEvents" | "state" | "importGuest">;
  store: SyncStoreLike;
  storage?: OutboxStorage | null;
  makeId?: () => string;
  onError?: (message: string) => void;
  flushDelayMs?: number;
  retryDelayMs?: number;
}

export function makeEventId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export class ServerSync {
  private queue: QueuedEvent[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private flushing: Promise<void> | null = null;
  private attached = false;
  private readonly options: Required<Pick<ServerSyncOptions, "makeId" | "flushDelayMs" | "retryDelayMs">> & ServerSyncOptions;

  constructor(options: ServerSyncOptions) {
    this.options = { makeId: makeEventId, flushDelayMs: FLUSH_DELAY_MS, retryDelayMs: RETRY_DELAY_MS, ...options };
    this.queue = this.load();
  }

  get pending(): number {
    return this.queue.length;
  }

  /** Подключает стор: новые события попадают в очередь. */
  attach() {
    if (this.attached) return;
    this.attached = true;
    this.options.store.setEventSink((event) => this.enqueue(event));
  }

  detach() {
    this.attached = false;
    this.options.store.setEventSink(null);
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Очередь принадлежит аккаунту: при выходе её надо очистить. */
  clear() {
    this.queue = [];
    this.persist();
  }

  enqueue(event: ServerEvent) {
    this.queue.push({ ...event, id: this.options.makeId() });
    this.persist();
    this.schedule(this.options.flushDelayMs);
  }

  /** Первый вход: гостевой прогресс сливается с аккаунтом один раз на стороне сервера. */
  async importGuest(): Promise<void> {
    const { state } = await this.options.api.importGuest(this.options.store.getState());
    this.options.store.replaceState(state);
  }

  /** Последующие заходы: сначала отправляем накопленное, затем забираем состояние сервера. */
  async pull(): Promise<void> {
    await this.flush();
    if (this.queue.length) return;
    const { state } = await this.options.api.state();
    if (!this.queue.length) this.options.store.replaceState(state);
  }

  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.flushing) return this.flushing;
    this.flushing = this.run().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async run() {
    let latest: PlayerState | null = null;
    while (this.queue.length) {
      const batch = this.queue.slice(0, BATCH);
      try {
        const response = await this.options.api.sendEvents(batch);
        this.drop(batch);
        latest = response.state;
        const rejected = response.results.filter((result) => result.status === "rejected");
        if (rejected.length) this.options.onError?.(rejected.map((result) => result.reason).filter(Boolean).join("; "));
      } catch (error) {
        const status = error instanceof ApiClientError ? error.status : 0;
        if (status === 401) return;
        if (status >= 400 && status < 500) {
          // Сервер не принял пачку (слишком много событий, неверный формат): повторять бессмысленно.
          this.drop(batch);
          this.options.onError?.(error instanceof Error ? error.message : "Сервер отклонил события");
          continue;
        }
        this.schedule(this.options.retryDelayMs);
        return;
      }
    }
    if (latest && !this.queue.length) this.options.store.replaceState(latest);
  }

  private drop(batch: QueuedEvent[]) {
    const ids = new Set(batch.map((event) => event.id));
    this.queue = this.queue.filter((event) => !ids.has(event.id));
    this.persist();
  }

  private schedule(delayMs: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, delayMs);
  }

  private load(): QueuedEvent[] {
    try {
      const raw = this.options.storage?.getItem(OUTBOX_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? (parsed as QueuedEvent[]).filter((event) => event && typeof event.id === "string" && typeof event.type === "string") : [];
    } catch {
      return [];
    }
  }

  private persist() {
    try {
      if (this.queue.length) this.options.storage?.setItem(OUTBOX_KEY, JSON.stringify(this.queue));
      else this.options.storage?.removeItem(OUTBOX_KEY);
    } catch {
      // Очередь проживёт в памяти.
    }
  }
}
