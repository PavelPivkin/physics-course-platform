import { winLadderAchievements } from "../../data/achievements.ts";
import type { BattleReason } from "../../types/battle.ts";

/** Итог матча глазами одного игрока: по нему определяются новые достижения. */
export interface BattleOutcomeStats {
  /** Победил ли игрок (ничья и поражение — нет). */
  won: boolean;
  reason: BattleReason;
  /** Всего побед игрока, включая этот матч; технические победы по сроку не считаются. */
  totalWins: number;
  /** Верные ответы игрока по раундам (0–3). */
  roundCorrect: number[];
}

/**
 * Новые достижения после матча. Уже полученные не выдаются повторно; технические победы
 * (`forfeit`) достижений не дают.
 */
export function earnedAfterBattle(stats: BattleOutcomeStats, already: Iterable<string> = []): string[] {
  if (stats.reason === "forfeit") return [];
  const have = new Set(already);
  const earned: string[] = [];
  const add = (id: string) => {
    if (!have.has(id)) {
      have.add(id);
      earned.push(id);
    }
  };
  if (stats.won) {
    for (const item of winLadderAchievements) {
      if (item.wins !== undefined && stats.totalWins >= item.wins) add(item.id);
    }
    if (stats.reason === "early") add("battle-early-win");
    if (stats.reason === "extra") add("battle-extra-win");
  }
  if (stats.roundCorrect.some((count) => count === 3)) add("battle-perfect-round");
  return earned;
}
