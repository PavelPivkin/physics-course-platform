import { bankItemToBoardTask } from "../../src/lib/bank/convert.ts";
import { parseHomeworkAttemptContext } from "../../src/lib/groups/homework-context.ts";
import { normalizeTaskSolutionData, validateTaskSolution } from "../../src/scripts/physics/task-solution-model.ts";
import { createTaskDocument } from "../../src/scripts/physics/task-scenes.ts";
import { requireStudentHomeworkBoardItem } from "./assignments.mjs";
import { getBoardTask, sceneOf } from "./bank-cache.mjs";
import { getBankTaskMeta } from "./bank.mjs";
import { withTransaction } from "./db.mjs";
import { ApiError } from "./service.mjs";

/**
 * Верный авто-ответ с контекстом `homework:{assignmentId}:{itemId}` сразу подтверждает пункт.
 * Чужой контекст, чужой получатель и не-auto пункты молча игнорируются.
 */
export async function confirmHomeworkFromAttempt(client, userId, context) {
  const parsed = parseHomeworkAttemptContext(context);
  if (!parsed) return false;
  const { rows } = await client.query(
    `SELECT i.id, i.assignment_id, a.status, a.group_id, a.student_id
       FROM assignment_items i
       JOIN assignments a ON a.id = i.assignment_id
      WHERE i.id = $1 AND i.assignment_id = $2 AND i.mode = 'auto'`,
    [parsed.itemId, parsed.assignmentId],
  );
  const item = rows[0];
  if (!item || item.status !== "published") return false;
  if (item.student_id && item.student_id !== userId) return false;
  if (!item.student_id) {
    const member = await client.query(
      `SELECT 1 FROM group_members
        WHERE group_id = $1 AND user_id = $2 AND role = 'student' AND left_at IS NULL`,
      [item.group_id, userId],
    );
    if (!member.rowCount) return false;
  }
  await client.query(
    `INSERT INTO assignment_progress (assignment_id, user_id, item_id, status, submitted_at, reviewed_at)
     VALUES ($1, $2, $3, 'confirmed', now(), now())
     ON CONFLICT (assignment_id, user_id, item_id)
     DO UPDATE SET
       status = 'confirmed',
       submitted_at = COALESCE(assignment_progress.submitted_at, now()),
       reviewed_at = now(),
       review_note = NULL
     WHERE assignment_progress.status IS DISTINCT FROM 'confirmed'`,
    [item.assignment_id, userId, item.id],
  );
  return true;
}

function guidedSolutionFromDocument(document) {
  const objects = Array.isArray(document?.objects) ? document.objects : [];
  const template = objects.find((object) => object?.kind === "solution-template" && object.solution?.mode === "guided");
  return template ? normalizeTaskSolutionData(template.solution) : null;
}

async function canonicalSolution(client, taskId) {
  const meta = await getBankTaskMeta(client, taskId);
  const task = meta?.item ? bankItemToBoardTask(meta.item) : getBoardTask(taskId);
  const savedScene = meta?.scene ?? sceneOf(taskId);
  if (!savedScene && !task?.scene) return null;
  const document = createTaskDocument(taskId, {
    mode: "guided",
    scene: savedScene,
    statement: task?.statement,
    title: task?.title,
    sceneKind: task?.scene,
  });
  return guidedSolutionFromDocument(document);
}

function solutionAgainstCanonical(student, canonical) {
  return normalizeTaskSolutionData({
    ...student,
    mode: "guided",
    expected: canonical.expected,
    blocks: canonical.blocks,
    solutionSteps: canonical.solutionSteps,
  });
}

async function markHomeworkConfirmed(client, assignmentId, userId, itemId) {
  await client.query(
    `INSERT INTO assignment_progress (assignment_id, user_id, item_id, status, submitted_at, reviewed_at)
     VALUES ($1, $2, $3, 'confirmed', now(), now())
     ON CONFLICT (assignment_id, user_id, item_id)
     DO UPDATE SET
       status = 'confirmed',
       submitted_at = COALESCE(assignment_progress.submitted_at, now()),
       reviewed_at = now(),
       review_note = NULL
     WHERE assignment_progress.status IS DISTINCT FROM 'confirmed'`,
    [assignmentId, userId, itemId],
  );
}

/** Сервер сам читает сохранённую доску пункта и принимает его только при полном верном решении. */
export async function confirmHomeworkFromBoard(pool, userId, assignmentId, itemId) {
  return withTransaction(pool, async (client) => {
    const { assignment, item } = await requireStudentHomeworkBoardItem(client, userId, assignmentId, itemId);
    const current = await client.query(
      `SELECT status FROM assignment_progress
        WHERE assignment_id = $1 AND user_id = $2 AND item_id = $3`,
      [assignment.id, userId, item.id],
    );
    if (current.rows[0]?.status === "confirmed") return { ok: true, status: "confirmed", complete: true };
    const board = await client.query(
      `SELECT document FROM boards
        WHERE owner_id = $1 AND assignment_item_id = $2 AND deleted_at IS NULL`,
      [userId, item.id],
    );
    if (!board.rows[0]) throw new ApiError(409, "Сначала откройте задачу на доске");
    const student = guidedSolutionFromDocument(board.rows[0].document);
    const canonical = await canonicalSolution(client, item.source_id);
    if (!student || !canonical) throw new ApiError(409, "На доске нет проверяемого решения");
    const result = validateTaskSolution(solutionAgainstCanonical(student, canonical));
    if (!result.complete) return { ok: false, status: current.rows[0]?.status ?? "open", complete: false };
    await markHomeworkConfirmed(client, assignment.id, userId, item.id);
    return { ok: true, status: "confirmed", complete: true };
  });
}
