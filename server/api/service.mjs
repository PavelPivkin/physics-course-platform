import { matchesCreatorMessenger } from "../../src/lib/account/roles.ts";
import { duelQuestionPool, getBankCache } from "./bank-cache.mjs";
import { addDays, dateKey, isoWeekKey } from "../../src/lib/gamification/dates.ts";
import { createInitialState, grantLumens, mergeGuestIntoAccount, normalizeState } from "../../src/lib/gamification/economy.ts";
import { withTransaction } from "./db.mjs";
import { applyGameEvent, ledgerDelta } from "./game.mjs";
import { confirmHomeworkFromAttempt } from "./homework-progress.mjs";
import {
  CHANNEL_LABEL,
  DUEL_QUESTIONS,
  DUEL_TTL_HOURS,
  DUEL_WIN_LUMENS,
  LEAGUE_DEMOTE,
  LEAGUE_GROUP_SIZE,
  LEAGUE_NAMES,
  LEAGUE_PROMOTE,
  pairStreakStep,
  pickLeagueGroup,
  scoreDuelAnswers,
  settleDuel,
} from "./logic.mjs";
import { hashToken, randomFriendCode, randomToken } from "./tokens.mjs";
import { emitUserAccess } from "./live-events.mjs";

/** Слой работы с базой данных. Каждая публичная функция сама открывает нужные транзакции. */

const PROVIDER_COLUMN = { max: "max_user_id", telegram: "telegram_user_id" };
const FRIEND_LIMIT = 100;

function creatorLists(config) {
  return { telegram: config?.creatorTelegramIds ?? [], max: config?.creatorMaxIds ?? [] };
}

async function promoteUserIfCreator(client, userId, channel, providerUserId, config) {
  if (!matchesCreatorMessenger(channel, providerUserId, creatorLists(config))) return;
  await client.query("UPDATE users SET role = 'creator' WHERE id = $1 AND role <> 'creator'", [userId]);
}

/** Выдаёт creator аккаунтам, чей Telegram или MAX id стоит в окружении. Чужих ролей не трогает. */
export async function promoteCreators(pool, config) {
  const lists = creatorLists(config);
  if (!lists.telegram.length && !lists.max.length) return 0;
  const { rowCount } = await pool.query(
    `UPDATE users SET role = 'creator'
      WHERE role <> 'creator' AND role <> 'ai-creator'
        AND (
          (telegram_user_id IS NOT NULL AND telegram_user_id = ANY($1::text[]))
          OR (max_user_id IS NOT NULL AND max_user_id = ANY($2::text[]))
        )`,
    [lists.telegram, lists.max],
  );
  return rowCount;
}

function assertChannel(channel) {
  if (!Object.hasOwn(PROVIDER_COLUMN, channel)) throw new ApiError(400, "Неизвестный мессенджер");
}
const duelSingles = () => getBankCache().singleById;

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/* ---------- Пользователи и состояние ---------- */

async function loadState(client, userId, { lock = false } = {}) {
  const user = await client.query(
    `SELECT u.display_name, u.role, u.max_user_id, u.telegram_user_id,
            s.tier, to_char(s.valid_until, 'YYYY-MM-DD') AS valid_until
       FROM users u LEFT JOIN subscriptions s ON s.user_id = u.id
      WHERE u.id = $1`,
    [userId],
  );
  if (!user.rowCount) throw new ApiError(404, "Пользователь не найден");
  const row = await client.query(`SELECT state, guest_imported FROM player_state WHERE user_id = $1 ${lock ? "FOR UPDATE" : ""}`, [userId]);
  const state = row.rowCount ? normalizeState(row.rows[0].state) : createInitialState();
  const info = user.rows[0];
  state.profile.displayName = info.display_name;
  state.profile.role = info.role;
  state.profile.subscriptionTier = info.tier ?? "free";
  if (info.valid_until) state.profile.subscriptionValidUntil = info.valid_until;
  else delete state.profile.subscriptionValidUntil;
  if (info.max_user_id) state.profile.maxUserId = info.max_user_id;
  if (info.telegram_user_id) state.profile.telegramUserId = info.telegram_user_id;
  return { state, imported: row.rowCount ? row.rows[0].guest_imported : false, exists: Boolean(row.rowCount) };
}

async function saveState(client, userId, state, { imported } = {}) {
  await client.query(
    `INSERT INTO player_state (user_id, state, guest_imported) VALUES ($1, $2, COALESCE($3, false))
     ON CONFLICT (user_id) DO UPDATE
       SET state = EXCLUDED.state,
           guest_imported = CASE WHEN $3 IS NULL THEN player_state.guest_imported ELSE $3 END,
           updated_at = now()`,
    [userId, JSON.stringify(state), imported ?? null],
  );
}

export async function getPlayerState(pool, userId) {
  const client = await pool.connect();
  try {
    return (await loadState(client, userId)).state;
  } finally {
    client.release();
  }
}

export async function getMe(pool, userId) {
  const result = await pool.query(
    `SELECT id, display_name, role, friend_code, league_tier, notify_channel, notify_enabled,
            max_user_id IS NOT NULL AS max_linked, telegram_user_id IS NOT NULL AS telegram_linked
       FROM users WHERE id = $1`,
    [userId],
  );
  if (!result.rowCount) throw new ApiError(404, "Пользователь не найден");
  const row = result.rows[0];
  return {
    id: row.id,
    displayName: row.display_name,
    role: row.role,
    friendCode: row.friend_code,
    leagueTier: row.league_tier,
    notifyChannel: row.notify_channel,
    notifyEnabled: row.notify_enabled,
    linked: { max: row.max_linked, telegram: row.telegram_linked },
  };
}

export async function updateSettings(pool, userId, { displayName, notifyEnabled, notifyChannel }) {
  if (notifyChannel !== undefined) {
    assertChannel(notifyChannel);
    // Уведомления можно слать только в мессенджер, где пользователь уже нажал «Запустить» (то есть привязанный).
    const changed = await pool.query(`UPDATE users SET notify_channel = $2 WHERE id = $1 AND ${PROVIDER_COLUMN[notifyChannel]} IS NOT NULL`, [userId, notifyChannel]);
    if (!changed.rowCount) throw new ApiError(409, `Сначала привяжите ${CHANNEL_LABEL[notifyChannel]}`);
  }
  if (typeof displayName === "string") {
    const clean = displayName.replace(/\s+/g, " ").trim().slice(0, 24);
    if (clean) await pool.query("UPDATE users SET display_name = $2 WHERE id = $1", [userId, clean]);
  }
  if (typeof notifyEnabled === "boolean") await pool.query("UPDATE users SET notify_enabled = $2 WHERE id = $1", [userId, notifyEnabled]);
  return getMe(pool, userId);
}

/* ---------- Вход через бота ---------- */

export async function createLoginSession(pool, config) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + config.loginTtlSeconds * 1000);
  await pool.query("INSERT INTO bot_login_sessions (token_hash, expires_at) VALUES ($1, $2)", [hashToken(token), expiresAt]);
  return { token, expiresAt: expiresAt.toISOString() };
}

async function upsertBotUser(client, channel, providerUserId, name, config) {
  const column = PROVIDER_COLUMN[channel];
  const cleanName = String(name || "").replace(/\s+/g, " ").trim().slice(0, 24);
  const existing = await client.query(`SELECT id FROM users WHERE ${column} = $1 FOR UPDATE`, [providerUserId]);
  if (existing.rowCount) {
    const id = existing.rows[0].id;
    // Выбранный пользователем канал уведомлений не трогаем; заполняем его, только если он ещё не выбран.
    await client.query("UPDATE users SET notify_channel = COALESCE(notify_channel, $2) WHERE id = $1", [id, channel]);
    if (cleanName) await client.query("UPDATE users SET display_name = $2 WHERE id = $1 AND display_name = 'Гость'", [id, cleanName]);
    await promoteUserIfCreator(client, id, channel, providerUserId, config);
    return { id, isNew: false };
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = randomFriendCode();
    const inserted = await client.query(
      `INSERT INTO users (display_name, ${column}, notify_channel, friend_code)
       VALUES ($1, $2, $3, $4) ON CONFLICT (friend_code) DO NOTHING RETURNING id`,
      [cleanName || "Гость", providerUserId, channel, code],
    );
    if (inserted.rowCount) {
      await promoteUserIfCreator(client, inserted.rows[0].id, channel, providerUserId, config);
      return { id: inserted.rows[0].id, isNew: true };
    }
  }
  throw new ApiError(500, "Не удалось создать пользователя");
}

/** Пользователь нажал «Запустить» в боте: подтверждаем сессию входа, создаём или находим аккаунт. */
export async function completeBotLogin(pool, parsed, config) {
  return withTransaction(pool, async (client) => {
    const session = await client.query(
      "SELECT token_hash FROM bot_login_sessions WHERE token_hash = $1 AND status = 'pending' AND expires_at > now() FOR UPDATE",
      [hashToken(parsed.start.value)],
    );
    if (!session.rowCount) return { ok: false };
    const user = await upsertBotUser(client, parsed.channel, parsed.providerUserId, parsed.name, config);
    await client.query(
      "UPDATE bot_login_sessions SET status = 'ready', user_id = $2, channel = $3, is_new_user = $4 WHERE token_hash = $1",
      [session.rows[0].token_hash, user.id, parsed.channel, user.isNew],
    );
    return { ok: true, userId: user.id, isNew: user.isNew };
  });
}

/**
 * Сайт опрашивает сессию. Пока ссылка входа не истекла, повторный опрос выдаёт новый токен:
 * на телефоне первый ответ часто теряется, когда вкладка замирает в Telegram или MAX.
 */
export async function pollLoginSession(pool, config, token) {
  return withTransaction(pool, async (client) => {
    const result = await client.query(
      "SELECT status, user_id, is_new_user, expires_at FROM bot_login_sessions WHERE token_hash = $1 FOR UPDATE",
      [hashToken(token)],
    );
    if (!result.rowCount) return { status: "expired" };
    const row = result.rows[0];
    const alive = new Date(row.expires_at) > new Date();
    if (row.status === "pending") return alive ? { status: "pending" } : { status: "expired" };
    if (!row.user_id) return { status: "expired" };
    if (row.status === "consumed" && !alive) return { status: "expired" };
    const sessionToken = randomToken(32);
    const expires = new Date(Date.now() + config.sessionTtlDays * 86_400_000);
    await client.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)", [hashToken(sessionToken), row.user_id, expires]);
    await client.query("UPDATE bot_login_sessions SET status = 'consumed' WHERE token_hash = $1", [hashToken(token)]);
    return { status: "ready", sessionToken, isNew: row.is_new_user, expiresAt: expires.toISOString() };
  });
}

/* ---------- Привязка мессенджера ---------- */

/** Залогиненный пользователь хочет привязать ещё один мессенджер: создаём одноразовый токен для ссылки `link_<токен>`. */
export async function createLinkToken(pool, config, userId) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + config.loginTtlSeconds * 1000);
  await withTransaction(pool, async (client) => {
    await client.query("DELETE FROM bot_link_tokens WHERE user_id = $1 AND status = 'pending'", [userId]);
    await client.query("INSERT INTO bot_link_tokens (token_hash, user_id, expires_at) VALUES ($1, $2, $3)", [hashToken(token), userId, expiresAt]);
  });
  return { token, expiresAt: expiresAt.toISOString() };
}

/** Сайт спрашивает, нажал ли пользователь «Запустить» в нужном боте. */
export async function pollLinkToken(pool, userId, token) {
  const result = await pool.query(
    "SELECT status, channel, reason, expires_at FROM bot_link_tokens WHERE token_hash = $1 AND user_id = $2",
    [hashToken(token), userId],
  );
  if (!result.rowCount) return { status: "expired" };
  const row = result.rows[0];
  if (row.status === "done") return { status: "linked", channel: row.channel };
  if (row.status === "failed") return { status: "failed", channel: row.channel, reason: row.reason };
  return new Date(row.expires_at) > new Date() ? { status: "pending" } : { status: "expired" };
}

/**
 * Аккаунт, который только что создан входом через бот и ещё ничего не делал, можно «поглотить»:
 * человек вошёл на другом устройстве другим мессенджером и не успел начать. Аккаунт с прогрессом, друзьями
 * или дуэлями не трогаем — слияние двух живых профилей решается вручную.
 */
async function absorbEmptyAccount(client, userId, channel) {
  const otherColumn = PROVIDER_COLUMN[channel === "max" ? "telegram" : "max"];
  const { rows } = await client.query(
    `SELECT ${otherColumn} IS NULL AS single,
            (SELECT count(*) FROM friendships f
               JOIN users peer ON peer.id = CASE WHEN f.user_a = u.id THEN f.user_b ELSE f.user_a END
              WHERE (f.user_a = u.id OR f.user_b = u.id) AND COALESCE(peer.telegram_user_id, '') NOT LIKE 'dev-bot-%')::int AS friends,
            (SELECT count(*) FROM duels WHERE challenger_id = u.id OR opponent_id = u.id)::int AS duels,
            (SELECT count(*) FROM processed_events WHERE user_id = u.id)::int AS events,
            COALESCE((SELECT (state->'progress'->>'totalImpulse')::numeric FROM player_state WHERE user_id = u.id), 0) AS impulse
       FROM users u WHERE u.id = $1`,
    [userId],
  );
  const info = rows[0];
  if (!info || !info.single || info.friends || info.duels || info.events || Number(info.impulse) > 0) return false;
  await client.query("DELETE FROM users WHERE id = $1", [userId]);
  return true;
}

/** Пользователь нажал «Запустить» по ссылке `link_<токен>`: привязываем этот мессенджер к аккаунту, начавшему привязку. */
export async function completeBotLink(pool, parsed, config) {
  return withTransaction(pool, async (client) => {
    const token = await client.query(
      "SELECT token_hash, user_id FROM bot_link_tokens WHERE token_hash = $1 AND status = 'pending' AND expires_at > now() FOR UPDATE",
      [hashToken(parsed.start.value)],
    );
    if (!token.rowCount) return { ok: false, reason: "Эта ссылка привязки устарела. Откройте профиль на сайте и нажмите «Привязать» ещё раз." };
    const { token_hash: tokenHash, user_id: userId } = token.rows[0];
    const column = PROVIDER_COLUMN[parsed.channel];
    const label = CHANNEL_LABEL[parsed.channel];

    const fail = async (reason) => {
      await client.query("UPDATE bot_link_tokens SET status = 'failed', channel = $2, reason = $3 WHERE token_hash = $1", [tokenHash, parsed.channel, reason]);
      return { ok: false, reason };
    };

    const mine = await client.query(`SELECT ${column} AS provider_id FROM users WHERE id = $1 FOR UPDATE`, [userId]);
    const currentId = mine.rows[0]?.provider_id;
    if (currentId && currentId !== parsed.providerUserId) {
      return fail(`К вашему профилю уже привязан другой аккаунт ${label}. Сначала отвяжите его на сайте.`);
    }

    const owner = await client.query(`SELECT id FROM users WHERE ${column} = $1 FOR UPDATE`, [parsed.providerUserId]);
    if (owner.rowCount && owner.rows[0].id !== userId) {
      const absorbed = await absorbEmptyAccount(client, owner.rows[0].id, parsed.channel);
      if (!absorbed) return fail(`Этот аккаунт ${label} уже связан с другим профилем, где есть прогресс. Войдите на сайте через ${label}, если хотите пользоваться им, или привяжите другой аккаунт.`);
    }

    const updated = await client.query(
      `UPDATE users SET ${column} = $2, notify_channel = COALESCE(notify_channel, $3) WHERE id = $1 RETURNING notify_channel`,
      [userId, parsed.providerUserId, parsed.channel],
    );
    await promoteUserIfCreator(client, userId, parsed.channel, parsed.providerUserId, config);
    await client.query("UPDATE bot_link_tokens SET status = 'done', channel = $2 WHERE token_hash = $1", [tokenHash, parsed.channel]);
    return { ok: true, channel: parsed.channel, notifyChannel: updated.rows[0].notify_channel };
  });
}

/** Отвязывает мессенджер. Последний способ входа убрать нельзя; канал уведомлений переключается на оставшийся. */
export async function unlinkMessenger(pool, userId, channel) {
  assertChannel(channel);
  await withTransaction(pool, async (client) => {
    const { rows } = await client.query("SELECT max_user_id, telegram_user_id, notify_channel FROM users WHERE id = $1 FOR UPDATE", [userId]);
    if (!rows.length) throw new ApiError(404, "Пользователь не найден");
    const row = rows[0];
    const other = channel === "max" ? "telegram" : "max";
    if (!row[PROVIDER_COLUMN[channel]]) throw new ApiError(409, `${CHANNEL_LABEL[channel]} не привязан`);
    if (!row[PROVIDER_COLUMN[other]]) throw new ApiError(409, "Это единственный способ входа: сначала привяжите второй мессенджер");
    await client.query(
      `UPDATE users SET ${PROVIDER_COLUMN[channel]} = NULL,
              notify_channel = CASE WHEN notify_channel = $2 THEN $3 ELSE notify_channel END
        WHERE id = $1`,
      [userId, channel, other],
    );
  });
  return getMe(pool, userId);
}

/** Куда сейчас слать уведомления пользователю (или null, если канал не выбран). */
export async function getNotifyTarget(pool, userId) {
  const { rows } = await pool.query("SELECT notify_channel, max_user_id, telegram_user_id FROM users WHERE id = $1", [userId]);
  const row = rows[0];
  if (!row?.notify_channel) return null;
  const target = row.notify_channel === "max" ? row.max_user_id : row.telegram_user_id;
  return target ? { channel: row.notify_channel, target } : null;
}

export async function findSession(pool, token) {
  const result = await pool.query("SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()", [hashToken(token)]);
  return result.rowCount ? result.rows[0].user_id : null;
}

/** Сессия человека или вечный API-токен служебной роли. */
export async function findAuthUser(pool, token) {
  const sessionUser = await findSession(pool, token);
  if (sessionUser) return sessionUser;
  const hashed = hashToken(token);
  const result = await pool.query(
    `UPDATE api_tokens SET last_used_at = now()
      WHERE token_hash = $1 AND revoked_at IS NULL
      RETURNING user_id`,
    [hashed],
  );
  return result.rowCount ? result.rows[0].user_id : null;
}

export async function revokeSession(pool, token) {
  const result = await pool.query("DELETE FROM sessions WHERE token_hash = $1 RETURNING user_id", [hashToken(token)]);
  if (result.rowCount) emitUserAccess(result.rows[0].user_id);
}

/* ---------- Состояние и события ---------- */

/** Первый вход: гостевой прогресс из браузера сливается с аккаунтом ровно один раз. */
export async function importGuestState(pool, userId, guestRaw) {
  return withTransaction(pool, async (client) => {
    const loaded = await loadState(client, userId, { lock: true });
    if (loaded.imported) return { state: loaded.state, imported: false };
    const guest = normalizeState(guestRaw);
    const merged = mergeGuestIntoAccount(loaded.state, guest);
    await saveState(client, userId, merged, { imported: true });
    await syncGraphAndLeague(client, userId, merged, new Date());
    return { state: merged, imported: true };
  });
}

async function syncGraphAndLeague(client, userId, state, now) {
  for (const [nodeId, record] of Object.entries(state.progress.nodes)) {
    await client.query(
      `INSERT INTO graph_progress (user_id, node_id, completed_on, best_ratio, attempts, last_refreshed_on)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, node_id) DO UPDATE
         SET best_ratio = GREATEST(graph_progress.best_ratio, EXCLUDED.best_ratio),
             attempts = EXCLUDED.attempts, last_refreshed_on = EXCLUDED.last_refreshed_on`,
      [userId, nodeId, record.completedOn, record.bestRatio, record.attempts, record.lastRefreshedOn ?? null],
    );
  }
  await upsertLeague(client, userId, state.progress.weeklyImpulse, now);
}

async function upsertLeague(client, userId, impulse, now) {
  const weekKey = isoWeekKey(dateKey(now));
  const existing = await client.query("SELECT 1 FROM weekly_leagues WHERE week_key = $1 AND user_id = $2", [weekKey, userId]);
  if (existing.rowCount) {
    await client.query("UPDATE weekly_leagues SET impulse = $3 WHERE week_key = $1 AND user_id = $2", [weekKey, userId, impulse]);
    return;
  }
  const tierRow = await client.query("SELECT league_tier FROM users WHERE id = $1", [userId]);
  const tier = tierRow.rows[0].league_tier;
  const sizes = await client.query(
    "SELECT group_no, count(*)::int AS size FROM weekly_leagues WHERE week_key = $1 AND tier = $2 GROUP BY group_no ORDER BY group_no",
    [weekKey, tier],
  );
  const groupNo = pickLeagueGroup(new Map(sizes.rows.map((row) => [row.group_no, row.size])));
  await client.query(
    "INSERT INTO weekly_leagues (week_key, user_id, tier, group_no, impulse) VALUES ($1, $2, $3, $4, $5)",
    [weekKey, userId, tier, groupNo, impulse],
  );
}

/** Парная серия: если сегодня день закрыли оба друга, серия пары растёт. */
async function updatePairStreaks(client, userId, state, now) {
  const today = dateKey(now);
  const daily = state.progress.daily;
  if (daily.date !== today || !daily.streakCounted) return;
  const pairs = await client.query(
    `SELECT f.user_a, f.user_b, f.pair_streak, to_char(f.pair_last_on, 'YYYY-MM-DD') AS pair_last_on,
            ps.state->'progress'->'daily' AS friend_daily
       FROM friendships f
       JOIN player_state ps ON ps.user_id = CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END
      WHERE f.user_a = $1 OR f.user_b = $1`,
    [userId],
  );
  for (const pair of pairs.rows) {
    const friendDone = pair.friend_daily?.date === today && pair.friend_daily?.streakCounted === true;
    const step = pairStreakStep({ pairStreak: pair.pair_streak, pairLastOn: pair.pair_last_on }, today, friendDone);
    if (!step) continue;
    await client.query(
      "UPDATE friendships SET pair_streak = $3, pair_last_on = $4 WHERE user_a = $1 AND user_b = $2",
      [pair.user_a, pair.user_b, step.pairStreak, step.pairLastOn],
    );
  }
}

const MAX_BATCH = 50;

/**
 * Применяет пачку событий в одной транзакции. Каждое событие имеет клиентский `id`:
 * повторная отправка (обрыв связи, двойной клик) не начисляет награду второй раз.
 */
export async function processEvents(pool, config, userId, events, now = new Date()) {
  if (!Array.isArray(events) || !events.length) throw new ApiError(400, "Нет событий");
  if (events.length > MAX_BATCH) throw new ApiError(413, `За раз можно отправить не больше ${MAX_BATCH} событий`);
  return withTransaction(pool, async (client) => {
    const loaded = await loadState(client, userId, { lock: true });
    const used = await client.query(
      "SELECT count(*)::int AS total FROM processed_events WHERE user_id = $1 AND created_at >= date_trunc('day', now())",
      [userId],
    );
    if (used.rows[0].total + events.length > config.dailyEventLimit) throw new ApiError(429, "Слишком много событий за сутки");

    let state = loaded.state;
    const results = [];
    for (const raw of events) {
      const id = String(raw?.id ?? "").slice(0, 80);
      const type = String(raw?.type ?? "");
      if (!id) {
        results.push({ id, status: "rejected", reason: "Нет id события" });
        continue;
      }
      const fresh = await client.query(
        "INSERT INTO processed_events (user_id, event_id, type) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING 1",
        [userId, id, type],
      );
      if (!fresh.rowCount) {
        results.push({ id, status: "duplicate" });
        continue;
      }
      const outcome = applyGameEvent(state, { type, payload: raw.payload }, now, { intensiveOpenBeta: config.intensiveOpenBeta });
      if (outcome.rejected) {
        results.push({ id, status: "rejected", reason: outcome.rejected });
        continue;
      }
      for (const row of ledgerDelta(state, outcome.state)) {
        await client.query(
          "INSERT INTO economy_ledger (user_id, event_id, currency, amount, reason) VALUES ($1, $2, $3, $4, $5)",
          [userId, id, row.currency, row.amount, type],
        );
      }
      for (const attempt of outcome.attempts) {
        await client.query(
          `INSERT INTO skill_attempts (
             user_id, question_id, skill, source, correct, verified,
             question_revision, instance_id, seed, session_id, context, response,
             score, max_score, first_try, hints_used, timed_out, skipped,
             duration_ms, time_limit_sec, grader_version
           ) VALUES (
             $1::uuid, $2::text, $3, $4, $5, $6,
             $7, $8, $9, $10, $11, $12::jsonb,
             $13, $14,
             NOT EXISTS (SELECT 1 FROM skill_attempts WHERE user_id = $1::uuid AND question_id = $2::text),
             $15, $16, $17, $18, $19, $20
           )`,
          [
            userId, attempt.questionId, attempt.skill, attempt.source, attempt.correct, attempt.verified,
            attempt.revision ?? 1, attempt.instanceId ?? "base", attempt.seed ?? null, attempt.sessionId ?? null,
            attempt.context ?? null, attempt.response === null || attempt.response === undefined ? null : JSON.stringify(attempt.response),
            attempt.score ?? (attempt.correct ? 1 : 0), attempt.maxScore ?? 1,
            attempt.hintsUsed ?? 0, Boolean(attempt.timedOut), Boolean(attempt.skipped),
            attempt.durationMs ?? null, attempt.timeLimitSec ?? null, attempt.graderVersion ?? null,
          ],
        );
        if (attempt.correct && attempt.context) await confirmHomeworkFromAttempt(client, userId, attempt.context);
      }
      state = outcome.state;
      results.push({
        id,
        status: "applied",
        rewards: outcome.events,
        ...(outcome.passed !== undefined ? { passed: outcome.passed, nodeCompleted: outcome.nodeCompleted } : {}),
      });
    }
    await saveState(client, userId, state);
    await syncGraphAndLeague(client, userId, state, now);
    await updatePairStreaks(client, userId, state, now);
    return { state, results };
  });
}

/* ---------- Друзья ---------- */

const orderPair = (a, b) => (a < b ? [a, b] : [b, a]);

export async function addFriendByCode(client, userId, code) {
  const owner = await client.query("SELECT id FROM users WHERE friend_code = $1", [String(code).toUpperCase().trim()]);
  if (!owner.rowCount) throw new ApiError(404, "Код приглашения не найден");
  const friendId = owner.rows[0].id;
  if (friendId === userId) throw new ApiError(400, "Нельзя добавить самого себя");
  const count = await client.query("SELECT count(*)::int AS total FROM friendships WHERE user_a = $1 OR user_b = $1", [userId]);
  if (count.rows[0].total >= FRIEND_LIMIT) throw new ApiError(400, "Достигнут лимит друзей");
  const [a, b] = orderPair(userId, friendId);
  const inserted = await client.query("INSERT INTO friendships (user_a, user_b) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1", [a, b]);
  return { friendId, created: inserted.rowCount > 0 };
}

export async function acceptInvite(pool, userId, code) {
  return withTransaction(pool, (client) => addFriendByCode(client, userId, code));
}

export async function listFriends(pool, userId, now = new Date()) {
  const today = dateKey(now);
  const result = await pool.query(
    `SELECT u.id, u.display_name, f.pair_streak, to_char(f.pair_last_on, 'YYYY-MM-DD') AS pair_last_on,
            ps.state->'avatar' AS avatar,
            COALESCE((ps.state->'progress'->>'currentStreak')::int, 0) AS streak,
            COALESCE((ps.state->'progress'->>'totalImpulse')::int, 0) AS total_impulse,
            COALESCE((ps.state->'progress'->>'weeklyImpulse')::int, 0) AS weekly_impulse,
            (ps.state->'progress'->'daily'->>'date') = $2
              AND COALESCE((ps.state->'progress'->'daily'->>'streakCounted')::boolean, false) AS done_today
       FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END
       LEFT JOIN player_state ps ON ps.user_id = u.id
      WHERE f.user_a = $1 OR f.user_b = $1
      ORDER BY weekly_impulse DESC`,
    [userId, today],
  );
  return result.rows.map((row) => ({
    id: row.id,
    displayName: row.display_name,
    avatar: row.avatar,
    streak: Number(row.streak) || 0,
    totalImpulse: Number(row.total_impulse) || 0,
    weeklyImpulse: row.weekly_impulse,
    doneToday: Boolean(row.done_today),
    pairStreak: row.pair_last_on && row.pair_last_on >= dateKey(new Date(now.getTime() - 86_400_000)) ? row.pair_streak : 0,
  }));
}

/* ---------- Дуэли ---------- */

function publicQuestions(ids) {
  return ids.map((id) => {
    const question = duelSingles().get(id);
    return question ? { id, skill: question.skill, prompt: question.prompt, formula: question.formula ?? null, options: question.options } : { id };
  });
}

function shufflePick(items, count) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy.slice(0, count);
}

export async function createDuel(pool, userId, friendId, now = new Date()) {
  return withTransaction(pool, async (client) => {
    const [a, b] = orderPair(userId, friendId);
    const friendship = await client.query("SELECT 1 FROM friendships WHERE user_a = $1 AND user_b = $2", [a, b]);
    if (!friendship.rowCount) throw new ApiError(403, "Вызвать можно только друга");
    const open = await client.query(
      `SELECT 1 FROM duels WHERE status = 'open' AND expires_at > now()
          AND ((challenger_id = $1 AND opponent_id = $2) OR (challenger_id = $2 AND opponent_id = $1))`,
      [userId, friendId],
    );
    if (open.rowCount) throw new ApiError(409, "Между вами уже есть незавершённая дуэль");
    const ids = shufflePick(duelQuestionPool(), DUEL_QUESTIONS).map((question) => question.id);
    const expires = new Date(now.getTime() + DUEL_TTL_HOURS * 3_600_000);
    const created = await client.query(
      "INSERT INTO duels (challenger_id, opponent_id, question_ids, expires_at) VALUES ($1, $2, $3, $4) RETURNING id",
      [userId, friendId, ids, expires],
    );
    return { id: created.rows[0].id, expiresAt: expires.toISOString(), questions: publicQuestions(ids) };
  });
}

export async function listDuels(pool, userId) {
  const result = await pool.query(
    `SELECT d.*, c.display_name AS challenger_name, o.display_name AS opponent_name
       FROM duels d
       JOIN users c ON c.id = d.challenger_id
       JOIN users o ON o.id = d.opponent_id
      WHERE d.challenger_id = $1 OR d.opponent_id = $1
      ORDER BY d.created_at DESC LIMIT 20`,
    [userId],
  );
  return result.rows.map((row) => {
    const isChallenger = row.challenger_id === userId;
    const mine = isChallenger ? row.challenger_correct : row.opponent_correct;
    const theirs = isChallenger ? row.opponent_correct : row.challenger_correct;
    return {
      id: row.id,
      status: row.status,
      opponentName: isChallenger ? row.opponent_name : row.challenger_name,
      expiresAt: row.expires_at,
      mySubmitted: mine != null,
      // Чужой результат скрываем, пока свой ответ не отправлен.
      myCorrect: mine,
      theirCorrect: mine != null ? theirs : null,
      winner: row.status === "finished" ? (row.winner_id === userId ? "me" : row.winner_id ? "them" : "draw") : null,
      questions: mine == null && row.status === "open" ? publicQuestions(row.question_ids) : undefined,
    };
  });
}

export async function submitDuel(pool, userId, duelId, answers, now = new Date()) {
  if (!Array.isArray(answers)) throw new ApiError(400, "Нет ответов");
  return withTransaction(pool, async (client) => {
    const found = await client.query("SELECT * FROM duels WHERE id = $1 FOR UPDATE", [duelId]);
    if (!found.rowCount) throw new ApiError(404, "Дуэль не найдена");
    const duel = found.rows[0];
    const side = duel.challenger_id === userId ? "challenger" : duel.opponent_id === userId ? "opponent" : null;
    if (!side) throw new ApiError(403, "Это не ваша дуэль");
    if (duel.status !== "open" || new Date(duel.expires_at) < now) throw new ApiError(409, "Дуэль завершена или просрочена");
    if (duel[`${side}_correct`] != null) throw new ApiError(409, "Ответы уже отправлены");

    const score = scoreDuelAnswers(duel.question_ids, answers, duelSingles());
    await client.query(`UPDATE duels SET ${side}_correct = $2, ${side}_ms = $3 WHERE id = $1`, [duelId, score.correct, score.ms]);

    const fresh = { ...duel, [`${side}Correct`]: score.correct, [`${side}Ms`]: score.ms };
    const other = side === "challenger" ? "opponent" : "challenger";
    fresh[`${other}Correct`] = duel[`${other}_correct`];
    fresh[`${other}Ms`] = duel[`${other}_ms`];
    const verdict = settleDuel(fresh);
    if (!verdict.done) return { finished: false, myCorrect: score.correct };

    const winnerId = verdict.winner === "challenger" ? duel.challenger_id : verdict.winner === "opponent" ? duel.opponent_id : null;
    await client.query("UPDATE duels SET status = 'finished', winner_id = $2 WHERE id = $1", [duelId, winnerId]);
    if (winnerId) {
      const loaded = await loadState(client, winnerId, { lock: true });
      const granted = grantLumens(loaded.state, DUEL_WIN_LUMENS, "победа в дуэли", now);
      await saveState(client, winnerId, granted.state);
      await client.query(
        "INSERT INTO economy_ledger (user_id, event_id, currency, amount, reason) VALUES ($1, $2, 'lumens', $3, 'duel_win')",
        [winnerId, `duel:${duelId}`, DUEL_WIN_LUMENS],
      );
    }
    return {
      finished: true,
      myCorrect: score.correct,
      theirCorrect: fresh[`${other}Correct`],
      winner: winnerId === null ? "draw" : winnerId === userId ? "me" : "them",
    };
  });
}

/* ---------- Лиги ---------- */

/** Воскресенье текущей недели (последний день лиги) в формате `YYYY-MM-DD`. */
function weekEndsOn(now) {
  const today = dateKey(now);
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay() || 7;
  return addDays(today, 7 - weekday);
}

function leagueMeta(tier, now) {
  return {
    tier,
    tierName: LEAGUE_NAMES[tier - 1] ?? `Лига ${tier}`,
    tierNames: LEAGUE_NAMES,
    promote: LEAGUE_PROMOTE,
    demote: LEAGUE_DEMOTE,
    groupSize: LEAGUE_GROUP_SIZE,
    endsOn: weekEndsOn(now),
  };
}

export async function getLeague(pool, userId, now = new Date()) {
  const weekKey = isoWeekKey(dateKey(now));
  const mine = await pool.query("SELECT tier, group_no FROM weekly_leagues WHERE week_key = $1 AND user_id = $2", [weekKey, userId]);
  if (!mine.rowCount) {
    // Игрок сам открыл лигу — значит, он участвует: записываем в группу текущей недели.
    const state = await pool.query("SELECT state->'progress'->>'weeklyImpulse' AS impulse, state->'progress'->>'weekKey' AS week FROM player_state WHERE user_id = $1", [userId]);
    const impulse = state.rows[0]?.week === weekKey ? Number(state.rows[0].impulse) || 0 : 0;
    await withTransaction(pool, (client) => upsertLeague(client, userId, impulse, now));
    return getLeague(pool, userId, now);
  }
  const { tier, group_no: groupNo } = mine.rows[0];
  const standings = await pool.query(
    `SELECT l.user_id, l.impulse, u.display_name, ps.state->'avatar' AS avatar
       FROM weekly_leagues l JOIN users u ON u.id = l.user_id LEFT JOIN player_state ps ON ps.user_id = l.user_id
      WHERE l.week_key = $1 AND l.tier = $2 AND l.group_no = $3
      ORDER BY l.impulse DESC, u.display_name`,
    [weekKey, tier, groupNo],
  );
  return {
    weekKey,
    ...leagueMeta(tier, now),
    standings: standings.rows.map((row, index) => ({
      rank: index + 1,
      userId: row.user_id,
      displayName: row.display_name,
      avatar: row.avatar,
      impulse: row.impulse,
      isMe: row.user_id === userId,
    })),
  };
}

/* ---------- Web Push ---------- */

export async function savePushSubscription(pool, userId, subscription) {
  const endpoint = String(subscription?.endpoint ?? "");
  const keys = subscription?.keys;
  if (!endpoint.startsWith("https://") || !keys?.p256dh || !keys?.auth) throw new ApiError(400, "Некорректная подписка");
  await pool.query(
    `INSERT INTO push_subscriptions (user_id, endpoint, keys) VALUES ($1, $2, $3)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, keys = EXCLUDED.keys`,
    [userId, endpoint, JSON.stringify(keys)],
  );
}

/** Для модулей, которые работают с состоянием игрока в своей транзакции (например, «Борьба умов»). */
export { loadState, saveState, syncGraphAndLeague, orderPair };
