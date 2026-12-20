import type { GroupOgeProgress, GroupOgeStudentSummary, OgeTaskProgress, ParentOgeSnapshot } from "../oge/project.ts";
import type { PlayerState } from "../../types/gamification.ts";
import type { BoardMember, BoardSummary, SavedBoard, BoardContact } from "../../types/boards.ts";
import type { BoardDocument } from "../../scripts/physics/scene-storage.ts";
import type {
  Duel,
  DuelAnswer,
  DuelResult,
  EventsResponse,
  Friend,
  Assignment,
  AssignmentItemDraft,
  AssignmentProgress,
  AssignmentSummary,
  Group,
  GroupBoard,
  GroupInvite,
  GroupKind,
  GroupMember,
  InvitePreview,
  League,
  LinkPoll,
  LoginPoll,
  LoginSession,
  Me,
  MessengerChannel,
} from "../../types/social.ts";
import type { AnswerResult, BattleList, BattleState, OpenedQuestion, RoundPackage } from "../../types/battle.ts";
import type { ServerEvent } from "./store.ts";
import type { BankFacets, BankItem, BankItemAnalytics, BankListPage, BankQuery, BankRevisionSummary, BankSnapshot } from "../bank/types.ts";
import type { TestDefinition } from "../../types/assessment.ts";
import type { StoredTest, TestsSnapshot } from "../tests/types.ts";
import { bankQueryToSearch } from "../bank/query.ts";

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
      throw new ApiClientError(0, "Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.");
    }
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    if (!response.ok) {
      if (response.status === 401 && auth) {
        setSession(null);
        unauthorized.forEach((listener) => listener());
      }
      const detail = typeof payload?.error === "string" ? payload.error.trim() : "";
      const generic = !detail || /^(Not Found|Bad Request|Unauthorized|Forbidden|Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)$/i.test(detail);
      const fallback = response.status === 404
        ? /^\/api\/boards(?:\/|$)/.test(path)
          ? "Сервис досок сейчас недоступен. Возможно, сервер ещё не обновлён. Попробуйте повторить загрузку позже."
          : "Запрошенный раздел не найден. Обновите страницу и попробуйте ещё раз."
        : response.status === 401 ? "Сессия закончилась. Войдите в аккаунт снова."
        : response.status === 403 ? "У вас нет доступа к этому действию."
        : response.status >= 500 ? "Сервер временно недоступен. Попробуйте ещё раз позже."
        : `Не удалось выполнить запрос (код ${response.status}). Попробуйте ещё раз.`;
      // Содержательные ошибки API (например, отзыв доступа) сохраняем;
      // стандартные ответы Fastify/proxy не показываем как английский заголовок.
      throw new ApiClientError(response.status, generic ? fallback : detail);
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
    boardContacts: () => request<{ contacts: BoardContact[] }>("GET", "/api/boards/contacts"),
    boardLink: (id: string) => request<import("../../types/boards.ts").BoardLink>("GET", `/api/boards/${encodeURIComponent(id)}/link`),
    setBoardLink: (id: string, input: { role: "viewer" | "editor" | null; regenerate?: boolean }) => request<import("../../types/boards.ts").BoardLink>("PUT", `/api/boards/${encodeURIComponent(id)}/link`, input),
    joinBoardLink: (id: string, token: string) => request<{ ok: boolean }>("POST", `/api/boards/${encodeURIComponent(id)}/join-link`, { token }),
    deleteBoard: (id: string) => request<{ ok: boolean }>("DELETE", `/api/boards/${encodeURIComponent(id)}`),
    createBoard: (input: { taskId?: string; title?: string; groupId?: string; mode?: "seminar" | "guided" | "template"; assignmentId?: string; itemId?: string }) => request<SavedBoard>("POST", "/api/boards", input),
    board: (id: string) => request<SavedBoard>("GET", `/api/boards/${encodeURIComponent(id)}`),
    boardLiveTicket: (id: string, mode: "pair" | "group" = "pair") => request<{ ticket: string; iceServers: RTCIceServer[] }>("POST", `/api/boards/${encodeURIComponent(id)}/live-ticket`, mode === "group" ? { mode } : undefined),
    saveBoard: (id: string, revision: number, document: BoardDocument) => request<SavedBoard>("PUT", `/api/boards/${encodeURIComponent(id)}`, { revision, document }),
    setBoardGroup: (id: string, groupId: string | null) => request<{ ok: boolean; groupId: string | null }>("PUT", `/api/boards/${encodeURIComponent(id)}/group`, { groupId }),
    boardMembers: (id: string) => request<{ members: BoardMember[] }>("GET", `/api/boards/${encodeURIComponent(id)}/access`),
    setBoardAccess: (id: string, input: { friendCode?: string; userId?: string; role: "editor" | "viewer" | null }) => request<{ ok: boolean }>("PUT", `/api/boards/${encodeURIComponent(id)}/access`, input),
    groups: () => request<{ groups: Group[] }>("GET", "/api/groups"),
    group: (id: string) => request<Group>("GET", `/api/groups/${encodeURIComponent(id)}`),
    createGroup: (input: { title: string; kind?: GroupKind }) => request<Group>("POST", "/api/groups", input),
    updateGroup: (id: string, patch: { title?: string; kind?: GroupKind; archived?: boolean }) => request<Group>("PATCH", `/api/groups/${encodeURIComponent(id)}`, patch),
    groupMembers: (id: string) => request<{ members: GroupMember[] }>("GET", `/api/groups/${encodeURIComponent(id)}/members`),
    groupOgeProgress: (id: string) => request<GroupOgeProgress>("GET", `/api/groups/${encodeURIComponent(id)}/oge-progress`),
    studentOgeProgress: (id: string, userId: string) => request<{ student: GroupOgeStudentSummary; tasks: OgeTaskProgress[] }>("GET", `/api/groups/${encodeURIComponent(id)}/oge-progress/${encodeURIComponent(userId)}`),
    myOgeReport: () => request<ParentOgeSnapshot>("GET", "/api/me/oge-report"),
    setGroupMemberLabel: (id: string, userId: string, label: string | null) => request<{ ok: boolean; label: string | null }>("PATCH", `/api/groups/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`, { label }),
    removeGroupMember: (id: string, userId: string) => request<{ ok: boolean }>("DELETE", `/api/groups/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`),
    setGroupInvite: (id: string, input: { enabled?: boolean; regenerate?: boolean }) => request<GroupInvite>("PUT", `/api/groups/${encodeURIComponent(id)}/invite`, input),
    groupBoards: (id: string) => request<{ boards: GroupBoard[] }>("GET", `/api/groups/${encodeURIComponent(id)}/boards`),
    groupAssignments: (id: string) => request<{ assignments: AssignmentSummary[] }>("GET", `/api/groups/${encodeURIComponent(id)}/assignments`),
    createAssignment: (groupId: string, input: { title: string; dueAt?: string | null }) => request<Assignment>("POST", `/api/groups/${encodeURIComponent(groupId)}/assignments`, input),
    assignment: (id: string) => request<Assignment>("GET", `/api/assignments/${encodeURIComponent(id)}`),
    updateAssignment: (id: string, patch: { title?: string; dueAt?: string | null; status?: "closed" }) => request<Assignment>("PATCH", `/api/assignments/${encodeURIComponent(id)}`, patch),
    setAssignmentItems: (id: string, items: AssignmentItemDraft[]) => request<Assignment>("PUT", `/api/assignments/${encodeURIComponent(id)}/items`, { items }),
    publishAssignment: (id: string) => request<Assignment>("POST", `/api/assignments/${encodeURIComponent(id)}/publish`),
    assignmentProgress: (id: string) => request<AssignmentProgress>("GET", `/api/assignments/${encodeURIComponent(id)}/progress`),
    submitAssignmentItem: (id: string, itemId: string) => request<{ ok: boolean; status: string }>("POST", `/api/assignments/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}/submit`),
    checkHomeworkBoard: (id: string, itemId: string) => request<{ ok: boolean; status: string; complete: boolean }>("POST", `/api/assignments/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}/check-board`),
    reviewAssignmentItem: (id: string, itemId: string, input: { action: "confirm" | "return"; userId: string; note?: string }) => request<{ ok: boolean; status: string }>("POST", `/api/assignments/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}/review`, input),
    leaveGroup: (id: string) => request<{ ok: boolean }>("POST", `/api/groups/${encodeURIComponent(id)}/leave`),
    invitePreview: (token: string) => request<InvitePreview>("GET", `/api/invites/${encodeURIComponent(token)}`),
    joinInvite: (token: string) => request<Group>("POST", `/api/invites/${encodeURIComponent(token)}/join`, { consent: true }),
    importGuest: (state: PlayerState) => request<{ state: PlayerState; imported: boolean }>("POST", "/api/state/import", { state }),
    sendEvents: (events: Array<ServerEvent & { id: string }>) => request<EventsResponse>("POST", "/api/events", { events }),

    students: () => request<{ students: Friend[] }>("GET", "/api/students"),
    setStudentLabel: (id: string, label: string | null) => request<{ label: string | null }>("PATCH", `/api/students/${encodeURIComponent(id)}`, { label }),
    rosterStudentOgeProgress: (id: string) => request<{ student: GroupOgeStudentSummary; tasks: OgeTaskProgress[] }>("GET", `/api/students/${encodeURIComponent(id)}/oge-progress`),
    studentAssignments: (id: string) => request<{ assignments: AssignmentSummary[] }>("GET", `/api/students/${encodeURIComponent(id)}/assignments`),
    createStudentAssignment: (id: string, input: { title: string; dueAt?: string | null }) => request<Assignment>("POST", `/api/students/${encodeURIComponent(id)}/assignments`, input),
    myPersonalAssignments: () => request<{ assignments: AssignmentSummary[] }>("GET", "/api/me/assignments"),
    friends: () => request<{ friends: Friend[] }>("GET", "/api/friends"),
    acceptInvite: (code: string) => request<{ friendId: string; created: boolean }>("POST", "/api/friends/accept", { code }),
    duels: () => request<{ duels: Duel[] }>("GET", "/api/duels"),
    createDuel: (friendId: string) => request<{ id: string; expiresAt: string }>("POST", "/api/duels", { friendId }),
    submitDuel: (id: string, answers: DuelAnswer[]) => request<DuelResult>("POST", `/api/duels/${encodeURIComponent(id)}/submit`, { answers }),
    league: () => request<League>("GET", "/api/league"),
    battles: () => request<BattleList>("GET", "/api/battles"),
    createBattle: (friendId: string) => request<BattleState>("POST", "/api/battles", { friendId }),
    battle: (id: string) => request<BattleState>("GET", `/api/battles/${encodeURIComponent(id)}`),
    pickBattleTopic: (id: string, round: number, node: string) =>
      request<{ ok: boolean }>("POST", `/api/battles/${encodeURIComponent(id)}/rounds/${round}/pick`, { node }),
    battleRound: (id: string, round: number) => request<RoundPackage>("GET", `/api/battles/${encodeURIComponent(id)}/rounds/${round}/play`),
    openBattleQuestion: (id: string, round: number, index: number) =>
      request<OpenedQuestion>("POST", `/api/battles/${encodeURIComponent(id)}/rounds/${round}/questions/${index}/open`),
    answerBattleQuestion: (id: string, round: number, index: number, response: string) =>
      request<AnswerResult>("POST", `/api/battles/${encodeURIComponent(id)}/rounds/${round}/questions/${index}/answer`, { response }),
    battleSeen: (id: string) => request<{ ok: boolean }>("POST", `/api/battles/${encodeURIComponent(id)}/seen`),

    bankItems: (query: BankQuery = {}) => request<BankListPage>("GET", `/api/bank/items?${bankQueryToSearch(query, undefined, { paging: true })}`),
    bankFacets: (query: BankQuery = {}) => request<BankFacets>("GET", `/api/bank/facets?${bankQueryToSearch(query)}`),
    bankSnapshot: () => request<BankSnapshot>("GET", "/api/bank/snapshot", undefined, false),
    bankItem: (id: string) => request<{ item: BankItem; hasScene: boolean }>("GET", `/api/bank/items/${encodeURIComponent(id)}`),
    bankBatch: (ids: string[]) => request<{ items: BankItem[] }>("POST", "/api/bank/batch", { ids }),
    bankScene: (id: string) => request<{ scene: BoardDocument | null; revision: number }>("GET", `/api/bank/items/${encodeURIComponent(id)}/scene`),
    createBankItem: (item: Partial<BankItem>) => request<{ item: BankItem }>("POST", "/api/bank/items", item),
    updateBankItem: (id: string, patch: Partial<BankItem> & { baseRevision: number; comment?: string }) =>
      request<{ item: BankItem }>("PATCH", `/api/bank/items/${encodeURIComponent(id)}`, patch),
    deleteBankItem: (id: string) => request<{ ok: boolean }>("DELETE", `/api/bank/items/${encodeURIComponent(id)}`),
    restoreBankItem: (id: string) => request<{ item: BankItem }>("POST", `/api/bank/items/${encodeURIComponent(id)}/restore`),
    duplicateBankItem: (id: string) => request<{ item: BankItem }>("POST", `/api/bank/items/${encodeURIComponent(id)}/duplicate`),
    saveBankScene: (id: string, document: BoardDocument, baseRevision: number) =>
      request<{ item: BankItem; scene: BoardDocument }>("PUT", `/api/bank/items/${encodeURIComponent(id)}/scene`, { document, baseRevision }),
    deleteBankScene: (id: string) => request<{ ok: boolean }>("DELETE", `/api/bank/items/${encodeURIComponent(id)}/scene`),
    bankRevisions: (id: string) => request<{ revisions: BankRevisionSummary[] }>("GET", `/api/bank/items/${encodeURIComponent(id)}/revisions`),
    restoreBankRevision: (id: string, revision: number) =>
      request<{ item: BankItem }>("POST", `/api/bank/items/${encodeURIComponent(id)}/revisions/${revision}/restore`),
    bankBulk: (items: BankItem[], dryRun = false) => request<{ ok: boolean; count: number; errors: Array<{ index: number; id?: string; error: string }> }>("POST", "/api/bank/bulk", { items, dryRun }),
    bankAnalytics: (id: string) => request<BankItemAnalytics>("GET", `/api/bank/items/${encodeURIComponent(id)}/analytics`),
    publishedTests: () => request<{ tests: TestDefinition[] }>("GET", "/api/tests", undefined, false),
    testsSnapshot: () => request<TestsSnapshot>("GET", "/api/tests/snapshot", undefined, false),
    storedTests: (status = "") => request<{ tests: StoredTest[] }>("GET", `/api/tests${status ? `?status=${encodeURIComponent(status)}` : ""}`),
    storedTest: (id: string) => request<{ test: StoredTest }>("GET", `/api/tests/${encodeURIComponent(id)}`),
    createTest: (test: Partial<StoredTest>) => request<{ test: StoredTest }>("POST", "/api/tests", test),
    updateTest: (id: string, patch: Partial<StoredTest> & { baseRevision: number }) =>
      request<{ test: StoredTest }>("PATCH", `/api/tests/${encodeURIComponent(id)}`, patch),
    deleteTest: (id: string) => request<{ ok: boolean }>("DELETE", `/api/tests/${encodeURIComponent(id)}`),
    restoreTest: (id: string) => request<{ test: StoredTest }>("POST", `/api/tests/${encodeURIComponent(id)}/restore`),
    testsBulk: (tests: StoredTest[], dryRun = false) =>
      request<{ ok: boolean; count: number; errors: Array<{ index: number; id?: string; error: string }> }>("POST", "/api/tests/bulk", { tests, dryRun }),

    devChallenge: () => request<{ id: string }>("POST", "/api/dev/challenge"),
    devGroup: () => request<{ id: string; students: number }>("POST", "/api/dev/group"),
    devBattle: () => request<{ id: string }>("POST", "/api/dev/battle"),
    devBefriend: () => request<{ created: number }>("POST", "/api/dev/befriend"),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
