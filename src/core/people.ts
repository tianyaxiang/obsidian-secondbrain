import { addDays, dateFrom, dateParts, daysBetween, isValidDate } from './dates';

/** A person's next birthday from today: when it is, in how many days, and the age then if the year is known. */
export interface Birthday {
  date: string;
  days: number;
  age?: number;
}

/** When to get in touch with a person next: the last contact plus how often to keep in touch. */
export interface ContactDue {
  /** Days between contacts. */
  every: number;
  last?: string;
  /** The day to get in touch by; today when there was none yet. */
  due: string;
  /** Days from today until then: 0 or less means now. */
  days: number;
}

/** A date property as YYYY-MM-DD; YAML reads a bare date as UTC midnight, so its UTC date is the one typed. */
export function dateValue(value: unknown): string | undefined {
  const text = value instanceof Date ? value.toISOString().slice(0, 10) : value;
  return typeof text === 'string' && isValidDate(text.trim()) ? text.trim() : undefined;
}

/**
 * The next birthday after or on today, from a `birthday` property: a full date, or month and day only ("05-12" or
 * "--05-12" as in vCards). A birthday on February 29 falls on February 28 in other years.
 */
export function nextBirthday(value: unknown, today: string): Birthday | undefined {
  const date = dateValue(value);
  const text = typeof value === 'string' ? value.trim() : '';
  const partial = /^-{0,2}(\d{1,2})-(\d{1,2})$/.exec(text);
  const born = date ? dateParts(date) : undefined;
  const month = born?.month ?? (partial ? Number(partial[1]) : 0);
  const day = born?.day ?? (partial ? Number(partial[2]) : 0);
  // Month and day must make a date in some year; 2000 is a leap year.
  if (!dateFrom(2000, month, day)) return undefined;
  const on = (year: number) => dateFrom(year, month, day) ?? dateFrom(year, month, day - 1)!;
  const { year } = dateParts(today);
  const next = on(year) >= today ? on(year) : on(year + 1);
  const nextYear = dateParts(next).year;
  return {
    date: next,
    days: daysBetween(today, next),
    ...(born && born.year <= nextYear ? { age: nextYear - born.year } : {}),
  };
}

const UNITS: [RegExp, number][] = [
  [/^(?:d|days?|天|日)$/, 1],
  [/^(?:w|weeks?|周|星期)$/, 7],
  [/^(?:m|months?|个?月)$/, 30],
  [/^(?:y|years?|年)$/, 365],
];

/** How often to keep in touch, in days, from a `contact_every` property: 30, "30d", "2w", "3m", "1y", "2周"… */
export function contactInterval(value: unknown): number | undefined {
  if (typeof value === 'number') return value > 0 ? Math.round(value) : undefined;
  if (typeof value !== 'string') return undefined;
  const match = /^(\d+)\s*(.*)$/.exec(value.trim().toLowerCase());
  if (!match) return undefined;
  const count = Number(match[1]);
  const unit = match[2] ? UNITS.find(([pattern]) => pattern.test(match[2]))?.[1] : 1;
  return unit && count > 0 ? count * unit : undefined;
}

/** When to get in touch next, if the person has an interval; never contacted means now. */
export function contactDue(
  every: number | undefined,
  last: string | undefined,
  today: string,
): ContactDue | undefined {
  if (!every) return undefined;
  const due = last ? addDays(last, every) : today;
  // E.g. "9999y": a date past any calendar, and no reminder to give.
  if (!isValidDate(due)) return undefined;
  return { every, last, due, days: daysBetween(today, due) };
}

/** What to remember about a person now: a birthday coming up, or a contact that is due. */
export interface PersonReminder {
  birthday?: Birthday;
  contact?: ContactDue;
  /** Days until the sooner of the two, for sorting; a contact overdue counts below zero. */
  soonest: number;
}

/**
 * A reminder about a person: a birthday within `days` of today, or getting in touch when it is due. Null when there
 * is nothing to remember now.
 */
export function personReminder(
  person: { birthday?: string; contactEvery?: number; lastContact?: string },
  today: string,
  days: number,
): PersonReminder | null {
  const next = nextBirthday(person.birthday, today);
  const due = contactDue(person.contactEvery, person.lastContact, today);
  const birthday = next && next.days <= days ? next : undefined;
  const contact = due && due.days <= 0 ? due : undefined;
  if (!birthday && !contact) return null;
  return {
    birthday,
    contact,
    soonest: Math.min(birthday?.days ?? Infinity, contact?.days ?? Infinity),
  };
}
