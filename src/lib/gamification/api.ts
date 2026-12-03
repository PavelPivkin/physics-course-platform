import type { PlayerState } from "../../types/gamification.ts";
import type { BoardMember, BoardSummary, SavedBoard } from "../../types/boards.ts";
import type { BoardDocument } from "../../scripts/physics/scene-storage.ts";
import type {
  Duel,
  DuelAnswer,
  DuelResult,
  EventsResponse,
  Friend,
  League,
  LinkPoll,
  LoginPoll,
  LoginSession,
  Me,
  MessengerChannel,
} from "../../types/social.ts";
import type { ServerEvent } from "./store.ts";

/** Тонкий клиент API сервера (Этап 2). Токен сессии лежит в `localStorage`, запросы идут с `Authorization: Bearer`. */

export const SESSION_KEY = "physics-session:v1";

export class ApiClientError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface SessionStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ApiClientOptions {
  base: string;
  fetchImpl?: typeof fetch;
  storage?: SessionStorageLike | null;
  timeoutMs?: number;
}

/**
 * Адрес API: `PUBLIC_API_URL` при сборке, а на локальной машине — `http://localhost:8788`.
 * Возвращает `null`, если сервер не настроен: тогда сайт работает полностью локально.
 */
export function resolveApiBase(): string | null {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | boolean | undefined> }).env ?? {};
  const configured = typeof env.PUBLIC_API_URL === "string" ? env.PUBLIC_API_URL.trim() : "";
  if (configured) return configured.replace(/\/$/, "");
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") return `http://${host}:8788`;
  }
  return null;
}

export function createApiClient({ base, fetchImpl, storage = null, timeoutMs = 15_000 }: ApiClientOptions) {
  const root = base.replace(/\/$/, "");
  let token: string | null = null;
  const unauthorized = new Set<() => void>();

  try {
    const raw = storage?.getItem(SESSION_KEY);
    token = raw ? (JSON.parse(raw) as { token?: string }).token ?? null : null;
  } catch {
    token = null;
  }

  function setSession(next: { token: string; expiresAt?: string } | null) {
    token = next?.token ?? null;
    try {
      if (next) storage?.setItem(SESSION_KEY, JSON.stringify(next));
      else storage?.removeItem(SESSION_KEY);
    } catch {
      // Хранилище недоступно: сессия проживёт до закрытия вкладки.
    }
  }

  async function request<T>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
    const doFetch = fetchImpl ?? fetch;
    let response: Response;
    try {
      response = await doFetch(`${root}${path}`, {
        method,
        headers: {
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
          ...(auth && token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new ApiClientError(0, "Сервер недоступен. Проверьте, что он запущен (npm run api).");
    }
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    if (!response.ok) {
      if (response.status === 401 && auth) {
        setSession(null);
        unauthorized.forEach((listener) => listener());
      }
      throw new ApiClientError(response.status, payload?.error ?? `Ошибка сервера (${response.status})`);
    }
    return payload as T;
  }

  return {
    base: root,
    hasSession: () => token !== null,
    setSession,
    clearSession: () => setSession(null),
    onUnauthorized(listener: () => void) {
      unauthorized.add(listener);
      return () => unauthorized.delete(listener);
    },

    health: () => request<{ ok: boolean; dev?: boolean }>("GET", "/api/health", undefined, false),
    startLogin: () => request<LoginSession>("POST", "/api/auth/bot-session", undefined, false),
    pollLogin: (loginToken: string) => request<LoginPoll>("GET", `/api/auth/bot-session/${encodeURIComponent(loginToken)}`, undefined, false),
    logout: () => request<{ ok: boolean }>("POST", "/api/auth/logout"),

    me: () => request<Me>("GET", "/api/me"),
    updateMe: (patch: { displayName?: string; notifyEnabled?: boolean; notifyChannel?: MessengerChannel }) => request<Me>("PUT", "/api/me", patch),
    startLink: () => request<LoginSession>("POST", "/api/me/link"),
    pollLink: (linkToken: string) => request<LinkPoll>("GET", `/api/me/link/${encodeURIComponent(linkToken)}`),
    unlink: (channel: MessengerChannel) => request<Me>("POST", "/api/me/unlink", { channel }),
    notifyTest: () => request<{ ok: boolean; channel: MessengerChannel }>("POST", "/api/me/notify-test"),
    state: () => request<{ state: PlayerState }>("GET", "/api/state"),
    boards: () => request<{ boards: BoardSummary[] }>("GET", "/api/boards"),
    createBoard: (input: { taskId?: string; title?: string }) => request<SavedBoard>("POST", "/api/boards", input),
    board: (id: string) => request<SavedBoard>("GET", `/api/boards/${encodeURIComponent(id)}`),
    saveBoard: (id: string, revision: number, document: BoardDocument) => request<SavedBoard>("PUT", `/api/boards/${encodeURIComponent(id)}`, { revision, document }),
    boardMembers: (id: string) => request<{ members: BoardMember[] }>("GET", `/api/boards/${encodeURIComponent(id)}/access`),
    setBoardAccess: (id: string, input: { friendCode?: string; userId?: string; role: "editor" | "viewer" | null }) => request<{ ok: boolean }>("PUT", `/api/boards/${encodeURIComponent(id)}/access`, input),
    importGuest: (state: PlayerState) => request<{ state: PlayerState; imported: boolean }>("POST", "/api/state/import", { state }),
    sendEvents: (events: Array<ServerEvent & { id: string }>) => request<EventsResponse>("POST", "/api/events", { events }),

    friends: () => request<{ friends: Friend[] }>("GET", "/api/friends"),
    acceptInvite: (code: string) => request<{ friendId: string; created: boolean }>("POST", "/api/friends/accept", { code }),
    duels: () => request<{ duels: Duel[] }>("GET", "/api/duels"),
    createDuel: (friendId: string) => request<{ id: string; expiresAt: string }>("POST", "/api/duels", { friendId }),
    submitDuel: (id: string, answers: DuelAnswer[]) => request<DuelResult>("POST", `/api/duels/${encodeURIComponent(id)}/submit`, { answers }),
    league: () => request<League>("GET", "/api/league"),

    devChallenge: () => request<{ id: string }>("POST", "/api/dev/challenge"),
    devBefriend: () => request<{ created: number }>("POST", "/api/dev/befriend"),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
