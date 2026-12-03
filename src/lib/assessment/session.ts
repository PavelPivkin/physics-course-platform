import type {
  QuestionItem,
  SessionItem,
  TestDefinition,
  TestSession,
  VariablePool,
} from "../../types/assessment.ts";
import { instanceIds, instantiateQuestion } from "./grading.ts";

/** Детерминированный генератор: один seed — один и тот же набор и порядок. */
export function mulberry32(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function seededShuffle<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

export function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

export function matchesPool(question: QuestionItem, pool: VariablePool): boolean {
  if (question.inVariablePools === false) return false;
  if (pool.nodes?.length && !pool.nodes.includes(question.node)) return false;
  if (pool.tags?.length && !pool.tags.some((tag) => question.tags.includes(tag))) return false;
  if (pool.levels?.length && !pool.levels.includes(question.level)) return false;
  if (pool.kinds?.length && !pool.kinds.includes(question.kind)) return false;
  if (pool.skillIds?.length && !pool.skillIds.some((id) => question.skillIds.includes(id))) return false;
  return true;
}

/** Все вопросы банка, которые могут попасть в тест: ядро и кандидаты вариативных пулов. */
export function testCandidates(test: TestDefinition, bank: QuestionItem[]): QuestionItem[] {
  const core = new Set(test.coreQuestionIds);
  return bank.filter((question) => core.has(question.id) || test.variablePools.some((pool) => matchesPool(question, pool)));
}

function pickInstance(question: QuestionItem, seed: number): string {
  const ids = instanceIds(question);
  return ids[Math.floor(mulberry32(hashString(`${seed}:instance:${question.id}`))() * ids.length)];
}

/**
 * Собирает сессию теста: постоянное ядро в начале, затем вариативная часть из пулов.
 * Экземпляры шаблонов выбираются по seed, поэтому сессию можно точно восстановить.
 */
export function buildTestSession(test: TestDefinition, bank: QuestionItem[], seed: number): TestSession {
  const byId = new Map(bank.map((question) => [question.id, question]));
  const used = new Set<string>();
  const items: SessionItem[] = [];

  const push = (question: QuestionItem, part: SessionItem["part"]) => {
    const instanceId = pickInstance(question, seed);
    used.add(question.id);
    items.push({ questionId: question.id, instanceId, part, question: instantiateQuestion(question, instanceId) });
  };

  for (const id of test.coreQuestionIds) {
    const question = byId.get(id);
    if (!question) throw new Error(`Тест ${test.id}: в банке нет вопроса ${id}`);
    push(question, "core");
  }

  const variable: QuestionItem[] = [];
  for (const pool of test.variablePools) {
    const candidates = bank.filter((question) => !used.has(question.id) && matchesPool(question, pool));
    const picked = seededShuffle(candidates, mulberry32(hashString(`${seed}:pool:${pool.id}`))).slice(0, pool.count);
    for (const question of picked) {
      used.add(question.id);
      variable.push(question);
    }
  }
  // Вариативная часть идёт от простого к сложному; порядок внутри уровня задаёт seed.
  variable.sort((a, b) => a.level - b.level);
  for (const question of variable) push(question, "variable");

  return { testId: test.id, seed, sessionId: `${test.id}:${seed.toString(36)}`, items };
}

/** Сессия фиксированного набора вопросов (узел карты): без пулов, но с экземплярами по seed. */
export function buildFixedSession(sessionKey: string, questions: QuestionItem[], seed: number): TestSession {
  const items = questions.map((question): SessionItem => {
    const instanceId = pickInstance(question, seed);
    return { questionId: question.id, instanceId, part: "core", question: instantiateQuestion(question, instanceId) };
  });
  return { testId: sessionKey, seed, sessionId: `${sessionKey}:${seed.toString(36)}`, items };
}
