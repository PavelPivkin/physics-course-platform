import { getAccount } from "../gamification/account.ts";
import { ApiClientError } from "../gamification/api.ts";
import { createBankRepository } from "../bank/repository.ts";
import { parseBoardTaskOpenMode } from "../../data/boardTasks.ts";
import { LocalBoards } from "./local.ts";
import { readBoardPayload, type BoardDocument } from "../../scripts/physics/scene-storage.ts";
import { createTaskDocument, shouldRefreshTaskDocument } from "../../scripts/physics/task-scenes.ts";
import type { SavedBoard } from "../../types/boards.ts";
import type { BankItem } from "../bank/types.ts";
/** Что нужно рабочему пространству от совместной сессии; её выполняют и парный, и групповой режимы. */
export interface LiveController {
  editable(): boolean;
  flush(): void;
  queue(document: BoardDocument): void;
  stop(): void;
  useLatest(): void;
  readonly recovery: BoardDocument | null;
}
export type LiveKind = "pair" | "group";
import { pruneBackups } from "./live-undo.ts";

async function loadBankTaskScene(taskId: string, api: ReturnType<typeof getAccount>["client"]) {
  const repo = createBankRepository(api, import.meta.env.BASE_URL);
  const item = await repo.get(taskId);
  if (!item || item.kind !== "board") return { item: null, scene: null };
  return { item, scene: await repo.scene(taskId) };
}

function taskDocumentFromBank(taskId: string, mode: ReturnType<typeof parseBoardTaskOpenMode>, item: BankItem, scene: BoardDocument | null) {
  return createTaskDocument(taskId, {
    mode,
    scene,
    statement: item.statement,
    title: item.title,
    sceneKind: item.sceneKind,
  });
}

/** Один контроллер на открытую доску. Версия защищает от потери чужих правок. */
export async function openBoardWorkspace(params: URLSearchParams, status: (text: string) => void) {
  const account = getAccount();
  await account.init();
  const userId = account.getState().me?.id ?? null;
  const api = account.client;
  const local = new LocalBoards(localStorage);
  const id = params.get("board");
  const taskId = params.get("task") || undefined;
  const assignmentId = params.get("a") || undefined;
  const itemId = params.get("i") || undefined;
  const homeworkOpen = Boolean(assignmentId && itemId);
  const mode = params.get("mode") === "seminar" || params.get("mode") === "template" ? params.get("mode") as "seminar" | "template" : undefined;
  if (id && taskId) throw new Error("Откройте ссылку на задачу или доску отдельно");
  if (homeworkOpen && !taskId && !id) throw new Error("Откройте задачу домашней работы с экрана задания");
  if (account.getState().status === "offline") throw new Error("Не удалось проверить аккаунт. Подключитесь к серверу и обновите страницу.");
  const legacy = params.get("legacy") === "1";
  const cloud = id ? !id.startsWith("local-") : !legacy && Boolean(userId);
  const together = params.get("together");
  const liveKind: LiveKind = together === "group" ? "group" : "pair";
  const liveRequested = cloud && (together === "1" || together === "group");
  let live: LiveController | null = null;
  if (cloud && (!userId || !api)) throw new Error("Для этой доски нужно войти в аккаунт через меню профиля, затем обновить страницу.");
  if (homeworkOpen && !cloud) throw new Error("Для домашней работы нужно войти в аккаунт через меню профиля, затем обновить страницу.");
  const access = new URLSearchParams(location.hash.slice(1)).get("access");
  if (cloud && id && access) await api!.joinBoardLink(id, access);
  const openMode = parseBoardTaskOpenMode(mode);
  const bankTask = taskId ? await loadBankTaskScene(taskId, api).catch(() => ({ item: null, scene: null })) : { item: null, scene: null };
  let board: SavedBoard = id ? (cloud ? await api!.board(id) : local.read(id))
    : cloud ? await api!.createBoard(homeworkOpen ? { taskId, assignmentId, itemId } : { taskId, mode }) : local.create({
      taskId,
      legacy: !taskId,
      mode,
      scene: bankTask.scene,
      statement: bankTask.item?.statement,
      title: bankTask.item?.title,
      sceneKind: bankTask.item?.sceneKind,
      taskRevision: bankTask.item?.revision,
    });
  if (taskId && bankTask.item && board.role !== "viewer") {
    const next = taskDocumentFromBank(taskId, homeworkOpen ? "guided" : openMode, bankTask.item, bankTask.scene);
    if (shouldRefreshTaskDocument(board.document, next)) {
      board = { ...board, taskRevision: bankTask.item.revision };
      board = cloud ? await api!.saveBoard(board.id, board.revision, next) : local.save(board, next);
    }
  }
  if (homeworkOpen && board.assignmentItemId && board.assignmentItemId !== itemId) throw new Error("Эта доска относится к другому пункту домашней работы");
  if (board.assignmentItemId && liveRequested) throw new Error("Совместная работа на доске домашней работы недоступна");
  readBoardPayload(board.document);
  const url = new URL(window.location.href);
  if (cloud && access) url.hash = "";
  url.searchParams.delete("task");
  url.searchParams.delete("mode");
  url.searchParams.delete("a");
  url.searchParams.delete("i");
  url.searchParams.set("board", board.id);
  window.history.replaceState(null, "", url);

  const draftKey = `physics-board-draft:${userId || "guest"}:${board.id}`;
  let pending: BoardDocument | null = null;
  let timer = 0;
  let saving = false;
  let blocked = false;
  let recovery: BoardDocument | null = null;
  try {
    const raw = localStorage.getItem(draftKey);
    if (raw) {
      const draft = JSON.parse(raw) as { revision: number; document: BoardDocument };
      readBoardPayload(draft.document);
      if (!liveRequested && board.role !== "viewer" && draft.revision === board.revision) {
        board = { ...board, document: draft.document }; pending = draft.document;
      } else recovery = draft.document;
    }
  } catch { status("Не удалось прочитать локальную копию. Серверная версия открыта."); }
  if (recovery) blocked = true;
  const identity = () => (account.getState().me?.id ?? null) === userId;
  const editable = () => identity() && board.role !== "viewer" && !blocked && (!liveRequested || Boolean(live?.editable()));
  const saveDraft = (document: BoardDocument) => {
    try { localStorage.setItem(draftKey, JSON.stringify({ revision: board.revision, document })); }
    catch { status("В браузере недостаточно места для резервной копии"); }
  };
  const message = () => status(board.role === "viewer" ? "Только просмотр · обновите страницу для новых правок" : cloud ? "Сохранено в аккаунте" : "Сохранено в этом браузере");
  async function flush() {
    if (liveRequested) { live?.flush(); return; }
    if (saving || !pending || !editable()) return;
    saving = true;
    const document = pending;
    pending = null;
    status("Сохраняем…");
    let succeeded = false;
    try {
      board = cloud ? await api!.saveBoard(board.id, board.revision, document) : local.save(board, document);
      succeeded = true;
      if (pending) saveDraft(pending);
      else { try { localStorage.removeItem(draftKey); } catch {} message(); }
    } catch (error) {
      pending ??= document;
      saveDraft(pending);
      if (!(error instanceof ApiClientError) || [401, 403, 404, 409].includes(error.status)) blocked = true;
      status(error instanceof Error ? error.message : "Не удалось сохранить доску");
    } finally { saving = false; }
    // Сетевой сбой повторяем только по действию пользователя, без бесконечного цикла.
    if (pending && !blocked && succeeded) void flush();
  }
  message();
  if (recovery) status("Есть несохранённая копия другой версии. Скачайте её перед продолжением.");
  if (pending) void flush();
  account.subscribe(() => { if (!identity()) { blocked = true; live?.stop(); status("Аккаунт изменён. Обновите страницу, чтобы открыть свои доски."); } });
  window.addEventListener("storage", (event) => {
    if (event.key === "physics-session:v1") { blocked = true; live?.stop(); status("Аккаунт изменён в другой вкладке. Обновите страницу."); }
  });
  window.addEventListener("beforeunload", (event) => {
    if (pending || saving) { event.preventDefault(); }
  });
  return {
    get board() { return board; }, cloud, editable, api, userId, liveRequested, liveKind,
    homework: board.assignmentId && board.assignmentItemId
      ? { assignmentId: board.assignmentId, itemId: board.assignmentItemId }
      : null,
    canJoinLive: () => identity() && !blocked,
    attachLive(controller: LiveController) { live = controller; },
    get recovery() { return recovery || live?.recovery || pending; },
    async startLive(kind: LiveKind = "pair") {
      if (!cloud) return;
      window.clearTimeout(timer);
      await flush();
      if (board.assignmentItemId) throw new Error("Совместная работа на доске домашней работы недоступна");
      if (pending || saving || blocked) throw new Error("Сначала завершите сохранение доски или скачайте копию и откройте актуальную версию.");
      const target = new URL(location.href); target.searchParams.set("together", kind === "group" ? "group" : "1"); location.assign(target);
    },
    useLatest() {
      if (saving) throw new Error("Дождитесь завершения сохранения и повторите обновление");
      const raw = localStorage.getItem(draftKey);
      live?.useLatest();
      if (raw) { localStorage.setItem(`${draftKey}:backup:${Date.now()}`, raw); pruneBackups(localStorage, draftKey); }
      localStorage.removeItem(draftKey);
      window.clearTimeout(timer);
      blocked = true;
      pending = null;
      location.reload();
    },
    queue(document: BoardDocument) {
      if (!editable()) return;
      if (liveRequested) { live?.queue(document); return; }
      pending = structuredClone(document); saveDraft(pending); status("Изменения сохраняются…");
      window.clearTimeout(timer); timer = window.setTimeout(() => void flush(), 500);
    },
    flush,
  };
}
