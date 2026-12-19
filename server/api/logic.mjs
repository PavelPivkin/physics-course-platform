import { daysBetween } from "../../src/lib/gamification/dates.ts";
import { siteLink } from "./bot-text.mjs";

/** Чистая логика социальных механик: легко проверяется тестами без базы данных. */

export const LEAGUE_GROUP_SIZE = 30;
export const LEAGUE_PROMOTE = 5;
export const LEAGUE_DEMOTE = 5;
export const LEAGUE_MAX_TIER = 5;
export const LEAGUE_NAMES = ["Лаборант", "Практикант", "Экспериментатор", "Исследователь", "Профессор"];
export const DUEL_QUESTIONS = 5;
export const DUEL_TTL_HOURS = 24;
export const DUEL_WIN_LUMENS = 10;

/** Названия мессенджеров для текстов бота и сайта. */
export const CHANNEL_LABEL = { max: "MAX", telegram: "Telegram" };

/** Разбор параметра `start`: `login_<token>`, `link_<token>` (привязка мессенджера) или `friend_<code>`. */
export function parseStartPayload(payload) {
  const text = String(payload ?? "").trim();
  const match = /^(login|friend|link)_([A-Za-z0-9_-]{4,80})$/.exec(text);
  return match ? { kind: match[1], value: match[2] } : null;
}

/**
 * Парная серия: растёт, только если оба друга закрыли сегодняшний день, и обрывается после пропуска.
 * Возвращает новую пару значений либо null, если менять нечего.
 */
export function pairStreakStep(pair, today, bothDoneToday) {
  if (!bothDoneToday) return null;
  if (pair.pairLastOn === today) return null;
  const continues = pair.pairLastOn && daysBetween(pair.pairLastOn, today) === 1;
  return { pairStreak: continues ? pair.pairStreak + 1 : 1, pairLastOn: today };
}

/** Победитель дуэли: больше верных ответов, при равенстве — быстрее; иначе ничья (`null`). */
export function settleDuel(duel) {
  const { challengerCorrect: aCorrect, opponentCorrect: bCorrect } = duel;
  if (aCorrect == null || bCorrect == null) return { done: false, winner: null };
  if (aCorrect !== bCorrect) return { done: true, winner: aCorrect > bCorrect ? "challenger" : "opponent" };
  if (duel.challengerMs !== duel.opponentMs && duel.challengerMs != null && duel.opponentMs != null) {
    return { done: true, winner: duel.challengerMs < duel.opponentMs ? "challenger" : "opponent" };
  }
  return { done: true, winner: null };
}

/** Проверка ответов дуэли на сервере: считаем верные по банку, лишнее и чужое игнорируем. */
export function scoreDuelAnswers(questionIds, answers, bank) {
  const byId = new Map(answers.map((item) => [String(item.questionId), item]));
  let correct = 0;
  let ms = 0;
  for (const id of questionIds) {
    const question = bank.get(id);
    const given = byId.get(id);
    const elapsed = Math.min(Math.max(Number(given?.ms) || 0, 0), 120_000);
    ms += elapsed;
    if (question && given && Number.isInteger(given.answerIndex) && given.answerIndex === question.answer) correct += 1;
  }
  return { correct, ms };
}

/** Выбор группы лиги: первая группа уровня, где есть место; иначе новая. */
export function pickLeagueGroup(groupSizes, size = LEAGUE_GROUP_SIZE) {
  for (const [groupNo, count] of groupSizes) {
    if (count < size) return groupNo;
  }
  const numbers = [...groupSizes.keys()];
  return numbers.length ? Math.max(...numbers) + 1 : 1;
}

/**
 * Итоги недели для одной группы. Лучшие по Импульсу поднимаются, нулевые и худшие опускаются.
 * Маленькие группы (меньше 10 человек) не понижаем: ученики не должны терять уровень из-за пустой лиги.
 */
export function settleLeagueGroup(members) {
  const ranked = [...members].sort((a, b) => b.impulse - a.impulse);
  const changes = [];
  ranked.forEach((member, index) => {
    let tier = member.tier;
    const canDemote = ranked.length >= 10;
    if (index < LEAGUE_PROMOTE && member.impulse > 0) tier = Math.min(LEAGUE_MAX_TIER, member.tier + 1);
    else if (canDemote && index >= ranked.length - LEAGUE_DEMOTE) tier = Math.max(1, member.tier - 1);
    changes.push({ userId: member.userId, rank: index + 1, from: member.tier, to: tier });
  });
  return changes;
}

/** Нужно ли сегодня напомнить о серии: серия под угрозой и день ещё не закрыт. */
export function reminderKind(state, today, hour, window) {
  if (hour < window.from || hour >= window.to) return null;
  const progress = state?.progress;
  if (!progress || progress.currentStreak < 1 || !progress.lastCompletedOn) return null;
  if (progress.lastCompletedOn === today) return null;
  return daysBetween(progress.lastCompletedOn, today) === 1 ? "streak_risk" : null;
}

export function reminderText(kind, streak, config = {}) {
  const five = siteLink(config, "/", "Пятиминутка дня");
  if (kind === "streak_risk") {
    return `Серия ${streak} дн. под угрозой. ${five} займёт три минуты — успей до полуночи.`;
  }
  return `Загляни в «Физику»: ${siteLink(config, "/", "пятиминутка дня")} ждёт.`;
}
