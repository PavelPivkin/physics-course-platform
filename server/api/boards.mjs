import { ApiError } from "./service.mjs";
import { withTransaction } from "./db.mjs";
import { emitBoardAccess } from "./live-events.mjs";
import { randomToken, secretsMatch } from "./tokens.mjs";
import { groupId as groupIdOf, requireGroupTeacher } from "./groups.mjs";
import { displayedBoardTaskId, parseBoardTaskOpenMode, storedBoardTaskId } from "../../src/data/boardTasks.ts";
import { getBoardTask, sceneOf } from "./bank-cache.mjs";
import { bankItemToBoardTask } from "../../src/lib/bank/convert.ts";
import { createTaskDocument, shouldRefreshTaskDocument } from "../../src/scripts/physics/task-scenes.ts";
import { getBankTaskMeta } from "./bank.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function boardId(id) { if (!UUID.test(String(id))) throw new ApiError(400, "Некорректная доска"); }

export function validateBoardDocument(value) {
  if (!value || value.format !== "physics-canvas" || value.version !== 1 || !Array.isArray(value.objects)
    || value.objects.length > 500 || (value.ink !== undefined && !Array.isArray(value.ink))) {
    throw new ApiError(400, "Некорректный документ доски");
  }
  if (Buffer.byteLength(JSON.stringify(value)) > 4 * 1024 * 1024) throw new ApiError(400, "Доска превышает 4 МБ");
  for (const items of [value.objects, value.ink || []]) {
    const ids = new Set();
    for (const item of items) {
      if (!item || typeof item.id !== "string" || !item.id || item.id.length > 128 || ids.has(item.id)) throw new ApiError(400, "Объектам и штрихам нужны уникальные идентификаторы");
      ids.add(item.id);
    }
  }
  return value;
}

function present(row) {
  return { id: row.id, ownerId: row.owner_id, title: row.title, taskId: displayedBoardTaskId(row.task_id), groupId: row.group_id ?? null,
    assignmentId: row.assignment_id ?? null, assignmentItemId: row.assignment_item_id ?? null,
    taskRevision: row.task_revision, revision: row.revision, role: row.role,
    updatedAt: row.updated_at, ...(row.document ? { document: row.document } : {}) };
}

function homeworkBoard(board) {
  return Boolean(board?.assignment_item_id);
}

function rejectHomeworkSharing(board) {
  if (homeworkBoard(board)) throw new ApiError(403, "Доска домашней работы доступна только ученику");
}

// Независимые разрешения складываются: отключение ссылки не отменяет личный доступ.
// Участник группы (преподаватель и ученик) редактирует доски группы, пока состоит в ней:
// право выводится из group_members, поэтому исключение из группы сразу закрывает доступ.
// Архивная группа закрыта для учеников, преподаватели доски сохраняют.
// Доска пункта ДЗ открыта только владельцу: ссылка, личный доступ и группа на неё не действуют.
export const effectiveRole = (user) => `CASE
  WHEN b.assignment_item_id IS NOT NULL THEN CASE WHEN b.owner_id = ${user} THEN 'owner' END
  WHEN b.owner_id = ${user} THEN 'owner'
  WHEN a.role = 'editor' OR (gm.user_id IS NOT NULL AND (gm.role='teacher' OR gr.archived_at IS NULL)) OR (l.token = b.link_token AND b.link_role = 'editor') THEN 'editor'
  WHEN a.role = 'viewer' OR (l.token = b.link_token AND b.link_role = 'viewer') THEN 'viewer' END`;
export const accessJoins = (user) => `LEFT JOIN board_access a ON a.board_id=b.id AND a.user_id=${user}
  LEFT JOIN board_link_access l ON l.board_id=b.id AND l.user_id=${user}
  LEFT JOIN group_members gm ON gm.group_id=b.group_id AND gm.user_id=${user} AND gm.left_at IS NULL
  LEFT JOIN groups gr ON gr.id=b.group_id`;

export async function requireBoard(client, userId, id, permission = "read", lock = false) {
  boardId(id);
  if (lock) await client.query("SELECT id FROM boards WHERE id=$1 FOR UPDATE", [id]);
  const { rows } = await client.query(
    `SELECT b.*, ${effectiveRole("$2")} AS role
     FROM boards b ${accessJoins("$2")}
     WHERE b.id = $1 AND b.deleted_at IS NULL`, [id, userId]);
  const board = rows[0];
  if (!board?.role) throw new ApiError(404, "Доска не найдена или доступ закрыт");
  if (permission === "owner" && board.role !== "owner") throw new ApiError(403, "Доступом управляет владелец доски");
  if (permission === "write" && board.role === "viewer") throw new ApiError(403, "Доска доступна только для просмотра");
  return board;
}

export async function listBoards(pool, userId) {
  const { rows } = await pool.query(
    `SELECT b.id, b.owner_id, b.title, b.task_id, b.group_id, b.assignment_id, b.assignment_item_id, b.task_revision, b.revision, b.updated_at,
       ${effectiveRole("$1")} AS role
     FROM boards b ${accessJoins("$1")}
     WHERE (${effectiveRole("$1")}) IS NOT NULL AND b.deleted_at IS NULL ORDER BY b.updated_at DESC`, [userId]);
  return rows.map(present);
}

async function homeworkTaskDocument(pool, taskId) {
  const meta = taskId ? await getBankTaskMeta(pool, taskId) : null;
  const task = meta?.item ? bankItemToBoardTask(meta.item) : (taskId ? getBoardTask(taskId) : null);
  const savedScene = meta?.scene ?? (taskId ? sceneOf(taskId) : null);
  if (taskId && !savedScene && !task?.scene) throw new ApiError(400, "Задача недоступна для доски");
  return { task, savedScene };
}

async function createHomeworkBoard(pool, userId, input) {
  const { requireStudentHomeworkBoardItem } = await import("./assignments.mjs");
  const assignmentId = String(input.assignmentId ?? "");
  const itemId = String(input.itemId ?? "");
  if (!UUID.test(assignmentId) || !UUID.test(itemId)) throw new ApiError(400, "Некорректная домашняя работа");
  if (input.groupId) throw new ApiError(400, "Доска домашней работы не привязывается к группе");
  if (input.mode && input.mode !== "guided") throw new ApiError(400, "Домашняя работа открывает задачу с подсказками");
  const { item } = await requireStudentHomeworkBoardItem(pool, userId, assignmentId, itemId);
  const taskId = item.source_id;
  if (input.taskId && input.taskId !== taskId) throw new ApiError(400, "Задача не совпадает с пунктом домашней работы");
  const existing = await pool.query(
    `SELECT *, 'owner' AS role FROM boards
      WHERE owner_id = $1 AND assignment_item_id = $2 AND deleted_at IS NULL`,
    [userId, item.id],
  );
  if (existing.rows[0]) return present(await refreshPristineTaskBoard(pool, existing.rows[0], taskId, "guided"));
  const { task, savedScene } = await homeworkTaskDocument(pool, taskId);
  const title = String(task?.title || "Домашняя работа").trim().slice(0, 160);
  try {
    const { rows } = await pool.query(
      `INSERT INTO boards (owner_id, title, task_id, task_revision, document, assignment_id, assignment_item_id)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7)
       RETURNING *, 'owner' AS role`,
      [userId, title, taskId, task?.revision ?? null, JSON.stringify(createTaskDocument(taskId, {
        mode: "guided", scene: savedScene, statement: task?.statement, title: task?.title, sceneKind: task?.scene,
      })), assignmentId, item.id],
    );
    return present(rows[0]);
  } catch (error) {
    if (error?.code !== "23505") throw error;
    const raced = await pool.query(
      `SELECT *, 'owner' AS role FROM boards
        WHERE owner_id = $1 AND assignment_item_id = $2 AND deleted_at IS NULL`,
      [userId, item.id],
    );
    if (!raced.rows[0]) throw error;
    return present(await refreshPristineTaskBoard(pool, raced.rows[0], taskId, "guided"));
  }
}

async function refreshPristineTaskBoard(pool, row, taskId, mode) {
  if (!taskId || !row?.document) return row;
  const { task, savedScene } = await homeworkTaskDocument(pool, taskId);
  if (!task) return row;
  const next = createTaskDocument(taskId, {
    mode, scene: savedScene, statement: task.statement, title: task.title, sceneKind: task.scene,
  });
  if (!shouldRefreshTaskDocument(row.document, next)) return row;
  const { rows } = await pool.query(
    `UPDATE boards SET document=$2::jsonb, task_revision=$3, revision=revision+1, updated_at=now()
     WHERE id=$1 AND deleted_at IS NULL RETURNING *, 'owner' AS role`,
    [row.id, JSON.stringify(next), task.revision ?? null],
  );
  return rows[0] ?? row;
}

export async function createBoard(pool, userId, input) {
  if (input.assignmentId || input.itemId) return createHomeworkBoard(pool, userId, input);
  const taskId = input.taskId || null;
  const mode = parseBoardTaskOpenMode(input.mode);
  const { task, savedScene } = await homeworkTaskDocument(pool, taskId);
  const storedTaskId = storedBoardTaskId(taskId, mode);
  const title = String(task
    ? mode === "seminar" ? `${task.title} · семинар` : mode === "template" ? `${task.title} · без подсказок` : task.title
    : input.title || "Новая доска").trim().slice(0, 160);
  if (!title) throw new ApiError(400, "Укажите название доски");
  // Доску для группы создаёт только её преподаватель.
  let groupId = null;
  if (input.groupId !== undefined && input.groupId !== null) {
    groupId = groupIdOf(input.groupId);
    await requireGroupTeacher(pool, userId, groupId);
  }
  // Повторный переход к задаче продолжает личное решение (или решение для той же группы), включая гонку двух вкладок.
  // Семинар хранится отдельно: task_id с суффиксом ::seminar, чтобы не затереть guided-доску.
  const { rows } = await pool.query(
    `INSERT INTO boards (owner_id, title, task_id, task_revision, document, group_id) VALUES ($1,$2,$3,$4,$5::jsonb,$6)
     ON CONFLICT (owner_id, task_id, (COALESCE(group_id, '00000000-0000-0000-0000-000000000000'::uuid))) WHERE deleted_at IS NULL AND assignment_item_id IS NULL
     DO UPDATE SET task_id = boards.task_id
     RETURNING *, 'owner' AS role`,
    [userId, title, storedTaskId, task?.revision ?? null, JSON.stringify(createTaskDocument(taskId, {
      mode, scene: savedScene, statement: task?.statement, title: task?.title, sceneKind: task?.scene,
    })), groupId]);
  return present(await refreshPristineTaskBoard(pool, rows[0], taskId, mode));
}

export async function getBoard(pool, userId, id) { return present(await requireBoard(pool, userId, id)); }

export async function getBoardLink(pool, userId, id) {
  const board = await requireBoard(pool, userId, id, "owner");
  rejectHomeworkSharing(board);
  return { role: board.link_role, token: board.link_token };
}

export async function setBoardLink(pool, userId, id, input) {
  if (!["viewer", "editor", null].includes(input.role)) throw new ApiError(400, "Неизвестное право доступа");
  if (input.regenerate !== undefined && typeof input.regenerate !== "boolean") throw new ApiError(400, "Некорректная настройка ссылки");
  const result = await withTransaction(pool, async (client) => {
    const board = await requireBoard(client, userId, id, "owner", true);
    rejectHomeworkSharing(board);
    const token = input.role === null ? null : input.regenerate || !board.link_token ? randomToken(32) : board.link_token;
    await client.query("UPDATE boards SET link_role=$2,link_token=$3,live_epoch=NULL,live_until=NULL WHERE id=$1", [id, input.role, token]);
    if (token !== board.link_token) await client.query("DELETE FROM board_link_access WHERE board_id=$1", [id]);
    return { role: input.role, token };
  });
  emitBoardAccess(id);
  return result;
}

export async function joinBoardLink(pool, userId, id, input) {
  boardId(id);
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query("SELECT owner_id,link_token,link_role,assignment_item_id FROM boards WHERE id=$1 AND deleted_at IS NULL FOR UPDATE", [id]);
    const board = rows[0];
    if (board?.assignment_item_id) throw new ApiError(404, "Ссылка недействительна или доступ закрыт");
    if (!board?.link_role || !secretsMatch(board.link_token, input.token)) throw new ApiError(404, "Ссылка недействительна или доступ закрыт");
    if (board.owner_id !== userId) await client.query(
      "INSERT INTO board_link_access(board_id,user_id,token) VALUES($1,$2,$3) ON CONFLICT(board_id,user_id) DO UPDATE SET token=EXCLUDED.token",
      [id, userId, board.link_token]);
    return { ok: true };
  });
}

/** Владелец-преподаватель привязывает доску к своей группе или возвращает её в личное пространство. */
export async function setBoardGroup(pool, userId, id, input) {
  if (input.groupId === undefined) throw new ApiError(400, "Укажите группу или null");
  const result = await withTransaction(pool, async (client) => {
    const board = await requireBoard(client, userId, id, "owner", true);
    rejectHomeworkSharing(board);
    let target = null;
    if (input.groupId !== null) {
      target = groupIdOf(input.groupId);
      await requireGroupTeacher(client, userId, target);
    }
    try {
      // Смена состава получателей останавливает совместную сессию так же, как смена прав.
      await client.query("UPDATE boards SET group_id=$2, live_epoch=NULL, live_until=NULL WHERE id=$1", [id, target]);
    } catch (error) {
      if (error?.code === "23505") throw new ApiError(409, "У вас уже есть такая доска в этой группе");
      throw error;
    }
    return { ok: true, groupId: target };
  });
  emitBoardAccess(id);
  return result;
}

export async function deleteBoard(pool, userId, id) {
  const result = await withTransaction(pool, async (client) => {
    await requireBoard(client, userId, id, "owner", true);
    await client.query("UPDATE boards SET deleted_at=now(),live_epoch=NULL,live_until=NULL WHERE id=$1", [id]);
    return { ok: true };
  });
  emitBoardAccess(id);
  return result;
}

/** Только уже знакомые пользователи, без открытого каталога всех учеников платформы. */
export async function listBoardContacts(pool, userId) {
  const { rows } = await pool.query(`
    SELECT u.id AS "userId", u.display_name AS "displayName"
    FROM users u WHERE u.id<>$1 AND (
      EXISTS (SELECT 1 FROM friendships f WHERE (f.user_a=$1 AND f.user_b=u.id) OR (f.user_b=$1 AND f.user_a=u.id))
      OR EXISTS (SELECT 1 FROM board_access a JOIN boards b ON b.id=a.board_id WHERE b.owner_id=$1 AND b.deleted_at IS NULL AND a.user_id=u.id)
      OR EXISTS (SELECT 1 FROM group_members t JOIN group_members s ON s.group_id=t.group_id
                   WHERE t.user_id=$1 AND t.role='teacher' AND t.left_at IS NULL AND s.user_id=u.id AND s.left_at IS NULL)
    ) ORDER BY u.display_name, u.id LIMIT 500`, [userId]);
  return rows;
}

export async function updateBoard(pool, userId, id, input) {
  validateBoardDocument(input.document);
  if (!Number.isSafeInteger(input.revision) || input.revision < 1) throw new ApiError(400, "Нужна версия доски");
  return withTransaction(pool, async (client) => {
    const board = await requireBoard(client, userId, id, "write", true);
    if (board.live_epoch && new Date(board.live_until) > new Date()) throw new ApiError(409, "На доске идёт совместная сессия. Подключитесь к ней для редактирования.");
    if (board.revision !== input.revision) throw new ApiError(409, "Доска изменена в другой вкладке или другим участником. Сохраните копию и откройте актуальную версию.");
    const { rows } = await client.query(
      "UPDATE boards SET document=$2::jsonb, revision=revision+1, updated_at=now() WHERE id=$1 RETURNING *",
      [id, JSON.stringify(input.document)]);
    return present({ ...rows[0], role: board.role });
  });
}

export async function listBoardMembers(pool, userId, id) {
  const board = await requireBoard(pool, userId, id, "owner");
  rejectHomeworkSharing(board);
  const { rows } = await pool.query(
    'SELECT a.user_id AS "userId", u.display_name AS "displayName", a.role FROM board_access a JOIN users u ON u.id=a.user_id WHERE a.board_id=$1 ORDER BY u.display_name', [id]);
  return rows;
}

export async function setBoardAccess(pool, userId, id, input) {
  if (!["viewer", "editor", null].includes(input.role)) throw new ApiError(400, "Неизвестное право доступа");
  const result = await withTransaction(pool, async (client) => {
    const board = await requireBoard(client, userId, id, "owner", true);
    rejectHomeworkSharing(board);
    const code = String(input.friendCode || "").trim().toUpperCase();
    const targetId = UUID.test(String(input.userId)) ? input.userId : null;
    const { rows } = await client.query("SELECT id FROM users WHERE ($1::uuid IS NOT NULL AND id=$1) OR ($1::uuid IS NULL AND upper(friend_code)=$2)", [targetId, code]);
    const target = rows[0]?.id;
    if (!target) throw new ApiError(404, "Пользователь с этим кодом не найден");
    if (target === userId) throw new ApiError(400, "Владелец уже имеет полный доступ");
    const previous = await client.query("SELECT role FROM board_access WHERE board_id=$1 AND user_id=$2", [id, target]);
    if (previous.rows[0] && previous.rows[0].role !== input.role) {
      // Любая смена существующих прав останавливает действующую сессию.
      await client.query("UPDATE boards SET live_epoch=NULL, live_until=NULL WHERE id=$1", [id]);
    }
    if (input.role === null) await client.query("DELETE FROM board_access WHERE board_id=$1 AND user_id=$2", [id, target]);
    else await client.query(
      "INSERT INTO board_access(board_id,user_id,role) VALUES ($1,$2,$3) ON CONFLICT (board_id,user_id) DO UPDATE SET role=EXCLUDED.role",
      [id, target, input.role]);
    return { ok: true };
  });
  emitBoardAccess(id);
  return result;
}
