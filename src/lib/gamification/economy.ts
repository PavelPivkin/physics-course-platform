import {
  avatarItemById,
  defaultAvatar,
  STREAK_FREEZE_MAX,
  STREAK_FREEZE_PRICE,
  type AvatarItem,
} from "../../data/avatarCatalog.ts";
import type { AttemptMeta } from "../../types/assessment.ts";
import { NODE_PASS_RATIO, REFRESH_AFTER_DAYS } from "../../data/intensiveGraph.ts";
import type {
  ActionResult,
  AvatarConfig,
  AvatarSlot,
  DailyState,
  PlayerState,
  ProgressState,
  ReducerResult,
  RewardEvent,
  SkillRecord,
  UserProfile,
} from "../../types/gamification.ts";
import { achievementById } from "../../data/achievements.ts";
import { isTeachingRole, isUserRole } from "../account/roles.ts";
import { currencyText } from "./currency.ts";
import { addDays, dateKey, daysBetween, isoWeekKey } from "./dates.ts";

/** Все числа экономики в одном месте: их удобно балансировать и проверять тестами. */
export const ECONOMY = {
  impulseFirstCorrect: 10,
  impulseRepeatCorrect: 2,
  impulseRoundDone: 5,
  impulseRoundPerfect: 15,
  /** Сколько раундов одного тренажёра в день дают бонус Импульса. */
  roundBonusPerDay: 3,
  /** Сколько ответов за день засчитывают день в серию. */
  streakAnswers: 5,
  fiveMinute: { questions: 5, lumens: 10, perfectBonus: 5, impulse: 30 },
  quests: {
    "run-4": { goal: 4, lumens: 5, title: "Ответь верно на 4 вопроса подряд" },
    "answers-6": { goal: 6, lumens: 5, title: "Ответь на 6 вопросов в любых тренажёрах" },
  },
  node: { firstLumens: 15, firstImpulse: 40, refreshLumens: 20, refreshImpulse: 30, repeatImpulse: 5 },
  milestones: { 7: 30, 14: 60, 30: 150 } as Record<number, number>,
  bet: { stake: 50, days: 7, payout: 100 },
  reviewIntervals: [1, 3, 7, 14],
  ledgerLimit: 60,
  attemptsLimit: 60,
} as const;

export const FIVE_MINUTE_QUEST_ID = "five-minute";

function makeId(prefix: string): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
    : Math.random().toString(36).slice(2, 18).padEnd(16, "0");
  return `${prefix}-${random}`;
}

function emptyDaily(date: string): DailyState {
  return { date, answered: 0, correct: 0, run: 0, bestRun: 0, fiveMinute: null, claimedQuests: [], streakCounted: false };
}

export function createInitialState(now: Date = new Date()): PlayerState {
  const today = dateKey(now);
  return {
    schemaVersion: 1,
    profile: {
      id: makeId("guest"),
      role: "student",
      displayName: "Гость",
      avatarMode: "svg",
      subscriptionTier: "free",
      parentReportToken: makeId("rp"),
      notifications: { bots: true, push: false },
    },
    avatar: { ...defaultAvatar },
    progress: {
      lumens: 20,
      totalImpulse: 0,
      weeklyImpulse: 0,
      weekKey: isoWeekKey(today),
      currentStreak: 0,
      longestStreak: 0,
      lastCompletedOn: null,
      streakFreezes: 0,
      claimedMilestones: [],
      bet: null,
      skills: {},
      nodes: {},
      ownedItems: [],
      achievements: [],
      questionRewards: {},
      daily: emptyDaily(today),
      ledger: [],
      recentAttempts: [],
    },
  };
}

/* ---------- Нормализация сохранённого состояния ---------- */

function mergeInto<T>(base: T, raw: unknown): T {
  if (Array.isArray(base)) return (Array.isArray(raw) ? raw : base) as T;
  if (base === null) return (raw === undefined ? base : raw) as T;
  if (typeof base === "object") {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
    const rawObject = raw as Record<string, unknown>;
    const baseObject = base as Record<string, unknown>;
    const keys = Object.keys(baseObject);
    // Пустой объект — это словарь (навыки, узлы…): берём содержимое как есть.
    if (!keys.length) return { ...rawObject } as T;
    const result: Record<string, unknown> = {};
    for (const key of keys) result[key] = mergeInto(baseObject[key], rawObject[key]);
    return result as T;
  }
  return (typeof raw === typeof base ? raw : base) as T;
}

const optionalProfileKeys = ["photoUrl", "subscriptionValidUntil", "maxUserId", "telegramUserId"] as const;

/** Восстанавливает состояние из `localStorage` или ответа сервера; не бросает исключений на повреждённых данных. */
export function normalizeState(raw: unknown, now: Date = new Date()): PlayerState {
  const base = createInitialState(now);
  if (!raw || typeof raw !== "object") return base;
  const source = raw as Record<string, unknown>;
  if (source.schemaVersion !== 1) return base;

  const profile = mergeInto(base.profile, source.profile);
  const rawProfile = (source.profile ?? {}) as Record<string, unknown>;
  for (const key of optionalProfileKeys) {
    if (typeof rawProfile[key] === "string") profile[key] = rawProfile[key] as string;
  }
  if (!isUserRole(profile.role)) profile.role = "student";
  if (!["free", "intensive_paid"].includes(profile.subscriptionTier)) profile.subscriptionTier = "free";

  const avatar = mergeInto(base.avatar, source.avatar);
  for (const slot of Object.keys(base.avatar) as AvatarSlot[]) {
    const item = avatarItemById.get(avatar[slot]);
    if (!item || item.slot !== slot) avatar[slot] = base.avatar[slot];
  }

  const progress = mergeInto(base.progress, source.progress);
  progress.daily = mergeInto(emptyDaily(dateKey(now)), (source.progress as ProgressState | undefined)?.daily);
  return { schemaVersion: 1, profile, avatar, progress };
}

/* ---------- Вспомогательные функции начисления ---------- */

function pushLedger(progress: ProgressState, now: Date, currency: "lumens" | "impulse", amount: number, reason: string) {
  progress.ledger.push({ at: now.toISOString(), currency, amount, reason });
  if (progress.ledger.length > ECONOMY.ledgerLimit) progress.ledger.splice(0, progress.ledger.length - ECONOMY.ledgerLimit);
}

function addLumens(progress: ProgressState, amount: number, reason: string, now: Date, events?: RewardEvent[], kind: RewardEvent["kind"] = "lumens") {
  if (!amount) return;
  progress.lumens = Math.max(0, progress.lumens + amount);
  pushLedger(progress, now, "lumens", amount, reason);
  if (amount > 0) events?.push({ kind, amount, currency: "lumens", reason, text: `${currencyText("lumens", amount, true)} · ${reason}` });
}

function addImpulse(progress: ProgressState, amount: number, reason: string, now: Date, events?: RewardEvent[]) {
  if (amount <= 0) return;
  progress.totalImpulse += amount;
  progress.weeklyImpulse += amount;
  pushLedger(progress, now, "impulse", amount, reason);
  events?.push({ kind: "impulse", amount, currency: "impulse", text: currencyText("impulse", amount, true) });
}

/** Переход через границу суток и недели; при пропуске дней тратит заморозки или сбрасывает серию. */
function rollover(state: PlayerState, now: Date, events: RewardEvent[]) {
  const progress = state.progress;
  const today = dateKey(now);
  if (progress.daily.date !== today) progress.daily = emptyDaily(today);
  const week = isoWeekKey(today);
  if (progress.weekKey !== week) {
    progress.weekKey = week;
    progress.weeklyImpulse = 0;
  }
  if (progress.currentStreak > 0 && progress.lastCompletedOn) {
    const gap = daysBetween(progress.lastCompletedOn, today);
    if (gap > 1) {
      const missed = gap - 1;
      if (progress.streakFreezes >= missed) {
        progress.streakFreezes -= missed;
        progress.lastCompletedOn = addDays(today, -1);
        events.push({ kind: "info", text: `Заморозка спасла серию (${progress.currentStreak} дн.)` });
      } else {
        progress.currentStreak = 0;
        progress.claimedMilestones = [];
        if (progress.bet?.status === "active") progress.bet.status = "lost";
        events.push({ kind: "info", text: "Серия прервалась. Начни новую сегодня!" });
      }
    }
  }
}

function prepare(state: PlayerState, now: Date): { next: PlayerState; events: RewardEvent[] } {
  const next = structuredClone(state);
  const events: RewardEvent[] = [];
  rollover(next, now, events);
  return { next, events };
}

/** Обновляет состояние при открытии сайта в новый день (сброс дневных счётчиков, заморозки, потеря серии). */
export function advanceDay(state: PlayerState, now: Date = new Date()): ReducerResult {
  const { next, events } = prepare(state, now);
  return { state: next, events };
}

/** Разовая награда Люменами от сервера (победа в дуэли, рубеж парной серии). Клиентские тренажёры её не используют. */
export function grantLumens(state: PlayerState, amount: number, reason: string, now: Date = new Date()): ReducerResult {
  const { next, events } = prepare(state, now);
  addLumens(next.progress, amount, reason, now, events, "quest");
  return { state: next, events };
}

/** Награда сервера за матч «Борьбы умов»: Люмены, Импульс и новые достижения. Клиентские тренажёры её не используют. */
export interface RewardGrant {
  lumens?: number;
  impulse?: number;
  achievements?: string[];
  reason: string;
}

export function grantReward(state: PlayerState, grant: RewardGrant, now: Date = new Date()): ReducerResult {
  const { next, events } = prepare(state, now);
  if (grant.lumens) addLumens(next.progress, grant.lumens, grant.reason, now, events, "quest");
  if (grant.impulse) addImpulse(next.progress, grant.impulse, grant.reason, now, events);
  if (grant.achievements?.length) {
    next.progress.achievements = [...new Set([...next.progress.achievements, ...grant.achievements])];
  }
  return { state: next, events };
}

function touchStreak(progress: ProgressState, now: Date, events: RewardEvent[]) {
  const today = dateKey(now);
  if (progress.lastCompletedOn === today) return;
  progress.currentStreak += 1;
  progress.lastCompletedOn = today;
  progress.longestStreak = Math.max(progress.longestStreak, progress.currentStreak);
  events.push({ kind: "streak", amount: progress.currentStreak, text: `Серия: ${progress.currentStreak} дн.` });

  for (const [days, reward] of Object.entries(ECONOMY.milestones)) {
    const milestone = Number(days);
    if (progress.currentStreak >= milestone && !progress.claimedMilestones.includes(milestone)) {
      progress.claimedMilestones.push(milestone);
      addLumens(progress, reward, `рубеж серии: ${milestone} дн.`, now, events, "milestone");
    }
  }
  const bet = progress.bet;
  if (bet?.status === "active" && progress.currentStreak >= bet.targetStreak) {
    bet.status = "won";
    addLumens(progress, ECONOMY.bet.payout, "ставка на серию сыграла", now, events, "milestone");
  }
}

function settleDay(progress: ProgressState, now: Date, events: RewardEvent[]) {
  const daily = progress.daily;
  if (!daily.streakCounted && (daily.answered >= ECONOMY.streakAnswers || daily.fiveMinute?.rewarded)) {
    daily.streakCounted = true;
    touchStreak(progress, now, events);
  }
  const claim = (id: keyof typeof ECONOMY.quests, done: boolean) => {
    if (!done || daily.claimedQuests.includes(id)) return;
    daily.claimedQuests.push(id);
    addLumens(progress, ECONOMY.quests[id].lumens, `задание дня: ${ECONOMY.quests[id].title.toLowerCase()}`, now, events, "quest");
  };
  claim("run-4", daily.bestRun >= ECONOMY.quests["run-4"].goal);
  claim("answers-6", daily.answered >= ECONOMY.quests["answers-6"].goal);
}

/* ---------- Навыки и интервальное повторение ---------- */

export function updateSkill(progress: ProgressState, skill: string, correct: boolean, today: string) {
  const record: SkillRecord = (progress.skills[skill] ??= { correct: 0, total: 0, intervalDays: 0 });
  record.total += 1;
  if (correct) record.correct += 1;
  record.lastSeenOn = today;
  if (!correct) {
    record.lastMistakeOn = today;
    record.intervalDays = ECONOMY.reviewIntervals[0];
    record.nextReviewOn = addDays(today, record.intervalDays);
  } else if (record.intervalDays > 0 && record.nextReviewOn && today >= record.nextReviewOn) {
    const index = (ECONOMY.reviewIntervals as readonly number[]).indexOf(record.intervalDays);
    const nextInterval = ECONOMY.reviewIntervals[index + 1];
    if (nextInterval) {
      record.intervalDays = nextInterval;
      record.nextReviewOn = addDays(today, nextInterval);
    } else {
      record.intervalDays = 0;
      delete record.nextReviewOn;
    }
  }
}

/** Навыки, которые пора повторить: самые «просроченные» идут первыми. */
export function dueSkills(progress: ProgressState, now: Date): string[] {
  const today = dateKey(now);
  return Object.entries(progress.skills)
    .filter(([, record]) => record.intervalDays > 0 && record.nextReviewOn && record.nextReviewOn <= today)
    .sort((a, b) => (a[1].nextReviewOn ?? "").localeCompare(b[1].nextReviewOn ?? ""))
    .map(([skill]) => skill);
}

/* ---------- Ответы, раунды, пятиминутка ---------- */

export interface AnswerInput {
  source: string;
  questionId: string;
  skill: string;
  correct: boolean;
  /** Подробности попытки для журнала: вариант, ответ, время, подсказки. На экономику не влияют. */
  meta?: AttemptMeta;
}

export function recordAnswer(state: PlayerState, input: AnswerInput, now: Date = new Date()): ReducerResult {
  const { next, events } = prepare(state, now);
  const progress = next.progress;
  const daily = progress.daily;
  const today = dateKey(now);
  const five = daily.fiveMinute;

  if (input.source === "daily") {
    // Ответ пятиминутки считается один раз.
    if (!five || !five.questionIds.includes(input.questionId) || input.questionId in five.results) {
      return { state: next, events };
    }
    five.results[input.questionId] = input.correct;
  }

  daily.answered += 1;
  if (input.correct) {
    daily.correct += 1;
    daily.run += 1;
    daily.bestRun = Math.max(daily.bestRun, daily.run);
  } else {
    daily.run = 0;
  }
  updateSkill(progress, input.skill, input.correct, today);

  if (input.correct) {
    const rewarded = progress.questionRewards[input.questionId] ?? 0;
    addImpulse(
      progress,
      rewarded === 0 ? ECONOMY.impulseFirstCorrect : ECONOMY.impulseRepeatCorrect,
      "верный ответ",
      now,
      events,
    );
    progress.questionRewards[input.questionId] = rewarded + 1;
  }

  if (five && !five.rewarded && five.questionIds.every((id) => id in five.results)) {
    five.rewarded = true;
    const rightAnswers = five.questionIds.filter((id) => five.results[id]).length;
    const perfect = rightAnswers === five.questionIds.length;
    addLumens(progress, ECONOMY.fiveMinute.lumens + (perfect ? ECONOMY.fiveMinute.perfectBonus : 0), "Пятиминутка дня", now, events, "quest");
    addImpulse(progress, ECONOMY.fiveMinute.impulse, "Пятиминутка дня", now, events);
  }

  settleDay(progress, now, events);
  return { state: next, events };
}

export function startFiveMinute(state: PlayerState, questionIds: string[], now: Date = new Date()): ReducerResult {
  const { next, events } = prepare(state, now);
  if (!next.progress.daily.fiveMinute) {
    next.progress.daily.fiveMinute = { questionIds: [...questionIds], results: {}, rewarded: false };
  }
  return { state: next, events };
}

export interface RoundInput {
  source: string;
  correct: number;
  total: number;
  nodeId?: string;
  attemptId?: string;
}

export interface RoundResult extends ReducerResult {
  passed: boolean;
  nodeCompleted: boolean;
}

export function completeRound(state: PlayerState, input: RoundInput, now: Date = new Date()): RoundResult {
  const { next, events } = prepare(state, now);
  const progress = next.progress;
  const today = dateKey(now);
  const ratio = input.total > 0 ? input.correct / input.total : 0;
  const passed = ratio >= NODE_PASS_RATIO;
  let nodeCompleted = false;

  if (input.attemptId) {
    if (progress.recentAttempts.includes(input.attemptId)) return { state: next, events, passed, nodeCompleted };
    progress.recentAttempts.push(input.attemptId);
    if (progress.recentAttempts.length > ECONOMY.attemptsLimit) progress.recentAttempts.shift();
  }

  const bonusKey = `round:${input.source}:${today}`;
  const roundsToday = progress.questionRewards[bonusKey] ?? 0;
  if (input.total >= 3 && roundsToday < ECONOMY.roundBonusPerDay) {
    progress.questionRewards[bonusKey] = roundsToday + 1;
    const perfect = input.correct === input.total;
    addImpulse(progress, perfect ? ECONOMY.impulseRoundPerfect : ECONOMY.impulseRoundDone, perfect ? "раунд без ошибок" : "раунд завершён", now, events);
  }

  if (input.nodeId && passed) {
    const record = progress.nodes[input.nodeId];
    if (!record) {
      progress.nodes[input.nodeId] = { completedOn: today, bestRatio: ratio, attempts: 1 };
      nodeCompleted = true;
      addLumens(progress, ECONOMY.node.firstLumens, "новый узел карты пройден", now, events, "node");
      addImpulse(progress, ECONOMY.node.firstImpulse, "новый узел карты", now, events);
    } else {
      const since = record.lastRefreshedOn ?? record.completedOn;
      record.attempts += 1;
      record.bestRatio = Math.max(record.bestRatio, ratio);
      if (daysBetween(since, today) >= REFRESH_AFTER_DAYS) {
        record.lastRefreshedOn = today;
        nodeCompleted = true;
        addLumens(progress, ECONOMY.node.refreshLumens, "навык освежён", now, events, "node");
        addImpulse(progress, ECONOMY.node.refreshImpulse, "навык освежён", now, events);
      } else {
        addImpulse(progress, ECONOMY.node.repeatImpulse, "повтор узла", now, events);
      }
    }
  }

  settleDay(progress, now, events);
  return { state: next, events, passed, nodeCompleted };
}

/* ---------- Серия: статус, заморозка, ставка ---------- */

export interface StreakStatus {
  current: number;
  state: "none" | "safe" | "at_risk";
}

export function streakStatus(progress: ProgressState, now: Date = new Date()): StreakStatus {
  const today = dateKey(now);
  if (progress.currentStreak <= 0 || !progress.lastCompletedOn) return { current: 0, state: "none" };
  const gap = daysBetween(progress.lastCompletedOn, today);
  if (gap <= 0) return { current: progress.currentStreak, state: "safe" };
  if (gap === 1) return { current: progress.currentStreak, state: "at_risk" };
  if (progress.streakFreezes >= gap - 1) return { current: progress.currentStreak, state: "at_risk" };
  return { current: 0, state: "none" };
}

/** Первый день текущей серии (`YYYY-MM-DD`) или `null`, если серии нет. */
export function streakStartedOn(progress: ProgressState, now: Date = new Date()): string | null {
  const streak = streakStatus(progress, now);
  if (streak.current <= 0 || !progress.lastCompletedOn) return null;
  return addDays(progress.lastCompletedOn, 1 - streak.current);
}

function fail(state: PlayerState, reason: string): ActionResult {
  return { ok: false, reason, state, events: [] };
}

export function buyStreakFreeze(state: PlayerState, now: Date = new Date()): ActionResult {
  const { next, events } = prepare(state, now);
  if (next.progress.streakFreezes >= STREAK_FREEZE_MAX) return fail(next, `Можно хранить не больше ${STREAK_FREEZE_MAX} заморозок`);
  if (next.progress.lumens < STREAK_FREEZE_PRICE) return fail(next, "Не хватает Люменов");
  next.progress.streakFreezes += 1;
  addLumens(next.progress, -STREAK_FREEZE_PRICE, "заморозка серии", now);
  return { ok: true, state: next, events };
}

export function placeStreakBet(state: PlayerState, now: Date = new Date()): ActionResult {
  const { next, events } = prepare(state, now);
  const progress = next.progress;
  if (progress.bet?.status === "active") return fail(next, "Ставка уже сделана");
  if (progress.currentStreak < 1) return fail(next, "Сначала начни серию");
  if (progress.lumens < ECONOMY.bet.stake) return fail(next, "Не хватает Люменов");
  addLumens(progress, -ECONOMY.bet.stake, "ставка на серию", now);
  progress.bet = {
    stake: ECONOMY.bet.stake,
    startedOn: dateKey(now),
    targetStreak: progress.currentStreak + ECONOMY.bet.days,
    status: "active",
  };
  return { ok: true, state: next, events };
}

/* ---------- Магазин и аватар ---------- */

export function isItemOwned(progress: ProgressState, item: AvatarItem): boolean {
  switch (item.acquisition.kind) {
    case "free": return true;
    case "price": return progress.ownedItems.includes(item.id);
    case "streak": return progress.longestStreak >= item.acquisition.days;
    case "node": return Boolean(progress.nodes[item.acquisition.nodeId]);
    case "achievement": return progress.achievements.includes(item.acquisition.id);
  }
}

/** Цена предмета в Люменах или `null`, если его нельзя купить. В интерфейсе показывается иконкой (`Currency`). */
export function itemPrice(item: AvatarItem): number | null {
  return item.acquisition.kind === "price" ? item.acquisition.lumens : null;
}

/** Текстовое описание способа получения (для подсказок и скринридеров). */
export function describeAcquisition(item: AvatarItem): string {
  switch (item.acquisition.kind) {
    case "free": return "Бесплатно";
    case "price": return currencyText("lumens", item.acquisition.lumens);
    case "streak": return `Серия ${item.acquisition.days} дн.`;
    case "node": return "За прохождение узла";
    case "achievement": return achievementById.get(item.acquisition.id)?.hint ?? "Выдаётся за достижение";
  }
}

export function purchaseItem(state: PlayerState, itemId: string, now: Date = new Date()): ActionResult {
  const { next, events } = prepare(state, now);
  const item = avatarItemById.get(itemId);
  if (!item) return fail(next, "Такого предмета нет");
  if (isItemOwned(next.progress, item)) return fail(next, "Предмет уже есть");
  if (item.acquisition.kind !== "price") return fail(next, "Этот предмет нельзя купить — его выдают за достижение");
  if (next.progress.lumens < item.acquisition.lumens) return fail(next, "Не хватает Люменов");
  addLumens(next.progress, -item.acquisition.lumens, `покупка: ${item.name}`, now);
  next.progress.ownedItems.push(item.id);
  return { ok: true, state: next, events };
}

export function equipItem(state: PlayerState, itemId: string): ActionResult {
  const item = avatarItemById.get(itemId);
  if (!item) return fail(state, "Такого предмета нет");
  if (!isItemOwned(state.progress, item)) return fail(state, "Сначала получи предмет");
  const next = structuredClone(state);
  (next.avatar as AvatarConfig)[item.slot] = item.id;
  return { ok: true, state: next, events: [] };
}

/* ---------- Профиль и режим тестирования ---------- */

export type DevMode = "guest" | "subscriber" | "teacher";

export function devModeOf(profile: UserProfile): DevMode {
  if (isTeachingRole(profile.role)) return "teacher";
  return profile.subscriptionTier === "intensive_paid" ? "subscriber" : "guest";
}

export function setDevMode(state: PlayerState, mode: DevMode): PlayerState {
  const next = structuredClone(state);
  next.profile.role = mode === "teacher" ? "teacher" : "student";
  next.profile.subscriptionTier = mode === "subscriber" ? "intensive_paid" : "free";
  delete next.profile.subscriptionValidUntil;
  return next;
}

export function setDisplayName(state: PlayerState, name: string): PlayerState {
  const next = structuredClone(state);
  const clean = name.replace(/\s+/g, " ").trim().slice(0, 24);
  next.profile.displayName = clean || "Гость";
  return next;
}

/* ---------- Ежедневные задания ---------- */

export interface DailyQuestView {
  id: string;
  title: string;
  progress: number;
  goal: number;
  /** Награда в Люменах; в интерфейсе показывается иконкой. */
  rewardLumens: number;
  done: boolean;
}

export function dailyQuests(progress: ProgressState): DailyQuestView[] {
  const daily = progress.daily;
  const five = daily.fiveMinute;
  const fiveDone = five ? five.questionIds.filter((id) => id in five.results).length : 0;
  return [
    {
      id: FIVE_MINUTE_QUEST_ID,
      title: "Пройди «Пятиминутку дня»",
      progress: fiveDone,
      goal: ECONOMY.fiveMinute.questions,
      rewardLumens: ECONOMY.fiveMinute.lumens,
      done: Boolean(five?.rewarded),
    },
    ...(Object.keys(ECONOMY.quests) as Array<keyof typeof ECONOMY.quests>).map((id) => {
      const quest = ECONOMY.quests[id];
      const value = id === "run-4" ? daily.bestRun : daily.answered;
      return {
        id,
        title: quest.title,
        progress: Math.min(value, quest.goal),
        goal: quest.goal,
        rewardLumens: quest.lumens,
        done: daily.claimedQuests.includes(id),
      };
    }),
  ];
}

/* ---------- Слияние гостевого прогресса с аккаунтом ---------- */

/** При первом входе через бота: гостевые достижения переносятся в аккаунт, ничего не теряется. */
export function mergeGuestIntoAccount(account: PlayerState, guest: PlayerState): PlayerState {
  const next = structuredClone(account);
  const a = next.progress;
  const g = guest.progress;
  a.lumens += g.lumens;
  a.totalImpulse += g.totalImpulse;
  a.weeklyImpulse += g.weeklyImpulse;
  a.longestStreak = Math.max(a.longestStreak, g.longestStreak);
  if (g.currentStreak > a.currentStreak) {
    a.currentStreak = g.currentStreak;
    a.lastCompletedOn = g.lastCompletedOn;
  }
  a.streakFreezes = Math.min(STREAK_FREEZE_MAX, a.streakFreezes + g.streakFreezes);
  a.ownedItems = [...new Set([...a.ownedItems, ...g.ownedItems])];
  a.claimedMilestones = [...new Set([...a.claimedMilestones, ...g.claimedMilestones])];
  for (const [id, record] of Object.entries(g.nodes)) {
    const existing = a.nodes[id];
    if (!existing || record.completedOn < existing.completedOn) a.nodes[id] = { ...record };
  }
  for (const [skill, record] of Object.entries(g.skills)) {
    const existing = a.skills[skill];
    if (!existing || record.total > existing.total) a.skills[skill] = { ...record };
  }
  for (const [id, count] of Object.entries(g.questionRewards)) {
    a.questionRewards[id] = Math.max(a.questionRewards[id] ?? 0, count);
  }
  return next;
}
