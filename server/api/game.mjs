import { graphNodeById } from "../../src/data/intensiveGraph.ts";
import { questionById } from "../../src/data/questionBank.ts";
import {
  BASE_INSTANCE,
  GRADER_VERSION,
  gradeQuestion,
  hasCustomGrader,
  instanceIds,
  instantiateQuestion,
  optionIdOf,
} from "../../src/lib/assessment/grading.ts";
import {
  buyStreakFreeze,
  completeRound,
  equipItem,
  placeStreakBet,
  purchaseItem,
  recordAnswer,
  startFiveMinute,
} from "../../src/lib/gamification/economy.ts";
import { hasFeatureAccess } from "../../src/lib/gamification/entitlements.ts";
import { computeNodeStatuses, nodeQuiz } from "../../src/lib/gamification/graph.ts";

/**
 * Серверное применение событий игрока. Те же reducers, что и в браузере: правила экономики существуют в одном месте.
 * Функция чистая: возвращает новое состояние и описание того, что нужно записать в базу.
 */

const MAX_ID = 120;
const text = (value, limit = MAX_ID) => String(value ?? "").slice(0, limit);

const clampInt = (value, min, max, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(Math.round(number), max)) : fallback;
};

/** Ограничивает форму и размер ответа ученика: строка, число, список строк или словарь строк. */
export function sanitizeResponse(value) {
  if (typeof value === "string") return value.slice(0, 200);
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => text(item, 40));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).slice(0, 20).map(([key, item]) => [text(key, 40), text(item, 200)]));
  }
  return null;
}

/** Максимальный балл вопроса: для multi — число верных вариантов, для cloze — число пропусков. */
function gradeMaxScore(question, instanceId) {
  const item = instantiateQuestion(question, instanceId);
  if (item.kind === "multi") return item.answers.length;
  if (item.kind === "cloze") return item.blanks.length;
  if (item.kind === "match") return item.left.length;
  return 1;
}

function reject(state, reason) {
  return { state, events: [], rejected: reason, attempts: [], nodes: [] };
}

/**
 * @param {object} state PlayerState
 * @param {{type: string, payload?: any}} event
 * @param {Date} now
 * @param {{ intensiveOpenBeta: boolean }} options
 */
export function applyGameEvent(state, event, now, options) {
  const payload = event.payload ?? {};
  switch (event.type) {
    case "answer": {
      const questionId = text(payload.questionId);
      if (!questionId) return reject(state, "Нет questionId");
      const question = questionById.get(questionId);
      const instanceId = text(payload.instanceId, 40) || BASE_INSTANCE;
      if (question && !instanceIds(question).includes(instanceId)) return reject(state, "Неизвестный вариант вопроса");
      const timedOut = payload.timedOut === true;
      const skipped = payload.skipped === true;
      let response = sanitizeResponse(payload.response);
      // Старый формат клиента: индекс выбранного варианта для вопросов с одним ответом.
      if (response === null && question?.kind === "single" && Number.isInteger(payload.answerIndex)) {
        response = optionIdOf(payload.answerIndex);
      }
      let correct = Boolean(payload.correct);
      let verified = false;
      let score = correct ? 1 : 0;
      let maxScore = 1;
      if (question) {
        if (timedOut || skipped) {
          correct = false;
          score = 0;
          maxScore = gradeMaxScore(question, instanceId);
          verified = true;
        } else if (response !== null) {
          const grade = gradeQuestion(question, response, instanceId);
          if (!grade) return reject(state, "Для этого вопроса нет серверной проверки");
          ({ correct, score, maxScore } = grade);
          verified = true;
        } else if (question.kind === "custom" && !hasCustomGrader(question.mechanicId)) {
          return reject(state, "Для этого вопроса нет серверной проверки");
        }
      }
      const skill = question?.skill ?? text(payload.skill, 80);
      if (!skill) return reject(state, "Нет навыка");
      const source = text(payload.source, 40) || "trainer";
      const result = recordAnswer(state, { source, questionId, skill, correct }, now);
      if (!verified) {
        score = correct ? 1 : 0;
        maxScore = 1;
      }
      return {
        state: result.state,
        events: result.events,
        attempts: [{
          questionId,
          skill,
          source,
          correct,
          verified,
          revision: question?.revision ?? clampInt(payload.revision, 1, 1000, 1),
          instanceId,
          seed: Number.isSafeInteger(payload.seed) ? payload.seed : null,
          sessionId: payload.sessionId ? text(payload.sessionId, 80) : null,
          context: payload.context ? text(payload.context, 120) : null,
          response,
          score,
          maxScore,
          hintsUsed: clampInt(payload.hintsUsed, 0, 20, 0),
          timedOut,
          skipped,
          durationMs: payload.durationMs === undefined ? null : clampInt(payload.durationMs, 0, 3_600_000, 0),
          timeLimitSec: payload.timeLimitSec === undefined ? null : clampInt(payload.timeLimitSec, 0, 3600, 0),
          graderVersion: verified ? GRADER_VERSION : null,
        }],
        nodes: [],
      };
    }
    case "five-start": {
      const ids = Array.isArray(payload.questionIds) ? payload.questionIds.map((id) => text(id)) : [];
      const valid = ids.length === 5 && new Set(ids).size === 5 && ids.every((id) => questionById.has(id));
      if (!valid) return reject(state, "Пятиминутка должна состоять из пяти разных вопросов банка");
      const result = startFiveMinute(state, ids, now);
      return { state: result.state, events: result.events, attempts: [], nodes: [] };
    }
    case "round": {
      const source = text(payload.source, 40) || "trainer";
      const total = Math.max(0, Math.min(Number(payload.total) || 0, 50));
      const correct = Math.max(0, Math.min(Number(payload.correct) || 0, total));
      const nodeId = payload.nodeId ? text(payload.nodeId, 40) : undefined;
      if (nodeId) {
        const node = graphNodeById.get(nodeId);
        if (!node) return reject(state, "Неизвестный узел");
        const full = hasFeatureAccess(state.profile, "intensive_full_graph", { intensiveOpenBeta: options.intensiveOpenBeta }, now);
        const status = computeNodeStatuses(state.progress, full, now)[nodeId];
        if (status === "locked" || status === "paywalled") return reject(state, "Узел недоступен");
        if (total !== nodeQuiz(node).length) return reject(state, "Размер зачёта не совпадает с узлом");
      }
      const result = completeRound(state, { source, correct, total, nodeId, attemptId: payload.attemptId ? text(payload.attemptId) : undefined }, now);
      return {
        state: result.state,
        events: result.events,
        attempts: [],
        nodes: nodeId && result.state.progress.nodes[nodeId] ? [{ nodeId, ...result.state.progress.nodes[nodeId] }] : [],
        passed: result.passed,
        nodeCompleted: result.nodeCompleted,
      };
    }
    case "purchase": {
      const result = purchaseItem(state, text(payload.itemId, 60), now);
      return result.ok ? { state: result.state, events: result.events, attempts: [], nodes: [] } : reject(state, result.reason);
    }
    case "equip": {
      const result = equipItem(state, text(payload.itemId, 60));
      return result.ok ? { state: result.state, events: [], attempts: [], nodes: [] } : reject(state, result.reason);
    }
    case "freeze": {
      const result = buyStreakFreeze(state, now);
      return result.ok ? { state: result.state, events: result.events, attempts: [], nodes: [] } : reject(state, result.reason);
    }
    case "bet": {
      const result = placeStreakBet(state, now);
      return result.ok ? { state: result.state, events: result.events, attempts: [], nodes: [] } : reject(state, result.reason);
    }
    default:
      return reject(state, "Неизвестный тип события");
  }
}

/** Сравнивает кошельки до и после, чтобы записать изменения в журнал экономики. */
export function ledgerDelta(before, after) {
  const rows = [];
  const lumens = after.progress.lumens - before.progress.lumens;
  const impulse = after.progress.totalImpulse - before.progress.totalImpulse;
  if (impulse) rows.push({ currency: "impulse", amount: impulse });
  if (lumens) rows.push({ currency: "lumens", amount: lumens });
  return rows;
}
