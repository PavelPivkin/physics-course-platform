import assert from "node:assert/strict";
import test from "node:test";
import type { PlayerState } from "../../types/gamification.ts";
import type { LoginSession } from "../../types/social.ts";
import { Account, LOGIN_PENDING_KEY } from "./account.ts";
import { ApiClientError, createApiClient, SESSION_KEY } from "./api.ts";
import { OUTBOX_KEY, ServerSync, type OutboxStorage } from "./serverSync.ts";
import type { EventSink } from "./store.ts";

class MemoryStorage implements OutboxStorage {
  readonly data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

const state = (marker: number) => ({ marker }) as unknown as PlayerState;

function fakeStore(initial = state(0)) {
  let sink: EventSink | null = null;
  const current = { value: initial, resets: 0 };
  return {
    current,
    emit: (event: Parameters<EventSink>[0]) => sink?.(event),
    hasSink: () => sink !== null,
    store: {
      getState: () => current.value,
      replaceState: (next: PlayerState) => {
        current.value = next;
      },
      setEventSink: (next: EventSink | null) => {
        sink = next;
      },
      resetToGuest: () => {
        current.resets += 1;
        current.value = state(-1);
      },
    },
  };
}

const answer = { type: "answer", source: "trainer", questionId: "q1", skill: "S", correct: true } as unknown as Parameters<EventSink>[0];

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

test("клиент API: токен сессии уходит в заголовке, 401 сбрасывает сессию и уведомляет подписчиков", async () => {
  const storage = new MemoryStorage();
  storage.setItem(SESSION_KEY, JSON.stringify({ token: "tok" }));
  const calls: Array<{ url: string; auth: string | null }> = [];
  let status = 200;
  const api = createApiClient({
    base: "http://api.test/",
    storage,
    fetchImpl: (async (url: string, init: RequestInit) => {
      calls.push({ url, auth: new Headers(init.headers).get("authorization") });
      return jsonResponse(status === 200 ? { id: "u1" } : { error: "Нужен вход" }, status);
    }) as unknown as typeof fetch,
  });
  let unauthorized = 0;
  api.onUnauthorized(() => (unauthorized += 1));

  assert.ok(api.hasSession());
  await api.me();
  assert.deepEqual(calls[0], { url: "http://api.test/api/me", auth: "Bearer tok" });

  status = 401;
  await assert.rejects(api.me(), (error: unknown) => error instanceof ApiClientError && error.status === 401);
  assert.equal(unauthorized, 1);
  assert.equal(api.hasSession(), false);
  assert.equal(storage.getItem(SESSION_KEY), null);
});

test("клиент API: недоступный сервер превращается в понятную ошибку со статусом 0", async () => {
  const api = createApiClient({
    base: "http://api.test",
    fetchImpl: (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch,
  });
  await assert.rejects(api.health(), (error: unknown) => error instanceof ApiClientError && error.status === 0 && /Нет связи с сервером/.test(error.message) && !/npm run api/.test(error.message));
});

test("клиент API: старый сервер без маршрута досок даёт понятное сообщение вместо Not Found", async () => {
  const api = createApiClient({ base: "http://api.test", fetchImpl: (async () => jsonResponse({ message: "Route GET:/api/boards not found", error: "Not Found", statusCode: 404 }, 404)) as typeof fetch });
  await assert.rejects(api.boards(), (error: unknown) => error instanceof ApiClientError && error.status === 404 && /Сервис досок сейчас недоступен/.test(error.message) && !/Not Found/.test(error.message));
  await assert.rejects(api.createBoard({ title: "Доска" }), (error: unknown) => error instanceof ApiClientError && /сервер ещё не обновлён/.test(error.message));
});

test("клиент API: смысловая 404 о закрытом доступе сохраняется", async () => {
  const detail = "Доска не найдена или доступ закрыт";
  const api = createApiClient({ base: "http://api.test", fetchImpl: (async () => jsonResponse({ error: detail }, 404)) as typeof fetch });
  await assert.rejects(api.board("missing"), (error: unknown) => error instanceof ApiClientError && error.message === detail);
});

test("клиент API: HTML-ошибки proxy тоже получают понятное описание", async () => {
  let status = 404;
  const api = createApiClient({ base: "http://api.test", fetchImpl: (async () => new Response("<h1>Not Found</h1>", { status, headers: { "content-type": "text/html" } })) as typeof fetch });
  await assert.rejects(api.boards(), /Сервис досок сейчас недоступен/);
  status = 502;
  await assert.rejects(api.boards(), /Сервер временно недоступен/);
});

test("очередь событий: пачка уходит на сервер, локальное состояние заменяется ответом", async () => {
  const storage = new MemoryStorage();
  const { store, emit, current } = fakeStore();
  const sent: unknown[][] = [];
  const sync = new ServerSync({
    api: {
      sendEvents: async (events) => {
        sent.push(events);
        return { state: state(42), results: events.map((event) => ({ id: event.id, status: "applied" as const })) };
      },
      state: async () => ({ state: state(7) }),
      importGuest: async () => ({ state: state(1), imported: true }),
    },
    store,
    storage,
    flushDelayMs: 1,
  });
  sync.attach();
  emit(answer);
  emit(answer);
  assert.equal(sync.pending, 2);
  assert.ok(storage.getItem(OUTBOX_KEY), "очередь сохранена в хранилище");

  await sync.flush();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].length, 2);
  assert.equal(sync.pending, 0);
  assert.equal(storage.getItem(OUTBOX_KEY), null);
  assert.deepEqual(current.value, state(42));
});

test("очередь событий: при обрыве связи события остаются, а после восстановления уходят", async () => {
  const { store, emit, current } = fakeStore();
  let online = false;
  const sync = new ServerSync({
    api: {
      sendEvents: async (events) => {
        if (!online) throw new ApiClientError(0, "Сервер недоступен");
        return { state: state(5), results: events.map((event) => ({ id: event.id, status: "applied" as const })) };
      },
      state: async () => ({ state: state(0) }),
      importGuest: async () => ({ state: state(0), imported: true }),
    },
    store,
    storage: new MemoryStorage(),
    flushDelayMs: 100_000,
    retryDelayMs: 100_000,
  });
  sync.attach();
  emit(answer);
  await sync.flush();
  assert.equal(sync.pending, 1, "событие не потеряно");
  assert.deepEqual(current.value, state(0), "состояние не тронуто");

  online = true;
  await sync.flush();
  assert.equal(sync.pending, 0);
  assert.deepEqual(current.value, state(5));
  sync.detach();
});

test("очередь событий: отклонённую сервером пачку (4xx) выбрасываем, чтобы очередь не залипла", async () => {
  const { store, emit } = fakeStore();
  const errors: string[] = [];
  const sync = new ServerSync({
    api: {
      sendEvents: async () => {
        throw new ApiClientError(413, "Слишком много событий");
      },
      state: async () => ({ state: state(0) }),
      importGuest: async () => ({ state: state(0), imported: true }),
    },
    store,
    storage: new MemoryStorage(),
    onError: (message) => errors.push(message),
    flushDelayMs: 100_000,
  });
  sync.attach();
  emit(answer);
  await sync.flush();
  assert.equal(sync.pending, 0);
  assert.deepEqual(errors, ["Слишком много событий"]);
  sync.detach();
});

test("очередь событий: сохранённая очередь восстанавливается после перезагрузки страницы", () => {
  const storage = new MemoryStorage();
  storage.setItem(OUTBOX_KEY, JSON.stringify([{ id: "e1", type: "answer" }, { broken: true }]));
  const { store } = fakeStore();
  const sync = new ServerSync({
    api: { sendEvents: async () => ({ state: state(0), results: [] }), state: async () => ({ state: state(0) }), importGuest: async () => ({ state: state(0), imported: false }) },
    store,
    storage,
  });
  assert.equal(sync.pending, 1, "битые записи отбрасываются");
});

function fakeLoginApi() {
  let session: string | null = null;
  let polls = 0;
  const unauthorized = new Set<() => void>();
  const api = {
    base: "http://api.test",
    hasSession: () => session !== null,
    setSession: (next: { token: string } | null) => {
      session = next?.token ?? null;
    },
    clearSession: () => {
      session = null;
    },
    onUnauthorized: (listener: () => void) => {
      unauthorized.add(listener);
      return () => unauthorized.delete(listener);
    },
    health: async () => ({ ok: true, dev: true }),
    startLogin: async () => ({ token: "login-1", expiresAt: "2999-01-01T00:00:00Z", links: { telegram: "https://t.me/bot?start=login_login-1", max: null } }),
    pollLogin: async () => {
      polls += 1;
      return polls < 2 ? { status: "pending" as const } : { status: "ready" as const, sessionToken: "session-1", isNew: true, expiresAt: "2999-01-01T00:00:00Z" };
    },
    logout: async () => ({ ok: true }),
    me: async () => ({ id: "u1", displayName: "Аня", role: "student", friendCode: "ABC123", leagueTier: 1, notifyChannel: "max", notifyEnabled: true, invite: { telegram: null, max: null, site: null } }),
    updateMe: async (patch: { notifyEnabled?: boolean }) => ({ id: "u1", displayName: "Аня", role: "student", friendCode: "ABC123", leagueTier: 1, notifyChannel: "max", notifyEnabled: patch.notifyEnabled ?? true }),
    state: async () => ({ state: state(10) }),
    importGuest: async () => ({ state: state(11), imported: true }),
    sendEvents: async () => ({ state: state(12), results: [] }),
  };
  return { api, unauthorized };
}

test("аккаунт: вход сразу ставит creating, отмена отбрасывает поздний ответ сервера", async () => {
  const { api } = fakeLoginApi();
  let finish: (session: LoginSession) => void = () => {};
  api.startLogin = (() => new Promise<LoginSession>((resolve) => {
    finish = resolve;
  })) as typeof api.startLogin;
  const account = new Account({ api: api as never, store: fakeStore().store, storage: new MemoryStorage() });
  const pending = account.beginLogin();
  assert.equal(account.getState().login?.state, "creating");
  account.cancelLogin();
  assert.equal(account.getState().login, null);
  finish({ token: "late", expiresAt: "2999-01-01T00:00:00Z", links: { telegram: "https://t.me/bot", max: null } });
  await pending;
  assert.equal(account.getState().login, null, "ответ после отмены не открывает сессию входа");
});

test("аккаунт: ошибка создания ссылки остаётся в окне входа", async () => {
  const { api } = fakeLoginApi();
  api.startLogin = async () => {
    throw new Error("Сервер недоступен");
  };
  const account = new Account({ api: api as never, store: fakeStore().store, storage: new MemoryStorage() });
  await account.beginLogin();
  assert.equal(account.getState().login?.state, "failed");
  assert.match(account.getState().login!.message, /недоступен/i);
});

test("аккаунт: обрыв сети во время ожидания бота не срывает вход", async () => {
  const { api } = fakeLoginApi();
  let polls = 0;
  api.pollLogin = async () => {
    polls += 1;
    if (polls === 1) throw new ApiClientError(0, "Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.");
    return polls < 3
      ? { status: "pending" as const }
      : { status: "ready" as const, sessionToken: "session-1", isNew: true, expiresAt: "2999-01-01T00:00:00Z" };
  };
  const account = new Account({ api: api as never, store: fakeStore().store, storage: new MemoryStorage(), pollMs: 5 });
  await account.beginLogin();
  for (let i = 0; i < 80 && account.getState().status !== "online"; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(account.getState().status, "online");
  assert.equal(account.getState().login, null);
  assert.ok(polls >= 3, "после обрыва опрос продолжился");
});

test("аккаунт: после возврата в профиль незавершённый вход сам доводится до конца", async () => {
  const { api } = fakeLoginApi();
  const storage = new MemoryStorage();
  storage.setItem(LOGIN_PENDING_KEY, JSON.stringify({ token: "login-1", expiresAt: "2999-01-01T00:00:00Z" }));
  const account = new Account({ api: api as never, store: fakeStore().store, storage, pollMs: 5 });
  assert.equal(account.getState().status, "connecting");
  await account.init();
  for (let i = 0; i < 80 && account.getState().status !== "online"; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(account.getState().status, "online");
  assert.equal(account.getState().me?.displayName, "Аня");
  assert.equal(storage.getItem(LOGIN_PENDING_KEY), null);
});

test("аккаунт: вход через бота — ссылка, ожидание, перенос гостевого прогресса, выход очищает локальные данные", async () => {
  const { api } = fakeLoginApi();
  const fake = fakeStore(state(3));
  const account = new Account({ api: api as never, store: fake.store, storage: new MemoryStorage(), pollMs: 5 });

  assert.equal(account.getState().status, "guest");
  const started = account.beginLogin();
  assert.equal(account.getState().login?.state, "creating");
  await started;
  assert.equal(account.getState().login?.state, "waiting");
  assert.match(account.getState().login!.links.telegram!, /login_login-1/);

  for (let i = 0; i < 50 && account.getState().status !== "online"; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(account.getState().status, "online");
  assert.equal(account.getState().me?.displayName, "Аня");
  assert.equal(account.getState().dev, true);
  assert.equal(account.getState().login, null);
  assert.deepEqual(fake.current.value, state(11), "гостевой прогресс слит с аккаунтом, состояние взято у сервера");
  assert.ok(fake.hasSink(), "после входа события идут на сервер");

  await account.updateNotifications(false);
  assert.equal(account.getState().me?.notifyEnabled, false);

  await account.logout();
  assert.equal(account.getState().status, "guest");
  assert.equal(account.getState().me, null);
  assert.equal(fake.current.resets, 1);
  assert.equal(fake.hasSink(), false);
});

test("аккаунт: при недоступном сервере сессия сохраняется, статус «offline»; без сервера — «disabled»", async () => {
  const { api } = fakeLoginApi();
  api.setSession({ token: "old" });
  api.me = async () => {
    throw new ApiClientError(0, "Сервер недоступен");
  };
  const account = new Account({ api: api as never, store: fakeStore().store, storage: new MemoryStorage() });
  assert.equal(account.getState().status, "connecting");
  await account.init();
  assert.equal(account.getState().status, "offline");
  assert.ok(api.hasSession(), "сессию не сбрасываем из-за сети");

  const disabled = new Account({ api: null, store: fakeStore().store });
  assert.equal(disabled.getState().status, "disabled");
});

test("аккаунт: привязка второго мессенджера, смена канала уведомлений и отвязка", async () => {
  const { api } = fakeLoginApi();
  api.setSession({ token: "s" });
  let me = { id: "u1", displayName: "Аня", role: "student", friendCode: "ABC123", leagueTier: 1, notifyChannel: null as "max" | "telegram" | null, notifyEnabled: true, linked: { max: false, telegram: true }, bots: { max: true, telegram: true }, invite: { telegram: null, max: null, site: null } };
  const calls: string[] = [];
  let polls = 0;
  Object.assign(api, {
    me: async () => me,
    startLink: async () => ({ token: "link-1", expiresAt: "2999-01-01T00:00:00Z", links: { telegram: "https://t.me/bot?start=link_link-1", max: "https://max.ru/bot?start=link_link-1" } }),
    pollLink: async () => {
      polls += 1;
      if (polls < 2) return { status: "pending" };
      me = { ...me, linked: { max: true, telegram: true }, notifyChannel: "max" };
      return { status: "linked", channel: "max" };
    },
    updateMe: async (patch: { notifyChannel?: string }) => {
      calls.push(`updateMe:${patch.notifyChannel}`);
      me = { ...me, notifyChannel: (patch.notifyChannel ?? me.notifyChannel) as "max" | "telegram" };
      return me;
    },
    unlink: async (channel: string) => {
      calls.push(`unlink:${channel}`);
      me = { ...me, linked: { ...me.linked, [channel]: false }, notifyChannel: channel === "max" ? null : me.notifyChannel };
      return me;
    },
    notifyTest: async () => ({ ok: true, channel: "max" }),
  });
  const account = new Account({ api: api as never, store: fakeStore().store, storage: new MemoryStorage(), pollMs: 5 });
  await account.init();
  assert.equal(account.getState().status, "online");

  await account.beginLink("max");
  assert.equal(account.getState().link?.state, "waiting");
  assert.equal(account.getState().link?.url, "https://max.ru/bot?start=link_link-1", "ссылка именно на выбранный мессенджер");
  for (let i = 0; i < 50 && account.getState().link; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(account.getState().link, null);
  assert.deepEqual(account.getState().me?.linked, { max: true, telegram: true });
  assert.equal(account.getState().me?.notifyChannel, "max", "привязка MAX включает напоминания");

  await account.setNotifyChannel("max");
  assert.equal(account.getState().me?.notifyChannel, "max");
  await account.unlinkMessenger("max");
  assert.deepEqual(calls, ["updateMe:max", "unlink:max"]);
  assert.equal(account.getState().me?.notifyChannel, null);
  assert.match((await account.sendNotifyTest()).message, /MAX/);
});

test("аккаунт: привязка не удалась — причина с сервера показывается пользователю; без настроенного бота ссылки нет", async () => {
  const { api } = fakeLoginApi();
  api.setSession({ token: "s" });
  Object.assign(api, {
    me: async () => ({ id: "u1", displayName: "Аня", role: "student", friendCode: "A", leagueTier: 1, notifyChannel: null, notifyEnabled: true, linked: { max: false, telegram: true }, bots: { max: true, telegram: true }, invite: { telegram: null, max: null, site: null } }),
    startLink: async () => ({ token: "link-2", expiresAt: "2999-01-01T00:00:00Z", links: { telegram: null, max: "https://max.ru/bot?start=link_link-2" } }),
    pollLink: async () => ({ status: "failed", channel: "max", reason: "Этот аккаунт MAX уже связан с другим профилем" }),
  });
  const account = new Account({ api: api as never, store: fakeStore().store, storage: new MemoryStorage(), pollMs: 5 });
  await account.init();

  await account.beginLink("telegram");
  assert.equal(account.getState().link, null);
  assert.match(account.getState().error, /не настроен/);

  await account.beginLink("max");
  for (let i = 0; i < 50 && account.getState().link?.state === "waiting"; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(account.getState().link?.state, "failed");
  assert.match(account.getState().link!.message, /уже связан с другим профилем/);
  account.cancelLink();
  assert.equal(account.getState().link, null);
});
