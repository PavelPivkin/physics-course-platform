import {
  aggregateGroupOge,
  parentOgeSnapshot,
  projectStudentOge,
  summarizeStudent,
} from "../../src/lib/oge/project.ts";
import { ApiError } from "./service.mjs";
import { requireStudent } from "./students.mjs";
import { requireGroupTeacher } from "./groups.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function userIdParam(id) {
  if (!UUID.test(String(id))) throw new ApiError(400, "Некорректный ученик");
  return String(id);
}

function asAttempt(row) {
  return {
    questionId: row.question_id,
    correct: Boolean(row.correct),
    score: Number(row.score) || 0,
    maxScore: Number(row.max_score) || 1,
    firstTry: Boolean(row.first_try),
    skipped: Boolean(row.skipped),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

async function attemptsByUser(pool, userIds) {
  const map = new Map(userIds.map((id) => [id, []]));
  if (!userIds.length) return map;
  const { rows } = await pool.query(
    `SELECT user_id, question_id, correct, score, max_score, first_try, skipped, created_at
       FROM skill_attempts WHERE user_id = ANY($1::uuid[]) ORDER BY created_at`,
    [userIds],
  );
  for (const row of rows) map.get(row.user_id)?.push(asAttempt(row));
  return map;
}

async function homeworkByUser(pool, userIds, groupId) {
  const map = new Map(userIds.map((id) => [id, []]));
  if (!userIds.length) return map;
  const { rows } = groupId
    ? await pool.query(
      `SELECT ap.user_id, ai.source_id
         FROM assignment_progress ap
         JOIN assignment_items ai ON ai.id = ap.item_id
         JOIN assignments a ON a.id = ap.assignment_id
        WHERE a.group_id = $1 AND ap.user_id = ANY($2::uuid[])
          AND ap.status = 'confirmed' AND a.status IN ('published', 'closed')
          AND ai.source_kind IN ('question', 'board_task')`,
      [groupId, userIds],
    )
    : await pool.query(
      `SELECT ap.user_id, ai.source_id
         FROM assignment_progress ap
         JOIN assignment_items ai ON ai.id = ap.item_id
         JOIN assignments a ON a.id = ap.assignment_id
        WHERE ap.user_id = ANY($1::uuid[])
          AND ap.status = 'confirmed' AND a.status IN ('published', 'closed')
          AND ai.source_kind IN ('question', 'board_task')`,
      [userIds],
    );
  for (const row of rows) map.get(row.user_id)?.push({ sourceId: row.source_id });
  return map;
}

async function groupStudents(pool, groupId) {
  const { rows } = await pool.query(
    `SELECT m.user_id, m.label, u.display_name
       FROM group_members m JOIN users u ON u.id = m.user_id
      WHERE m.group_id = $1 AND m.role = 'student' AND m.left_at IS NULL
      ORDER BY m.joined_at`,
    [groupId],
  );
  return rows;
}

function projectOf(userId, attempts, homework, now) {
  return projectStudentOge(attempts.get(userId) ?? [], homework.get(userId) ?? [], now);
}

/** Сводка группы: 22 номера и короткие строки учеников. Только преподаватель этой группы. */
export async function groupOgeProgress(pool, teacherId, groupId) {
  const group = await requireGroupTeacher(pool, teacherId, groupId, { allowArchived: true });
  const students = await groupStudents(pool, group.id);
  const ids = students.map((row) => row.user_id);
  const now = new Date();
  const [attempts, homework] = await Promise.all([attemptsByUser(pool, ids), homeworkByUser(pool, ids, group.id)]);
  const projections = students.map((row) => projectOf(row.user_id, attempts, homework, now));
  return {
    tasks: aggregateGroupOge(projections),
    students: students.map((row, index) => summarizeStudent(row.user_id, row.display_name, row.label ?? null, projections[index])),
  };
}

/** Разбор одного ученика группы по номерам бланка. */
export async function studentOgeProgress(pool, teacherId, groupId, studentId) {
  const group = await requireGroupTeacher(pool, teacherId, groupId, { allowArchived: true });
  const id = userIdParam(studentId);
  const { rows } = await pool.query(
    `SELECT m.user_id, m.label, u.display_name
       FROM group_members m JOIN users u ON u.id = m.user_id
      WHERE m.group_id = $1 AND m.user_id = $2 AND m.role = 'student' AND m.left_at IS NULL`,
    [group.id, id],
  );
  if (!rows[0]) throw new ApiError(404, "Ученик не найден в группе");
  const now = new Date();
  const [attempts, homework] = await Promise.all([attemptsByUser(pool, [id]), homeworkByUser(pool, [id], group.id)]);
  const projection = projectOf(id, attempts, homework, now);
  return {
    student: summarizeStudent(id, rows[0].display_name, rows[0].label ?? null, projection),
    tasks: projection.tasks,
  };
}

/** Родительский снимок: отметка и стабильность без номеров бланка. */
export async function myOgeReport(pool, userId) {
  const now = new Date();
  const [attempts, homework] = await Promise.all([attemptsByUser(pool, [userId]), homeworkByUser(pool, [userId])]);
  return parentOgeSnapshot(projectOf(userId, attempts, homework, now));
}

/** Личный разбор из списка учеников, включая практику и ДЗ вне групп. */
export async function rosterStudentOgeProgress(pool, teacherId, studentId) {
  const student = await requireStudent(pool, teacherId, studentId);
  const [attempts, homework] = await Promise.all([attemptsByUser(pool, [student.id]), homeworkByUser(pool, [student.id])]);
  const projection = projectOf(student.id, attempts, homework, new Date());
  return {
    student: summarizeStudent(student.id, student.display_name, student.label ?? null, projection),
    tasks: projection.tasks,
  };
}
