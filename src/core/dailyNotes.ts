import { joinPath } from './files';

/** Formats a date with a moment.js pattern; Obsidian supplies moment itself. */
export type DateFormatter = (date: Date, pattern: string) => string;

export const DEFAULT_DAILY_FORMAT = 'YYYY-MM-DD';

/** Where the daily notes plugin keeps a day's note; a format such as YYYY/MM/DD adds folders. */
export function dailyNotePath(folder: string, name: string): string {
  return joinPath(folder, `${name}.md`);
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

/**
 * The moment tokens daily note names use most, for when moment is not at hand (tests).
 * [Text in brackets] is kept as it is.
 */
export const formatPattern: DateFormatter = (date, pattern) =>
  pattern.replace(/\[([^\]]*)\]|YYYY|YY|MM|M|DD|D|HH|H|mm|ss/g, (token, literal?: string) => {
    if (literal !== undefined) return literal;
    const values: Record<string, string> = {
      YYYY: String(date.getFullYear()),
      YY: pad(date.getFullYear() % 100),
      MM: pad(date.getMonth() + 1),
      M: String(date.getMonth() + 1),
      DD: pad(date.getDate()),
      D: String(date.getDate()),
      HH: pad(date.getHours()),
      H: String(date.getHours()),
      mm: pad(date.getMinutes()),
      ss: pad(date.getSeconds()),
    };
    return values[token];
  });

/** Months added as moment adds them: Jan 31 + 1 month is Feb 28, not March 3. */
function addMonths(date: Date, months: number): Date {
  const next = new Date(date.getTime());
  const day = next.getDate();
  next.setDate(1);
  next.setMonth(next.getMonth() + months);
  next.setDate(Math.min(day, new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
  return next;
}

/** A date moved by an amount of moment units: y, Q, M (months), w, d, h, m (minutes), s. */
function shift(date: Date, amount: number, unit: string): Date {
  if (unit === 'M') return addMonths(date, amount);
  const lower = unit.toLowerCase();
  if (lower === 'y') return addMonths(date, amount * 12);
  if (lower === 'q') return addMonths(date, amount * 3);
  const next = new Date(date.getTime());
  if (unit === 'm') next.setMinutes(next.getMinutes() + amount);
  else if (lower === 'w') next.setDate(next.getDate() + amount * 7);
  else if (lower === 'd') next.setDate(next.getDate() + amount);
  else if (lower === 'h') next.setHours(next.getHours() + amount);
  else if (lower === 's') next.setSeconds(next.getSeconds() + amount);
  return next;
}

/**
 * A daily note template filled in as the Daily notes plugin, Periodic Notes and Calendar do:
 * {{title}}, {{date}}, {{time}}, {{date:FORMAT}}, {{date+1d:FORMAT}}, {{yesterday}} and {{tomorrow}}.
 * The title is the note's name, without the folders a format such as YYYY/YYYY-MM-DD adds.
 */
export function fillDailyTemplate(
  template: string,
  now: Date,
  format: string,
  formatDate: DateFormatter,
): string {
  const name = formatDate(now, format);
  return template
    .replace(/{{\s*date\s*}}/gi, name)
    .replace(/{{\s*time\s*}}/gi, formatDate(now, 'HH:mm'))
    .replace(/{{\s*title\s*}}/gi, name.slice(name.lastIndexOf('/') + 1))
    .replace(
      /{{\s*(date|time)\s*(([+-]\d+)([yqmwdhs]))?\s*(:.+?)?}}/gi,
      (_whole, _kind, calc?: string, delta?: string, unit?: string, pattern?: string) =>
        formatDate(
          calc ? shift(now, Number(delta), unit!) : now,
          pattern ? pattern.slice(1).trim() : format,
        ),
    )
    .replace(/{{\s*yesterday\s*}}/gi, formatDate(shift(now, -1, 'd'), format))
    .replace(/{{\s*tomorrow\s*}}/gi, formatDate(shift(now, 1, 'd'), format));
}

const TASK = /^(?:[ \t]*>)*[ \t]*(?:[-*+]|\d+[.)])[ \t]+\[.\]/;
const HEADING = /^#{1,6}[ \t]+(.*?)[ \t#]*$/;
/** A quote or list line, which goes on with the quote or list around a task left out. */
const CONTINUED = /^[ \t]*(?:>|(?:[-*+]|\d+[.)])[ \t])/;

/** The width of a line's indentation, a tab counting as four spaces. */
const indentation = (line: string) =>
  (/^[ \t]*/.exec(line)?.[0] ?? '').replace(/\t/g, '    ').length;

/**
 * The first lines of a note's Markdown for a glance at it: no properties, tasks (they are listed on their own)
 * with the lines indented under them, code or comments, and not a first line that repeats the title. Blank lines
 * stay between paragraphs.
 */
export function noteExcerpt(
  text: string,
  options: { maxLines?: number; title?: string } = {},
): string {
  const { maxLines = 5, title } = options;
  const body = text
    .replace(/^\uFEFF/, '')
    .replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
    .replace(/%%[\s\S]*?%%|<!--[\s\S]*?-->/g, '')
    // A fence left open runs to the end of the note, as in Markdown.
    .replace(/^[ \t]*(`{3,}|~{3,})[\s\S]*?(?:^[ \t]*\1[ \t]*$|(?![\s\S]))/gm, '');
  const lines: string[] = [];
  let count = 0;
  // While leaving out a task, its indentation: the lines indented further belong to it.
  let taskIndent = -1;
  for (const line of body.split(/\r?\n/)) {
    if (!line.trim()) {
      if (lines.length && lines[lines.length - 1] !== '') lines.push('');
      continue;
    }
    const indent = indentation(line);
    if (taskIndent >= 0 && indent > taskIndent) continue;
    if (TASK.test(line)) {
      taskIndent = indent;
      continue;
    }
    // Without the task between them, the lines around it would run into one paragraph, or make a heading.
    if (taskIndent >= 0 && lines.length && lines[lines.length - 1] !== '' && !CONTINUED.test(line))
      lines.push('');
    taskIndent = -1;
    if (!count && title && (HEADING.exec(line)?.[1] ?? line.trim()) === title) continue;
    if (count === maxLines) break;
    lines.push(line.trimEnd());
    count++;
  }
  while (lines[lines.length - 1] === '') lines.pop();
  while (lines[0] === '') lines.shift();
  return lines.join('\n');
}
