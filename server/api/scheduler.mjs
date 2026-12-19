import { addDays, dateKey, isoWeekKey } from "../../src/lib/gamification/dates.ts";
import { normalizeState } from "../../src/lib/gamification/economy.ts";
import { sendHomeworkDueReminders } from "./assignments.mjs";
import { battleDueSoon, expireBattles } from "./battles.mjs";
import { sendBotMessage } from "./bots.mjs";
import { escapeMarkdown, siteLink } from "./bot-text.mjs";
import { withTransaction } from "./db.mjs";
import { reminderKind, reminderText, settleLeagueGroup } from "./logic.mjs";
import { claimNotification, releaseNotification } from "./notify-log.mjs";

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
    const claimed = await claimNotification(pool, { userId: row.id, kind, day: today });
    if (!claimed) continue;
    const target = row.notify_channel === "max" ? row.max_user_id : row.telegram_user_id;
    try {
      const delivered = target ? await send(config, row.notify_channel, target, reminderText(kind, state.progress.currentStreak, config)) : false;
      if (delivered) sent += 1;
      else await releaseNotification(pool, { userId: row.id, kind, day: today });
    } catch {
      // Бот заблокирован или временная ошибка: повторим на следующем тике.
      await releaseNotification(pool, { userId: row.id, kind, day: today });
    }
  }
  return sent;
}

/** Напоминание о Борьбе умов: на ход остаётся не больше 6 часов. Один раз на игрока и матч. */
export async function sendBattleReminders(pool, config, now = new Date(), send = sendBotMessage) {
  const due = await battleDueSoon(pool, { now, withinHours: 6 });
  const day = dateKey(now);
  let sent = 0;
  for (const item of due) {
    const target = await pool.query(
      "SELECT notify_channel, notify_enabled, max_user_id, telegram_user_id FROM users WHERE id = $1",
      [item.userId],
    );
    const row = target.rows[0];
    if (!row?.notify_enabled || !row.notify_channel) continue;
    const claim = { userId: item.userId, kind: "battle_due", day, subjectId: item.battleId };
    if (!(await claimNotification(pool, claim))) continue;
    const chat = row.notify_channel === "max" ? row.max_user_id : row.telegram_user_id;
    try {
      const hours = Math.max(1, Math.round((item.deadlineAt.getTime() - now.getTime()) / 3_600_000));
      const delivered = chat
        ? await send(config, row.notify_channel, chat, `Борьба умов с ${escapeMarkdown(item.opponent)}: твой ход, на него осталось около ${hours} ч. Иначе засчитаем техническое поражение. Открой ${siteLink(config, `/battle/play/?id=${encodeURIComponent(item.battleId)}`, "матч")}.`)
        : false;
      if (delivered) sent += 1;
      else await releaseNotification(pool, claim);
    } catch {
      await releaseNotification(pool, claim);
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

async function notifyUser(pool, config, userId, text) {
  const { rows } = await pool.query("SELECT notify_channel, notify_enabled, max_user_id, telegram_user_id FROM users WHERE id = $1", [userId]);
  const row = rows[0];
  if (!row?.notify_enabled || !row.notify_channel) return;
  const target = row.notify_channel === "max" ? row.max_user_id : row.telegram_user_id;
  if (target) await sendBotMessage(config, row.notify_channel, target, text).catch(() => false);
}

export function startScheduler(pool, config, log) {
  if (!config.scheduler.enabled) return () => {};
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const reminders = await sendStreakReminders(pool, config);
      const homework = await sendHomeworkDueReminders(pool, config);
      const battleReminders = await sendBattleReminders(pool, config);
      const battlesClosed = await expireBattles(pool, { notify: (userId, text) => notifyUser(pool, config, userId, text), config });
      const promoted = await settleLeagues(pool);
      await expireDuelsAndSessions(pool);
      if (reminders || homework || promoted || battleReminders || battlesClosed) log.info({ reminders, homework, battleReminders, battlesClosed, leagueChanges: promoted }, "scheduler tick");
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
