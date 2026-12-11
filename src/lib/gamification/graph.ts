import { graphNodes, REFRESH_AFTER_DAYS, type GraphNode } from "../../data/intensiveGraph.ts";
import type { QuestionItem } from "../../types/assessment.ts";
import { questionBank, questionsForNodeIds } from "../bank/published.ts";
import type { GraphNodeStatus, ProgressState } from "../../types/gamification.ts";
import { dateKey, daysBetween } from "./dates.ts";

const BOSS_QUESTION_LIMIT = 8;
const FINAL_QUESTION_LIMIT = 10;

/** Проверка DAG: все пререквизиты существуют, циклов нет. Возвращает список проблем. */
export function validateGraph(nodes: GraphNode[] = graphNodes): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const node of nodes) {
    if (ids.has(node.id)) problems.push(`Дубликат узла ${node.id}`);
    ids.add(node.id);
  }
  for (const node of nodes) {
    for (const prerequisite of node.prerequisites) {
      if (!ids.has(prerequisite)) problems.push(`Узел ${node.id}: нет пререквизита ${prerequisite}`);
      if (prerequisite === node.id) problems.push(`Узел ${node.id} ссылается сам на себя`);
    }
  }
  const state = new Map<string, 0 | 1 | 2>();
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const visit = (id: string, trail: string[]) => {
    const mark = state.get(id);
    if (mark === 2) return;
    if (mark === 1) {
      problems.push(`Цикл в графе: ${[...trail, id].join(" → ")}`);
      return;
    }
    state.set(id, 1);
    for (const prerequisite of byId.get(id)?.prerequisites ?? []) {
      if (byId.has(prerequisite)) visit(prerequisite, [...trail, id]);
    }
    state.set(id, 2);
  };
  for (const node of nodes) visit(node.id, []);
  return problems;
}

export function isNodeStale(progress: ProgressState, nodeId: string, now: Date): boolean {
  const record = progress.nodes[nodeId];
  if (!record) return false;
  const since = record.lastRefreshedOn ?? record.completedOn;
  return daysBetween(since, dateKey(now)) >= REFRESH_AFTER_DAYS;
}

/**
 * Статус каждого узла. `fullAccess` — есть ли доступ ко всей карте (подписка, учитель или открытое тестирование).
 * Пройденные узлы остаются пройденными, даже если подписка закончилась.
 */
export function computeNodeStatuses(
  progress: ProgressState,
  fullAccess: boolean,
  now: Date,
  nodes: GraphNode[] = graphNodes,
): Record<string, GraphNodeStatus> {
  const statuses: Record<string, GraphNodeStatus> = {};
  const isDone = (id: string) => statuses[id] === "completed" || statuses[id] === "needs_refresh";

  // Узлы упорядочены так, что пререквизиты идут раньше зависимых; для надёжности делаем несколько проходов.
  const pending = [...nodes];
  let guard = nodes.length + 2;
  while (pending.length && guard-- > 0) {
    for (let index = 0; index < pending.length; index += 1) {
      const node = pending[index];
      if (!node.prerequisites.every((id) => id in statuses)) continue;
      if (progress.nodes[node.id]) {
        statuses[node.id] = isNodeStale(progress, node.id, now) ? "needs_refresh" : "completed";
      } else if (!node.freeTier && !fullAccess) {
        statuses[node.id] = "paywalled";
      } else if (!node.prerequisites.every(isDone)) {
        statuses[node.id] = "locked";
      } else {
        statuses[node.id] = "available";
      }
      pending.splice(index, 1);
      index -= 1;
    }
  }
  for (const node of pending) statuses[node.id] = "locked";
  return statuses;
}

/** Узлы, над которыми ученик сейчас работает: доступные, затем требующие освежения. */
export function currentNodeIds(statuses: Record<string, GraphNodeStatus>, nodes: GraphNode[] = graphNodes): string[] {
  const available = nodes.filter((node) => statuses[node.id] === "available" && node.kind === "skill").map((node) => node.id);
  if (available.length) return available;
  const refresh = nodes.filter((node) => statuses[node.id] === "needs_refresh" && node.kind === "skill").map((node) => node.id);
  if (refresh.length) return refresh;
  return nodes.filter((node) => node.kind === "skill").map((node) => node.id);
}

/** Сколько узлов-навыков пройдено и сколько всего. */
export function graphSummary(statuses: Record<string, GraphNodeStatus>, nodes: GraphNode[] = graphNodes) {
  const total = nodes.length;
  const done = nodes.filter((node) => statuses[node.id] === "completed" || statuses[node.id] === "needs_refresh").length;
  return { done, total, ratio: total ? done / total : 0 };
}

/** Берёт вопросы по очереди из каждого узла, чтобы мини-пробник был смешанным. */
function roundRobin(questions: QuestionItem[], nodeIds: string[], limit: number): QuestionItem[] {
  const buckets = nodeIds.map((id) => questions.filter((question) => question.node === id));
  const result: QuestionItem[] = [];
  for (let round = 0; result.length < limit; round += 1) {
    let added = false;
    for (const bucket of buckets) {
      if (bucket[round] && result.length < limit) {
        result.push(bucket[round]);
        added = true;
      }
    }
    if (!added) break;
  }
  return result;
}

/** Вопросы зачёта узла: для навыков — вопросы узла, для боссов — смесь из ветки, для финала — смесь всех веток. */
export function nodeQuiz(node: GraphNode, nodes: GraphNode[] = graphNodes): QuestionItem[] {
  if (node.kind === "skill") {
    return questionsForNodeIds([node.id]).filter((question) => question.inVariablePools !== false).sort((a, b) => a.level - b.level);
  }
  const byId = new Map(nodes.map((item) => [item.id, item]));
  const collectSkills = (id: string, seen = new Set<string>()): string[] => {
    const current = byId.get(id);
    if (!current || seen.has(id)) return [];
    seen.add(id);
    const own = current.kind === "skill" ? [id] : [];
    return [...own, ...current.prerequisites.flatMap((prerequisite) => collectSkills(prerequisite, seen))];
  };
  const skillNodes = collectSkills(node.id).filter((id) => byId.get(id)?.lane !== "foundation");
  const limit = node.kind === "final" ? FINAL_QUESTION_LIMIT : BOSS_QUESTION_LIMIT;
  const hard = questionBank.filter((question) => question.level >= 2 && question.inVariablePools !== false);
  const picked = roundRobin(hard, skillNodes.reverse(), limit);
  return picked.sort((a, b) => a.level - b.level);
}
