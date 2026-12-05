import { winLadderAchievements } from "../../data/achievements.ts";
import { AchievementIcon } from "./AchievementIcon.tsx";

/** Значок ступени лестницы побед в «Борьбе умов»; `rank` — номер высшей ступени (0 — значка нет). */
export function RankBadge({ rank, compact = false }: { rank: number; compact?: boolean }) {
  const step = rank > 0 ? winLadderAchievements[rank - 1] : null;
  if (!step) return null;
  return (
    <span className={`rank-badge is-rank-${rank}${compact ? " is-compact" : ""}`} title={`${step.title}: ${step.wins} побед`}>
      <AchievementIcon icon={step.icon} size={compact ? 16 : 22} />
      {!compact && <span>{step.title}</span>}
      <span className="visually-hidden">{compact ? step.title : ""}</span>
    </span>
  );
}
