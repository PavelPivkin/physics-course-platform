import type { LoginSession, Me } from "../../types/social.ts";
import { ApiClientError, createApiClient, resolveApiBase, type ApiClient } from "./api.ts";
import { getStore } from "./client.ts";
import { ServerSync, type OutboxStorage } from "./serverSync.ts";
import type { GamificationStore } from "./store.ts";

/**
 * Аккаунт игрока: вход через бота MAX / Telegram, состояние соединения с сервером и подключение синхронизации.
 * Один экземпляр на страницу; React подписывается через `useAccount`.
 */

export type AccountStatus = "disabled" | "guest" | "connecting" | "online" | "offline";

export interface PendingLogin {
  token: string;
  links: LoginSession["links"];
  expiresAt: string;
  /** Что сейчас происходит: ждём нажатия «Запустить» или вход не удался. */
  state: "waiting" | "failed";
  message: string;
}

export interface AccountState {
  status: AccountStatus;
  me: Me | null;
  login: PendingLogin | null;
  /** Включены тестовые друзья и боты-соперники (DEV_BOTS на сервере). */
  dev: boolean;
  error: string;
}

const POLL_MS = 2000;

export interface AccountDeps {
  api: ApiClient | null;
  store: Pick<GamificationStore, "getState" | "replaceState" | "setEventSink" | "resetToGuest">;
  storage?: OutboxStorage | null;
  pollMs?: number;
}

export class Account {
  private state: AccountState;
  private readonly listeners = new Set<() => void>();
  private readonly api: ApiClient | null;
  private readonly sync: ServerSync | null;
  private readonly deps: AccountDeps;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(deps: AccountDeps) {
    this.deps = deps;
    this.api = deps.api;
    this.sync = deps.api
      ? new ServerSync({
          api: deps.api,
          store: deps.store,
          storage: deps.storage ?? null,
          onError: (message) => this.patch({ error: message }),
        })
      : null;
    this.state = { status: deps.api ? (deps.api.hasSession() ? "connecting" : "guest") : "disabled", me: null, login: null, dev: false, error: "" };
    this.api?.onUnauthorized(() => {
      this.sync?.detach();
      this.sync?.clear();
      this.patch({ status: "guest", me: null, error: "Сессия закончилась, войдите снова." });
    });
  }

  getState = (): AccountState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Возвращает ключ клиента API; нужен страницам друзей, дуэлей и лиги. */
  get client(): ApiClient | null {
    return this.api;
  }

  /** Восстанавливает сессию при загрузке страницы. Безопасно вызывать много раз. */
  init(): Promise<void> {
    if (!this.initPromise) this.initPromise = this.restore();
    return this.initPromise;
  }

  /** Повторить подключение после ошибки сети. */
  retry(): Promise<void> {
    this.initPromise = null;
    this.patch({ status: this.api?.hasSession() ? "connecting" : "guest", error: "" });
    return this.init();
  }

  private async restore() {
    if (!this.api || !this.sync) return;
    if (!this.api.hasSession()) return;
    this.patch({ status: "connecting", error: "" });
    // Подключаемся сразу: ответы, данные до ответа сервера, попадут в очередь и не потеряются.
    this.sync.attach();
    try {
      const me = await this.api.me();
      await this.sync.pull();
      await this.finishOnline(me);
    } catch (error) {
      this.handleConnectError(error);
    }
  }

  private async finishOnline(me: Me) {
    const health = await this.api!.health().catch(() => ({ ok: true, dev: false }));
    this.patch({ status: "online", me, dev: Boolean(health.dev), login: null, error: "" });
  }

  private handleConnectError(error: unknown) {
    if (error instanceof ApiClientError && error.status === 401) return;
    this.patch({ status: "offline", error: error instanceof Error ? error.message : "Нет связи с сервером" });
  }

  /** Создаёт одноразовую ссылку входа и ждёт, пока пользователь нажмёт «Запустить» в боте. */
  async beginLogin(): Promise<void> {
    if (!this.api) return;
    this.stopPolling();
    this.patch({ error: "" });
    try {
      const session = await this.api.startLogin();
      this.patch({ login: { token: session.token, links: session.links, expiresAt: session.expiresAt, state: "waiting", message: "" } });
      this.pollTimer = setInterval(() => void this.pollOnce(), this.deps.pollMs ?? POLL_MS);
    } catch (error) {
      this.patch({ error: error instanceof Error ? error.message : "Не удалось начать вход" });
    }
  }

  cancelLogin() {
    this.stopPolling();
    this.patch({ login: null });
  }

  private async pollOnce() {
    const login = this.state.login;
    if (!login || !this.api || !this.sync) return;
    try {
      const result = await this.api.pollLogin(login.token);
      if (result.status === "pending") return;
      this.stopPolling();
      if (result.status === "expired") {
        this.patch({ login: { ...login, state: "failed", message: "Ссылка устарела. Нажмите «Войти» ещё раз." } });
        return;
      }
      this.api.setSession({ token: result.sessionToken, expiresAt: result.expiresAt });
      this.patch({ status: "connecting", login: null });
      const me = await this.api.me();
      this.sync.attach();
      await this.sync.importGuest();
      await this.finishOnline(me);
    } catch (error) {
      this.stopPolling();
      if (this.api.hasSession()) this.handleConnectError(error);
      else this.patch({ login: { ...login, state: "failed", message: error instanceof Error ? error.message : "Вход не удался" } });
    }
  }

  private stopPolling() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  async logout() {
    this.stopPolling();
    try {
      await this.sync?.flush();
      await this.api?.logout();
    } catch {
      // Выходим локально в любом случае.
    }
    this.api?.clearSession();
    this.sync?.detach();
    this.sync?.clear();
    this.deps.store.resetToGuest();
    this.patch({ status: "guest", me: null, login: null, error: "" });
  }

  /** Забирает актуальное состояние игрока (например, после награды за дуэль). */
  async refreshState() {
    if (this.state.status !== "online") return;
    try {
      await this.sync?.pull();
    } catch {
      // Данные обновятся при следующей синхронизации.
    }
  }

  async updateNotifications(notifyEnabled: boolean) {
    if (!this.api || !this.state.me) return;
    try {
      const updated = await this.api.updateMe({ notifyEnabled });
      this.patch({ me: { ...this.state.me, ...updated } });
    } catch (error) {
      this.patch({ error: error instanceof Error ? error.message : "Не удалось сохранить" });
    }
  }

  async renameTo(displayName: string) {
    if (!this.api || !this.state.me) return;
    try {
      const updated = await this.api.updateMe({ displayName });
      this.patch({ me: { ...this.state.me, ...updated } });
    } catch {
      // Имя в локальном профиле уже изменено; серверное обновится при следующей синхронизации.
    }
  }

  private patch(partial: Partial<AccountState>) {
    this.state = { ...this.state, ...partial };
    this.listeners.forEach((listener) => listener());
  }
}

let instance: Account | null = null;

function browserStorage(): (OutboxStorage & { getItem(key: string): string | null }) | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Общий на страницу аккаунт. На сервере (сборка) возвращает «отключённый» вариант без обращений к сети. */
export function getAccount(): Account {
  if (instance) return instance;
  const storage = browserStorage();
  const base = typeof window === "undefined" ? null : resolveApiBase();
  const api = base ? createApiClient({ base, storage }) : null;
  instance = new Account({ api, store: getStore(), storage });
  return instance;
}
