import type { ParentOgeSnapshot } from "../oge/project.ts";
import type { PlayerState } from "../../types/gamification.ts";
import { hasFeatureAccess, resolveEntitlementConfig } from "./entitlements.ts";
import { computeNodeStatuses } from "./graph.ts";
import { buildReport, encodeReport, type ParentReport } from "./report.ts";

/** Собирает текущий снимок прогресса для страницы и ссылки родителям. */
export async function composeLiveParentReport(
  player: PlayerState,
  now: Date,
  fetchOge?: () => Promise<ParentOgeSnapshot | undefined>,
): Promise<ParentReport> {
  const entitlementConfig = resolveEntitlementConfig();
  const fullAccess = hasFeatureAccess(player.profile, "intensive_full_graph", entitlementConfig, now);
  const parentFull = hasFeatureAccess(player.profile, "full_parent_analytics", entitlementConfig, now);
  const statuses = computeNodeStatuses(player.progress, fullAccess, now);
  let oge: ParentOgeSnapshot | undefined;
  if (fetchOge) {
    try { oge = await fetchOge(); }
    catch { oge = { available: false }; }
  }
  return buildReport(player, statuses, now, parentFull, undefined, oge ?? { available: false });
}

export function parentReportHref(base: string, report: ParentReport): string {
  return `${window.location.origin}${base}parent-report/#r=${encodeReport(report)}`;
}
