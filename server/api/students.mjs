import { isTeachingRole } from "../../src/lib/account/roles.ts";
import { ApiError, listFriends } from "./service.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function requireStudentTeacher(client, teacherId) {
  const { rows } = await client.query("SELECT role FROM users WHERE id = $1", [teacherId]);
  if (!isTeachingRole(rows[0]?.role)) throw new ApiError(403, "Это действие доступно только преподавателю");
}

/** Список учеников основан на существующих приглашениях по коду. */
export async function requireStudent(client, teacherId, studentId) {
  await requireStudentTeacher(client, teacherId);
  if (!UUID.test(String(studentId))) throw new ApiError(400, "Некорректный ученик");
  const { rows } = await client.query(
    `SELECT u.id, u.display_name, l.label FROM users u
       JOIN friendships f ON (f.user_a = $1 AND f.user_b = u.id) OR (f.user_b = $1 AND f.user_a = u.id)
       LEFT JOIN student_labels l ON l.teacher_id = $1 AND l.student_id = u.id
      WHERE u.id = $2 AND u.role = 'student'`, [teacherId, studentId]);
  if (!rows[0]) throw new ApiError(404, "Ученик не найден в вашем списке");
  return rows[0];
}

export async function listStudents(pool, teacherId) {
  await requireStudentTeacher(pool, teacherId);
  const friends = await listFriends(pool, teacherId);
  const { rows } = await pool.query(
    `SELECT u.id, l.label FROM users u
       LEFT JOIN student_labels l ON l.teacher_id = $1 AND l.student_id = u.id
      WHERE u.id = ANY($2::uuid[]) AND u.role = 'student'`, [teacherId, friends.map((friend) => friend.id)]);
  const labels = new Map(rows.map((row) => [row.id, row.label]));
  return friends.filter((friend) => labels.has(friend.id)).map((friend) => ({ ...friend, label: labels.get(friend.id) }));
}

export async function setStudentLabel(pool, teacherId, studentId, input) {
  await requireStudent(pool, teacherId, studentId);
  if (input.label !== null && typeof input.label !== "string") throw new ApiError(400, "Укажите имя ученика");
  const label = (input.label ?? "").trim().replace(/\s+/g, " ");
  if (label.length > 40) throw new ApiError(400, "Имя не длиннее 40 символов");
  if (label) {
    await pool.query(
      `INSERT INTO student_labels (teacher_id, student_id, label) VALUES ($1, $2, $3)
       ON CONFLICT (teacher_id, student_id) DO UPDATE SET label = EXCLUDED.label`, [teacherId, studentId, label]);
  } else {
    await pool.query("DELETE FROM student_labels WHERE teacher_id = $1 AND student_id = $2", [teacherId, studentId]);
  }
  return { label: label || null };
}
