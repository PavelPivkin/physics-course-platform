import { bankItemToBoardTask, bankItemToQuestion } from "../../src/lib/bank/convert.ts";
import { legacyBankItems } from "../../src/lib/bank/fromLegacy.ts";
import { hydratePublishedBank } from "../../src/lib/bank/published.ts";
import { ITEM_COLUMNS, rowToBankItem } from "../../src/lib/bank/row.ts";

function mapsFrom(items, scenes = {}) {
  const questions = [];
  const questionById = new Map();
  const boardTaskById = new Map();
  for (const item of items) {
    if (item.status && item.status !== "published") continue;
    const question = bankItemToQuestion(item);
    if (question) {
      questions.push(question);
      questionById.set(question.id, question);
    }
    const task = bankItemToBoardTask(item);
    if (task) boardTaskById.set(task.id, task);
  }
  const singles = questions.filter((question) => question.kind === "single");
  return {
    items,
    scenes,
    questions,
    questionById,
    boardTaskById,
    singles,
    singleById: new Map(singles.map((question) => [question.id, question])),
  };
}

let cache = mapsFrom(legacyBankItems());
hydratePublishedBank(cache.items);

export function getBankCache() {
  return cache;
}

export function getQuestion(id) {
  return cache.questionById.get(id);
}

export function getBoardTask(id) {
  return cache.boardTaskById.get(id);
}

export function publishedQuestions() {
  return cache.questions;
}

export function publishedSingles() {
  return cache.singles;
}

export function duelQuestionPool() {
  return cache.singles.filter((question) => !question.visual);
}

export function sceneOf(id) {
  return cache.scenes[id] ?? null;
}

export function invalidateBankCache() {
  cache = mapsFrom(legacyBankItems());
  hydratePublishedBank(cache.items);
}

export async function refreshBankCache(pool) {
  if (!pool) return cache;
  try {
    const { rows } = await pool.query(`SELECT ${ITEM_COLUMNS} FROM bank_items WHERE status = 'published' ORDER BY id`);
    if (!rows.length) return cache;
    const items = rows.map(rowToBankItem);
    const scenes = {};
    const sceneRows = await pool.query(
      `SELECT s.item_id, s.document FROM bank_item_scenes s
       JOIN bank_items i ON i.id = s.item_id WHERE i.status = 'published'`,
    );
    for (const row of sceneRows.rows) scenes[row.item_id] = row.document;
    cache = mapsFrom(items, scenes);
    hydratePublishedBank(items);
  } catch {
    /* оставляем TS-снимок, если таблицы ещё нет */
  }
  return cache;
}
