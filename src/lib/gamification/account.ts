import type { LoginSession, Me, MessengerChannel } from "../../types/social.ts";
import { syncPreviewRoleFromUrl, withPreviewRole } from "../dev/previewRole.ts";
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
  /** creating — ждём ссылку с сервера; waiting — ждём «Запустить» в боте; failed — ошибка или ссылка устарела. */
  state: "creating" | "waiting" | "failed";
  message: string;
}

/** Привязка ещё одного мессенджера к уже созданному аккаунту. */
export interface PendingLink {
  channel: MessengerChannel;
  token: string;
  /** Ссылка на бота именно этого мессенджера; `null`, если бот не настроен. */
  url: string | null;
  expiresAt: string;
  state: "waiting" | "failed";
  message: string;
}

export interface AccountState {
  status: AccountStatus;
  me: Me | null;
  login: PendingLogin | null;
  link: PendingLink | null;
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
  private linkTimer: ReturnType<typeof setInterval> | null = null;
  private initPromise: Promise<void> | null = null;
  private loginRequest = 0;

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
    this.state = { status: deps.api ? (deps.api.hasSession() ? "connecting" : "guest") : "disabled", me: null, login: null, link: null, dev: false, error: "" };
    this.api?.onUnauthorized(() => {
      this.sync?.detach();
      this.sync?.clear();
      this.stopLinkPolling();
      this.patch({ status: "guest", me: null, link: null, error: "Сессия закончилась, войдите снова." });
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
    if (this.state.login?.state === "creating") return;
    this.stopPolling();
    const requestId = ++this.loginRequest;
    this.patch({
      error: "",
      login: { token: "", links: { max: null, telegram: null }, expiresAt: "", state: "creating", message: "" },
    });
    try {
      const session = await this.api.startLogin();
      if (requestId !== this.loginRequest) return;
      this.patch({ login: { token: session.token, links: session.links, expiresAt: session.expiresAt, state: "waiting", message: "" } });
      this.pollTimer = setInterval(() => void this.pollOnce(), this.deps.pollMs ?? POLL_MS);
    } catch (error) {
      if (requestId !== this.loginRequest) return;
      this.patch({
        login: {
          token: "",
          links: { max: null, telegram: null },
          expiresAt: "",
          state: "failed",
          message: error instanceof Error ? error.message : "Не удалось начать вход",
        },
      });
    }
  }

  cancelLogin() {
    this.loginRequest += 1;
    this.stopPolling();
    this.patch({ login: null });
  }

  private async pollOnce() {
    const login = this.state.login;
    if (!login || login.state !== "waiting" || !login.token || !this.api || !this.sync) return;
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
    this.stopLinkPolling();
    this.patch({ status: "guest", me: null, login: null, link: null, error: "" });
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

  /** Привязка второго мессенджера: создаём токен, показываем ссылку на бота и ждём, пока пользователь нажмёт «Запустить». */
  async beginLink(channel: MessengerChannel): Promise<void> {
    if (!this.api || this.state.status !== "online") return;
    this.stopLinkPolling();
    this.patch({ error: "" });
    try {
      const session = await this.api.startLink();
      const url = session.links[channel];
      if (!url) {
        this.patch({ error: "Бот этого мессенджера пока не настроен на сервере." });
        return;
      }
      this.patch({ link: { channel, token: session.token, url, expiresAt: session.expiresAt, state: "waiting", message: "" } });
      this.linkTimer = setInterval(() => void this.pollLinkOnce(), this.deps.pollMs ?? POLL_MS);
    } catch (error) {
      this.patch({ error: error instanceof Error ? error.message : "Не удалось начать привязку" });
    }
  }

  cancelLink() {
    this.stopLinkPolling();
    this.patch({ link: null });
  }

  private async pollLinkOnce() {
    const link = this.state.link;
    if (!link || !this.api) return;
    try {
      const result = await this.api.pollLink(link.token);
      if (result.status === "pending") return;
      this.stopLinkPolling();
      if (result.status === "expired") {
        this.patch({ link: { ...link, state: "failed", message: "Ссылка устарела. Нажмите «Привязать» ещё раз." } });
      } else if (result.status === "failed") {
        this.patch({ link: { ...link, state: "failed", message: result.reason } });
      } else {
        this.patch({ me: await this.api.me(), link: null });
      }
    } catch (error) {
      this.stopLinkPolling();
      if (this.state.status === "online") this.patch({ link: { ...link, state: "failed", message: error instanceof Error ? error.message : "Привязка не удалась" } });
    }
  }

  private stopLinkPolling() {
    if (this.linkTimer) clearInterval(this.linkTimer);
    this.linkTimer = null;
  }

  async unlinkMessenger(channel: MessengerChannel) {
    await this.updateMeVia(() => this.api!.unlink(channel), "Не удалось отвязать");
  }

  async setNotifyChannel(channel: MessengerChannel) {
    await this.updateMeVia(() => this.api!.updateMe({ notifyChannel: channel }), "Не удалось сохранить");
  }

  /** Отправляет проверочное сообщение в выбранный мессенджер. Возвращает текст для показа пользователю. */
  async sendNotifyTest(): Promise<{ ok: boolean; message: string }> {
    if (!this.api) return { ok: false, message: "Сервер не подключён" };
    try {
      const result = await this.api.notifyTest();
      return { ok: true, message: `Сообщение отправлено в ${result.channel === "max" ? "MAX" : "Telegram"}. Проверьте чат с ботом.` };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "Не удалось отправить" };
    }
  }

  private async updateMeVia(action: () => Promise<Me>, fallback: string) {
    if (!this.api || this.state.status !== "online") return;
    try {
      this.patch({ me: await action(), error: "" });
    } catch (error) {
      this.patch({ error: error instanceof Error ? error.message : fallback });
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
  // ВРЕМЕННО: ?mode=teacher|student. Удалить вместе с src/lib/dev/previewRole.ts перед продом.
  syncPreviewRoleFromUrl();
  const storage = browserStorage();
  const base = typeof window === "undefined" ? null : resolveApiBase();
  const raw = base ? createApiClient({ base, storage }) : null;
  const api = raw ? withPreviewRole(raw) : null;
  instance = new Account({ api, store: getStore(), storage });
  return instance;
}
