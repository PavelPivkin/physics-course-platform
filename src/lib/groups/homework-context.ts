import { addDays, dateKey } from "../gamification/dates.ts";

export const HOMEWORK_PUBLISHED_KIND = "homework_published";
export const HOMEWORK_DUE_KIND = "homework_due";

export function homeworkAttemptContext(assignmentId: string, itemId: string): string {
  return `homework:${assignmentId}:${itemId}`;
}

const HOMEWORK_CONTEXT = /^homework:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function parseHomeworkAttemptContext(context: string | null | undefined): { assignmentId: string; itemId: string } | null {
  const match = HOMEWORK_CONTEXT.exec(String(context ?? ""));
  return match ? { assignmentId: match[1], itemId: match[2] } : null;
}

export function isHomeworkDueTomorrow(dueAt: Date | string, now: Date): boolean {
  return dateKey(new Date(dueAt)) === addDays(dateKey(now), 1);
}

export function inEveningWindow(now: Date, window: { from: number; to: number }): boolean {
  const hour = now.getHours();
  return hour >= window.from && hour < window.to;
}

/** Накануне дедлайна, в вечернем окне, только если работа ещё не сдана и пуш за сегодня ещё не ушёл. */
export function shouldSendHomeworkDue(input: {
  dueAt: Date | string | null | undefined;
  now: Date;
  window: { from: number; to: number };
  completed: boolean;
  alreadyLogged: boolean;
}): boolean {
  if (!input.dueAt || input.completed || input.alreadyLogged) return false;
  if (!inEveningWindow(input.now, input.window)) return false;
  return isHomeworkDueTomorrow(input.dueAt, input.now);
}
