import { addDays, isValidDate } from '../dates';
import { naturalDate } from '../naturalDates';

/**
 * A reminder at a time of a day, written as the Reminder plugin for Obsidian writes it, "(@2026-10-30 09:00)", so
 * notes keep working with it: a reminder without a time comes at the default time, 09:00 unless set otherwise.
 */
export interface Reminder {
  date: string;
  /** HH:mm on the local clock. */
  time: string;
}

const REMINDER = /\s*\(@(\d{4}-\d{2}-\d{2})(?: (\d{1,2}):(\d{2}))?\)/u;
/** Where a task's fields start: the reminder goes before them, as the rule of 🔁 runs up to the next field. */
const FIELDS_START = /\s(?:[📅📆🗓⏳⌛🛫➕✅❌🔺⏫🔼🔽⏬🆔⛔🔁])|\s+\^[\w-]+\s*$/u;

const pad = (value: number) => String(value).padStart(2, '0');

/** A time of day as HH:mm, or null when it is none, e.g. 24:00 or 9:60. */
export function clockTime(hours: number, minutes = 0): string | null {
  return Number.isInteger(hours) &&
    Number.isInteger(minutes) &&
    hours >= 0 &&
    hours < 24 &&
    minutes >= 0 &&
    minutes < 60
    ? `${pad(hours)}:${pad(minutes)}`
    : null;
}

/** The reminder in a task's text, if it has one. */
export function reminderOf(text: string, defaultTime = '09:00'): Reminder | null {
  const match = REMINDER.exec(text);
  if (!match || !isValidDate(match[1])) return null;
  const time = match[2] === undefined ? defaultTime : clockTime(Number(match[2]), Number(match[3]));
  return time ? { date: match[1], time } : null;
}

/** The text without its reminder, e.g. to show it. */
export function withoutReminder(text: string): string {
  return text.replace(REMINDER, '').replace(/\s+/g, ' ').trim();
}

/** Set, replace in place or remove (null) the reminder of a task line. */
export function setReminder(line: string, reminder: Reminder | null): string {
  const written = reminder ? ` (@${reminder.date} ${reminder.time})` : '';
  if (REMINDER.test(line)) return line.replace(REMINDER, written);
  if (!reminder) return line;
  const fields = FIELDS_START.exec(line);
  const end = fields ? fields.index : line.length;
  return `${line.slice(0, end).trimEnd()}${written}${line.slice(end)}`;
}

/** The moment of a reminder on the local clock, in milliseconds as Date.now() counts. */
export function reminderTime(reminder: Reminder): number {
  const [year, month, day] = reminder.date.split('-').map(Number);
  const [hours, minutes] = reminder.time.split(':').map(Number);
  return new Date(year, month - 1, day, hours, minutes).getTime();
}

/** A reminder some minutes after a moment, e.g. "remind me again in 10 minutes". */
export function reminderAfter(moment: number, minutes: number): Reminder {
  const date = new Date(moment + minutes * 60 * 1000);
  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  };
}

/**
 * A time of day said in words, e.g. "下午3点", "3点半", "晚上8点15", "15:30", "9am", "3:30 pm", with the text it
 * was read from; morning, afternoon and evening words make a 12-hour clock time a 24-hour one.
 */
export function naturalTime(text: string): { time: string; phrase: string } | null {
  const clock = /(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/.exec(text);
  const chinese =
    /(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|今晚)?\s*(?<!第)([01]?\d|2[0-3]|[一二两三四五六七八九十]+)\s*[点點時时](?:\s*(半|一刻|三刻|[0-5]?\d)分?)?/.exec(
      text,
    );
  const english = /\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/i.exec(text);
  if (chinese) {
    const hour = chineseHour(chinese[2]);
    const minutes =
      chinese[3] === '半'
        ? 30
        : chinese[3] === '一刻'
          ? 15
          : chinese[3] === '三刻'
            ? 45
            : Number(chinese[3] ?? 0);
    const afternoon = ['中午', '下午', '傍晚', '晚上', '今晚'].includes(chinese[1] ?? '');
    // "3点" said alone is in the afternoon, as calendars read it; a morning word keeps it early.
    const alone = !chinese[1] && hour >= 1 && hour <= 6;
    const hours =
      (afternoon && hour < 12 && !(chinese[1] === '中午' && hour > 3)) || alone ? hour + 12 : hour;
    const time = clockTime(chinese[1] === '凌晨' && hour === 12 ? 0 : hours, minutes);
    if (time) return { time, phrase: chinese[0].trim() };
  }
  if (english) {
    const hour = (Number(english[1]) % 12) + (english[3].toLowerCase() === 'pm' ? 12 : 0);
    const time = clockTime(hour, Number(english[2] ?? 0));
    if (time) return { time, phrase: english[0] };
  }
  if (clock) {
    const time = clockTime(Number(clock[1]), Number(clock[2]));
    if (time) return { time, phrase: clock[0] };
  }
  return null;
}

const CHINESE_NUMBERS: Record<string, number> = {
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

function chineseHour(text: string): number {
  if (/^\d+$/.test(text)) return Number(text);
  const tens = /^([一二两三四五六七八九])?十([一二三四五六七八九])?$/.exec(text);
  if (tens)
    return (tens[1] ? CHINESE_NUMBERS[tens[1]] : 1) * 10 + (tens[2] ? CHINESE_NUMBERS[tens[2]] : 0);
  return CHINESE_NUMBERS[text] ?? NaN;
}

/** The day a time with no date of its own comes next: today, or tomorrow when it has passed. */
export function nextDayAt(time: string, now: Date): string {
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `${pad(now.getHours())}:${pad(now.getMinutes())}` < time ? today : addDays(today, 1);
}

/** A reminder said in words: "明天下午3点", "周五 9:30", "8pm"; a time alone comes today or tomorrow. */
export function readReminder(text: string, today: string, now: Date): Reminder | null {
  const time = naturalTime(text);
  if (!time) return null;
  const date = naturalDate(text.replace(time.phrase, ' '), today) ?? nextDayAt(time.time, now);
  return { date, time: time.time };
}
