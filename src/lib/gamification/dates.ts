/** Работа с локальными датами `YYYY-MM-DD`: серии и повторения считаются по календарным дням ученика. */

const pad = (value: number) => String(value).padStart(2, "0");

export function dateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function toUtcDay(key: string): number {
  const [year, month, day] = key.split("-").map(Number);
  return Date.UTC(year, (month || 1) - 1, day || 1) / 86_400_000;
}

/** Сколько календарных дней от `from` до `to` (положительно, если `to` позже). */
export function daysBetween(from: string, to: string): number {
  return Math.round(toUtcDay(to) - toUtcDay(from));
}

export function addDays(key: string, days: number): string {
  const date = new Date((toUtcDay(key) + days) * 86_400_000);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Ключ ISO-недели вида `2026-W48`; неделя начинается с понедельника. */
export function isoWeekKey(key: string): string {
  const day = toUtcDay(key);
  const date = new Date(day * 86_400_000);
  const weekday = date.getUTCDay() || 7;
  const thursday = day + 4 - weekday;
  const thursdayDate = new Date(thursday * 86_400_000);
  const year = thursdayDate.getUTCFullYear();
  const yearStart = Date.UTC(year, 0, 1) / 86_400_000;
  const week = Math.ceil((thursday - yearStart + 1) / 7);
  return `${year}-W${pad(week)}`;
}
