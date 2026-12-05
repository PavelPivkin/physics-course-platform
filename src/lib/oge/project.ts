import {
  examPointsForAttempt,
  isWrittenOgeTask,
  markFromPrimary,
  nextMarkGap,
  OGE_PRIMARY_MAX,
  OGE_SCALE_YEAR,
  OGE_TASK_MAX,
  OGE_TASK_NUMBERS,
  type OgeTaskNumber,
} from "../../data/ogeExam.ts";
import { addDays, dateKey } from "../gamification/dates.ts";
import { examPracticeItems, ogeTaskOfItemId, practiceIdOfAttempt, type OgePracticeItem } from "./items.ts";

export interface OgeAttemptRow {
  questionId: string;
  correct: boolean;
  score: number;
  maxScore: number;
  firstTry: boolean;
  createdAt: string;
  skipped?: boolean;
}

export interface OgeHomeworkConfirm {
  sourceId: string;
}

export type OgeItemStatus = "not_started" | "solved" | "needs_work" | "submitted_ungraded";

export interface OgeItemProgress {
  id: string;
  title: string;
  href: string;
  kind: OgePracticeItem["kind"];
  status: OgeItemStatus;
  correct: number;
  total: number;
}

export interface OgeTaskProgress {
  number: OgeTaskNumber;
  max: number;
  correct: number;
  total: number;
  average: number | null;
  projected: number;
  items: OgeItemProgress[];
}

export interface StudentOgeProjection {
  tasks: OgeTaskProgress[];
  primary: number;
  mark: 2 | 3 | 4 | 5;
  firstTryCorrect: number;
  firstTryTotal: number;
  daysActive14: number;
  hasAutoAttempts: boolean;
}

export interface ParentOgeSnapshot {
  available: boolean;
  mark?: 2 | 3 | 4 | 5;
  primary?: number;
  primaryMax?: number;
  nextMark?: 3 | 4 | 5;
  nextNeed?: number;
  firstTryCorrect?: number;
  firstTryTotal?: number;
  daysActive14?: number;
  scaleYear?: number;
}

export interface GroupOgeTaskRow {
  number: OgeTaskNumber;
  max: number;
  correct: number;
  total: number;
  averageProjected: number | null;
  studentsNever: number;
  studentsTotal: number;
}

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

function lastAttempts(attempts: OgeAttemptRow[]): Map<string, OgeAttemptRow> {
  const last = new Map<string, OgeAttemptRow>();
  const ordered = [...attempts].sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  for (const attempt of ordered) last.set(attempt.questionId, attempt);
  return last;
}

function itemStatus(item: OgePracticeItem, correct: number, total: number, homeworkConfirmed: boolean): OgeItemStatus {
  if (homeworkConfirmed && isWrittenOgeTask(item.ogeTask)) return "submitted_ungraded";
  if (total === 0) return "not_started";
  if (correct === total) return "solved";
  return "needs_work";
}

export function projectStudentOge(
  attempts: OgeAttemptRow[],
  homework: OgeHomeworkConfirm[] = [],
  now: Date = new Date(),
  catalog: OgePracticeItem[] = examPracticeItems(),
): StudentOgeProjection {
  const last = lastAttempts(attempts);
  const confirmed = new Set(homework.map((row) => row.sourceId));
  const byPractice = new Map<string, { correct: number; total: number; points: number[] }>();

  for (const [questionId, attempt] of last) {
    if (attempt.skipped) continue;
    const task = ogeTaskOfItemId(questionId);
    if (!task || isWrittenOgeTask(task)) continue;
    const practiceId = practiceIdOfAttempt(questionId);
    const bucket = byPractice.get(practiceId) ?? { correct: 0, total: 0, points: [] };
    bucket.total += 1;
    if (attempt.correct) bucket.correct += 1;
    bucket.points.push(examPointsForAttempt(task, attempt.score, attempt.maxScore));
    byPractice.set(practiceId, bucket);
  }

  const today = dateKey(now);
  const cutoffKey = addDays(today, -13);
  const activeDays = new Set<string>();
  let firstTryCorrect = 0;
  let firstTryTotal = 0;
  let hasAutoAttempts = false;

  for (const attempt of attempts) {
    const task = ogeTaskOfItemId(attempt.questionId);
    if (!task || isWrittenOgeTask(task)) continue;
    hasAutoAttempts = true;
    if (attempt.firstTry && !attempt.skipped) {
      firstTryTotal += 1;
      if (attempt.correct) firstTryCorrect += 1;
    }
    const day = dateKey(new Date(attempt.createdAt));
    if (day >= cutoffKey && day <= today) activeDays.add(day);
  }

  const tasks: OgeTaskProgress[] = OGE_TASK_NUMBERS.map((number) => {
    const items = catalog.filter((item) => item.ogeTask === number).map((item) => {
      const stats = byPractice.get(item.id);
      const correct = stats?.correct ?? 0;
      const total = stats?.total ?? 0;
      return {
        id: item.id,
        title: item.title,
        href: item.href,
        kind: item.kind,
        status: itemStatus(item, correct, total, confirmed.has(item.id)),
        correct,
        total,
      };
    });
    const analogPoints = items.flatMap((item) => byPractice.get(item.id)?.points ?? []);
    const correct = items.reduce((sum, item) => sum + item.correct, 0);
    const total = items.reduce((sum, item) => sum + item.total, 0);
    const average = analogPoints.length ? analogPoints.reduce((sum, value) => sum + value, 0) / analogPoints.length : null;
    const projected = average == null ? 0 : Math.round(average);
    return { number, max: OGE_TASK_MAX[number], correct, total, average: average == null ? null : roundOne(average), projected, items };
  });

  const primary = Math.min(OGE_PRIMARY_MAX, tasks.reduce((sum, task) => sum + task.projected, 0));
  return {
    tasks,
    primary,
    mark: markFromPrimary(primary),
    firstTryCorrect,
    firstTryTotal,
    daysActive14: activeDays.size,
    hasAutoAttempts,
  };
}

export function parentOgeSnapshot(projection: StudentOgeProjection): ParentOgeSnapshot {
  if (!projection.hasAutoAttempts) return { available: false };
  const next = nextMarkGap(projection.primary);
  return {
    available: true,
    mark: projection.mark,
    primary: projection.primary,
    primaryMax: OGE_PRIMARY_MAX,
    ...(next ? { nextMark: next.mark, nextNeed: next.need } : {}),
    firstTryCorrect: projection.firstTryCorrect,
    firstTryTotal: projection.firstTryTotal,
    daysActive14: projection.daysActive14,
    scaleYear: OGE_SCALE_YEAR,
  };
}

export function aggregateGroupOge(students: StudentOgeProjection[]): GroupOgeTaskRow[] {
  const count = students.length;
  return OGE_TASK_NUMBERS.map((number) => {
    let correct = 0;
    let total = 0;
    let projectedSum = 0;
    let attempted = 0;
    let studentsNever = 0;
    for (const student of students) {
      const task = student.tasks[number - 1];
      correct += task.correct;
      total += task.total;
      if (task.total === 0 && !task.items.some((item) => item.status === "submitted_ungraded")) studentsNever += 1;
      else {
        projectedSum += task.projected;
        attempted += 1;
      }
    }
    return {
      number,
      max: OGE_TASK_MAX[number],
      correct,
      total,
      averageProjected: attempted ? roundOne(projectedSum / attempted) : null,
      studentsNever,
      studentsTotal: count,
    };
  });
}

export function countsLabel(correct: number, total: number): string {
  return `${correct} из ${total}`;
}

export interface GroupOgeStudentSummary {
  userId: string;
  displayName: string;
  label: string | null;
  primary: number;
  mark: 2 | 3 | 4 | 5;
  firstTryCorrect: number;
  firstTryTotal: number;
  daysActive14: number;
  hasAutoAttempts: boolean;
}

export interface GroupOgeProgress {
  tasks: GroupOgeTaskRow[];
  students: GroupOgeStudentSummary[];
}

export function summarizeStudent(
  userId: string,
  displayName: string,
  label: string | null,
  projection: StudentOgeProjection,
): GroupOgeStudentSummary {
  return {
    userId,
    displayName,
    label,
    primary: projection.primary,
    mark: projection.mark,
    firstTryCorrect: projection.firstTryCorrect,
    firstTryTotal: projection.firstTryTotal,
    daysActive14: projection.daysActive14,
    hasAutoAttempts: projection.hasAutoAttempts,
  };
}
