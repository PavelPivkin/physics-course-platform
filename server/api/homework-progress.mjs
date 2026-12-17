import { parseHomeworkAttemptContext } from "../../src/lib/groups/homework-context.ts";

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
