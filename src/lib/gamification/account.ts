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
export const LOGIN_PENDING_KEY = "physics-login-pending:v1";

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
  private loginPollBusy = false;
  private linkPollBusy = false;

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
    const pending = this.readPendingLogin();
    this.state = {
      status: !deps.api ? "disabled" : deps.api.hasSession() || pending ? "connecting" : "guest",
      me: null,
      login: pending ? { token: pending.token, links: { max: null, telegram: null }, expiresAt: pending.expiresAt, state: "waiting", message: "" } : null,
      link: null,
      dev: false,
      error: "",
    };
    this.watchReturnFromMessenger();
    this.api?.onUnauthorized(() => {
      this.sync?.detach();
      this.sync?.clear();
      this.stopPolling();
      this.stopLinkPolling();
      this.clearPendingLogin();
      this.patch({ status: "guest", me: null, login: null, link: null, error: "Сессия закончилась, войдите снова." });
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
    this.patch({ status: this.api?.hasSession() || this.readPendingLogin() ? "connecting" : "guest", error: "" });
    return this.init();
  }

  private async restore() {
    if (!this.api || !this.sync) return;
    if (this.api.hasSession()) {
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
      return;
    }
    await this.resumePendingLogin();
  }

  /** Если бот уже подтвердил вход, а вкладка перезагрузилась или открылся профиль, забираем сессию сами. */
  private async resumePendingLogin() {
    const pending = this.readPendingLogin();
    if (!pending || !this.api) {
      if (this.state.status === "connecting") this.patch({ status: "guest", login: null });
      return;
    }
    this.patch({
      status: "connecting",
      error: "",
      login: { token: pending.token, links: { max: null, telegram: null }, expiresAt: pending.expiresAt, state: "waiting", message: "" },
    });
    this.stopPolling();
    this.pollTimer = setInterval(() => void this.pollOnce(), this.deps.pollMs ?? POLL_MS);
    await this.pollOnce();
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
      this.writePendingLogin({ token: session.token, expiresAt: session.expiresAt });
      this.patch({ login: { token: session.token, links: session.links, expiresAt: session.expiresAt, state: "waiting", message: "" } });
      this.pollTimer = setInterval(() => void this.pollOnce(), this.deps.pollMs ?? POLL_MS);
      void this.pollOnce();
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
    this.clearPendingLogin();
    this.patch({ login: null, status: this.api?.hasSession() ? this.state.status : "guest" });
  }

  private async pollOnce() {
    const login = this.state.login;
    if (!login || login.state !== "waiting" || !login.token || !this.api || !this.sync || this.loginPollBusy) return;
    this.loginPollBusy = true;
    try {
      const result = await this.api.pollLogin(login.token);
      if (result.status === "pending") return;
      this.stopPolling();
      if (result.status === "expired") {
        this.clearPendingLogin();
        this.patch({
          status: this.api.hasSession() ? this.state.status : "guest",
          login: { ...login, state: "failed", message: "Ссылка устарела. Нажмите «Войти» ещё раз." },
        });
        return;
      }
      this.clearPendingLogin();
      this.api.setSession({ token: result.sessionToken, expiresAt: result.expiresAt });
      this.patch({ status: "connecting", login: null });
      const me = await this.api.me();
      this.sync.attach();
      await this.sync.importGuest();
      await this.finishOnline(me);
    } catch (error) {
      // На телефоне вкладка часто замирает, пока открыт Telegram: обрыв одного опроса не должен срывать вход.
      if (isTransientNetworkError(error) && this.state.login?.state === "waiting") return;
      this.stopPolling();
      if (this.api.hasSession()) this.handleConnectError(error);
      else this.patch({ status: "guest", login: { ...login, state: "failed", message: error instanceof Error ? error.message : "Вход не удался" } });
    } finally {
      this.loginPollBusy = false;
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
    this.clearPendingLogin();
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
    if (!link || !this.api || this.linkPollBusy) return;
    this.linkPollBusy = true;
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
      if (isTransientNetworkError(error) && this.state.link?.state === "waiting") return;
      this.stopLinkPolling();
      if (this.state.status === "online") this.patch({ link: { ...link, state: "failed", message: error instanceof Error ? error.message : "Привязка не удалась" } });
    } finally {
      this.linkPollBusy = false;
    }
  }

  /** После возврата из Telegram или MAX сразу проверяем, нажал ли человек «Запустить». */
  private watchReturnFromMessenger() {
    if (typeof document === "undefined") return;
    const resume = () => {
      if (document.visibilityState !== "visible") return;
      if (this.state.login?.state === "waiting") void this.pollOnce();
      if (this.state.link?.state === "waiting") void this.pollLinkOnce();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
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

  private readPendingLogin(): { token: string; expiresAt: string } | null {
    try {
      const raw = this.deps.storage?.getItem(LOGIN_PENDING_KEY);
      if (!raw) return null;
      const pending = JSON.parse(raw) as { token?: string; expiresAt?: string };
      if (!pending.token || !pending.expiresAt) return null;
      if (new Date(pending.expiresAt).getTime() <= Date.now()) {
        this.clearPendingLogin();
        return null;
      }
      return { token: pending.token, expiresAt: pending.expiresAt };
    } catch {
      return null;
    }
  }

  private writePendingLogin(pending: { token: string; expiresAt: string }) {
    try {
      this.deps.storage?.setItem(LOGIN_PENDING_KEY, JSON.stringify(pending));
    } catch {
      // Без хранилища вход завершится только на этой вкладке.
    }
  }

  private clearPendingLogin() {
    try {
      this.deps.storage?.removeItem(LOGIN_PENDING_KEY);
    } catch {
      // Нечего чистить.
    }
  }

  private patch(partial: Partial<AccountState>) {
    this.state = { ...this.state, ...partial };
    this.listeners.forEach((listener) => listener());
  }
}

function isTransientNetworkError(error: unknown) {
  return error instanceof ApiClientError && error.status === 0;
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
