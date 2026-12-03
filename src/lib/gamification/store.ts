import type {
  ActionResult,
  PlayerState,
  RewardEvent,
} from "../../types/gamification.ts";
import {
  advanceDay,
  buyStreakFreeze,
  completeRound,
  createInitialState,
  equipItem,
  mergeGuestIntoAccount,
  normalizeState,
  placeStreakBet,
  purchaseItem,
  recordAnswer,
  setDevMode,
  setDisplayName,
  startFiveMinute,
  type AnswerInput,
  type DevMode,
  type RoundInput,
  type RoundResult,
} from "./economy.ts";

export const STORAGE_KEY = "physics-player:v1";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Адаптер синхронизации с сервером (Этап 2). Пока он не подключён, стор работает полностью локально.
 * `pull` возвращает серверный аккаунт, `push` отправляет текущее состояние.
 */
export interface SyncAdapter {
  pull(): Promise<PlayerState | null>;
  push(state: PlayerState): Promise<void>;
}

/** Событие игрока для сервера: тот же смысл, что у reducers в `economy.ts`. */
export interface ServerEvent {
  type: "answer" | "round" | "five-start" | "purchase" | "equip" | "freeze" | "bet";
  payload: Record<string, unknown>;
}

export type EventSink = (event: ServerEvent) => void;

type Listener = () => void;
type RewardListener = (events: RewardEvent[]) => void;

const SYNC_DELAY_MS = 1500;

export class GamificationStore {
  private state: PlayerState;
  private readonly listeners = new Set<Listener>();
  private readonly rewardListeners = new Set<RewardListener>();
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private sync: SyncAdapter | null = null;
  private sink: EventSink | null = null;

  private readonly storage: StorageLike | null;
  private readonly clock: () => Date;

  constructor(storage: StorageLike | null, clock: () => Date = () => new Date()) {
    this.storage = storage;
    this.clock = clock;
    this.state = this.load();
    this.tick();
  }

  getState = (): PlayerState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  subscribeRewards = (listener: RewardListener): (() => void) => {
    this.rewardListeners.add(listener);
    return () => this.rewardListeners.delete(listener);
  };

  now(): Date {
    return this.clock();
  }

  /** Перечитывает данные из хранилища (например, после изменения в другой вкладке). */
  refresh() {
    const loaded = this.load();
    if (JSON.stringify(loaded) === JSON.stringify(this.state)) return;
    this.state = loaded;
    this.notify();
  }

  /** Проверка смены суток; вызывать при возвращении на вкладку. */
  tick() {
    const { state, events } = advanceDay(this.state, this.clock());
    if (JSON.stringify(state) === JSON.stringify(this.state)) return;
    this.commit(state, events);
  }

  recordAnswer(input: AnswerInput): RewardEvent[] {
    const result = recordAnswer(this.state, input, this.clock());
    this.commit(result.state, result.events);
    this.sink?.({
      type: "answer",
      payload: { questionId: input.questionId, skill: input.skill, source: input.source, correct: input.correct, ...input.meta },
    });
    return result.events;
  }

  completeRound(input: RoundInput): RoundResult {
    const result = completeRound(this.state, input, this.clock());
    this.commit(result.state, result.events);
    this.sink?.({
      type: "round",
      payload: { source: input.source, correct: input.correct, total: input.total, nodeId: input.nodeId, attemptId: input.attemptId },
    });
    return result;
  }

  startFiveMinute(questionIds: string[]) {
    const result = startFiveMinute(this.state, questionIds, this.clock());
    this.commit(result.state, result.events);
    this.sink?.({ type: "five-start", payload: { questionIds } });
  }

  purchase(itemId: string): ActionResult {
    return this.apply(purchaseItem(this.state, itemId, this.clock()), { type: "purchase", payload: { itemId } });
  }

  equip(itemId: string): ActionResult {
    return this.apply(equipItem(this.state, itemId), { type: "equip", payload: { itemId } });
  }

  buyStreakFreeze(): ActionResult {
    return this.apply(buyStreakFreeze(this.state, this.clock()), { type: "freeze", payload: {} });
  }

  placeStreakBet(): ActionResult {
    return this.apply(placeStreakBet(this.state, this.clock()), { type: "bet", payload: {} });
  }

  /** Выход из аккаунта: локальный прогресс очищается, чтобы он не попал в чужой аккаунт при следующем входе. */
  resetToGuest() {
    this.state = createInitialState(this.clock());
    this.save();
    this.notify();
  }

  /** Куда отправлять игровые события (для входа через бота); `null` — стор полностью локальный. */
  setEventSink(sink: EventSink | null) {
    this.sink = sink;
  }

  /** Подставляет состояние, пришедшее с сервера (источник истины для вошедшего игрока). Награды не показываются. */
  replaceState(next: PlayerState) {
    const normalized = normalizeState(next, this.clock());
    if (JSON.stringify(normalized) === JSON.stringify(this.state)) return;
    this.state = normalized;
    this.save();
    this.notify();
  }

  setDevMode(mode: DevMode) {
    this.commit(setDevMode(this.state, mode), []);
  }

  setDisplayName(name: string) {
    this.commit(setDisplayName(this.state, name), []);
  }

  /** Подключает серверную синхронизацию: сливает гостевой прогресс с аккаунтом и отправляет итог. */
  async connectSync(adapter: SyncAdapter): Promise<void> {
    this.sync = adapter;
    const account = await adapter.pull();
    if (account) {
      this.commit(mergeGuestIntoAccount(normalizeState(account, this.clock()), this.state), []);
    }
    await adapter.push(this.state);
  }

  disconnectSync() {
    this.sync = null;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = null;
  }

  private apply(result: ActionResult, event?: ServerEvent): ActionResult {
    if (result.ok) {
      this.commit(result.state, result.events);
      if (event) this.sink?.(event);
    }
    return result;
  }

  private commit(next: PlayerState, events: RewardEvent[]) {
    this.state = next;
    this.save();
    this.notify();
    if (events.length) this.rewardListeners.forEach((listener) => listener(events));
    this.scheduleSync();
  }

  private notify() {
    this.listeners.forEach((listener) => listener());
  }

  private load(): PlayerState {
    const now = this.clock();
    if (!this.storage) return createInitialState(now);
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      return raw ? normalizeState(JSON.parse(raw), now) : createInitialState(now);
    } catch {
      return createInitialState(now);
    }
  }

  private save() {
    if (!this.storage) return;
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Хранилище может быть недоступно (приватный режим): прогресс останется в памяти до закрытия вкладки.
    }
  }

  private scheduleSync() {
    if (!this.sync) return;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      void this.sync?.push(this.state).catch(() => undefined);
    }, SYNC_DELAY_MS);
  }
}
