import { graphNodes, type GraphNode } from "../../data/intensiveGraph.ts";
import type { ParentOgeSnapshot } from "../oge/project.ts";
import type { AvatarConfig, GraphNodeStatus, PlayerState } from "../../types/gamification.ts";
import { accuracyByParentSection, PARENT_SECTIONS } from "./parentSections.ts";

export interface ReportSkill {
  skill: string;
  correct: number;
  total: number;
}

export interface ReportFullSection {
  /** Ориентировочная готовность по тренажёрам, %. Это не прогноз экзаменационной оценки. */
  readiness: number;
  recommendations: string[];
}

export interface ParentReport {
  v: 1;
  name: string;
  avatar: AvatarConfig;
  /** Совпадает с `parentReportToken` ученика — на его устройстве можно обновить снимок. */
  token?: string;
  generatedOn: string;
  currentStreak: number;
  longestStreak: number;
  weeklyImpulse: number;
  totalImpulse: number;
  nodesDone: number;
  nodesTotal: number;
  doneTitles: string[];
  skills: ReportSkill[];
  full?: ReportFullSection;
  oge?: ParentOgeSnapshot;
}

const MAX_SKILLS = PARENT_SECTIONS.length;
const MAX_DECODED_SKILLS = 12;
const MIN_ATTEMPTS_FOR_ACCURACY = 3;

/** Готовность считается только по узлам-навыкам и точности ответов: честный ориентир, а не оценка. */
export function readinessPercent(state: PlayerState, statuses: Record<string, GraphNodeStatus>, nodes: GraphNode[] = graphNodes): number {
  const skillNodes = nodes.filter((node) => node.kind === "skill");
  const done = skillNodes.filter((node) => statuses[node.id] === "completed" || statuses[node.id] === "needs_refresh").length;
  const nodeRatio = skillNodes.length ? done / skillNodes.length : 0;
  const reliable = Object.values(state.progress.skills).filter((record) => record.total >= MIN_ATTEMPTS_FOR_ACCURACY);
  const correct = reliable.reduce((sum, record) => sum + record.correct, 0);
  const total = reliable.reduce((sum, record) => sum + record.total, 0);
  const accuracy = total ? correct / total : 0;
  return Math.round(100 * (0.6 * nodeRatio + 0.4 * accuracy));
}

export function recommendations(state: PlayerState, statuses: Record<string, GraphNodeStatus>, nodes: GraphNode[] = graphNodes): string[] {
  const result: string[] = [];
  const weak = accuracyByParentSection(state.progress.skills)
    .filter((record) => record.total >= 2 && record.correct / record.total < 0.7)
    .sort((a, b) => a.correct / a.total - b.correct / b.total)
    .slice(0, 3);
  for (const section of weak) result.push(`Повторить раздел «${section.skill}»`);
  const next = nodes.find((node) => statuses[node.id] === "available");
  if (next) result.push(`Следующий шаг на карте: «${next.title}»`);
  const stale = nodes.filter((node) => statuses[node.id] === "needs_refresh").slice(0, 2);
  for (const node of stale) result.push(`Освежить тему «${node.title}»`);
  if (!result.length) result.push("Продолжать ежедневные занятия — регулярность важнее объёма");
  return result;
}

function sanitizeOge(raw: ParentOgeSnapshot | undefined): ParentOgeSnapshot | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  if (!raw.available) return { available: false };
  const mark = raw.mark === 2 || raw.mark === 3 || raw.mark === 4 || raw.mark === 5 ? raw.mark : undefined;
  const nextMark = raw.nextMark === 3 || raw.nextMark === 4 || raw.nextMark === 5 ? raw.nextMark : undefined;
  return {
    available: true,
    mark,
    primary: Math.min(39, Math.max(0, Number(raw.primary) || 0)),
    primaryMax: 39,
    ...(nextMark ? { nextMark, nextNeed: Math.min(39, Math.max(0, Number(raw.nextNeed) || 0)) } : {}),
    firstTryCorrect: Math.max(0, Number(raw.firstTryCorrect) || 0),
    firstTryTotal: Math.max(0, Number(raw.firstTryTotal) || 0),
    daysActive14: Math.min(14, Math.max(0, Number(raw.daysActive14) || 0)),
    scaleYear: Number(raw.scaleYear) === 2026 ? 2026 : undefined,
  };
}

export function buildReport(
  state: PlayerState,
  statuses: Record<string, GraphNodeStatus>,
  now: Date,
  includeFull: boolean,
  nodes: GraphNode[] = graphNodes,
  oge?: ParentOgeSnapshot,
): ParentReport {
  const skills = accuracyByParentSection(state.progress.skills).slice(0, MAX_SKILLS);
  const doneNodes = nodes.filter((node) => statuses[node.id] === "completed" || statuses[node.id] === "needs_refresh");
  return {
    v: 1,
    name: state.profile.displayName,
    avatar: state.avatar,
    token: state.profile.parentReportToken,
    generatedOn: now.toISOString().slice(0, 10),
    currentStreak: state.progress.currentStreak,
    longestStreak: state.progress.longestStreak,
    weeklyImpulse: state.progress.weeklyImpulse,
    totalImpulse: state.progress.totalImpulse,
    nodesDone: doneNodes.length,
    nodesTotal: nodes.length,
    doneTitles: doneNodes.map((node) => node.title),
    skills,
    ...(includeFull
      ? { full: { readiness: readinessPercent(state, statuses, nodes), recommendations: recommendations(state, statuses, nodes) } }
      : {}),
    ...(oge ? { oge: sanitizeOge(oge) } : {}),
  };
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): string {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function encodeReport(report: ParentReport): string {
  return toBase64Url(JSON.stringify(report));
}

/** Разбирает отчёт из адреса; возвращает `null`, если данные повреждены. */
export function decodeReport(value: string): ParentReport | null {
  try {
    const parsed = JSON.parse(fromBase64Url(value)) as Partial<ParentReport>;
    if (!parsed || parsed.v !== 1 || typeof parsed.name !== "string" || !parsed.avatar) return null;
    return {
      v: 1,
      name: parsed.name.slice(0, 24),
      avatar: parsed.avatar,
      token: typeof parsed.token === "string" ? parsed.token.slice(0, 40) : undefined,
      generatedOn: String(parsed.generatedOn ?? ""),
      currentStreak: Number(parsed.currentStreak) || 0,
      longestStreak: Number(parsed.longestStreak) || 0,
      weeklyImpulse: Number(parsed.weeklyImpulse) || 0,
      totalImpulse: Number(parsed.totalImpulse) || 0,
      nodesDone: Number(parsed.nodesDone) || 0,
      nodesTotal: Number(parsed.nodesTotal) || 0,
      doneTitles: Array.isArray(parsed.doneTitles) ? parsed.doneTitles.map(String).slice(0, 20) : [],
      skills: Array.isArray(parsed.skills)
        ? parsed.skills.slice(0, MAX_DECODED_SKILLS).map((item) => ({
            skill: String(item.skill).slice(0, 60),
            correct: Number(item.correct) || 0,
            total: Number(item.total) || 0,
          }))
        : [],
      full: parsed.full
        ? {
            readiness: Math.min(100, Math.max(0, Number(parsed.full.readiness) || 0)),
            recommendations: Array.isArray(parsed.full.recommendations) ? parsed.full.recommendations.map(String).slice(0, 8) : [],
          }
        : undefined,
      oge: sanitizeOge(parsed.oge),
    };
  } catch {
    return null;
  }
}
