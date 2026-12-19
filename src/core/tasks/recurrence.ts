import { t, type MessageKey } from '../../i18n';
import { addDays, addMonths, dateParts, daysBetween, lastDayOfMonth, startOfWeek } from '../dates';

export type RecurrenceUnit =
  'day' | 'week' | 'month' | 'year' | 'weekday' | 'weekdays' | 'monthday' | 'monthlast';

export interface Recurrence {
  unit: RecurrenceUnit;
  interval: number;
  /** For "weekdays": the days, 0 = Sunday … 6 = Saturday. */
  days?: number[];
  /** For "monthday": the day of the month. */
  day?: number;
  /** Count from the completion date instead of the task's own date. */
  whenDone: boolean;
}

export type RecurrenceRule = Omit<Recurrence, 'whenDone'>;

/** Rules offered when choosing how a task repeats, in the Tasks plugin's wording; the messages name them. */
export const RECURRENCE_CHOICES = [
  'every day',
  'every weekday',
  'every week',
  'every 2 weeks',
  'every month',
  'every year',
] as const;

const RECURRENCE_LABELS: Record<(typeof RECURRENCE_CHOICES)[number], MessageKey> = {
  'every day': 'recurrence.day',
  'every weekday': 'recurrence.weekday',
  'every week': 'recurrence.week',
  'every 2 weeks': 'recurrence.twoWeeks',
  'every month': 'recurrence.month',
  'every year': 'recurrence.year',
};

/** A rule in the interface's language where it is one of the choices; others as the note has them. */
export function recurrenceLabel(rule: string): string {
  const key = RECURRENCE_LABELS[rule as (typeof RECURRENCE_CHOICES)[number]];
  return key ? t(key) : rule;
}

/** What can be chosen for a task's repeating: the common rules, and stopping if it repeats already. */
export function recurrenceChoices(repeats: boolean): { label: string; value: string | null }[] {
  return [
    ...RECURRENCE_CHOICES.map((rule) => ({ label: recurrenceLabel(rule), value: rule })),
    ...(repeats ? [{ label: t('recurrence.none'), value: null }] : []),
  ];
}

/** One wording for recurrence rules. Register another syntax to understand more wording without changing these. */
export interface RecurrenceSyntax {
  parse(rule: string): RecurrenceRule | null;
}

const ENGLISH_DAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

function englishDays(text: string): number[] | null {
  const words = text.split(/\s*(?:,|\band\b|&)\s*|\s+/).filter(Boolean);
  const days = words.map((word) => ENGLISH_DAYS[word]);
  return days.length && days.every((day) => day !== undefined) ? [...new Set(days)].sort() : null;
}

/** The Tasks plugin's rules: "every 2 weeks", "every weekday", "every Monday, Friday", "every month on the 15th", "every month on the last". */
export const englishSyntax: RecurrenceSyntax = {
  parse(rule) {
    if (rule === 'every weekday') return { unit: 'weekday', interval: 1 };
    let match = /^every (?:(\d+) )?(day|week|month|year)s?$/.exec(rule);
    if (match) {
      const interval = Number(match[1] || 1);
      return interval > 0 ? { unit: match[2] as RecurrenceUnit, interval } : null;
    }
    match = /^every (?:(\d+) weeks? on |week on |)([a-z, &]+)$/.exec(rule);
    const days = match && englishDays(match[2]);
    if (match && days) return { unit: 'weekdays', interval: Number(match[1] || 1), days };
    match = /^every (?:(\d+) )?months? on the (\d{1,2})(?:st|nd|rd|th)?$/.exec(rule);
    if (match && Number(match[2]) >= 1 && Number(match[2]) <= 31) {
      return { unit: 'monthday', interval: Number(match[1] || 1), day: Number(match[2]) };
    }
    match = /^every (?:(\d+) )?months? on the last(?: day)?$/.exec(rule);
    return match ? { unit: 'monthlast', interval: Number(match[1] || 1) } : null;
  },
};

const CHINESE_DIGITS: Record<string, number> = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};
const CHINESE_UNITS: Record<string, RecurrenceUnit> = {
  天: 'day',
  日: 'day',
  周: 'week',
  星期: 'week',
  个星期: 'week',
  月: 'month',
  个月: 'month',
  年: 'year',
};
const CHINESE_WEEKDAYS: Record<string, number> = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};
const NUMBER = '(\\d+|[一二两三四五六七八九十]+)';

export function chineseCount(text: string | undefined): number {
  if (!text) return 1;
  if (/^\d+$/.test(text)) return Number(text);
  const tens = /^([一二两三四五六七八九])?十([一二三四五六七八九])?$/.exec(text);
  if (tens)
    return (tens[1] ? CHINESE_DIGITS[tens[1]] : 1) * 10 + (tens[2] ? CHINESE_DIGITS[tens[2]] : 0);
  return CHINESE_DIGITS[text] ?? NaN;
}

const positive = (value: number) => Number.isInteger(value) && value > 0;

/** Chinese rules: "每天", "每两个月", "每 3 天", "每个工作日", "每周一、三", "每两周的周五", "每月15号", "每月最后一天". */
export const chineseSyntax: RecurrenceSyntax = {
  parse(rule) {
    if (/^每个?工作日$/.test(rule)) return { unit: 'weekday', interval: 1 };
    let match = new RegExp(`^每\\s*${NUMBER}?\\s*(个星期|星期|周|个月|月|天|日|年)$`).exec(rule);
    if (match) {
      const interval = chineseCount(match[1]);
      return positive(interval) ? { unit: CHINESE_UNITS[match[2]], interval } : null;
    }
    match = new RegExp(
      `^每\\s*${NUMBER}?\\s*个?(?:周|星期|礼拜)的?\\s*((?:(?:周|星期|礼拜)?[一二三四五六日天][、,，和及与\\s]*)+)$`,
    ).exec(rule);
    if (match) {
      const interval = chineseCount(match[1]);
      const days = [
        ...new Set(
          Array.from(
            match[2].replace(/周|星期|礼拜/g, '').matchAll(/[一二三四五六日天]/g),
            (day) => CHINESE_WEEKDAYS[day[0]],
          ),
        ),
      ].sort();
      return positive(interval) && days.length ? { unit: 'weekdays', interval, days } : null;
    }
    match = new RegExp(`^每\\s*${NUMBER}?\\s*个?月的?\\s*(?:最后一天|最后一日|月底|底)$`).exec(
      rule,
    );
    if (match) {
      const interval = chineseCount(match[1]);
      return positive(interval) ? { unit: 'monthlast', interval } : null;
    }
    match = new RegExp(`^每\\s*${NUMBER}?\\s*个?月的?\\s*${NUMBER}\\s*[号日]$`).exec(rule);
    if (match) {
      const interval = chineseCount(match[1]);
      const day = chineseCount(match[2]);
      return positive(interval) && day >= 1 && day <= 31
        ? { unit: 'monthday', interval, day }
        : null;
    }
    return null;
  },
};

export const RECURRENCE_SYNTAXES: RecurrenceSyntax[] = [englishSyntax, chineseSyntax];

export function parseRecurrence(
  rule: string,
  syntaxes: RecurrenceSyntax[] = RECURRENCE_SYNTAXES,
): Recurrence | null {
  const text = rule.trim().toLowerCase().replace(/\s+/g, ' ');
  const whenDone = /(?:^| )when done$/.test(text) || /完成后[）)]?$/.test(text);
  const core = text
    .replace(/(?:^| )when done$/, '')
    .replace(/[，,（(]?\s*完成后[）)]?$/, '')
    .trim();
  for (const syntax of syntaxes) {
    const parsed = syntax.parse(core);
    if (parsed) return { ...parsed, whenDone };
  }
  return null;
}

function nextWeekday(date: string): string {
  let next = addDays(date, 1);
  while ([0, 6].includes(new Date(`${next}T00:00:00Z`).getUTCDay())) next = addDays(next, 1);
  return next;
}

/** The next listed weekday after the date; after the week's last listed day, jump `interval` weeks. */
function nextListedDay(date: string, interval: number, days: number[]): string {
  const monday = startOfWeek(date);
  const offsets = days.map((day) => (day + 6) % 7).sort((a, b) => a - b);
  const later = offsets.find((offset) => offset > daysBetween(monday, date));
  return later !== undefined ? addDays(monday, later) : addDays(monday, 7 * interval + offsets[0]);
}

function nextMonthDay(date: string, interval: number, day: number): string {
  const sameMonth = addMonths(date, 0, day);
  return dateParts(sameMonth).day === day && sameMonth > date
    ? sameMonth
    : addMonths(date, interval, day);
}

function nextMonthEnd(date: string, interval: number): string {
  const end = lastDayOfMonth(date);
  return end > date ? end : lastDayOfMonth(addMonths(date, interval, 1));
}

const STEPS: Record<RecurrenceUnit, (date: string, rule: RecurrenceRule) => string> = {
  day: (date, rule) => addDays(date, rule.interval),
  week: (date, rule) => addDays(date, 7 * rule.interval),
  month: (date, rule) => addMonths(date, rule.interval),
  year: (date, rule) => addMonths(date, 12 * rule.interval),
  weekday: (date) => nextWeekday(date),
  weekdays: (date, rule) => nextListedDay(date, rule.interval, rule.days ?? [1]),
  monthday: (date, rule) => nextMonthDay(date, rule.interval, rule.day ?? 1),
  monthlast: (date, rule) => nextMonthEnd(date, rule.interval),
};

export function nextOccurrence(date: string, rule: RecurrenceRule): string {
  return STEPS[rule.unit](date, rule);
}
