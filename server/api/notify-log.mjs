/** Журнал бот-уведомлений: одна запись на пользователя, тип, день и предмет. */

export async function claimNotification(pool, { userId, kind, day, subjectId = "" }) {
  const logged = await pool.query(
    "INSERT INTO notification_log (user_id, kind, day, subject_id) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING 1",
    [userId, kind, day, subjectId],
  );
  return Boolean(logged.rowCount);
}

export async function releaseNotification(pool, { userId, kind, day, subjectId = "" }) {
  await pool.query(
    "DELETE FROM notification_log WHERE user_id = $1 AND kind = $2 AND day = $3 AND subject_id = $4",
    [userId, kind, day, subjectId],
  );
}
