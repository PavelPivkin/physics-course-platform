import { graphNodeById } from "../../src/data/intensiveGraph.ts";
import { questionById } from "../../src/data/questionBank.ts";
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
      let correct = Boolean(payload.correct);
      let verified = false;
      // Для вопросов банка верность считаем сами, если клиент прислал выбранный вариант.
      if (question && Number.isInteger(payload.answerIndex)) {
        correct = payload.answerIndex === question.answer;
        verified = true;
      }
      const skill = question?.skill ?? text(payload.skill, 80);
      if (!skill) return reject(state, "Нет навыка");
      const source = text(payload.source, 40) || "trainer";
      const result = recordAnswer(state, { source, questionId, skill, correct }, now);
      return {
        state: result.state,
        events: result.events,
        attempts: [{ questionId, skill, source, correct, verified }],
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
