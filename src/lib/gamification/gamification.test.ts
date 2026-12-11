import assert from "node:assert/strict";
import test from "node:test";
import { graphNodes } from "../../data/intensiveGraph.ts";
import { questionBank, questionById, singleQuestions } from "../../data/questionBank.ts";
import { STREAK_FREEZE_PRICE } from "../../data/avatarCatalog.ts";
import { generateFiveMinute } from "./dailyGenerator.ts";
import { addDays, dateKey, daysBetween, isoWeekKey } from "./dates.ts";
import {
  advanceDay,
  buyStreakFreeze,
  completeRound,
  createInitialState,
  dailyQuests,
  dueSkills,
  ECONOMY,
  mergeGuestIntoAccount,
  normalizeState,
  placeStreakBet,
  recordAnswer,
  startFiveMinute,
  streakStartedOn,
  streakStatus,
} from "./economy.ts";
import { DEFAULT_ENTITLEMENT_CONFIG, hasFeatureAccess, INTENSIVE_OPEN_BETA, resolveEntitlementConfig } from "./entitlements.ts";
import { computeNodeStatuses, currentNodeIds, graphSummary, nodeQuiz, validateGraph } from "./graph.ts";
import { buildReport, decodeReport, encodeReport } from "./report.ts";
import { GamificationStore, STORAGE_KEY, type StorageLike } from "./store.ts";
import type { PlayerState } from "../../types/gamification.ts";

const day = (key: string, hour = 12) => new Date(`${key}T${String(hour).padStart(2, "0")}:00:00`);

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

/** Ответить на `count` разных вопросов за день, чтобы засчитать день в серию. */
function answerDay(state: PlayerState, key: string, count: number = ECONOMY.streakAnswers, correct = true): PlayerState {
  let current = state;
  for (let index = 0; index < count; index += 1) {
    current = recordAnswer(current, { source: "t", questionId: `${key}-${index}`, skill: "Навык", correct }, day(key)).state;
  }
  return current;
}

/* ---------- Даты ---------- */

test("даты: ключ, разница и неделя ISO", () => {
  assert.equal(dateKey(day("2026-11-28")), "2026-11-28");
  assert.equal(daysBetween("2026-11-28", "2026-12-01"), 3);
  assert.equal(addDays("2026-12-30", 3), "2027-01-02");
  assert.equal(isoWeekKey("2026-11-28"), isoWeekKey("2026-11-23"));
  assert.notEqual(isoWeekKey("2026-11-28"), isoWeekKey("2026-11-30"));
});

/* ---------- Экономика ---------- */

test("первый верный ответ даёт 10 импульса, повторный — 2, неверный — 0", () => {
  let state = createInitialState(day("2026-11-28"));
  state = recordAnswer(state, { source: "t", questionId: "q1", skill: "S", correct: true }, day("2026-11-28")).state;
  assert.equal(state.progress.totalImpulse, ECONOMY.impulseFirstCorrect);
  state = recordAnswer(state, { source: "t", questionId: "q1", skill: "S", correct: true }, day("2026-11-28")).state;
  assert.equal(state.progress.totalImpulse, ECONOMY.impulseFirstCorrect + ECONOMY.impulseRepeatCorrect);
  state = recordAnswer(state, { source: "t", questionId: "q2", skill: "S", correct: false }, day("2026-11-28")).state;
  assert.equal(state.progress.totalImpulse, ECONOMY.impulseFirstCorrect + ECONOMY.impulseRepeatCorrect);
});

test("импульс — не валюта: за него нельзя ничего купить и он не тратится", () => {
  let state = createInitialState(day("2026-11-28"));
  state = answerDay(state, "2026-11-28");
  const impulse = state.progress.totalImpulse;
  const bought = buyStreakFreeze(state, day("2026-11-28"));
  assert.equal(bought.state.progress.totalImpulse, impulse);
});

test("серия: 5 ответов засчитывают день, второй день продолжает, пропуск сбрасывает", () => {
  let state = createInitialState(day("2026-11-28"));
  state = answerDay(state, "2026-11-28", 4);
  assert.equal(state.progress.currentStreak, 0);
  state = answerDay(state, "2026-11-28", 5);
  assert.equal(state.progress.currentStreak, 1);
  state = answerDay(state, "2026-11-29");
  assert.equal(state.progress.currentStreak, 2);
  assert.equal(streakStatus(state.progress, day("2026-11-29")).state, "safe");
  assert.equal(streakStatus(state.progress, day("2026-11-30")).state, "at_risk");
  assert.equal(streakStatus(state.progress, day("2026-12-03")).current, 0);
  const next = advanceDay(state, day("2026-12-03")).state;
  assert.equal(next.progress.currentStreak, 0);
  assert.equal(next.progress.longestStreak, 2);
});

test("серия: первый день считается от последнего закрытого дня", () => {
  let state = createInitialState(day("2026-11-28"));
  assert.equal(streakStartedOn(state.progress, day("2026-11-28")), null);
  state = answerDay(state, "2026-11-28");
  assert.equal(streakStartedOn(state.progress, day("2026-11-28")), "2026-11-28");
  state = answerDay(state, "2026-11-29");
  state = answerDay(state, "2026-11-30");
  assert.equal(state.progress.currentStreak, 3);
  assert.equal(streakStartedOn(state.progress, day("2026-11-30")), "2026-11-28");
});

test("заморозка серии: покупка за Люмены, лимит и спасение серии при пропуске дня", () => {
  let state = createInitialState(day("2026-11-28"));
  state.progress.lumens = 200;
  state = answerDay(state, "2026-11-28");
  const before = state.progress.lumens;
  const bought = buyStreakFreeze(state, day("2026-11-28"));
  assert.equal(bought.ok, true);
  state = bought.state;
  assert.equal(state.progress.lumens, before - STREAK_FREEZE_PRICE);
  assert.equal(state.progress.streakFreezes, 1);

  // Пропустили 29-е: серия сохраняется, заморозка тратится.
  state = advanceDay(state, day("2026-11-30")).state;
  assert.equal(state.progress.currentStreak, 1);
  assert.equal(state.progress.streakFreezes, 0);

  // Лимит двух заморозок.
  state = buyStreakFreeze(state, day("2026-11-30")).state;
  state = buyStreakFreeze(state, day("2026-11-30")).state;
  assert.equal(state.progress.streakFreezes, 2);
  assert.equal(buyStreakFreeze(state, day("2026-11-30")).ok, false);
});

test("заморозку нельзя купить без Люменов", () => {
  const state = createInitialState(day("2026-11-28"));
  state.progress.lumens = 0;
  assert.equal(buyStreakFreeze(state, day("2026-11-28")).ok, false);
});

test("ставка на серию: нужна серия и Люмены, выигрыш после 7 дополнительных дней", () => {
  let state = createInitialState(day("2026-11-28"));
  assert.equal(placeStreakBet(state, day("2026-11-28")).ok, false, "без серии ставка недоступна");

  state.progress.lumens = 100;
  state = answerDay(state, "2026-11-28");
  const lumensBeforeBet = state.progress.lumens;
  const placed = placeStreakBet(state, day("2026-11-28"));
  assert.equal(placed.ok, true);
  state = placed.state;
  assert.equal(state.progress.lumens, lumensBeforeBet - ECONOMY.bet.stake);
  assert.equal(state.progress.bet?.status, "active");
  assert.equal(placeStreakBet(state, day("2026-11-28")).ok, false, "вторая ставка запрещена");

  const afterBet = state.progress.lumens;
  for (let offset = 1; offset <= ECONOMY.bet.days; offset += 1) {
    state = answerDay(state, addDays("2026-11-28", offset));
  }
  assert.equal(state.progress.bet?.status, "won");
  assert.ok(state.progress.lumens >= afterBet + ECONOMY.bet.payout);
});

test("рубежи серии начисляют Люмены один раз", () => {
  let state = createInitialState(day("2026-11-01"));
  for (let offset = 0; offset < 8; offset += 1) state = answerDay(state, addDays("2026-11-01", offset));
  assert.equal(state.progress.currentStreak, 8);
  assert.deepEqual(state.progress.claimedMilestones, [7]);
  const milestoneEntries = state.progress.ledger.filter((entry) => entry.reason.includes("рубеж серии"));
  assert.equal(milestoneEntries.length, 1);
});

test("недельный импульс сбрасывается в новую ISO-неделю, общий — нет", () => {
  let state = createInitialState(day("2026-11-28"));
  state = answerDay(state, "2026-11-28");
  const total = state.progress.totalImpulse;
  assert.ok(state.progress.weeklyImpulse > 0);
  state = advanceDay(state, day("2026-12-01")).state;
  assert.equal(state.progress.weeklyImpulse, 0);
  assert.equal(state.progress.totalImpulse, total);
});

test("квесты дня и пятиминутка начисляют награду ровно один раз", () => {
  let state = createInitialState(day("2026-11-28"));
  const ids = ["a", "b", "c", "d", "e"];
  state = startFiveMinute(state, ids, day("2026-11-28")).state;
  for (const id of ids) state = recordAnswer(state, { source: "daily", questionId: id, skill: "S", correct: true }, day("2026-11-28")).state;
  const lumens = state.progress.lumens;
  assert.equal(state.progress.daily.fiveMinute?.rewarded, true);
  assert.equal(state.progress.currentStreak, 1, "пятиминутка засчитывает день");
  // Повторный ответ на ту же задачу пятиминутки игнорируется.
  const again = recordAnswer(state, { source: "daily", questionId: "a", skill: "S", correct: true }, day("2026-11-28")).state;
  assert.equal(again.progress.lumens, lumens);
  assert.equal(again.progress.daily.answered, state.progress.daily.answered);
  const quests = dailyQuests(again.progress);
  assert.equal(quests[0].done, true);
});

test("зачёт узла: порог 70%, первая награда один раз, освежение через 14 дней", () => {
  let state = createInitialState(day("2026-11-28"));
  const failed = completeRound(state, { source: "node-math", nodeId: "math", correct: 2, total: 5 }, day("2026-11-28"));
  assert.equal(failed.passed, false);
  assert.equal(failed.state.progress.nodes.math, undefined);

  const passed = completeRound(state, { source: "node-math", nodeId: "math", correct: 4, total: 5 }, day("2026-11-28"));
  assert.equal(passed.passed, true);
  assert.equal(passed.nodeCompleted, true);
  assert.ok(passed.state.progress.nodes.math);
  state = passed.state;
  const lumens = state.progress.lumens;

  const repeat = completeRound(state, { source: "node-math", nodeId: "math", correct: 5, total: 5 }, day("2026-11-29"));
  assert.equal(repeat.nodeCompleted, false);
  assert.equal(repeat.state.progress.lumens, lumens);

  const refresh = completeRound(state, { source: "node-math", nodeId: "math", correct: 5, total: 5 }, day("2026-12-13"));
  assert.equal(refresh.nodeCompleted, true);
  assert.equal(refresh.state.progress.lumens, lumens + ECONOMY.node.refreshLumens);
});

test("раунд с тем же attemptId не начисляет награду дважды", () => {
  const state = createInitialState(day("2026-11-28"));
  const first = completeRound(state, { source: "term-sorter", correct: 10, total: 10, attemptId: "x1" }, day("2026-11-28"));
  const second = completeRound(first.state, { source: "term-sorter", correct: 10, total: 10, attemptId: "x1" }, day("2026-11-28"));
  assert.equal(second.state.progress.totalImpulse, first.state.progress.totalImpulse);
});

test("бонус за раунды ограничен количеством в день", () => {
  let state = createInitialState(day("2026-11-28"));
  for (let round = 0; round < ECONOMY.roundBonusPerDay + 3; round += 1) {
    state = completeRound(state, { source: "term-sorter", correct: 5, total: 5 }, day("2026-11-28")).state;
  }
  assert.equal(state.progress.totalImpulse, ECONOMY.roundBonusPerDay * ECONOMY.impulseRoundPerfect);
});

test("интервальное повторение: ошибка возвращает навык на следующий день", () => {
  let state = createInitialState(day("2026-11-28"));
  state = recordAnswer(state, { source: "t", questionId: "q1", skill: "Трение", correct: false }, day("2026-11-28")).state;
  assert.deepEqual(dueSkills(state.progress, day("2026-11-28")), []);
  assert.deepEqual(dueSkills(state.progress, day("2026-11-29")), ["Трение"]);
});

test("normalizeState не падает на мусоре и сохраняет валидные данные", () => {
  assert.equal(normalizeState(null).schemaVersion, 1);
  assert.equal(normalizeState("мусор").progress.lumens, 20);
  assert.equal(normalizeState({ schemaVersion: 7 }).progress.lumens, 20);
  const saved = createInitialState(day("2026-11-28"));
  saved.progress.lumens = 77;
  saved.profile.role = "hacker" as never;
  const restored = normalizeState(JSON.parse(JSON.stringify(saved)), day("2026-11-28"));
  assert.equal(restored.progress.lumens, 77);
  assert.equal(restored.profile.role, "student");

  saved.profile.role = "creator";
  assert.equal(normalizeState(JSON.parse(JSON.stringify(saved)), day("2026-11-28")).profile.role, "creator");
});

test("гостевой прогресс переносится в аккаунт без потерь", () => {
  const account = createInitialState(day("2026-11-28"));
  account.progress.lumens = 10;
  const guest = answerDay(createInitialState(day("2026-11-28")), "2026-11-28");
  const merged = mergeGuestIntoAccount(account, guest);
  assert.ok(merged.progress.totalImpulse >= guest.progress.totalImpulse);
  assert.ok(merged.progress.lumens >= 10 + guest.progress.lumens);
  assert.ok(merged.progress.currentStreak >= guest.progress.currentStreak);
});

/* ---------- Доступ ---------- */

test("открытое тестирование открывает всё; платный режим — только фундамент и подписчиков", () => {
  assert.equal(INTENSIVE_OPEN_BETA, true);
  const guest = createInitialState(day("2026-11-28"));
  assert.equal(hasFeatureAccess(guest.profile, "intensive_full_graph", DEFAULT_ENTITLEMENT_CONFIG, day("2026-11-28")), true);

  const paid = { intensiveOpenBeta: false };
  assert.equal(hasFeatureAccess(guest.profile, "intensive_full_graph", paid, day("2026-11-28")), false);

  const subscriber = structuredClone(guest);
  subscriber.profile.subscriptionTier = "intensive_paid";
  subscriber.profile.subscriptionValidUntil = "2027-01-01";
  assert.equal(hasFeatureAccess(subscriber.profile, "intensive_full_graph", paid, day("2026-11-28")), true);
  assert.equal(hasFeatureAccess(subscriber.profile, "intensive_full_graph", paid, day("2027-02-01")), false, "истёкшая подписка не даёт доступа");

  const teacher = structuredClone(guest);
  teacher.profile.role = "teacher";
  assert.equal(hasFeatureAccess(teacher.profile, "intensive_full_graph", paid, day("2026-11-28")), true);

  const creator = structuredClone(guest);
  creator.profile.role = "creator";
  assert.equal(hasFeatureAccess(creator.profile, "intensive_full_graph", paid, day("2026-11-28")), true);
});

test("?paywall=1 включает предпросмотр платного режима", () => {
  assert.equal(resolveEntitlementConfig("?paywall=1").intensiveOpenBeta, false);
  assert.equal(resolveEntitlementConfig("").intensiveOpenBeta, INTENSIVE_OPEN_BETA);
});

/* ---------- Граф и банк ---------- */

test("граф Интенсива корректен: нет циклов и битых ссылок", () => {
  assert.deepEqual(validateGraph(), []);
  assert.deepEqual(validateGraph([{ ...graphNodes[0], id: "a", prerequisites: ["b"] }, { ...graphNodes[1], id: "b", prerequisites: ["a"] }]).length > 0, true);
});

test("статусы графа: старт, открытие веток, платный режим", () => {
  const state = createInitialState(day("2026-11-28"));
  const open = computeNodeStatuses(state.progress, true, day("2026-11-28"));
  assert.equal(open.math, "available");
  assert.equal(open.motion, "locked");
  assert.equal(open["boss-final"], "locked");

  const gated = computeNodeStatuses(state.progress, false, day("2026-11-28"));
  assert.equal(gated.math, "available");
  assert.equal(gated.motion, "paywalled");

  const done = structuredClone(state);
  for (const id of ["math", "si"]) done.progress.nodes[id] = { completedOn: "2026-11-28", bestRatio: 1, attempts: 1 };
  const after = computeNodeStatuses(done.progress, true, day("2026-11-29"));
  assert.equal(after.motion, "available");
  assert.equal(after["thermal-processes"], "available");
  assert.equal(after["electric-circuit"], "available");
  assert.deepEqual(graphSummary(after), { done: 2, total: graphNodes.length, ratio: 2 / graphNodes.length });

  // Пройденный давно узел требует освежения, но не блокирует следующие.
  const stale = computeNodeStatuses(done.progress, true, day("2026-12-20"));
  assert.equal(stale.math, "needs_refresh");
  assert.equal(stale.motion, "available");

  // Пройденные узлы остаются пройденными после окончания подписки.
  const lapsed = computeNodeStatuses(done.progress, false, day("2026-11-29"));
  assert.equal(lapsed.math, "completed");
  assert.equal(lapsed.motion, "paywalled");
});

test("текущие узлы — доступные узлы-навыки", () => {
  const state = createInitialState(day("2026-11-28"));
  const statuses = computeNodeStatuses(state.progress, true, day("2026-11-28"));
  assert.deepEqual(currentNodeIds(statuses).sort(), ["basics", "math", "si"]);
});

test("у каждого узла есть достаточно вопросов для зачёта, id вопросов уникальны", () => {
  const ids = new Set<string>();
  for (const question of questionBank) {
    assert.ok(!ids.has(question.id), `дубликат вопроса ${question.id}`);
    ids.add(question.id);
    if (question.kind === "single") {
      assert.ok(question.answer >= 0 && question.answer < question.options.length, `ответ вне диапазона: ${question.id}`);
    }
    assert.equal(questionById.get(question.id), question);
  }
  for (const node of graphNodes) {
    const quiz = nodeQuiz(node);
    assert.ok(quiz.length >= 3, `в узле ${node.id} мало вопросов: ${quiz.length}`);
  }
});

test("ссылки узлов ведут на существующие темы каталога", async () => {
  const { topics } = await import("../../data/catalog.ts");
  const slugs = new Set(topics.map((topic: { slug: string }) => topic.slug));
  for (const node of graphNodes) {
    if (node.topicSlug) assert.ok(slugs.has(node.topicSlug), `нет темы ${node.topicSlug} для узла ${node.id}`);
  }
});

/* ---------- Пятиминутка ---------- */

test("генератор «Пятиминутки»: 5 уникальных вопросов, детерминирован в рамках дня", () => {
  const state = createInitialState(day("2026-11-28"));
  const bank = singleQuestions.filter((question) => !question.visual);
  const statuses = computeNodeStatuses(state.progress, true, day("2026-11-28"));
  const input = { bank, state, now: day("2026-11-28"), currentNodes: currentNodeIds(statuses) };
  const first = generateFiveMinute(input);
  const second = generateFiveMinute(input);
  assert.equal(first.length, ECONOMY.fiveMinute.questions);
  assert.equal(new Set(first).size, first.length);
  assert.deepEqual(first, second);
  assert.notDeepEqual(first, generateFiveMinute({ ...input, now: day("2026-11-29") }));
});

test("генератор учитывает слабые навыки и ограничение доступных узлов", () => {
  let state = createInitialState(day("2026-11-28"));
  const weak = singleQuestions.find((question) => question.node === "basics" && !question.visual)!;
  state = recordAnswer(state, { source: "t", questionId: weak.id, skill: weak.skill, correct: false }, day("2026-11-28")).state;
  const bank = singleQuestions.filter((question) => !question.visual);
  const ids = generateFiveMinute({ bank, state, now: day("2026-11-29"), currentNodes: ["math"], allowedNodes: ["math", "si", "basics"] });
  assert.ok(ids.includes(weak.id) || ids.some((id) => questionById.get(id)?.skill === weak.skill), "слабый навык должен вернуться");
  for (const id of ids) assert.ok(["math", "si", "basics"].includes(questionById.get(id)!.node));
});

/* ---------- Стор ---------- */

test("стор сохраняет состояние в storage, восстанавливает его и рассылает награды", () => {
  const storage = memoryStorage();
  const clock = () => day("2026-11-28");
  const store = new GamificationStore(storage, clock);
  const rewards: string[] = [];
  store.subscribeRewards((events) => rewards.push(...events.map((event) => event.text)));
  let notified = 0;
  store.subscribe(() => {
    notified += 1;
  });

  store.recordAnswer({ source: "t", questionId: "q1", skill: "S", correct: true });
  assert.ok(notified > 0);
  assert.ok(rewards.length > 0);
  assert.ok(storage.data[STORAGE_KEY]);

  const restored = new GamificationStore(storage, clock);
  assert.equal(restored.getState().progress.totalImpulse, ECONOMY.impulseFirstCorrect);
});

test("стор переживает повреждённое хранилище и недоступный storage", () => {
  const broken = memoryStorage({ [STORAGE_KEY]: "{не json" });
  assert.equal(new GamificationStore(broken, () => day("2026-11-28")).getState().progress.lumens, 20);
  assert.equal(new GamificationStore(null, () => day("2026-11-28")).getState().schemaVersion, 1);
  const throwing: StorageLike = {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("denied");
    },
  };
  const store = new GamificationStore(throwing, () => day("2026-11-28"));
  store.recordAnswer({ source: "t", questionId: "q1", skill: "S", correct: true });
  assert.equal(store.getState().progress.totalImpulse, ECONOMY.impulseFirstCorrect);
});

/* ---------- Отчёт родителям ---------- */

test("отчёт кодируется в адрес и декодируется; мусор не ломает разбор", () => {
  let state = createInitialState(day("2026-11-28"));
  state.profile.displayName = "Анна Ёлкина";
  state = answerDay(state, "2026-11-28");
  const statuses = computeNodeStatuses(state.progress, true, day("2026-11-28"));
  const report = buildReport(state, statuses, day("2026-11-28"), true);
  const decoded = decodeReport(encodeReport(report));
  assert.ok(decoded);
  assert.equal(decoded.name, "Анна Ёлкина");
  assert.equal(decoded.token, state.profile.parentReportToken);
  assert.equal(decoded.currentStreak, 1);
  assert.ok(decoded.full);
  assert.ok(decoded.full.readiness >= 0 && decoded.full.readiness <= 100);

  const basic = buildReport(state, statuses, day("2026-11-28"), false);
  assert.equal(basic.full, undefined);
  assert.equal(basic.oge, undefined);
  assert.equal(decodeReport("!!!"), null);
  assert.equal(decodeReport(encodeReport({ ...report, v: 2 } as never)), null);

  const withOge = buildReport(state, statuses, day("2026-11-28"), false, undefined, {
    available: true, mark: 3, primary: 12, primaryMax: 39, nextMark: 4, nextNeed: 8, firstTryCorrect: 8, firstTryTotal: 10, daysActive14: 5, scaleYear: 2026,
  });
  const decodedOge = decodeReport(encodeReport(withOge));
  assert.equal(decodedOge?.oge?.mark, 3);
  assert.equal(decodedOge?.oge?.primary, 12);
  assert.doesNotMatch(JSON.stringify(decodedOge?.oge), /v2-|№|"tasks"/);
});

test("точность в отчёте родителю складывается по разделам, а не по отдельным навыкам", () => {
  let state = createInitialState(day("2026-11-28"));
  const answers: Array<{ skill: string; correct: boolean }> = [
    { skill: "Перевод в СИ", correct: true },
    { skill: "Перевод в СИ", correct: false },
    { skill: "Сложение векторов", correct: true },
    { skill: "Задание №1 ОГЭ", correct: true },
    { skill: "Средняя скорость", correct: false },
    { skill: "Средняя скорость", correct: false },
    { skill: "Закон Ома", correct: true },
  ];
  for (const [index, answer] of answers.entries()) {
    state = recordAnswer(state, { source: "t", questionId: `s-${index}`, skill: answer.skill, correct: answer.correct }, day("2026-11-28")).state;
  }
  const report = buildReport(state, computeNodeStatuses(state.progress, true, day("2026-11-28")), day("2026-11-28"), true);
  assert.deepEqual(
    report.skills.map((item) => [item.skill, item.correct, item.total]),
    [
      ["База", 3, 4],
      ["Механика", 0, 2],
      ["Электромагнитные явления", 1, 1],
    ],
  );
  assert.equal(report.skills.some((item) => item.skill === "Перевод в СИ" || item.skill === "Сложение векторов"), false);
  assert.ok(report.full?.recommendations.some((item) => item.includes("«Механика»")));
  assert.equal(report.full?.recommendations.some((item) => item.includes("Перевод в СИ")), false);
});

test("цена предмета и описание получения используют единое представление валюты", async () => {
  const { itemPrice, describeAcquisition } = await import("./economy.ts");
  const { avatarItems } = await import("../../data/avatarCatalog.ts");
  const { currencyAmount, currencyText, pluralRu } = await import("./currency.ts");
  const priced = avatarItems.find((item) => item.acquisition.kind === "price");
  const free = avatarItems.find((item) => item.acquisition.kind === "free");
  assert.ok(priced && free);
  assert.equal(itemPrice(free), null);
  const price = itemPrice(priced);
  assert.ok(typeof price === "number" && price > 0);
  assert.equal(describeAcquisition(priced), currencyText("lumens", price));
  assert.equal(currencyText("lumens", 5, true).startsWith("+5"), true);
  assert.equal(currencyAmount(null), 0);
  assert.equal(currencyAmount(undefined), 0);
  assert.equal(currencyText("impulse", null), "0 импульсов");
  assert.equal(pluralRu(1, "день", "дня", "дней"), "день");
  assert.equal(pluralRu(2, "день", "дня", "дней"), "дня");
  assert.equal(pluralRu(11, "день", "дня", "дней"), "дней");
});
