import { addDays } from './dates';
import { naturalDate } from './naturalDates';
import { nextOccurrence, parseRecurrence, type Recurrence } from './tasks/recurrence';
import { naturalTime, nextDayAt, type Reminder } from './tasks/reminders';
import type { Priority } from './tasks/taskLine';

export type CaptureField = 'due' | 'recurrence' | 'priority' | 'reminder' | 'project';

/** What a line of quick capture asks for besides its text. */
export interface CaptureParse {
  /** The task's text, without the rule, priority mark and #project; dates written in words stay in it. */
  text: string;
  due?: string;
  /** A rule as written, e.g. "每周五" or "every Monday", for the Tasks plugin's 🔁. */
  recurrence?: string;
  priority?: Priority;
  /** A time said in the text, e.g. "下午3点", on the due date, or else the next day it comes. */
  reminder?: Reminder;
  /** Matched project name written as `#ProjectName` or `#[[Project Name]]`. */
  project?: string;
}

export interface CaptureParseOptions {
  natural?: boolean;
  now?: Date;
  /** Known active project names for matching `#Project` tokens. */
  projects?: string[];
  /** Fields explicitly dismissed by the user (e.g. clicking a preview chip to keep text literal). */
  ignore?: ReadonlySet<CaptureField>;
}

const PRIORITY_WORDS: Record<string, Exclude<Priority, 'none'>> = {
  最高: 'highest',
  高: 'high',
  中: 'medium',
  低: 'low',
  最低: 'lowest',
  highest: 'highest',
  high: 'high',
  medium: 'medium',
  low: 'low',
  lowest: 'lowest',
};

/** A priority mark on its own, e.g. "!高" or "!high", with a full-width "！" too. */
const PRIORITY_MARK = new RegExp(
  `(?<=^|\\s)[!！](${Object.keys(PRIORITY_WORDS)
    .sort((a, b) => b.length - a.length)
    .join('|')})(?=$|\\s)`,
  'iu',
);

/** The longest a rule can be: "每两个星期的周一、三、五" or "every 2 weeks on Monday, Wednesday, Friday when done". */
const LONGEST_CHINESE = 24;
const LONGEST_ENGLISH = 10;

/** Code, links and addresses keep their text as written: they are blanked out before looking for rules and marks. */
function blankOut(text: string): string {
  return text.replace(/`[^`]*`|\[\[[^\]]*\]\]|\[[^\]]*\]\([^)]*\)|https?:\/\/\S+/gi, (part) =>
    '\0'.repeat(part.length),
  );
}

interface Span {
  start: number;
  end: number;
}

/**
 * Match `#ProjectName` or `#[[Project Name]]` against known project names (longest match first, case-insensitive).
 * Non-matching `#tags` stay untouched in the task text.
 */
function findProject(text: string, projects: string[]): (Span & { project: string }) | null {
  if (!projects.length) return null;
  const sorted = [...projects].filter(Boolean).sort((a, b) => b.length - a.length);
  const lowerText = text.toLowerCase();
  for (const match of text.matchAll(/(?:^|\s)#/g)) {
    const hashIndex = (match.index ?? 0) + match[0].length - 1;
    const after = text.slice(hashIndex + 1);
    // Support `#[[Project Name]]` for names containing spaces.
    const bracket = /^\[\[([^\]]+)\]\]/.exec(after);
    if (bracket) {
      const candidate = bracket[1].trim().toLowerCase();
      const found = sorted.find((name) => name.toLowerCase() === candidate);
      if (found) {
        return {
          start: hashIndex,
          end: hashIndex + 1 + bracket[0].length,
          project: found,
        };
      }
    }
    const lowerAfter = lowerText.slice(hashIndex + 1);
    for (const name of sorted) {
      const lowerName = name.toLowerCase();
      if (!lowerAfter.startsWith(lowerName)) continue;
      const end = hashIndex + 1 + name.length;
      const next = text[end];
      if (!next || /\s/.test(next)) {
        return { start: hashIndex, end, project: name };
      }
    }
  }
  return null;
}

/**
 * A rule in the text: from "每" the longest run without spaces that reads as a rule, so "每周五提交" gives "每周五";
 * from the word "every", the most words that do, ending where a word ends.
 */
function findRule(text: string, blank: string): (Span & { rule: Recurrence }) | null {
  const read = (start: number, end: number) => {
    const candidate = text.slice(start, end);
    if (blank.slice(start, end).includes('\0')) return null;
    const rule = parseRecurrence(candidate);
    return rule ? { start, end, rule } : null;
  };
  for (const match of blank.matchAll(/每/g)) {
    const start = match.index ?? 0;
    const run = blank.slice(start, start + LONGEST_CHINESE).match(/^\S*/)?.[0] ?? '';
    for (let end = start + run.length; end > start + 1; end--) {
      const found = read(start, end);
      if (found) return found;
    }
  }
  for (const match of blank.matchAll(/(?<![\p{L}\p{N}])every(?=\s)/giu)) {
    const start = match.index ?? 0;
    const words = Array.from(
      blank.slice(start).matchAll(/[^\s,&]+(?=[\s,&]|$)/g),
      (word) => start + (word.index ?? 0) + word[0].length,
    ).slice(0, LONGEST_ENGLISH);
    for (const end of words.reverse()) {
      // A sentence's full stop or comma after the rule is not part of it.
      const found = read(start, end) ?? read(start, end - 1);
      if (found) return found;
    }
  }
  return null;
}

/** The first day a rule comes on, today or later; rules counted from a date start today. */
function firstOccurrence(rule: Recurrence, today: string): string {
  if (['day', 'week', 'month', 'year'].includes(rule.unit)) return today;
  return nextOccurrence(addDays(today, -1), { ...rule, interval: 1 });
}

/** The text without the spans, joined as it reads: a space only between two words of a spaced language. */
function without(text: string, spans: Span[]): string {
  let result = text;
  for (const { start, end } of [...spans].sort((a, b) => b.start - a.start)) {
    const before = result.slice(0, start);
    const after = result.slice(end);
    const space = /[A-Za-z0-9]$/.test(before) && /^[A-Za-z0-9]/.test(after) ? ' ' : '';
    result = before + space + after;
  }
  return result.replace(/\s+/g, ' ').trim();
}

/**
 * Read a line of quick capture as Todoist and Things do: "写周报 每周五 !高 #产品发布" repeats every Friday,
 * with high priority, filed straight into project "产品发布".
 * Dismissed fields in `ignore` stay literal in the text.
 */
export function parseCapture(
  text: string,
  today: string,
  { natural = true, now, projects = [], ignore }: CaptureParseOptions = {},
): CaptureParse {
  if (!natural) return { text };
  const skipped = (field: CaptureField) => ignore?.has(field) ?? false;
  const spans: Span[] = [];
  const projectMatch = skipped('project') ? null : findProject(text, projects);
  if (projectMatch) spans.push(projectMatch);
  // Mask out any matched project span before scanning rules/marks so project names aren't re-parsed.
  const withoutProjectMask = projectMatch
    ? text.slice(0, projectMatch.start) +
      '\0'.repeat(projectMatch.end - projectMatch.start) +
      text.slice(projectMatch.end)
    : text;
  const blank = blankOut(withoutProjectMask);
  const found = skipped('recurrence') ? null : findRule(text, blank);
  if (found) spans.push(found);
  const mark = skipped('priority') ? null : PRIORITY_MARK.exec(blank);
  if (mark) spans.push({ start: mark.index, end: mark.index + mark[0].length });
  const rest = without(text, spans);
  const signified = /[📅📆🗓]/u.test(rest);
  let due =
    signified || skipped('due')
      ? undefined
      : (naturalDate(rest, today) ?? (found ? firstOccurrence(found.rule, today) : undefined));
  // A time stays in the text as a date does, and is reminded of on the due date.
  const time = skipped('reminder') ? undefined : naturalTime(blankOut(rest))?.time;
  const reminder = time ? { date: due ?? nextDayAt(time, now ?? new Date()), time } : undefined;
  if (reminder && !due && !signified && !skipped('due')) due = reminder.date;
  return {
    text: rest,
    ...(due ? { due } : {}),
    ...(found ? { recurrence: text.slice(found.start, found.end) } : {}),
    ...(mark ? { priority: PRIORITY_WORDS[mark[1].toLowerCase()] } : {}),
    ...(reminder ? { reminder } : {}),
    ...(projectMatch ? { project: projectMatch.project } : {}),
  };
}
