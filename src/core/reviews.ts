import {
  addDays,
  addMonths,
  dateParts,
  isoWeek,
  lastDayOfMonth,
  monthLabel,
  weekdayLabel,
} from './dates';

/** How often a review comes round: Ultimate Brain's weekly review, and a monthly and a yearly one. */
export type ReviewPeriod = 'week' | 'month' | 'year';
export const REVIEW_PERIODS: ReviewPeriod[] = ['week', 'month', 'year'];

/** The days a review looks back on, and the key its progress and note are kept under, e.g. 2026-W44, 2026-10, 2026. */
export interface ReviewRange {
  period: ReviewPeriod;
  key: string;
  from: string;
  to: string;
}

/** A bar of a review's chart: a day of the week or month, or a month of the year. */
export interface ReviewBucket {
  from: string;
  to: string;
  label: string;
}

/**
 * The range of a review. A week is the seven days up to today, under this ISO week's key, so a review on Monday still
 * sees the week before. A month or a year is a calendar one: the current one, but in the first week of a month the
 * month before, and in January the year before, as reviews close the period just ended. `offset` steps back or
 * forward from there, e.g. -1 for the month before.
 */
export function reviewRange(period: ReviewPeriod, today: string, offset = 0): ReviewRange {
  const { year, day, month } = dateParts(today);
  if (period === 'week') {
    const end = addDays(today, offset * 7);
    return { period, key: isoWeek(end), from: addDays(end, -6), to: end };
  }
  if (period === 'month') {
    const first = addMonths(today, (day <= 7 ? -1 : 0) + offset, 1);
    return { period, key: first.slice(0, 7), from: first, to: lastDayOfMonth(first) };
  }
  const target = year + (month === 1 ? -1 : 0) + offset;
  return { period, key: String(target), from: `${target}-01-01`, to: `${target}-12-31` };
}

/** The range just before, to compare with. */
export function previousRange(range: ReviewRange): ReviewRange {
  if (range.period === 'week') {
    const to = addDays(range.from, -1);
    return { period: 'week', key: isoWeek(to), from: addDays(to, -6), to };
  }
  const from =
    range.period === 'month' ? addMonths(range.from, -1, 1) : `${Number(range.key) - 1}-01-01`;
  return range.period === 'month'
    ? { period: 'month', key: from.slice(0, 7), from, to: lastDayOfMonth(from) }
    : { period: 'year', key: from.slice(0, 4), from, to: `${from.slice(0, 4)}-12-31` };
}

/** The range just after, e.g. the month to plan in a monthly review. */
export function nextRange(range: ReviewRange): ReviewRange {
  if (range.period === 'week') {
    const from = addDays(range.to, 1);
    const to = addDays(from, 6);
    return { period: 'week', key: isoWeek(to), from, to };
  }
  if (range.period === 'month') {
    const from = addMonths(range.from, 1, 1);
    return { period: 'month', key: from.slice(0, 7), from, to: lastDayOfMonth(from) };
  }
  const year = Number(range.key) + 1;
  return { period: 'year', key: String(year), from: `${year}-01-01`, to: `${year}-12-31` };
}

/** The bars of a review's chart: each day of a week or month, each month of a year. */
export function reviewBuckets(range: ReviewRange): ReviewBucket[] {
  if (range.period === 'year')
    return Array.from({ length: 12 }, (_, index) => {
      const from = addMonths(range.from, index, 1);
      return { from, to: lastDayOfMonth(from), label: monthLabel(index + 1) };
    });
  const buckets: ReviewBucket[] = [];
  for (let date = range.from; date <= range.to; date = addDays(date, 1))
    buckets.push({
      from: date,
      to: date,
      label: range.period === 'week' ? weekdayLabel(date) : String(dateParts(date).day),
    });
  return buckets;
}

/** Whether a date falls in a range; dates compare as text. */
export const inRange = (date: string | undefined, range: { from: string; to: string }) =>
  !!date && date >= range.from && date <= range.to;
