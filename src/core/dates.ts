import { t } from '../i18n';

/**
 * Calendar dates as local YYYY-MM-DD strings.
 * Never derive them from toISOString(): that is UTC, so in UTC+8 it shows yesterday before 8 a.m.
 */

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY = 24 * 60 * 60 * 1000;

const pad = (value: number) => String(value).padStart(2, '0');

export function formatDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local time as HH:mm. */
export function formatTime(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function parts(date: string): [number, number, number] | null {
  const match = DATE_PATTERN.exec(date);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCMonth() === month - 1 && check.getUTCDate() === day
    ? [year, month, day]
    : null;
}

export function isValidDate(date: string): boolean {
  return parts(date) !== null;
}

/** A date from its parts, e.g. for "October 30" in captured text; null when the day does not exist. */
export function dateFrom(year: number, month: number, day: number): string | null {
  const date = `${year}-${pad(month)}-${pad(day)}`;
  return isValidDate(date) ? date : null;
}

// Day arithmetic runs in UTC, so a daylight-saving change never adds or loses a day.
function toUtc(date: string): number {
  const value = parts(date);
  if (!value) throw new Error(`Invalid date: ${date}`);
  return Date.UTC(value[0], value[1] - 1, value[2]);
}

function fromUtc(time: number): string {
  const date = new Date(time);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function addDays(date: string, days: number): string {
  return fromUtc(toUtc(date) + days * DAY);
}

/** Add calendar months; a day the target month lacks becomes its last day (Jan 31 + 1 month = Feb 28). */
export function addMonths(date: string, months: number, day?: number): string {
  const time = new Date(toUtc(date));
  const target = new Date(Date.UTC(time.getUTCFullYear(), time.getUTCMonth() + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return fromUtc(
    Date.UTC(
      target.getUTCFullYear(),
      target.getUTCMonth(),
      Math.min(day ?? time.getUTCDate(), lastDay),
    ),
  );
}

export function lastDayOfMonth(date: string): string {
  return addMonths(date, 0, 31);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(date: string): number {
  return new Date(toUtc(date)).getUTCDay();
}

/** Monday of the date's week. */
export function startOfWeek(date: string): string {
  return addDays(date, -((weekday(date) + 6) % 7));
}

export function dateParts(date: string): { year: number; month: number; day: number } {
  const [year, month, day] = parts(date) ?? [0, 0, 0];
  return { year, month, day };
}

/** ISO 8601 week such as 2026-W44, used to name weekly reviews. */
export function isoWeek(date: string): string {
  const time = toUtc(date);
  const mondayBased = (day: number) => (new Date(day).getUTCDay() + 6) % 7;
  const thursday = time + (3 - mondayBased(time)) * DAY;
  const year = new Date(thursday).getUTCFullYear();
  const january4 = Date.UTC(year, 0, 4);
  const firstThursday = january4 + (3 - mondayBased(january4)) * DAY;
  return `${year}-W${pad(1 + Math.round((thursday - firstThursday) / (7 * DAY)))}`;
}

export function weekdayLabel(date: string): string {
  return t('date.weekdays').split(',')[weekday(date)];
}

export function monthLabel(month: number): string {
  return t('date.months').split(',')[month - 1];
}

/** "10月30日" or "Oct 30". */
export function monthDayLabel(date: string): string {
  const { month, day } = dateParts(date);
  return t('date.monthDay', { m: month, d: day, monthName: monthLabel(month) });
}

/** "10月30日 周五" or "Fri, Oct 30". */
export function fullDateLabel(date: string): string {
  const { month, day } = dateParts(date);
  return t('date.full', {
    m: month,
    d: day,
    monthName: monthLabel(month),
    weekday: weekdayLabel(date),
  });
}

/** A short label for a date relative to today: today, tomorrow, in 3 days, 2 days ago, Oct 30. */
export function relativeLabel(date: string, today: string): string {
  const diff = daysBetween(today, date);
  if (diff === 0) return t('date.today');
  if (diff === 1) return t('date.tomorrow');
  if (diff === -1) return t('date.yesterday');
  if (diff > 1 && diff < 7) return t('date.inDays', { count: diff });
  if (diff < 0 && diff > -7) return t('date.daysAgo', { count: -diff });
  return date.slice(0, 4) === today.slice(0, 4) ? monthDayLabel(date) : date;
}
