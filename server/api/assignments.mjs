import { getBoardTask, getQuestion } from "./bank-cache.mjs";
import { dateKey } from "../../src/lib/gamification/dates.ts";
import {
  defaultModeForSource,
  describeHomeworkSource,
  HOMEWORK_DUE_KIND,
  HOMEWORK_PUBLISHED_KIND,
  shouldSendHomeworkDue,
  sortHomeworkDraftItems,
} from "../../src/lib/groups/homework.ts";
import { sendBotMessage } from "./bots.mjs";
import { escapeMarkdown, siteLink } from "./bot-text.mjs";
import { withTransaction } from "./db.mjs";
import { requireGroupMember, requireGroupTeacher } from "./groups.mjs";
import { claimNotification, releaseNotification } from "./notify-log.mjs";
import { requireStudent } from "./students.mjs";
import { ApiError } from "./service.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOURCE_KINDS = ["question", "board_task", "offline"];
const MAX_ITEMS = 40;

function assignmentId(id) {
  if (!UUID.test(String(id))) throw new ApiError(400, "Некорректная домашняя работа");
  return String(id);
}

function itemId(id) {
  if (!UUID.test(String(id))) throw new ApiError(400, "Некорректный пункт работы");
  return String(id);
}

/** Ученик-получатель опубликованной работы и пункт board_guided. */
export async function requireStudentHomeworkBoardItem(client, userId, assignmentIdValue, itemIdValue) {
  const { assignment, group } = await loadAssignment(client, userId, assignmentIdValue);
  if (group.member_role !== "student") throw new ApiError(403, "Решать задачу может только ученик");
  if (assignment.status !== "published") throw new ApiError(409, "Работа сейчас не принимает решение");
  const { rows } = await client.query(
    "SELECT * FROM assignment_items WHERE id = $1 AND assignment_id = $2", [itemId(itemIdValue), assignment.id]);
  const item = rows[0];
  if (!item) throw new ApiError(404, "Пункт не найден");
  if (item.mode !== "board_guided") throw new ApiError(400, "Этот пункт решается не на доске");
  return { assignment, item };
}

function cleanTitle(value) {
  const title = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!title) throw new ApiError(400, "Укажите название работы");
  if (title.length > 80) throw new ApiError(400, "Название не длиннее 80 символов");
  return title;
}

function parseDueAt(value) {
  if (value === null || value === undefined || value === "") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new ApiError(400, "Некорректный срок сдачи");
  return date;
}

function cleanReviewNote(value) {
  const note = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!note) throw new ApiError(400, "Напишите, что поправить");
  if (note.length > 400) throw new ApiError(400, "Пояснение не длиннее 400 символов");
  return note;
}

function hiddenFromStudent(group, assignment) {
  return group.member_role === "student" && (group.archived_at || assignment.status === "draft");
}

async function loadAssignment(client, userId, id) {
  assignmentId(id);
  const { rows } = await client.query("SELECT * FROM assignments WHERE id = $1", [id]);
  if (!rows[0]) throw new ApiError(404, "Работа не найдена или доступ закрыт");
  const row = rows[0];
  let group;
  if (row.student_id) {
    if (userId === row.created_by) {
      await requireStudent(client, userId, row.student_id);
      group = { member_role: "teacher", archived_at: null };
    } else if (userId === row.student_id) {
      group = { member_role: "student", archived_at: null };
    } else {
      throw new ApiError(404, "Работа не найдена или доступ закрыт");
    }
  } else {
    group = await requireGroupMember(client, userId, row.group_id);
  }
  if (hiddenFromStudent(group, rows[0])) throw new ApiError(404, "Работа не найдена или доступ закрыт");
  return { assignment: rows[0], group };
}

async function loadItems(client, id) {
  const { rows } = await client.query(
    "SELECT * FROM assignment_items WHERE assignment_id = $1 ORDER BY position, id", [id]);
  return rows;
}

function presentItem(row, progress) {
  const extra = describeHomeworkSource({ sourceKind: row.source_kind, sourceId: row.source_id });
  return {
    id: row.id,
    position: row.position,
    sourceKind: row.source_kind,
    sourceId: row.source_id,
    sourceRevision: row.source_revision,
    mode: row.mode,
    required: row.required,
    points: row.points,
    title: extra.title,
    statement: extra.statement,
    formatId: extra.formatId,
    questionKind: extra.questionKind,
    status: progress?.status ?? "open",
    reviewNote: progress?.status === "returned" && progress.review_note ? progress.review_note : null,
  };
}

function presentAssignment(row, items, extra = {}) {
  return {
    id: row.id,
    groupId: row.group_id,
    studentId: row.student_id ?? null,
    title: row.title,
    status: row.status,
    dueAt: row.due_at,
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    items: items.map((item) => presentItem(item, extra.progressByItem?.get(item.id))),
    itemCount: items.length,
    ...extra.summary,
  };
}

async function progressMap(client, assignmentId, userId) {
  const { rows } = await client.query(
    "SELECT item_id, status, review_note FROM assignment_progress WHERE assignment_id = $1 AND user_id = $2",
    [assignmentId, userId],
  );
  return new Map(rows.map((row) => [row.item_id, row]));
}

function isComplete(items, progress) {
  return items.filter((item) => item.required).every((item) => progress.get(item.id)?.status === "confirmed");
}

function summaryFor(items, progress) {
  const required = items.filter((item) => item.required);
  const confirmed = required.filter((item) => progress.get(item.id)?.status === "confirmed").length;
  return {
    requiredCount: required.length,
    confirmedCount: confirmed,
    completed: required.length > 0 && confirmed === required.length,
  };
}

function homeworkLink(config, id) {
  return siteLink(config, `/homework/?id=${encodeURIComponent(id)}`, "домашнюю работу");
}

function duePhrase(dueAt) {
  if (!dueAt) return "";
  const text = new Date(dueAt).toLocaleString("ru", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  return ` Срок — ${text}.`;
}

function publishedText(config, assignment) {
  return `Новая домашняя работа: «${escapeMarkdown(assignment.title)}».${duePhrase(assignment.due_at)} Открой ${homeworkLink(config, assignment.id)}.`;
}

function dueText(config, assignment) {
  return `Завтра срок сдачи домашней работы «${escapeMarkdown(assignment.title)}». Ещё не все обязательные пункты закрыты — загляни в ${homeworkLink(config, assignment.id)}.`;
}

async function notificationRecipients(pool, assignment) {
  const { rows } = await pool.query(
    `SELECT u.id, u.notify_channel, u.max_user_id, u.telegram_user_id FROM users u
      WHERE u.notify_enabled AND u.notify_channel IS NOT NULL
        AND (($2::uuid IS NOT NULL AND u.id = $2) OR ($2::uuid IS NULL AND EXISTS (
          SELECT 1 FROM group_members m WHERE m.user_id = u.id AND m.group_id = $1
            AND m.role = 'student' AND m.left_at IS NULL)))`,
    [assignment.group_id, assignment.student_id ?? null]);
  return rows;
}

async function notifyStudents(pool, config, assignment, kind, text, send, now = new Date()) {
  const rows = await notificationRecipients(pool, assignment);
  const day = dateKey(now);
  let sent = 0;
  for (const row of rows) {
    const claimed = await claimNotification(pool, { userId: row.id, kind, day, subjectId: assignment.id });
    if (!claimed) continue;
    const target = row.notify_channel === "max" ? row.max_user_id : row.telegram_user_id;
    try {
      const delivered = target ? await send(config, row.notify_channel, target, text) : false;
      if (delivered) sent += 1;
      else await releaseNotification(pool, { userId: row.id, kind, day, subjectId: assignment.id });
    } catch {
      await releaseNotification(pool, { userId: row.id, kind, day, subjectId: assignment.id });
    }
  }
  return sent;
}

function validateSource(kind, sourceId) {
  if (kind === "question") {
    if (!getQuestion(sourceId)) throw new ApiError(400, "Такого вопроса в банке нет");
    return;
  }
  if (kind === "board_task") {
    if (!getBoardTask(sourceId)) throw new ApiError(400, "Такой задачи на доске нет");
    return;
  }
  if (!sourceId.trim()) throw new ApiError(400, "Опишите офлайн-пункт");
}

function normalizeItems(raw) {
  if (!Array.isArray(raw)) throw new ApiError(400, "Нужен список пунктов");
  if (raw.length > MAX_ITEMS) throw new ApiError(400, `В работе не больше ${MAX_ITEMS} пунктов`);
  const prepared = raw.map((item) => {
    const sourceKind = item?.sourceKind;
    if (!SOURCE_KINDS.includes(sourceKind)) throw new ApiError(400, "Неизвестный тип пункта");
    const sourceId = String(item?.sourceId ?? "").trim().replace(/\s+/g, " ");
    if (sourceId.length < 1 || sourceId.length > 300) throw new ApiError(400, "Некорректный источник пункта");
    validateSource(sourceKind, sourceId);
    const mode = item?.mode ?? defaultModeForSource(sourceKind);
    if (mode !== defaultModeForSource(sourceKind)) throw new ApiError(400, "Режим пункта не совпадает с типом задания");
    if (item?.required !== undefined && typeof item.required !== "boolean") throw new ApiError(400, "Некорректная обязательность пункта");
    const points = item?.points === undefined ? 1 : Number(item.points);
    if (!Number.isInteger(points) || points < 0 || points > 100) throw new ApiError(400, "Баллы пункта — целое число от 0 до 100");
    const sourceRevision = item?.sourceRevision === undefined ? describeRevision(sourceKind, sourceId) : Number(item.sourceRevision);
    if (!Number.isInteger(sourceRevision) || sourceRevision < 1) throw new ApiError(400, "Некорректная ревизия пункта");
    return { sourceKind, sourceId, sourceRevision, mode, required: item?.required !== false, points };
  });
  return sortHomeworkDraftItems(prepared);
}

function describeRevision(kind, sourceId) {
  if (kind === "question") return getQuestion(sourceId)?.revision ?? 1;
  if (kind === "board_task") return getBoardTask(sourceId)?.revision ?? 1;
  return 1;
}

async function replaceItems(client, id, items) {
  await client.query("DELETE FROM assignment_items WHERE assignment_id = $1", [id]);
  for (const [index, item] of items.entries()) {
    await client.query(
      `INSERT INTO assignment_items
         (assignment_id, position, source_kind, source_id, source_revision, mode, required, points)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, index, item.sourceKind, item.sourceId, item.sourceRevision, item.mode, item.required, item.points],
    );
  }
}

export async function listAssignments(pool, userId, groupIdValue) {
  const group = await requireGroupMember(pool, userId, groupIdValue);
  if (group.member_role === "student" && group.archived_at) throw new ApiError(404, "Группа не найдена или доступ закрыт");
  const { rows } = await pool.query(
    `SELECT a.*,
        (SELECT count(*)::int FROM assignment_items i WHERE i.assignment_id = a.id) AS item_count
       FROM assignments a WHERE a.group_id = $1
       ${group.member_role === "student" ? "AND a.status <> 'draft'" : ""}
      ORDER BY a.status = 'draft' DESC, a.created_at DESC`,
    [group.id],
  );
  const result = [];
  for (const row of rows) {
    const items = await loadItems(pool, row.id);
    const progress = group.member_role === "student" ? await progressMap(pool, row.id, userId) : new Map();
    const mine = group.member_role === "student" ? summaryFor(items, progress) : undefined;
    result.push({
      id: row.id,
      groupId: row.group_id,
      studentId: row.student_id ?? null,
      title: row.title,
      status: row.status,
      dueAt: row.due_at,
      publishedAt: row.published_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      itemCount: row.item_count,
      ...(mine ? { myConfirmedCount: mine.confirmedCount, myRequiredCount: mine.requiredCount, myCompleted: mine.completed } : {}),
    });
  }
  return result;
}

export async function createAssignment(pool, userId, groupIdValue, input) {
  const title = cleanTitle(input.title);
  const dueAt = parseDueAt(input.dueAt);
  const id = await withTransaction(pool, async (client) => {
    const group = await requireGroupTeacher(client, userId, groupIdValue);
    const { rows } = await client.query(
      `INSERT INTO assignments (group_id, created_by, title, due_at) VALUES ($1,$2,$3,$4) RETURNING id`,
      [group.id, userId, title, dueAt],
    );
    return rows[0].id;
  });
  return getAssignment(pool, userId, id);
}

export async function getAssignment(pool, userId, id) {
  const { assignment, group } = await loadAssignment(pool, userId, id);
  const items = await loadItems(pool, assignment.id);
  const progress = group.member_role === "student" ? await progressMap(pool, assignment.id, userId) : new Map();
  return presentAssignment(assignment, items, {
    progressByItem: progress,
    summary: group.member_role === "student" ? { myCompleted: isComplete(items, progress) } : {},
  });
}

export async function updateAssignment(pool, userId, id, input) {
  await withTransaction(pool, async (client) => {
    const { assignment, group } = await loadAssignment(client, userId, id);
    if (group.member_role !== "teacher") throw new ApiError(403, "Это действие доступно только преподавателю");
    if (group.archived_at && input.status !== undefined) throw new ApiError(409, "Группа в архиве");
    if (input.title !== undefined) {
      if (assignment.status !== "draft") throw new ApiError(409, "После публикации название уже не меняем");
      await client.query("UPDATE assignments SET title = $2, updated_at = now() WHERE id = $1", [id, cleanTitle(input.title)]);
    }
    if (input.dueAt !== undefined) {
      if (assignment.status === "closed") throw new ApiError(409, "Закрытую работу уже не двигаем");
      await client.query("UPDATE assignments SET due_at = $2, updated_at = now() WHERE id = $1", [id, parseDueAt(input.dueAt)]);
    }
    if (input.status !== undefined) {
      if (input.status !== "closed") throw new ApiError(400, "Работу можно только закрыть");
      if (assignment.status !== "published") throw new ApiError(409, "Закрыть можно только опубликованную работу");
      await client.query("UPDATE assignments SET status = 'closed', updated_at = now() WHERE id = $1", [id]);
    }
  });
  return getAssignment(pool, userId, id);
}

export async function setAssignmentItems(pool, userId, id, input) {
  const items = normalizeItems(input.items);
  await withTransaction(pool, async (client) => {
    const { assignment, group } = await loadAssignment(client, userId, id);
    if (group.member_role !== "teacher") throw new ApiError(403, "Это действие доступно только преподавателю");
    if (assignment.status !== "draft") throw new ApiError(409, "После публикации состав пунктов уже не меняется");
    await replaceItems(client, assignment.id, items);
    await client.query("UPDATE assignments SET updated_at = now() WHERE id = $1", [assignment.id]);
  });
  return getAssignment(pool, userId, id);
}

export async function publishAssignment(pool, config, userId, id, send) {
  const published = await withTransaction(pool, async (client) => {
    const { assignment, group } = await loadAssignment(client, userId, id);
    if (group.member_role !== "teacher") throw new ApiError(403, "Это действие доступно только преподавателю");
    if (group.archived_at) throw new ApiError(409, "Группа в архиве");
    if (assignment.status !== "draft") throw new ApiError(409, "Работа уже опубликована");
    const items = await loadItems(client, assignment.id);
    if (!items.length) throw new ApiError(400, "Сначала добавьте хотя бы один пункт");
    const { rows } = await client.query(
      `UPDATE assignments SET status = 'published', published_at = now(), updated_at = now()
        WHERE id = $1 RETURNING *`, [assignment.id]);
    return rows[0];
  });
  try {
    await notifyStudents(pool, config, published, HOMEWORK_PUBLISHED_KIND, publishedText(config, published), send);
  } catch {
    // Рассылка не должна ломать публикацию: нет канала — тихий пропуск, сбой бота — тоже.
  }
  return getAssignment(pool, userId, id);
}

export async function getAssignmentProgress(pool, userId, id) {
  const { assignment, group } = await loadAssignment(pool, userId, id);
  const items = await loadItems(pool, assignment.id);
  if (group.member_role === "student") {
    const progress = await progressMap(pool, assignment.id, userId);
    return {
      role: "student",
      completed: isComplete(items, progress),
      items: items.map((item) => presentItem(item, progress.get(item.id))),
    };
  }
  const { rows: students } = assignment.student_id ? await pool.query(
    `SELECT u.id AS user_id, u.display_name, l.label FROM users u
       LEFT JOIN student_labels l ON l.student_id = u.id AND l.teacher_id = $2
      WHERE u.id = $1`, [assignment.student_id, assignment.created_by]) : await pool.query(
    `SELECT m.user_id, m.label, u.display_name
       FROM group_members m JOIN users u ON u.id = m.user_id
      WHERE m.group_id = $1 AND m.role = 'student' AND m.left_at IS NULL
      ORDER BY lower(COALESCE(m.label, u.display_name)), m.user_id`,
    [assignment.group_id],
  );
  const { rows: progressRows } = await pool.query(
    "SELECT user_id, item_id, status, review_note, submitted_at, reviewed_at FROM assignment_progress WHERE assignment_id = $1",
    [assignment.id],
  );
  const byUser = new Map();
  for (const row of progressRows) {
    if (!byUser.has(row.user_id)) byUser.set(row.user_id, new Map());
    byUser.get(row.user_id).set(row.item_id, row);
  }
  return {
    role: "teacher",
    items: items.map((item) => presentItem(item)),
    students: students.map((student) => {
      const progress = byUser.get(student.user_id) ?? new Map();
      const summary = summaryFor(items, progress);
      return {
        userId: student.user_id,
        displayName: student.display_name,
        label: student.label,
        completed: summary.completed,
        confirmedCount: summary.confirmedCount,
        requiredCount: summary.requiredCount,
        items: items.map((item) => ({
          itemId: item.id,
          status: progress.get(item.id)?.status ?? "open",
          submittedAt: progress.get(item.id)?.submitted_at ?? null,
          reviewNote: progress.get(item.id)?.status === "returned" ? (progress.get(item.id)?.review_note ?? null) : null,
        })),
      };
    }),
  };
}

export async function submitAssignmentItem(pool, userId, id, itemIdValue) {
  return withTransaction(pool, async (client) => {
    const { assignment, group } = await loadAssignment(client, userId, id);
    if (group.member_role !== "student") throw new ApiError(403, "Сдать пункт может только ученик");
    if (assignment.status !== "published") throw new ApiError(409, "Работа сейчас не принимает сдачу");
    const { rows } = await client.query(
      "SELECT * FROM assignment_items WHERE id = $1 AND assignment_id = $2", [itemId(itemIdValue), assignment.id]);
    const item = rows[0];
    if (!item) throw new ApiError(404, "Пункт не найден");
    if (item.mode === "auto") throw new ApiError(400, "Этот пункт закрывается сам, когда ответ верный");
    if (item.mode === "board_guided") throw new ApiError(400, "Этот пункт закрывается верным решением на доске");
    const { rows: updated } = await client.query(
      `INSERT INTO assignment_progress (assignment_id, user_id, item_id, status, submitted_at)
       VALUES ($1, $2, $3, 'submitted', now())
       ON CONFLICT (assignment_id, user_id, item_id)
       DO UPDATE SET status = 'submitted', submitted_at = now(), reviewed_at = NULL, reviewed_by = NULL, review_note = NULL
         WHERE assignment_progress.status IN ('open', 'returned')
       RETURNING status`,
      [assignment.id, userId, item.id],
    );
    if (!updated[0]) throw new ApiError(409, "Этот пункт уже сдан или принят");
    return { ok: true, status: updated[0].status };
  });
}

export async function reviewAssignmentItem(pool, userId, id, itemIdValue, input) {
  const action = input?.action;
  if (action !== "confirm" && action !== "return") throw new ApiError(400, "Можно подтвердить или вернуть пункт");
  const targetId = String(input?.userId ?? "");
  if (!UUID.test(targetId)) throw new ApiError(400, "Некорректный ученик");
  return withTransaction(pool, async (client) => {
    const { assignment, group } = await loadAssignment(client, userId, id);
    if (group.member_role !== "teacher") throw new ApiError(403, "Это действие доступно только преподавателю");
    if (assignment.student_id && targetId !== assignment.student_id) throw new ApiError(404, "Ученик не является получателем работы");
    const { rows } = await client.query(
      "SELECT * FROM assignment_items WHERE id = $1 AND assignment_id = $2", [itemId(itemIdValue), assignment.id]);
    const item = rows[0];
    if (!item) throw new ApiError(404, "Пункт не найден");
    if (item.mode === "auto") throw new ApiError(400, "Авто-пункт подтверждается верным ответом");
    if (item.mode === "board_guided") throw new ApiError(400, "Пункт на доске подтверждается верным решением");
    const next = action === "confirm" ? "confirmed" : "returned";
    const note = action === "return" ? cleanReviewNote(input?.note) : null;
    const { rows: updated } = await client.query(
      `UPDATE assignment_progress
          SET status = $5, reviewed_at = now(), reviewed_by = $4, review_note = $6
        WHERE assignment_id = $1 AND user_id = $2 AND item_id = $3 AND status = 'submitted'
        RETURNING status`,
      [assignment.id, targetId, item.id, userId, next, note],
    );
    if (!updated[0]) throw new ApiError(409, "Этот пункт ещё не сдан");
    return { ok: true, status: updated[0].status };
  });
}

export async function sendHomeworkDueReminders(pool, config, now = new Date(), send = sendBotMessage) {
  const window = { from: config.scheduler.reminderFromHour, to: config.scheduler.reminderToHour };
  if (!inWindowNow(now, window)) return 0;
  const { rows } = await pool.query(
    "SELECT * FROM assignments WHERE status = 'published' AND due_at IS NOT NULL",
  );
  const due = rows.filter((row) => shouldSendHomeworkDue({
    dueAt: row.due_at, now, window, completed: false, alreadyLogged: false,
  }));
  let sent = 0;
  for (const assignment of due) {
    const items = await loadItems(pool, assignment.id);
    const students = await notificationRecipients(pool, assignment);
    const { rows: progressRows } = await pool.query(
      "SELECT user_id, item_id, status FROM assignment_progress WHERE assignment_id = $1",
      [assignment.id],
    );
    const byUser = new Map();
    for (const row of progressRows) {
      if (!byUser.has(row.user_id)) byUser.set(row.user_id, new Map());
      byUser.get(row.user_id).set(row.item_id, row);
    }
    const incomplete = students.filter((student) => !isComplete(items, byUser.get(student.id) ?? new Map()));
    const day = dateKey(now);
    for (const row of incomplete) {
      const claimed = await claimNotification(pool, {
        userId: row.id, kind: HOMEWORK_DUE_KIND, day, subjectId: assignment.id,
      });
      if (!claimed) continue;
      const target = row.notify_channel === "max" ? row.max_user_id : row.telegram_user_id;
      try {
        const delivered = target ? await send(config, row.notify_channel, target, dueText(config, assignment)) : false;
        if (delivered) sent += 1;
        else await releaseNotification(pool, { userId: row.id, kind: HOMEWORK_DUE_KIND, day, subjectId: assignment.id });
      } catch {
        await releaseNotification(pool, { userId: row.id, kind: HOMEWORK_DUE_KIND, day, subjectId: assignment.id });
      }
    }
  }
  return sent;
}

function inWindowNow(now, window) {
  return now.getHours() >= window.from && now.getHours() < window.to;
}

/** Личные работы видны только назначившему преподавателю и получателю. */
export async function listStudentAssignments(pool, teacherId, studentId) {
  await requireStudent(pool, teacherId, studentId);
  const { rows } = await pool.query(
    "SELECT * FROM assignments WHERE created_by = $1 AND student_id = $2 ORDER BY status = 'draft' DESC, created_at DESC",
    [teacherId, studentId]);
  return Promise.all(rows.map(async (row) => presentAssignment(row, await loadItems(pool, row.id))));
}

export async function createStudentAssignment(pool, teacherId, studentId, input) {
  await requireStudent(pool, teacherId, studentId);
  const { rows } = await pool.query(
    "INSERT INTO assignments (student_id, created_by, title, due_at) VALUES ($1,$2,$3,$4) RETURNING id",
    [studentId, teacherId, cleanTitle(input.title), parseDueAt(input.dueAt)]);
  return getAssignment(pool, teacherId, rows[0].id);
}

export async function listMyPersonalAssignments(pool, userId) {
  const { rows } = await pool.query(
    "SELECT * FROM assignments WHERE student_id = $1 AND status <> 'draft' ORDER BY created_at DESC", [userId]);
  return Promise.all(rows.map(async (row) => {
    const items = await loadItems(pool, row.id);
    const progress = await progressMap(pool, row.id, userId);
    const summary = summaryFor(items, progress);
    return presentAssignment(row, items, { summary: {
      myConfirmedCount: summary.confirmedCount, myRequiredCount: summary.requiredCount, myCompleted: summary.completed,
    } });
  }));
}
