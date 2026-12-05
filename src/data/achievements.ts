import { WIN_LADDER } from "../lib/battle/rules.ts";

/**
 * Реестр достижений. В базе хранится только факт получения (`user_achievements`),
 * а названия, условия и награды живут здесь и меняются вместе с кодом.
 */

export type AchievementGroup = "battle";

export interface AchievementDef {
  id: string;
  group: AchievementGroup;
  title: string;
  /** Условие простыми словами. */
  description: string;
  /** Подсказка в студии образа для предмета-награды. */
  hint: string;
  /** Ключ рисунка значка (`AchievementIcon`). */
  icon: string;
  /** Предметы образа, которые открываются вместе с достижением. */
  rewardItemIds: string[];
  /** Для ступеней лестницы побед: сколько побед нужно. */
  wins?: number;
}

const ladder = (rank: number, def: Omit<AchievementDef, "id" | "group" | "wins" | "hint">): AchievementDef => {
  const wins = WIN_LADDER[rank];
  return {
    ...def,
    id: `battle-wins-${wins}`,
    group: "battle",
    wins,
    hint: `Выдаётся за ${wins} ${winsWord(wins)} в «Борьбе умов»`,
  };
};

function winsWord(count: number): string {
  const lastTwo = count % 100;
  const last = count % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return "побед";
  if (last === 1) return "победу";
  if (last >= 2 && last <= 4) return "победы";
  return "побед";
}

export const achievements: AchievementDef[] = [
  ladder(0, { title: "Первая искра", description: "Выиграйте первый матч в «Борьбе умов».", icon: "spark", rewardItemIds: ["title-battle-spark"] }),
  ladder(1, { title: "Гроза над лесом", description: "10 побед в «Борьбе умов».", icon: "storm", rewardItemIds: ["bg-storm", "frame-victory-arc", "title-battle-charged"] }),
  ladder(2, { title: "Колыбель Ньютона", description: "25 побед в «Борьбе умов».", icon: "cradle", rewardItemIds: ["companion-cradle", "title-battle-impulse"] }),
  ladder(3, { title: "Призма", description: "50 побед в «Борьбе умов».", icon: "prism", rewardItemIds: ["bg-prism", "outfit-docent", "title-battle-spectrum"] }),
  ladder(4, { title: "Критическая масса", description: "100 побед в «Борьбе умов».", icon: "chain", rewardItemIds: ["frame-chain", "hat-halo", "title-battle-critical"] }),
  ladder(5, { title: "Горизонт событий", description: "200 побед в «Борьбе умов».", icon: "horizon", rewardItemIds: ["bg-horizon", "companion-blackhole", "title-battle-nobel"] }),
  {
    id: "battle-perfect-round",
    group: "battle",
    title: "Безупречный раунд",
    description: "Ответьте верно на все три вопроса раунда.",
    hint: "Выдаётся за раунд без ошибок в «Борьбе умов»",
    icon: "target",
    rewardItemIds: ["title-battle-perfect"],
  },
  {
    id: "battle-early-win",
    group: "battle",
    title: "Не догонишь!",
    description: "Выиграйте матч досрочно: соперник уже не может догнать по раундам.",
    hint: "Выдаётся за досрочную победу в «Борьбе умов»",
    icon: "bolt",
    rewardItemIds: ["title-battle-early"],
  },
  {
    id: "battle-extra-win",
    group: "battle",
    title: "Хладнокровие",
    description: "Выиграйте дополнительный раунд при равном счёте.",
    hint: "Выдаётся за победу в дополнительном раунде «Борьбы умов»",
    icon: "dice",
    rewardItemIds: ["title-battle-extra"],
  },
];

export const achievementById = new Map(achievements.map((item) => [item.id, item]));

/** Достижения лестницы побед по возрастанию порога. */
export const winLadderAchievements = achievements.filter((item) => item.wins !== undefined);
