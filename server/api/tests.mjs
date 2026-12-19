import { canEditLearningContent } from "../../src/lib/account/roles.ts";
import { TEST_COLUMNS, TEST_INSERT_SQL, TEST_UPDATE_SQL, rowToStoredTest, testWriteParams } from "../../src/lib/tests/row.ts";
import { toTestDefinition } from "../../src/lib/tests/types.ts";
import { TestValidationError, validateTestInput } from "../../src/lib/tests/validate.ts";
import { withTransaction } from "./db.mjs";
import { ApiError } from "./service.mjs";
import { optionalUser } from "./bank.mjs";
import { testsSnapshotHash } from "./export-tests.mjs";
import { getTestsCache, invalidateTestsCache, refreshTestsCache } from "./tests-cache.mjs";

const TEST_ID = /^[a-z0-9][a-z0-9._-]{0,79}$/;

function testId(id) {
  const value = String(id ?? "").trim();
  if (!TEST_ID.test(value)) throw new ApiError(400, "Некорректный идентификатор теста");
  return value;
}

function validationError(error) {
  if (error instanceof TestValidationError) throw new ApiError(400, error.message);
  throw error;
}

async function userRole(pool, userId) {
  if (!userId) return null;
  const { rows } = await pool.query("SELECT role FROM users WHERE id = $1", [userId]);
  return rows[0]?.role ?? null;
}

async function knownQuestionIds(client) {
  const { rows } = await client.query("SELECT id FROM bank_items WHERE status <> 'archived'");
  return new Set(rows.map((row) => row.id));
}

async function loadTest(client, id, { includeArchived = false } = {}) {
  const { rows } = await client.query(`SELECT ${TEST_COLUMNS} FROM tests WHERE id = $1`, [id]);
  const row = rows[0];
  if (!row || (!includeArchived && row.status === "archived")) return null;
  return rowToStoredTest(row);
}

let snapshotCache = null;

export function invalidateTestsSnapshot() {
  snapshotCache = null;
  invalidateTestsCache();
}

async function publishedSnapshot(pool) {
  if (snapshotCache) return snapshotCache;
  const { rows } = await pool.query(`SELECT ${TEST_COLUMNS} FROM tests WHERE status = 'published' ORDER BY id`);
  const tests = rows.length ? rows.map((row) => toTestDefinition(rowToStoredTest(row))) : getTestsCache().tests;
  snapshotCache = { version: testsSnapshotHash(tests), generatedAt: new Date().toISOString(), tests };
  await refreshTestsCache(pool);
  return snapshotCache;
}

async function tx(pool, work) {
  const result = await withTransaction(pool, work);
  invalidateTestsSnapshot();
  await refreshTestsCache(pool);
  return result;
}

export function registerTestsRoutes(app, pool, authed) {
  const requireEditor = {
    preHandler: async (request) => {
      await authed.preHandler(request);
      const role = await userRole(pool, request.userId);
      if (!canEditLearningContent(role)) throw new ApiError(403, "Редактировать тесты может только автор");
    },
  };

  app.get("/api/tests", async (request) => {
    const userId = await optionalUser(pool, request);
    const editor = canEditLearningContent(await userRole(pool, userId));
    const status = typeof request.query?.status === "string" ? request.query.status : "";
    if (!editor) {
      const snapshot = await publishedSnapshot(pool);
      return { tests: snapshot.tests };
    }
    const params = [];
    let where = "status <> 'archived'";
    if (status) {
      params.push(status);
      where = "status = $1";
    }
    const { rows } = await pool.query(`SELECT ${TEST_COLUMNS} FROM tests WHERE ${where} ORDER BY id`, params);
    return { tests: rows.map(rowToStoredTest) };
  });

  app.get("/api/tests/snapshot", async (request, reply) => {
    const snapshot = await publishedSnapshot(pool);
    reply.header("ETag", `"${snapshot.version}"`);
    if (request.headers["if-none-match"] === `"${snapshot.version}"`) return reply.code(304).send();
    return snapshot;
  });

  app.get("/api/tests/:id", async (request) => {
    const id = testId(request.params.id);
    const userId = await optionalUser(pool, request);
    const editor = canEditLearningContent(await userRole(pool, userId));
    const found = await loadTest(pool, id, { includeArchived: editor });
    if (found && (found.status === "published" || editor)) return { test: editor ? found : toTestDefinition(found) };
    if (!found && !editor) {
      const { getPublishedTest } = await import("./tests-cache.mjs");
      const fallback = getPublishedTest(id);
      if (fallback) return { test: fallback };
    }
    throw new ApiError(404, "Тест не найден");
  });

  app.post("/api/tests", requireEditor, async (request) => {
    try {
      return await tx(pool, async (client) => {
        const item = validateTestInput(
          { ...(request.body ?? {}), status: request.body?.status ?? "draft", revision: 1 },
          { knownQuestionIds: await knownQuestionIds(client) },
        );
        const exists = await loadTest(client, item.id, { includeArchived: true });
        if (exists) throw new ApiError(409, "Тест с таким идентификатором уже есть");
        await client.query(TEST_INSERT_SQL, testWriteParams(item, request.userId, item.status === "archived" ? new Date().toISOString() : null));
        return { test: await loadTest(client, item.id, { includeArchived: true }) };
      });
    } catch (error) {
      validationError(error);
    }
  });

  app.patch("/api/tests/:id", requireEditor, async (request) => {
    const id = testId(request.params.id);
    try {
      return await tx(pool, async (client) => {
        const found = await loadTest(client, id, { includeArchived: true });
        if (!found) throw new ApiError(404, "Тест не найден");
        const baseRevision = Number(request.body?.baseRevision);
        if (!Number.isInteger(baseRevision) || baseRevision !== found.revision) {
          throw new ApiError(409, "Тест изменили. Обновите карточку или перезапишите.");
        }
        const item = validateTestInput(
          { ...found, ...(request.body ?? {}), id, revision: found.revision + 1 },
          { knownQuestionIds: await knownQuestionIds(client) },
        );
        const archivedAt = item.status === "archived" ? found.archivedAt ?? new Date().toISOString() : null;
        await client.query(TEST_UPDATE_SQL, testWriteParams(item, request.userId, archivedAt));
        return { test: await loadTest(client, id, { includeArchived: true }) };
      });
    } catch (error) {
      validationError(error);
    }
  });

  app.delete("/api/tests/:id", requireEditor, async (request) => {
    const id = testId(request.params.id);
    await tx(pool, async (client) => {
      const found = await loadTest(client, id, { includeArchived: true });
      if (!found) throw new ApiError(404, "Тест не найден");
      await client.query("UPDATE tests SET status='archived', archived_at=now(), updated_by=$2, updated_at=now() WHERE id=$1", [id, request.userId]);
    });
    return { ok: true };
  });

  app.post("/api/tests/:id/restore", requireEditor, async (request) => {
    const id = testId(request.params.id);
    const test = await tx(pool, async (client) => {
      const found = await loadTest(client, id, { includeArchived: true });
      if (!found) throw new ApiError(404, "Тест не найден");
      await client.query("UPDATE tests SET status='draft', archived_at=NULL, updated_by=$2, updated_at=now() WHERE id=$1", [id, request.userId]);
      return loadTest(client, id, { includeArchived: true });
    });
    return { test };
  });

  app.post("/api/tests/bulk", requireEditor, async (request) => {
    const items = Array.isArray(request.body?.tests) ? request.body.tests : Array.isArray(request.body?.items) ? request.body.items : [];
    if (items.length > 100) throw new ApiError(400, "За один раз не больше 100 тестов");
    const dryRun = request.body?.dryRun === true;
    const errors = [];
    const prepared = [];
    const known = await knownQuestionIds(pool);
    for (const [index, raw] of items.entries()) {
      try {
        prepared.push(validateTestInput(raw, { knownQuestionIds: known }));
      } catch (error) {
        errors.push({ index, id: raw?.id, error: error instanceof Error ? error.message : "ошибка" });
      }
    }
    if (dryRun) return { ok: errors.length === 0, count: prepared.length, errors };
    if (errors.length) throw new ApiError(400, `Импорт не прошёл проверку (${errors.length}).`);
    await tx(pool, async (client) => {
      for (const item of prepared) {
        const found = await loadTest(client, item.id, { includeArchived: true });
        if (found) {
          await client.query(TEST_UPDATE_SQL, testWriteParams({ ...item, revision: found.revision + 1 }, request.userId, item.status === "archived" ? new Date().toISOString() : null));
        } else {
          await client.query(TEST_INSERT_SQL, testWriteParams({ ...item, revision: 1 }, request.userId, item.status === "archived" ? new Date().toISOString() : null));
        }
      }
    });
    return { ok: true, count: prepared.length, errors: [] };
  });
}
