import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { effectiveRole, accessJoins } from "./boards.mjs";
import { hashToken } from "./tokens.mjs";

/* ---------- Ограничитель частоты ---------- */

/** Токен-бакет: `rate` событий в секунду, всплеск до `burst`. Дёшево и без таймеров. */
export class TokenBucket {
  constructor(rate, burst = rate, now = Date.now()) { this.rate = rate; this.burst = burst; this.tokens = burst; this.at = now; }
  take(cost = 1, now = Date.now()) {
    this.tokens = Math.min(this.burst, this.tokens + (now - this.at) * this.rate / 1000);
    this.at = now;
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }
}

/* ---------- Нагрузка процесса ---------- */

/** Замеры цикла событий: доля занятости и задержка p99. Один общий на процесс. */
export function createLoadMonitor({ intervalMs = 1000 } = {}) {
  const histogram = monitorEventLoopDelay({ resolution: 20 });
  histogram.enable();
  let previous = performance.eventLoopUtilization();
  let value = { elu: 0, p99Ms: 0, lagMs: 0 };
  const sample = () => {
    const current = performance.eventLoopUtilization();
    value = { elu: performance.eventLoopUtilization(current, previous).utilization, p99Ms: histogram.percentile(99) / 1e6, lagMs: histogram.mean / 1e6 };
    previous = current;
    histogram.reset();
  };
  const timer = setInterval(sample, intervalMs);
  timer.unref();
  return { state: () => value, sample, stop() { clearInterval(timer); histogram.disable(); } };
}

/* ---------- Планировщик записи в базу ---------- */

export const FLUSH = {
  quietMs: 2000,
  softMaxMs: 10_000,
  largeDocBytes: 1024 * 1024,
  largeMaxMs: 30_000,
  hardMs: 60_000,
  opsThreshold: 500,
  bytesThreshold: 1024 * 1024,
  eluIdle: 0.5,
  eluBusy: 0.9,
  p99IdleMs: 50,
};

/**
 * Когда писать документ комнаты в базу (чистая функция, вся политика тут).
 * - `now`: срочные причины (выход последнего, закрытие, много накопленных правок, 10/30/60 с без записи);
 * - `soft`: комната притихла ≥2 с и процесс простаивает: писать выгодно прямо сейчас;
 * - `wait`: ждать; `none`: писать нечего.
 * Под перегрузкой откладываем до жёсткого предела, чтобы запись не отнимала такты у курсоров и звука.
 */
export function planFlush(room, now, load, pool = {}, limits = FLUSH) {
  if (!room.dirtyAt) return "none";
  if (room.forceFlush || room.opsSinceFlush >= limits.opsThreshold || room.bytesSinceFlush >= limits.bytesThreshold) return "now";
  const age = now - room.dirtyAt;
  if (age >= limits.hardMs) return "now";
  const busy = load.elu >= limits.eluBusy || (pool.waiting ?? 0) > 2;
  if (busy) return "wait";
  const softMax = room.docBytes > limits.largeDocBytes ? limits.largeMaxMs : limits.softMaxMs;
  if (age >= softMax) return "now";
  const quiet = now - (room.lastOpAt ?? 0) >= limits.quietMs;
  const idle = load.elu < limits.eluIdle && load.p99Ms < limits.p99IdleMs && (pool.waiting ?? 0) === 0;
  return quiet && idle ? "soft" : "wait";
}

/**
 * Очередь только для задач с обращением к базе. Небольшая параллельность (пул всего 10 соединений),
 * приоритеты (0 — срочно, 1 — обычно, 2 — фон), слияние по ключу: пока задача ждёт в очереди,
 * повторная заявка с тем же ключом возвращает тот же результат, а задача читает актуальное состояние.
 * Задачи одного ключа не выполняются одновременно.
 */
export function createDbScheduler({ concurrency = 2 } = {}) {
  const queue = [];
  const queued = new Map();
  const running = new Set();
  let active = 0;
  let idleResolvers = [];
  const settleIdle = () => { if (!active && !queue.length) { for (const resolve of idleResolvers) resolve(); idleResolvers = []; } };
  function pump() {
    while (active < concurrency) {
      let best = -1;
      for (let index = 0; index < queue.length; index++) {
        const job = queue[index];
        if (job.key && running.has(job.key)) continue;
        if (best < 0 || job.priority < queue[best].priority) best = index;
      }
      if (best < 0) break;
      const [job] = queue.splice(best, 1);
      if (job.key) { queued.delete(job.key); running.add(job.key); }
      active++;
      Promise.resolve().then(job.work).then(job.resolve, job.reject).finally(() => {
        active--;
        if (job.key) running.delete(job.key);
        pump();
        settleIdle();
      });
    }
  }
  return {
    submit(work, { key = null, priority = 1 } = {}) {
      const existing = key ? queued.get(key) : null;
      if (existing) { existing.priority = Math.min(existing.priority, priority); return existing.promise; }
      const job = { key, priority, work };
      job.promise = new Promise((resolve, reject) => { job.resolve = resolve; job.reject = reject; });
      queue.push(job);
      if (key) queued.set(key, job);
      pump();
      return job.promise;
    },
    stats: () => ({ queued: queue.length, active }),
    drain: () => (active || queue.length ? new Promise((resolve) => { idleResolvers.push(resolve); }) : Promise.resolve()),
  };
}

/** Последовательное выполнение по ключу (доске): вход, коммит и закрытие одной комнаты не пересекаются. */
export function createKeyedLock() {
  const tails = new Map();
  return {
    run(key, work) {
      const previous = tails.get(key) ?? Promise.resolve();
      const result = previous.catch(() => {}).then(work);
      const tail = result.catch(() => {});
      tails.set(key, tail);
      tail.then(() => { if (tails.get(key) === tail) tails.delete(key); });
      return result;
    },
    size: () => tails.size,
  };
}

/* ---------- Права участников в одном запросе ---------- */

/**
 * Актуальные права всех участников доски двумя запросами независимо от их числа:
 * живость сессии и вычисленная роль на доске (та же логика, что в `requireBoard`).
 * Возвращает Map userId → { valid, boardRole, moderator, name, accountRole, avatar }
 * с полями `epoch` (текущая аренда доски) и `gone` (доска удалена или недоступна всем).
 */
export async function loadMemberAccess(db, boardId, members) {
  const result = new Map();
  if (!members.length) return result;
  const hashes = members.map((member) => hashToken(member.token));
  const { rows: sessions } = await db.query(
    'SELECT token_hash AS hash, user_id::text AS "userId" FROM sessions WHERE token_hash = ANY($1::text[]) AND expires_at > now()', [hashes]);
  const sessionOwner = new Map(sessions.map((row) => [row.hash, row.userId]));
  const userIds = [...new Set(members.map((member) => member.userId))];
  const { rows } = await db.query(
    `SELECT u.id::text AS "userId", u.display_name AS name, u.role AS "accountRole", ps.state->'avatar' AS avatar,
            ${effectiveRole("u.id")} AS "boardRole",
            (b.owner_id = u.id OR gm.role = 'teacher') AS moderator, (b.group_id IS NOT NULL) AS grouped,
            b.live_epoch::text AS epoch, b.live_until AS "liveUntil"
     FROM boards b
     CROSS JOIN unnest($2::uuid[]) AS m(id)
     JOIN users u ON u.id = m.id
     LEFT JOIN player_state ps ON ps.user_id = u.id
     ${accessJoins("u.id")}
     WHERE b.id = $1 AND b.deleted_at IS NULL`, [boardId, userIds]);
  result.epoch = rows[0]?.epoch ?? null;
  result.gone = rows.length === 0;
  const known = new Map(rows.map((row) => [row.userId, row]));
  for (const member of members) {
    const row = known.get(member.userId);
    const valid = sessionOwner.get(hashToken(member.token)) === member.userId && Boolean(row?.boardRole);
    result.set(member.userId, {
      valid, boardRole: row?.boardRole ?? null, moderator: Boolean(row?.moderator && row.boardRole !== "viewer"),
      grouped: Boolean(row?.grouped), name: row?.name ?? "Участник", accountRole: row?.accountRole ?? "student", avatar: row?.avatar ?? null,
    });
  }
  return result;
}

/**
 * Продлевает аренды сразу всех комнат одним запросом.
 * Возвращает множество id досок, чья аренда сохранилась; остальные потеряны (истекла или перехвачена).
 */
export async function refreshLeases(db, items, leaseMs) {
  if (!items.length) return new Set();
  const { rows } = await db.query(
    `UPDATE boards b SET live_until = now() + ($3::int * interval '1 millisecond')
     FROM unnest($1::uuid[], $2::uuid[]) AS t(id, epoch)
     WHERE b.id = t.id AND b.live_epoch = t.epoch AND b.live_until > now() AND b.deleted_at IS NULL
     RETURNING b.id::text AS id`, [items.map((item) => item.id), items.map((item) => item.epoch), leaseMs]);
  return new Set(rows.map((row) => row.id));
}

/**
 * Накопитель событий доступа: сливает события, пришедшие за `delayMs`, в один вызов `run(boardIds)`.
 * `null` означает «все комнаты» (событие по пользователю или группе без привязки к доске).
 */
export function createRecheckCoalescer(run, delayMs) {
  let all = false;
  const ids = new Set();
  let timer = null;
  return {
    add(boardId) {
      if (boardId === null) all = true; else ids.add(String(boardId));
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        const target = all ? null : new Set(ids);
        all = false; ids.clear();
        run(target);
      }, delayMs);
      timer.unref();
    },
    stop() { if (timer) clearTimeout(timer); timer = null; },
  };
}
