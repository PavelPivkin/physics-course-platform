import { ApiError } from "./service.mjs";
import { withTransaction } from "./db.mjs";
import { boardTaskById } from "../../src/data/boardTasks.ts";
import { createTaskDocument } from "../../src/scripts/physics/task-scenes.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function boardId(id) { if (!UUID.test(String(id))) throw new ApiError(400, "Некорректная доска"); }

export function validateBoardDocument(value) {
  if (!value || value.format !== "physics-canvas" || value.version !== 1 || !Array.isArray(value.objects)
    || value.objects.length > 500 || (value.ink !== undefined && !Array.isArray(value.ink))) {
    throw new ApiError(400, "Некорректный документ доски");
  }
  if (Buffer.byteLength(JSON.stringify(value)) > 4 * 1024 * 1024) throw new ApiError(400, "Доска превышает 4 МБ");
  return value;
}

function present(row) {
  return { id: row.id, ownerId: row.owner_id, title: row.title, taskId: row.task_id,
    taskRevision: row.task_revision, revision: row.revision, role: row.role,
    updatedAt: row.updated_at, ...(row.document ? { document: row.document } : {}) };
}

export async function requireBoard(client, userId, id, permission = "read", lock = false) {
  boardId(id);
  if (lock) await client.query("SELECT id FROM boards WHERE id=$1 FOR UPDATE", [id]);
  const { rows } = await client.query(
    `SELECT b.*, CASE WHEN b.owner_id = $2 THEN 'owner' ELSE a.role END AS role
     FROM boards b LEFT JOIN board_access a ON a.board_id = b.id AND a.user_id = $2
     WHERE b.id = $1`, [id, userId]);
  const board = rows[0];
  if (!board?.role) throw new ApiError(404, "Доска не найдена или доступ закрыт");
  if (permission === "owner" && board.role !== "owner") throw new ApiError(403, "Доступом управляет владелец доски");
  if (permission === "write" && board.role === "viewer") throw new ApiError(403, "Доска доступна только для просмотра");
  return board;
}

export async function listBoards(pool, userId) {
  const { rows } = await pool.query(
    `SELECT b.id, b.owner_id, b.title, b.task_id, b.task_revision, b.revision, b.updated_at,
       CASE WHEN b.owner_id = $1 THEN 'owner' ELSE a.role END AS role
     FROM boards b LEFT JOIN board_access a ON a.board_id = b.id AND a.user_id = $1
     WHERE b.owner_id = $1 OR a.user_id = $1 ORDER BY b.updated_at DESC`, [userId]);
  return rows.map(present);
}

export async function createBoard(pool, userId, input) {
  const taskId = input.taskId || null;
  const task = taskId ? boardTaskById.get(taskId) : null;
  if (taskId && !task?.scene) throw new ApiError(400, "Задача недоступна для доски");
  const title = String(task?.title || input.title || "Новая доска").trim().slice(0, 160);
  if (!title) throw new ApiError(400, "Укажите название доски");
  // Повторный переход к задаче продолжает личное решение, включая гонку двух вкладок.
  const { rows } = await pool.query(
    `INSERT INTO boards (owner_id, title, task_id, task_revision, document) VALUES ($1,$2,$3,$4,$5::jsonb)
     ON CONFLICT (owner_id, task_id) DO UPDATE SET task_id = boards.task_id
     RETURNING *, 'owner' AS role`,
    [userId, title, taskId, task?.revision ?? null, JSON.stringify(createTaskDocument(taskId))]);
  return present(rows[0]);
}

export async function getBoard(pool, userId, id) { return present(await requireBoard(pool, userId, id)); }

export async function updateBoard(pool, userId, id, input) {
  validateBoardDocument(input.document);
  if (!Number.isSafeInteger(input.revision) || input.revision < 1) throw new ApiError(400, "Нужна версия доски");
  return withTransaction(pool, async (client) => {
    const board = await requireBoard(client, userId, id, "write", true);
    if (board.revision !== input.revision) throw new ApiError(409, "Доска изменена в другой вкладке или другим участником. Сохраните копию и откройте актуальную версию.");
    const { rows } = await client.query(
      "UPDATE boards SET document=$2::jsonb, revision=revision+1, updated_at=now() WHERE id=$1 RETURNING *",
      [id, JSON.stringify(input.document)]);
    return present({ ...rows[0], role: board.role });
  });
}

export async function listBoardMembers(pool, userId, id) {
  await requireBoard(pool, userId, id, "owner");
  const { rows } = await pool.query(
    'SELECT a.user_id AS "userId", u.display_name AS "displayName", a.role FROM board_access a JOIN users u ON u.id=a.user_id WHERE a.board_id=$1 ORDER BY u.display_name', [id]);
  return rows;
}

export async function setBoardAccess(pool, userId, id, input) {
  if (!["viewer", "editor", null].includes(input.role)) throw new ApiError(400, "Неизвестное право доступа");
  return withTransaction(pool, async (client) => {
    await requireBoard(client, userId, id, "owner", true);
    const code = String(input.friendCode || "").trim().toUpperCase();
    const targetId = UUID.test(String(input.userId)) ? input.userId : null;
    const { rows } = await client.query("SELECT id FROM users WHERE ($1::uuid IS NOT NULL AND id=$1) OR ($1::uuid IS NULL AND upper(friend_code)=$2)", [targetId, code]);
    const target = rows[0]?.id;
    if (!target) throw new ApiError(404, "Пользователь с этим кодом не найден");
    if (target === userId) throw new ApiError(400, "Владелец уже имеет полный доступ");
    if (input.role === null) await client.query("DELETE FROM board_access WHERE board_id=$1 AND user_id=$2", [id, target]);
    else await client.query(
      "INSERT INTO board_access(board_id,user_id,role) VALUES ($1,$2,$3) ON CONFLICT (board_id,user_id) DO UPDATE SET role=EXCLUDED.role",
      [id, target, input.role]);
    return { ok: true };
  });
}
