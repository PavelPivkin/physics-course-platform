import { gzipSync } from "node:zlib";
import { canEditLearningContent } from "../../src/lib/account/roles.ts";
import { ApiError, findAuthUser } from "./service.mjs";
import { withTransaction } from "./db.mjs";
import { LIST_PAGE_SIZE, BATCH_LIMIT } from "../../src/lib/bank/types.ts";
import { BANK_SECTION_ORDER, parseBankQuery, toBankCard, withoutBankFilter } from "../../src/lib/bank/query.ts";
import { ITEM_COLUMNS, ITEM_INSERT_SQL, ITEM_UPDATE_SQL, itemInsertParams, itemUpdateParams, rowToBankItem } from "../../src/lib/bank/row.ts";
import { BankValidationError, shouldBumpRevision, validateBankItemInput, validateBoardScene } from "../../src/lib/bank/validate.ts";
import { snapshotHash } from "./export-bank.mjs";
import { invalidateBankCache, refreshBankCache } from "./bank-cache.mjs";

const ITEM_ID = /^[a-z0-9][a-z0-9._-]{0,79}$/;

function itemId(id) {
  const value = String(id ?? "").trim();
  if (!ITEM_ID.test(value)) throw new ApiError(400, "Некорректный идентификатор задачи");
  return value;
}

function validationError(error) {
  if (error instanceof BankValidationError) throw new ApiError(400, error.message);
  throw error;
}

async function userRole(pool, userId) {
  if (!userId) return null;
  const { rows } = await pool.query("SELECT role FROM users WHERE id = $1", [userId]);
  return rows[0]?.role ?? null;
}

export async function optionalUser(pool, request) {
  const header = String(request.headers.authorization ?? "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;
  return findAuthUser(pool, token);
}

function queryFromRequest(query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (Array.isArray(value)) value.forEach((item) => params.append(key, String(item)));
    else if (value != null && value !== "") params.append(key, String(value));
  }
  return parseBankQuery(params);
}

async function loadItem(client, id, { includeArchived = false } = {}) {
  const { rows } = await client.query(
    `SELECT ${ITEM_COLUMNS}, EXISTS(SELECT 1 FROM bank_item_scenes s WHERE s.item_id = bank_items.id) AS has_scene
     FROM bank_items WHERE id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row || (!includeArchived && row.status === "archived")) return null;
  return { item: rowToBankItem(row), hasScene: Boolean(row.has_scene), row };
}

function cardOf(item, hasScene) {
  return toBankCard(item, hasScene);
}

/** Транзакция; кеш снимка сбрасывается только после COMMIT, чтобы читатели не закешировали старое состояние. */
async function tx(pool, work) {
  const result = await withTransaction(pool, work);
  invalidateBankSnapshot();
  await refreshBankCache(pool);
  return result;
}

export function invalidateBankSnapshot() {
  snapshotCache = null;
  invalidateBankCache();
}

let snapshotCache = null;

async function publishedSnapshot(pool) {
  if (snapshotCache) return snapshotCache;
  const { rows } = await pool.query(`SELECT ${ITEM_COLUMNS} FROM bank_items WHERE status = 'published' ORDER BY id`);
  const items = rows.map(rowToBankItem);
  const scenes = {};
  const sceneRows = await pool.query(
    `SELECT s.item_id, s.document FROM bank_item_scenes s JOIN bank_items i ON i.id = s.item_id WHERE i.status = 'published'`,
  );
  for (const row of sceneRows.rows) scenes[row.item_id] = row.document;
  snapshotCache = { version: snapshotHash(items, scenes), generatedAt: new Date().toISOString(), items, scenes };
  await refreshBankCache(pool);
  return snapshotCache;
}

export function listFilterSql(query, isCreator) {
  const conds = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    conds.push(sql.replace("$", `$${params.length}`));
  };
  if (!isCreator) add("status = $", "published");
  else if (query.status) add("status = $", query.status);
  else conds.push("status <> 'archived'");
  if (query.kind) add("kind = $", query.kind);
  if (query.section) add("section_id = $", query.section);
  if (query.topicIds?.length) add("topic_ids && $::text[]", query.topicIds);
  if (query.skill) {
    params.push(query.skill, query.skill);
    conds.push(`($${params.length - 1} = ANY(skill_ids) OR EXISTS (SELECT 1 FROM unnest(skill_ids) s WHERE s LIKE '%' || $${params.length} || '%'))`);
  }
  if (query.level) add("level = $", query.level);
  if (query.oge) add("oge_task = $", query.oge);
  if (query.hasScene === true) {
    conds.push(`(EXISTS (SELECT 1 FROM bank_item_scenes s WHERE s.item_id = bank_items.id) OR scene_kind IN ('friction-spring','momentum-skater-recoil'))`);
  } else if (query.hasScene === false) {
    conds.push(`NOT EXISTS (SELECT 1 FROM bank_item_scenes s WHERE s.item_id = bank_items.id) AND (scene_kind IS NULL OR scene_kind = 'statement')`);
  }
  const q = query.q?.trim();
  if (q) {
    params.push(q, q, q, q, q);
    const a = params.length - 4, b = params.length - 3, c = params.length - 2, d = params.length - 1, e = params.length;
    // Теги и source.documentStatus в карточке не рисуются, но по ним ищут аналог разобранного задания.
    conds.push(`(id ILIKE '%' || $${a} || '%' OR title ILIKE '%' || $${b} || '%' OR statement ILIKE '%' || $${c} || '%' OR EXISTS (SELECT 1 FROM unnest(tags) AS tag WHERE tag ILIKE '%' || $${e} || '%') OR COALESCE(source->>'documentStatus', '') ILIKE '%' || $${e} || '%' OR to_tsvector('russian', coalesce(title,'') || ' ' || coalesce(statement,'')) @@ plainto_tsquery('russian', $${d}))`);
  }
  return { where: conds.length ? conds.join(" AND ") : "TRUE", params };
}

/** Каталожный порядок совпадает с `compareBankCards` на клиенте; `recent` — только для автора. */
function orderSql(sort, params) {
  if (sort === "recent") return "updated_at DESC, id DESC";
  params.push(BANK_SECTION_ORDER);
  return `COALESCE(array_position($${params.length}::text[], section_id), 99), COALESCE(level, 9), COALESCE(oge_task, 99), length(id), id`;
}

async function listItems(pool, query, isCreator) {
  const { where, params } = listFilterSql(query, isCreator);
  const limit = Math.min(100, Math.max(1, query.limit ?? LIST_PAGE_SIZE));
  const offset = Number(query.cursor || 0) || 0;
  const countParams = params.length;
  const order = orderSql(isCreator ? query.sort : "", params);
  const { rows } = await pool.query(
    `SELECT ${ITEM_COLUMNS}, EXISTS(SELECT 1 FROM bank_item_scenes s WHERE s.item_id = bank_items.id) AS has_scene
     FROM bank_items WHERE ${where}
     ORDER BY ${order}
     LIMIT ${limit + 1} OFFSET ${offset}`,
    params,
  );
  const count = await pool.query(`SELECT count(*)::int AS n FROM bank_items WHERE ${where}`, params.slice(0, countParams));
  const page = rows.slice(0, limit).map((row) => cardOf(rowToBankItem(row), Boolean(row.has_scene)));
  return { items: page, nextCursor: rows.length > limit ? String(offset + limit) : null, total: count.rows[0].n };
}

async function requireItem(client, id, { includeArchived = false } = {}) {
  const found = await loadItem(client, id, { includeArchived });
  if (!found) throw new ApiError(404, "Задача не найдена");
  return found;
}

async function insertRevision(client, item, scene, userId, comment) {
  await client.query(
    `INSERT INTO bank_item_revisions (item_id, revision, item, scene, comment, created_by)
     VALUES ($1,$2,$3::jsonb,$4::jsonb,$5,$6)
     ON CONFLICT (item_id, revision) DO NOTHING`,
    [item.id, item.revision, JSON.stringify(item), scene ? JSON.stringify(scene) : null, comment ?? null, userId ?? null],
  );
}

async function writeItem(client, item, userId, { previous = null, comment = null, forceBump = false } = {}) {
  const next = { ...item };
  if (previous && (forceBump || shouldBumpRevision(previous, next))) next.revision = previous.revision + 1;
  else if (previous) next.revision = previous.revision;
  const archivedAt = next.status === "archived" ? next.archivedAt ?? new Date().toISOString() : null;
  if (previous) await client.query(ITEM_UPDATE_SQL, itemUpdateParams(next, userId, archivedAt));
  else await client.query(ITEM_INSERT_SQL, itemInsertParams(next, userId, archivedAt));
  if (!previous || next.revision !== previous.revision) {
    const scene = (await client.query("SELECT document FROM bank_item_scenes WHERE item_id=$1", [next.id])).rows[0]?.document ?? null;
    await insertRevision(client, next, scene, userId, comment);
  }
  return next;
}

function nextCopyId(base, taken) {
  const root = base.replace(/-copy(?:-\d+)?$/, "");
  let id = `${root}-copy`;
  let n = 2;
  while (taken.has(id)) {
    id = `${root}-copy-${n}`;
    n += 1;
  }
  return id;
}

async function itemAnalytics(pool, id) {
  const { rows } = await pool.query(
    `SELECT
       count(*)::int AS attempts,
       count(DISTINCT user_id)::int AS unique_students,
       avg((first_try AND correct)::int)::float AS first_try_ratio,
       avg(correct::int)::float AS correct_ratio,
       avg(skipped::int)::float AS skip_ratio,
       avg(timed_out::int)::float AS timeout_ratio,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY duration_ms) FILTER (WHERE correct AND duration_ms IS NOT NULL) AS median_ms,
       percentile_cont(0.75) WITHIN GROUP (ORDER BY duration_ms) FILTER (WHERE correct AND duration_ms IS NOT NULL) AS p75_ms,
       percentile_cont(0.90) WITHIN GROUP (ORDER BY duration_ms) FILTER (WHERE correct AND duration_ms IS NOT NULL) AS p90_ms,
       avg(hints_used)::float AS hints_avg
     FROM skill_attempts WHERE question_id = $1`,
    [id],
  );
  const stats = rows[0] ?? {};
  const responses = await pool.query("SELECT response FROM skill_attempts WHERE question_id=$1 AND response IS NOT NULL LIMIT 5000", [id]);
  const counts = new Map();
  for (const row of responses.rows) {
    const value = row.response;
    const keys = Array.isArray(value) ? value.map(String) : value && typeof value === "object" ? Object.values(value).map(String) : [String(value)];
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const boards = await pool.query(
    `SELECT count(*)::int AS n FROM boards WHERE deleted_at IS NULL AND (task_id = $1 OR task_id LIKE $1 || '::%')`,
    [id],
  );
  const homework = await pool.query(
    `SELECT p.status, count(*)::int AS n
     FROM assignment_progress p
     JOIN assignment_items i ON i.id = p.item_id
     WHERE i.source_id = $1
     GROUP BY p.status`,
    [id],
  );
  const hw = { open: 0, submitted: 0, confirmed: 0, returned: 0 };
  for (const row of homework.rows) if (row.status in hw) hw[row.status] = row.n;
  const ms = (value) => (value == null ? null : Math.round(Number(value) / 100) / 10);
  return {
    attempts: stats.attempts ?? 0,
    uniqueStudents: stats.unique_students ?? 0,
    firstTryCorrectRatio: stats.first_try_ratio ?? null,
    correctRatio: stats.correct_ratio ?? null,
    skipRatio: stats.skip_ratio ?? null,
    timeoutRatio: stats.timeout_ratio ?? null,
    medianDurationSec: ms(stats.median_ms),
    p75DurationSec: ms(stats.p75_ms),
    p90DurationSec: ms(stats.p90_ms),
    hintsUsedAvg: stats.hints_avg ?? null,
    distractors: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([id, count]) => ({ id, count })),
    boardsOpened: boards.rows[0]?.n ?? 0,
    homework: hw,
  };
}

export async function getBankTaskMeta(pool, taskId) {
  const found = await loadItem(pool, taskId, { includeArchived: true });
  if (!found || found.item.kind !== "board") return null;
  const scene = (await pool.query("SELECT document FROM bank_item_scenes WHERE item_id=$1", [taskId])).rows[0]?.document ?? null;
  return { item: found.item, scene };
}

export function registerBankRoutes(app, pool, authed) {
  const requireCreator = {
    preHandler: async (request) => {
      await authed.preHandler(request);
      const role = await userRole(pool, request.userId);
      if (!canEditLearningContent(role)) throw new ApiError(403, "Редактировать банк может только автор");
    },
  };

  app.get("/api/bank/items", async (request) => {
    const userId = await optionalUser(pool, request);
    const isCreator = canEditLearningContent(await userRole(pool, userId));
    return listItems(pool, queryFromRequest(request.query), isCreator);
  });

  app.get("/api/bank/facets", async (request) => {
    const userId = await optionalUser(pool, request);
    const isCreator = canEditLearningContent(await userRole(pool, userId));
    const query = queryFromRequest(request.query);
    const facets = { kinds: {}, sections: {}, levels: {}, oge: {}, statuses: {} };
    // Каждый список считается при всех остальных активных фильтрах, кроме собственного.
    const dimensions = [
      ["kind", "kind", facets.kinds],
      ["section", "section_id", facets.sections],
      ["level", "level", facets.levels],
      ["oge", "oge_task", facets.oge],
    ];
    for (const [key, column, bucket] of dimensions) {
      const { where, params } = listFilterSql(withoutBankFilter(query, key), isCreator);
      const { rows } = await pool.query(
        `SELECT ${column} AS value, count(*)::int AS n FROM bank_items WHERE ${where} AND ${column} IS NOT NULL GROUP BY ${column}`,
        params,
      );
      for (const row of rows) bucket[String(row.value)] = row.n;
    }
    if (isCreator) {
      const { where, params } = listFilterSql({ ...query, status: "" }, true);
      const { rows } = await pool.query(`SELECT status, count(*)::int AS n FROM bank_items WHERE ${where} GROUP BY status`, params);
      for (const row of rows) facets.statuses[row.status] = row.n;
    }
    return facets;
  });

  app.get("/api/bank/snapshot", async (request, reply) => {
    const snapshot = await publishedSnapshot(pool);
    reply.header("ETag", `"${snapshot.version}"`);
    if (request.headers["if-none-match"] === `"${snapshot.version}"`) return reply.code(304).send();
    const accept = String(request.headers["accept-encoding"] ?? "");
    if (accept.includes("gzip")) {
      reply.header("Content-Encoding", "gzip");
      reply.header("Content-Type", "application/json; charset=utf-8");
      return reply.send(gzipSync(Buffer.from(JSON.stringify(snapshot))));
    }
    return snapshot;
  });

  app.get("/api/bank/items/:id", async (request) => {
    const id = itemId(request.params.id);
    const userId = await optionalUser(pool, request);
    const isCreator = canEditLearningContent(await userRole(pool, userId));
    const found = await loadItem(pool, id, { includeArchived: isCreator });
    if (!found || (found.item.status !== "published" && !isCreator)) throw new ApiError(404, "Задача не найдена");
    return { item: found.item, hasScene: found.hasScene };
  });

  app.post("/api/bank/batch", async (request) => {
    const ids = Array.isArray(request.body?.ids) ? request.body.ids.map(String).slice(0, BATCH_LIMIT) : [];
    if (!ids.length) return { items: [] };
    const { rows } = await pool.query(
      `SELECT ${ITEM_COLUMNS} FROM bank_items WHERE id = ANY($1::text[]) AND status = 'published'`,
      [ids],
    );
    const byId = new Map(rows.map((row) => [row.id, rowToBankItem(row)]));
    return { items: ids.map((id) => byId.get(id)).filter(Boolean) };
  });

  app.post("/api/bank/items", requireCreator, async (request) => {
    try {
      const item = validateBankItemInput({ ...(request.body ?? {}), status: request.body?.status ?? "draft", revision: 1 });
      return tx(pool, async (client) => {
        const exists = await loadItem(client, item.id, { includeArchived: true });
        if (exists) throw new ApiError(409, "Задача с таким идентификатором уже есть");
        const saved = await writeItem(client, item, request.userId);
        return { item: saved };
      });
    } catch (error) {
      validationError(error);
    }
  });

  app.patch("/api/bank/items/:id", requireCreator, async (request) => {
    const id = itemId(request.params.id);
    try {
      return await tx(pool, async (client) => {
        const found = await requireItem(client, id, { includeArchived: true });
        const baseRevision = Number(request.body?.baseRevision);
        if (!Number.isInteger(baseRevision) || baseRevision !== found.item.revision) {
          throw new ApiError(409, "Задачу изменили. Обновите карточку или перезапишите.");
        }
        const item = validateBankItemInput({ ...found.item, ...(request.body ?? {}), id, revision: found.item.revision });
        const saved = await writeItem(client, item, request.userId, { previous: found.item, comment: request.body?.comment });
        return { item: saved };
      });
    } catch (error) {
      validationError(error);
    }
  });

  app.delete("/api/bank/items/:id", requireCreator, async (request) => {
    const id = itemId(request.params.id);
    await tx(pool, async (client) => {
      const found = await requireItem(client, id, { includeArchived: true });
      await client.query("UPDATE bank_items SET status='archived', archived_at=now(), updated_by=$2, updated_at=now() WHERE id=$1", [id, request.userId]);
      invalidateBankSnapshot();
      return found;
    });
    return { ok: true };
  });

  app.post("/api/bank/items/:id/restore", requireCreator, async (request) => {
    const id = itemId(request.params.id);
    const found = await tx(pool, async (client) => {
      const current = await requireItem(client, id, { includeArchived: true });
      await client.query("UPDATE bank_items SET status='draft', archived_at=NULL, updated_by=$2, updated_at=now() WHERE id=$1", [id, request.userId]);
      invalidateBankSnapshot();
      return current.item;
    });
    return { item: { ...found, status: "draft", archivedAt: null } };
  });

  app.post("/api/bank/items/:id/duplicate", requireCreator, async (request) => {
    const id = itemId(request.params.id);
    return tx(pool, async (client) => {
      const found = await requireItem(client, id, { includeArchived: true });
      const { rows } = await client.query("SELECT id FROM bank_items");
      const copyId = nextCopyId(found.item.id, new Set(rows.map((row) => row.id)));
      const copy = { ...found.item, id: copyId, revision: 1, status: "draft", title: `${found.item.title} (копия)`, archivedAt: null };
      const saved = await writeItem(client, copy, request.userId);
      const scene = (await client.query("SELECT document FROM bank_item_scenes WHERE item_id=$1", [id])).rows[0];
      if (scene) {
        await client.query(
          "INSERT INTO bank_item_scenes (item_id, document, revision, updated_by) VALUES ($1,$2::jsonb,1,$3)",
          [copyId, JSON.stringify(scene.document), request.userId],
        );
      }
      return { item: saved };
    });
  });

  app.get("/api/bank/items/:id/scene", async (request) => {
    const id = itemId(request.params.id);
    const found = await loadItem(pool, id);
    if (!found || found.item.status !== "published") {
      const userId = await optionalUser(pool, request);
      if (!canEditLearningContent(await userRole(pool, userId)) || !found) throw new ApiError(404, "Задача не найдена");
    }
    const { rows } = await pool.query("SELECT document, revision FROM bank_item_scenes WHERE item_id=$1", [id]);
    return { scene: rows[0]?.document ?? null, revision: rows[0]?.revision ?? found.item.revision };
  });

  app.put("/api/bank/items/:id/scene", requireCreator, async (request) => {
    const id = itemId(request.params.id);
    try {
      const document = validateBoardScene(request.body?.document ?? request.body);
      return await tx(pool, async (client) => {
        const found = await requireItem(client, id, { includeArchived: true });
        const baseRevision = Number(request.body?.baseRevision);
        if (Number.isInteger(baseRevision) && baseRevision !== found.item.revision) {
          throw new ApiError(409, "Задачу изменили. Обновите сцену или перезапишите.");
        }
        const nextRevision = found.item.revision + 1;
        await client.query(
          `INSERT INTO bank_item_scenes (item_id, document, revision, updated_by, updated_at)
           VALUES ($1,$2::jsonb,$3,$4,now())
           ON CONFLICT (item_id) DO UPDATE SET document=EXCLUDED.document, revision=EXCLUDED.revision, updated_by=EXCLUDED.updated_by, updated_at=now()`,
          [id, JSON.stringify(document), nextRevision, request.userId],
        );
        await client.query("UPDATE bank_items SET revision=$2, updated_by=$3, updated_at=now() WHERE id=$1", [id, nextRevision, request.userId]);
        const item = { ...found.item, revision: nextRevision };
        await insertRevision(client, item, document, request.userId, "Сцена доски");
        invalidateBankSnapshot();
        return { item, scene: document };
      });
    } catch (error) {
      validationError(error);
    }
  });

  app.delete("/api/bank/items/:id/scene", requireCreator, async (request) => {
    const id = itemId(request.params.id);
    await tx(pool, async (client) => {
      await requireItem(client, id, { includeArchived: true });
      await client.query("DELETE FROM bank_item_scenes WHERE item_id=$1", [id]);
      invalidateBankSnapshot();
    });
    return { ok: true };
  });

  app.get("/api/bank/items/:id/revisions", requireCreator, async (request) => {
    const id = itemId(request.params.id);
    await requireItem(pool, id, { includeArchived: true });
    const { rows } = await pool.query(
      "SELECT revision, comment, created_by, created_at FROM bank_item_revisions WHERE item_id=$1 ORDER BY revision DESC",
      [id],
    );
    return {
      revisions: rows.map((row) => ({
        revision: row.revision,
        comment: row.comment,
        createdBy: row.created_by,
        createdAt: row.created_at,
      })),
    };
  });

  app.post("/api/bank/items/:id/revisions/:n/restore", requireCreator, async (request) => {
    const id = itemId(request.params.id);
    const n = Number(request.params.n);
    if (!Number.isInteger(n) || n < 1) throw new ApiError(400, "Некорректная ревизия");
    return tx(pool, async (client) => {
      const found = await requireItem(client, id, { includeArchived: true });
      const { rows } = await client.query("SELECT item, scene FROM bank_item_revisions WHERE item_id=$1 AND revision=$2", [id, n]);
      if (!rows[0]) throw new ApiError(404, "Ревизия не найдена");
      const nextRevision = found.item.revision + 1;
      const restored = validateBankItemInput({ ...rows[0].item, id, revision: found.item.revision });
      // Сцену пишем до ревизии, чтобы снимок новой ревизии содержал восстановленный рисунок.
      if (rows[0].scene) {
        await client.query(
          `INSERT INTO bank_item_scenes (item_id, document, revision, updated_by, updated_at)
           VALUES ($1,$2::jsonb,$3,$4,now())
           ON CONFLICT (item_id) DO UPDATE SET document=EXCLUDED.document, revision=EXCLUDED.revision, updated_by=EXCLUDED.updated_by, updated_at=now()`,
          [id, JSON.stringify(rows[0].scene), nextRevision, request.userId],
        );
      } else {
        await client.query("DELETE FROM bank_item_scenes WHERE item_id=$1", [id]);
      }
      const saved = await writeItem(client, restored, request.userId, { previous: found.item, comment: `Восстановлена ревизия ${n}`, forceBump: true });
      return { item: saved };
    });
  });

  app.post("/api/bank/bulk", requireCreator, async (request) => {
    const items = Array.isArray(request.body?.items) ? request.body.items : [];
    if (items.length > 400) throw new ApiError(400, "За один раз не больше 400 задач");
    const dryRun = request.body?.dryRun === true;
    const errors = [];
    const prepared = [];
    for (const [index, raw] of items.entries()) {
      try {
        prepared.push(validateBankItemInput(raw));
      } catch (error) {
        errors.push({ index, id: raw?.id, error: error instanceof Error ? error.message : "ошибка" });
      }
    }
    if (dryRun) return { ok: errors.length === 0, count: prepared.length, errors };
    if (errors.length) throw new ApiError(400, `Импорт не прошёл проверку (${errors.length}).`);
    await tx(pool, async (client) => {
      for (const item of prepared) {
        const found = await loadItem(client, item.id, { includeArchived: true });
        await writeItem(client, { ...item, revision: found ? found.item.revision : 1 }, request.userId, { previous: found?.item ?? null, comment: "Импорт" });
      }
    });
    return { ok: true, count: prepared.length, errors: [] };
  });

  app.get("/api/bank/items/:id/analytics", requireCreator, async (request) => {
    const id = itemId(request.params.id);
    await requireItem(pool, id, { includeArchived: true });
    return itemAnalytics(pool, id);
  });
}
