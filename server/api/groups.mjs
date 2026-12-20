import { isTeachingRole } from "../../src/lib/account/roles.ts";
import { withTransaction } from "./db.mjs";
import { emitGroupAccess } from "./live-events.mjs";
import { ApiError } from "./service.mjs";
import { randomToken } from "./tokens.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS = ["class", "cohort"];

export function groupId(id) {
  if (!UUID.test(String(id))) throw new ApiError(400, "Некорректная группа");
  return String(id);
}

function cleanTitle(value) {
  const title = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!title) throw new ApiError(400, "Укажите название группы");
  if (title.length > 80) throw new ApiError(400, "Название группы не длиннее 80 символов");
  return title;
}

/** Группы создают и ведут преподаватели, администратор и автор (роль в `users.role`). */
async function requireTeacherRole(client, userId) {
  const { rows } = await client.query("SELECT role FROM users WHERE id = $1", [userId]);
  if (!isTeachingRole(rows[0]?.role)) throw new ApiError(403, "Группы могут создавать только преподаватели");
}

/** Активное членство пользователя в группе. Чужая и несуществующая группа неотличимы. */
async function membership(client, userId, id, lock = false) {
  groupId(id);
  const { rows } = await client.query(
    `SELECT g.*, m.role AS member_role FROM groups g
       JOIN group_members m ON m.group_id = g.id AND m.user_id = $2 AND m.left_at IS NULL
      WHERE g.id = $1 ${lock ? "FOR UPDATE OF g" : ""}`, [id, userId]);
  if (!rows[0]) throw new ApiError(404, "Группа не найдена или доступ закрыт");
  return rows[0];
}

export async function requireGroupMember(client, userId, id) {
  return membership(client, userId, id);
}

/** Преподаватель активной (не архивной) группы. Используется и доской при создании доски для группы. */
export async function requireGroupTeacher(client, userId, id, { allowArchived = false, lock = false } = {}) {
  const group = await membership(client, userId, id, lock);
  if (group.member_role !== "teacher") throw new ApiError(403, "Это действие доступно только преподавателю группы");
  if (group.archived_at && !allowArchived) throw new ApiError(409, "Группа в архиве");
  return group;
}

/* ----- Ограничение частоты проверки токенов приглашения ----- */
const inviteAttempts = new Map();
const INVITE_WINDOW_MS = 10 * 60_000;
const INVITE_LIMIT = 30;
function limitInviteAttempts(userId) {
  const now = Date.now();
  const recent = (inviteAttempts.get(userId) ?? []).filter((time) => now - time < INVITE_WINDOW_MS);
  if (recent.length >= INVITE_LIMIT) throw new ApiError(429, "Слишком много попыток. Попробуйте позже.");
  recent.push(now);
  inviteAttempts.set(userId, recent);
  if (inviteAttempts.size > 5000) for (const [key, times] of inviteAttempts) if (!times.some((time) => now - time < INVITE_WINDOW_MS)) inviteAttempts.delete(key);
}

function cleanInviteToken(token) {
  const value = String(token ?? "");
  if (value.length < 16 || value.length > 100) throw new ApiError(404, "Ссылка недействительна или вступление закрыто");
  return value;
}

/* ----- Группы ----- */
async function teachersOf(client, ids) {
  if (!ids.length) return new Map();
  const { rows } = await client.query(
    `SELECT m.group_id, u.display_name FROM group_members m JOIN users u ON u.id = m.user_id
      WHERE m.group_id = ANY($1::uuid[]) AND m.role = 'teacher' AND m.left_at IS NULL ORDER BY m.joined_at`, [ids]);
  const map = new Map();
  for (const row of rows) map.set(row.group_id, [...(map.get(row.group_id) ?? []), row.display_name]);
  return map;
}

function presentGroup(row, teachers) {
  return {
    id: row.id, kind: row.kind, title: row.title, role: row.member_role, createdAt: row.created_at,
    archived: Boolean(row.archived_at), teachers: teachers ?? [],
    ...(row.member_role === "teacher" ? { studentCount: row.student_count ?? 0, lastActiveAt: row.last_active_at ?? null } : {}),
  };
}

export async function listGroups(pool, userId) {
  const { rows } = await pool.query(
    `SELECT g.*, m.role AS member_role,
        (SELECT count(*)::int FROM group_members s WHERE s.group_id = g.id AND s.role = 'student' AND s.left_at IS NULL) AS student_count,
        (SELECT max(ps.updated_at) FROM group_members s JOIN player_state ps ON ps.user_id = s.user_id
          WHERE s.group_id = g.id AND s.role = 'student' AND s.left_at IS NULL) AS last_active_at
       FROM groups g JOIN group_members m ON m.group_id = g.id AND m.user_id = $1 AND m.left_at IS NULL
      WHERE m.role = 'teacher' OR g.archived_at IS NULL
      ORDER BY g.archived_at IS NOT NULL, g.created_at DESC`, [userId]);
  const teachers = await teachersOf(pool, rows.map((row) => row.id));
  return rows.map((row) => presentGroup(row, teachers.get(row.id)));
}

export async function getGroup(pool, userId, id) {
  const group = await membership(pool, userId, id);
  if (group.member_role === "student" && group.archived_at) throw new ApiError(404, "Группа не найдена или доступ закрыт");
  const teachers = await teachersOf(pool, [group.id]);
  const base = presentGroup(group, teachers.get(group.id));
  if (group.member_role !== "teacher") return base;
  const { rows } = await pool.query(
    "SELECT count(*)::int AS n FROM group_members WHERE group_id = $1 AND role = 'student' AND left_at IS NULL", [group.id]);
  return { ...base, studentCount: rows[0].n, invite: { enabled: group.invite_enabled, token: group.invite_token } };
}

export async function createGroup(pool, userId, input) {
  const title = cleanTitle(input.title);
  const kind = input.kind === undefined ? "class" : input.kind;
  if (!KINDS.includes(kind)) throw new ApiError(400, "Неизвестный тип группы");
  const created = await withTransaction(pool, async (client) => {
    await requireTeacherRole(client, userId);
    const { rows } = await client.query(
      "INSERT INTO groups (kind, title, created_by, invite_token) VALUES ($1,$2,$3,$4) RETURNING id", [kind, title, userId, randomToken(24)]);
    await client.query("INSERT INTO group_members (group_id, user_id, role) VALUES ($1,$2,'teacher')", [rows[0].id, userId]);
    return rows[0].id;
  });
  return getGroup(pool, userId, created);
}

export async function updateGroup(pool, userId, id, input) {
  await withTransaction(pool, async (client) => {
    await requireGroupTeacher(client, userId, id, { allowArchived: true, lock: true });
    if (input.title !== undefined) await client.query("UPDATE groups SET title = $2 WHERE id = $1", [id, cleanTitle(input.title)]);
    if (input.kind !== undefined) {
      if (!KINDS.includes(input.kind)) throw new ApiError(400, "Неизвестный тип группы");
      await client.query("UPDATE groups SET kind = $2 WHERE id = $1", [id, input.kind]);
    }
    if (input.archived !== undefined) {
      if (typeof input.archived !== "boolean") throw new ApiError(400, "Некорректный статус архива");
      // Архив закрывает вступление: ссылка перестаёт работать, пока группу не вернули.
      await client.query(
        `UPDATE groups SET archived_at = CASE WHEN $2 THEN COALESCE(archived_at, now()) ELSE NULL END,
           invite_enabled = CASE WHEN $2 THEN false ELSE invite_enabled END WHERE id = $1`, [id, input.archived]);
    }
  });
  if (input.archived !== undefined) emitGroupAccess(id);
  return getGroup(pool, userId, id);
}

/* ----- Состав ----- */
export async function listMembers(pool, userId, id) {
  const group = await requireGroupTeacher(pool, userId, id, { allowArchived: true });
  const { rows } = await pool.query(
    `SELECT m.user_id, m.role, m.label, m.joined_at, u.display_name,
        ps.state -> 'avatar' AS avatar, ps.state -> 'progress' AS progress, ps.updated_at AS last_active_at
       FROM group_members m JOIN users u ON u.id = m.user_id LEFT JOIN player_state ps ON ps.user_id = m.user_id
      WHERE m.group_id = $1 AND m.left_at IS NULL
      ORDER BY m.role = 'student', lower(COALESCE(m.label, u.display_name)), m.user_id`, [group.id]);
  return rows.map((row) => {
    const isStudent = row.role === "student";
    const progress = isStudent ? row.progress ?? {} : null;
    return {
      userId: row.user_id, role: row.role, displayName: row.display_name, label: row.label, joinedAt: row.joined_at,
      avatar: row.avatar ?? null,
      ...(isStudent ? {
        lastActiveAt: row.last_active_at ?? null,
        progress: {
          currentStreak: Number(progress.currentStreak) || 0, longestStreak: Number(progress.longestStreak) || 0,
          lastCompletedOn: progress.lastCompletedOn ?? null, streakFreezes: Number(progress.streakFreezes) || 0,
          weeklyImpulse: Number(progress.weeklyImpulse) || 0, weekKey: progress.weekKey ?? null,
          totalImpulse: Number(progress.totalImpulse) || 0,
        },
      } : {}),
    };
  });
}

async function requireStudent(client, id, targetId) {
  if (!UUID.test(String(targetId))) throw new ApiError(400, "Некорректный ученик");
  const { rows } = await client.query(
    "SELECT role FROM group_members WHERE group_id = $1 AND user_id = $2 AND left_at IS NULL FOR UPDATE", [id, targetId]);
  if (!rows[0]) throw new ApiError(404, "Ученик не найден в группе");
  if (rows[0].role !== "student") throw new ApiError(400, "Это действие доступно только для учеников");
}

export async function setMemberLabel(pool, userId, id, targetId, input) {
  const raw = input.label === null || input.label === undefined ? "" : String(input.label).trim().replace(/\s+/g, " ");
  if (raw.length > 40) throw new ApiError(400, "Подпись не длиннее 40 символов");
  return withTransaction(pool, async (client) => {
    await requireGroupTeacher(client, userId, id, { allowArchived: true });
    await requireStudent(client, id, targetId);
    await client.query("UPDATE group_members SET label = $3 WHERE group_id = $1 AND user_id = $2", [id, targetId, raw || null]);
    return { ok: true, label: raw || null };
  });
}

export async function removeMember(pool, userId, id, targetId) {
  const result = await withTransaction(pool, async (client) => {
    await requireGroupTeacher(client, userId, id, { allowArchived: true });
    await requireStudent(client, id, targetId);
    await client.query("UPDATE group_members SET left_at = now() WHERE group_id = $1 AND user_id = $2", [id, targetId]);
    return { ok: true };
  });
  emitGroupAccess(id, targetId);
  return result;
}

export async function leaveGroup(pool, userId, id) {
  const result = await withTransaction(pool, async (client) => {
    const group = await membership(client, userId, id);
    if (group.member_role !== "student") throw new ApiError(400, "Преподаватель не может выйти из группы: заархивируйте её");
    await client.query("UPDATE group_members SET left_at = now() WHERE group_id = $1 AND user_id = $2", [id, userId]);
    return { ok: true };
  });
  emitGroupAccess(id, userId);
  return result;
}

/* ----- Приглашение ----- */
export async function setInvite(pool, userId, id, input) {
  if (input.enabled !== undefined && typeof input.enabled !== "boolean") throw new ApiError(400, "Некорректная настройка приглашения");
  if (input.regenerate !== undefined && typeof input.regenerate !== "boolean") throw new ApiError(400, "Некорректная настройка приглашения");
  return withTransaction(pool, async (client) => {
    const group = await requireGroupTeacher(client, userId, id, { lock: true });
    const enabled = input.enabled ?? group.invite_enabled;
    const token = input.regenerate ? randomToken(24) : group.invite_token;
    await client.query("UPDATE groups SET invite_enabled = $2, invite_token = $3 WHERE id = $1", [id, enabled, token]);
    return { enabled, token };
  });
}

async function findInvite(client, userId, token, lock = false) {
  limitInviteAttempts(userId);
  const { rows } = await client.query(
    `SELECT * FROM groups WHERE invite_token = $1 AND invite_enabled AND archived_at IS NULL ${lock ? "FOR UPDATE" : ""}`, [cleanInviteToken(token)]);
  if (!rows[0]) throw new ApiError(404, "Ссылка недействительна или вступление закрыто");
  return rows[0];
}

/** Что увидит ученик до вступления: без списка участников и других данных группы. */
export async function previewInvite(pool, userId, token) {
  const group = await findInvite(pool, userId, token);
  const teachers = await teachersOf(pool, [group.id]);
  const { rows } = await pool.query(
    "SELECT role FROM group_members WHERE group_id = $1 AND user_id = $2 AND left_at IS NULL", [group.id, userId]);
  return { title: group.title, kind: group.kind, teachers: teachers.get(group.id) ?? [], alreadyMember: Boolean(rows[0]), groupId: rows[0] ? group.id : null };
}

export async function joinInvite(pool, userId, token, input) {
  if (input.consent !== true) throw new ApiError(400, "Нужно подтвердить, что преподаватель увидит ваш прогресс");
  const id = await withTransaction(pool, async (client) => {
    const group = await findInvite(client, userId, token, true);
    // Преподаватель, открывший чужую ссылку, остаётся преподавателем; ученик получает или возвращает место.
    await client.query(
      `INSERT INTO group_members (group_id, user_id, role) VALUES ($1,$2,'student')
       ON CONFLICT (group_id, user_id) DO UPDATE SET left_at = NULL, joined_at = CASE WHEN group_members.left_at IS NULL THEN group_members.joined_at ELSE now() END
       WHERE group_members.role = 'student'`, [group.id, userId]);
    return group.id;
  });
  return getGroup(pool, userId, id);
}

/* ----- Доски группы ----- */
export async function listGroupBoards(pool, userId, id) {
  const group = await membership(pool, userId, id);
  if (group.member_role === "student" && group.archived_at) throw new ApiError(404, "Группа не найдена или доступ закрыт");
  const { rows } = await pool.query(
    `SELECT b.id, b.title, b.task_id, b.updated_at, b.owner_id, u.display_name AS owner_name
       FROM boards b JOIN users u ON u.id = b.owner_id
      WHERE b.group_id = $1 AND b.deleted_at IS NULL ORDER BY b.updated_at DESC`, [id]);
  return rows.map((row) => ({
    id: row.id, title: row.title, taskId: row.task_id, updatedAt: row.updated_at, ownerId: row.owner_id,
    ownerName: row.owner_name, own: row.owner_id === userId,
  }));
}
