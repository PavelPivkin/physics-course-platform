import { addDays, dateKey, isoWeekKey } from "../../src/lib/gamification/dates.ts";
import { normalizeState } from "../../src/lib/gamification/economy.ts";
import { sendBotMessage } from "./bots.mjs";
import { withTransaction } from "./db.mjs";
import { reminderKind, reminderText, settleLeagueGroup } from "./logic.mjs";

/** Планировщик: напоминания о серии через ботов, итоги недельных лиг, закрытие просроченных дуэлей. */

export async function sendStreakReminders(pool, config, now = new Date(), send = sendBotMessage) {
  const today = dateKey(now);
  const yesterday = addDays(today, -1);
  const window = { from: config.scheduler.reminderFromHour, to: config.scheduler.reminderToHour };
  const candidates = await pool.query(
    `SELECT u.id, u.notify_channel, u.max_user_id, u.telegram_user_id, ps.state
       FROM users u JOIN player_state ps ON ps.user_id = u.id
      WHERE u.notify_enabled AND u.notify_channel IS NOT NULL
        AND ps.state->'progress'->>'lastCompletedOn' = $1`,
    [yesterday],
  );
  let sent = 0;
  for (const row of candidates.rows) {
    const state = normalizeState(row.state, now);
    const kind = reminderKind(state, today, now.getHours(), window);
    if (!kind) continue;
    const logged = await pool.query(
      "INSERT INTO notification_log (user_id, kind, day) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING 1",
      [row.id, kind, today],
    );
    if (!logged.rowCount) continue;
    const target = row.notify_channel === "max" ? row.max_user_id : row.telegram_user_id;
    try {
      const delivered = target ? await send(config, row.notify_channel, target, reminderText(kind, state.progress.currentStreak)) : false;
      if (delivered) sent += 1;
      else await pool.query("DELETE FROM notification_log WHERE user_id = $1 AND kind = $2 AND day = $3", [row.id, kind, today]);
    } catch {
      // Бот заблокирован или временная ошибка: повторим на следующем тике.
      await pool.query("DELETE FROM notification_log WHERE user_id = $1 AND kind = $2 AND day = $3", [row.id, kind, today]);
    }
  }
  return sent;
}

/** Подводит итоги всех прошедших недель: повышения и понижения по группам. */
export async function settleLeagues(pool, now = new Date()) {
  const currentWeek = isoWeekKey(dateKey(now));
  const weeks = await pool.query("SELECT DISTINCT week_key FROM weekly_leagues WHERE NOT settled AND week_key < $1 ORDER BY week_key", [currentWeek]);
  let changed = 0;
  for (const { week_key: weekKey } of weeks.rows) {
    await withTransaction(pool, async (client) => {
      const members = await client.query(
        "SELECT user_id, tier, group_no, impulse FROM weekly_leagues WHERE week_key = $1 AND NOT settled FOR UPDATE",
        [weekKey],
      );
      const groups = new Map();
      for (const row of members.rows) {
        const key = `${row.tier}:${row.group_no}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({ userId: row.user_id, tier: row.tier, impulse: row.impulse });
      }
      for (const group of groups.values()) {
        for (const change of settleLeagueGroup(group)) {
          if (change.to !== change.from) {
            await client.query("UPDATE users SET league_tier = $2 WHERE id = $1", [change.userId, change.to]);
            changed += 1;
          }
        }
      }
      await client.query("UPDATE weekly_leagues SET settled = true WHERE week_key = $1", [weekKey]);
    });
  }
  return changed;
}

export async function expireDuelsAndSessions(pool) {
  await pool.query("UPDATE duels SET status = 'expired' WHERE status = 'open' AND expires_at < now()");
  await pool.query("DELETE FROM bot_login_sessions WHERE expires_at < now() - interval '1 day'");
  await pool.query("DELETE FROM bot_link_tokens WHERE expires_at < now() - interval '1 day'");
  await pool.query("DELETE FROM sessions WHERE expires_at < now()");
}

export function startScheduler(pool, config, log) {
  if (!config.scheduler.enabled) return () => {};
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const reminders = await sendStreakReminders(pool, config);
      const promoted = await settleLeagues(pool);
      await expireDuelsAndSessions(pool);
      if (reminders || promoted) log.info({ reminders, leagueChanges: promoted }, "scheduler tick");
    } catch (error) {
      log.error(error, "scheduler tick failed");
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, config.scheduler.tickMinutes * 60_000);
  timer.unref();
  tick();
  return () => clearInterval(timer);
}
