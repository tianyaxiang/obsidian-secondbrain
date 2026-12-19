import { t, type MessageKey } from '../../i18n';
import { isValidDate } from '../dates';
import { reminderOf, setReminder, type Reminder } from './reminders';

/**
 * Task line syntax of the Obsidian Tasks plugin, so tasks written here stay compatible with it:
 * - [ ] text #tag 🔺/⏫/🔼/🔽/⏬ 🔁 every week ⛔ id1,id2 🆔 id ➕ created 🛫 start ⏳ scheduled 📅 due ✅ done ❌ cancelled
 * Tasks inside blockquotes and callouts ("> - [ ] …") count too.
 */

export type Priority = 'highest' | 'high' | 'medium' | 'none' | 'low' | 'lowest';
export type DateField = 'due' | 'scheduled' | 'start' | 'created' | 'done' | 'cancelled';

export interface ParsedTask {
  /** Everything before the list marker: indentation and blockquote markers. */
  indent: string;
  /** Inside a blockquote or callout. */
  quoted: boolean;
  /** The character between the brackets: ' ' to do, 'x' done, '-' cancelled, '/' in progress … */
  status: string;
  /** Task text without dates, priority and recurrence. */
  description: string;
  priority: Priority;
  recurrence?: string;
  due?: string;
  scheduled?: string;
  start?: string;
  created?: string;
  done?: string;
  cancelled?: string;
  /** The Tasks plugin's 🆔: other tasks name it to wait for this one. */
  id?: string;
  /** The Tasks plugin's ⛔: the ids of the tasks to finish before this one. */
  dependsOn?: string[];
}

export const DATE_SIGNIFIERS: Record<DateField, string> = {
  due: '📅',
  scheduled: '⏳',
  start: '🛫',
  created: '➕',
  done: '✅',
  cancelled: '❌',
};
const DATE_ALIASES: Record<DateField, string[]> = {
  due: ['📅', '📆', '🗓'],
  scheduled: ['⏳', '⌛'],
  start: ['🛫'],
  created: ['➕'],
  done: ['✅'],
  cancelled: ['❌'],
};
export const PRIORITY_SIGNIFIERS: Record<Exclude<Priority, 'none'>, string> = {
  highest: '🔺',
  high: '⏫',
  medium: '🔼',
  low: '🔽',
  lowest: '⏬',
};
export const PRIORITIES: Priority[] = ['highest', 'high', 'medium', 'none', 'low', 'lowest'];

export function priorityLabel(priority: Priority): string {
  return t(`priority.${priority}` as MessageKey);
}

const TASK_LINE = /^((?:[ \t]*>)*[ \t]*(?:[-*+]|\d+[.)])[ \t]+\[)(.)\](.*)$/u;
// The signifiers are plain emoji, so they need no escaping inside a pattern.
const any = (items: string[]) => items.join('|');
const DATE_EMOJI = Object.values(DATE_ALIASES).flat();
const PRIORITY_EMOJI = Object.values(PRIORITY_SIGNIFIERS);
/** The Tasks plugin's dependency fields: a task's own id, and the ids it waits for, separated by commas. */
const ID_SIGNIFIER = '🆔';
const DEPENDS_SIGNIFIER = '⛔';
const TASK_ID = '[\\w-]+';
const FIELD_EMOJI = [...DATE_EMOJI, ...PRIORITY_EMOJI, ID_SIGNIFIER, DEPENDS_SIGNIFIER];
/**
 * Where a dependency field ends: before another field, a tag, a block id or the end of the line, as the Tasks plugin
 * reads fields from the end; "⛔ Don't merge" in the text is no dependency on a task "Don".
 */
const FIELD_END = `(?=\\s*(?:$|${any([...FIELD_EMOJI, '🔁'])}|#[^\\s#]|\\^[\\w-]+\\s*$))`;
const ID_PATTERN = new RegExp(`(\\s*)${ID_SIGNIFIER}\\uFE0F? *(${TASK_ID})${FIELD_END}`, 'gu');
const DEPENDS_PATTERN = new RegExp(
  `(\\s*)${DEPENDS_SIGNIFIER}\\uFE0F? *(${TASK_ID}(?: *, *${TASK_ID})*)${FIELD_END}`,
  'gu',
);
const DATE_PATTERN = new RegExp(`(${any(DATE_EMOJI)})\\uFE0F?\\s*(\\d{4}-\\d{2}-\\d{2})`, 'gu');
const PRIORITY_PATTERN = new RegExp(`\\s*(${any(PRIORITY_EMOJI)})\\uFE0F?`, 'gu');
const RECURRENCE_PATTERN = new RegExp(
  `\\s*🔁\\uFE0F?\\s*((?:(?!${any(FIELD_EMOJI)}|\\s\\^[\\w-]+\\s*$).)*)`,
  'u',
);
const SIGNIFIER_START = new RegExp(
  `\\s(?:${any([...FIELD_EMOJI, '🔁'])})|\\s+\\^[\\w-]+\\s*$`,
  'u',
);
const BLOCK_ID = /\s+\^[\w-]+\s*$/;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function dateFieldOf(emoji: string): DateField | undefined {
  return (Object.keys(DATE_ALIASES) as DateField[]).find((field) =>
    DATE_ALIASES[field].includes(emoji),
  );
}

function priorityOf(emoji: string): Priority {
  return (
    (Object.keys(PRIORITY_SIGNIFIERS) as Exclude<Priority, 'none'>[]).find(
      (priority) => PRIORITY_SIGNIFIERS[priority] === emoji,
    ) ?? 'none'
  );
}

export function parseTaskLine(line: string): ParsedTask | null {
  const match = TASK_LINE.exec(line);
  if (!match) return null;
  const indent = /^(?:[ \t]*>)*[ \t]*/.exec(line)![0];
  const task: ParsedTask = {
    indent,
    quoted: indent.includes('>'),
    status: match[2],
    description: '',
    priority: 'none',
  };
  let rest = match[3].replace(DATE_PATTERN, (whole, emoji: string, value: string) => {
    const field = dateFieldOf(emoji);
    if (!field || !isValidDate(value)) return whole;
    task[field] = value;
    return ' ';
  });
  rest = rest.replace(PRIORITY_PATTERN, (_whole, emoji: string) => {
    task.priority = priorityOf(emoji);
    return ' ';
  });
  rest = rest.replace(ID_PATTERN, (_whole, _space: string, id: string) => {
    task.id = id;
    return ' ';
  });
  rest = rest.replace(DEPENDS_PATTERN, (_whole, _space: string, ids: string) => {
    task.dependsOn = [...new Set([...(task.dependsOn ?? []), ...splitIds(ids)])];
    return ' ';
  });
  const recurrence = RECURRENCE_PATTERN.exec(rest);
  if (recurrence) {
    task.recurrence = recurrence[1].trim();
    rest = rest.replace(RECURRENCE_PATTERN, ' ');
  }
  task.description = rest.replace(BLOCK_ID, '').replace(/\s+/g, ' ').trim();
  return task;
}

export function isOpen(task: Pick<ParsedTask, 'status'>): boolean {
  return !['x', 'X', '-'].includes(task.status);
}

export function isDone(task: Pick<ParsedTask, 'status'>): boolean {
  return task.status === 'x' || task.status === 'X';
}

/** Insert a signifier at the end of the line, before a trailing block id such as ^abc123. */
function appendSignifier(line: string, text: string): string {
  const blockId = BLOCK_ID.exec(line);
  const end = blockId ? blockId.index : line.length;
  return `${line.slice(0, end).trimEnd()} ${text}${blockId ? blockId[0] : ''}`;
}

export function setStatus(line: string, status: string): string {
  return line.replace(
    TASK_LINE,
    (_whole, prefix: string, _status: string, rest: string) => `${prefix}${status}]${rest}`,
  );
}

/** Set, replace in place, or remove (null) one date of a task line. */
export function setDate(line: string, field: DateField, value: string | null): string {
  const pattern = new RegExp(
    `(\\s*)(?:${any(DATE_ALIASES[field])})\\uFE0F?\\s*\\d{4}-\\d{2}-\\d{2}`,
    'gu',
  );
  if (value === null) return line.replace(pattern, '');
  let replaced = false;
  const updated = line.replace(pattern, (_whole, space: string) => {
    if (replaced) return '';
    replaced = true;
    return `${space || ' '}${DATE_SIGNIFIERS[field]} ${value}`;
  });
  return replaced ? updated : appendSignifier(line, `${DATE_SIGNIFIERS[field]} ${value}`);
}

export function setPriority(line: string, priority: Priority): string {
  const without = line.replace(PRIORITY_PATTERN, '');
  return priority === 'none' ? without : appendSignifier(without, PRIORITY_SIGNIFIERS[priority]);
}

const splitIds = (ids: string) =>
  ids
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

/** Set, replace in place, or remove (null) a field written once per line, such as the 🆔 of a task. */
function setField(line: string, pattern: RegExp, signifier: string, value: string | null): string {
  if (value === null) return line.replace(pattern, '');
  let replaced = false;
  const updated = line.replace(pattern, (_whole, space: string) => {
    if (replaced) return '';
    replaced = true;
    return `${space || ' '}${signifier} ${value}`;
  });
  return replaced ? updated : appendSignifier(line, `${signifier} ${value}`);
}

/** Set, replace in place, or remove (null) the rule of a recurring task, written as the Tasks plugin reads it. */
export function setRecurrence(line: string, rule: string | null): string {
  if (!RECURRENCE_PATTERN.test(line))
    return rule === null ? line : appendSignifier(line, `🔁 ${rule}`);
  return line.replace(RECURRENCE_PATTERN, (whole) => {
    // The rule runs up to the next field, whose space stays.
    const space = whole.endsWith(' ') ? ' ' : '';
    return rule === null ? space : ` 🔁 ${rule}${space}`;
  });
}

/** Give a task its 🆔, so others can wait for it; null removes it. */
export function setTaskId(line: string, id: string | null): string {
  return setField(line, ID_PATTERN, ID_SIGNIFIER, id);
}

/** The ids a task waits for, written as the Tasks plugin does: ⛔ id1,id2; none removes the field. */
export function setDependsOn(line: string, ids: string[]): string {
  const unique = [...new Set(ids)];
  return setField(
    line,
    DEPENDS_PATTERN,
    DEPENDS_SIGNIFIER,
    unique.length ? unique.join(',') : null,
  );
}

/** A task line without its 🆔 and ⛔, e.g. the next occurrence of a recurring task, as the Tasks plugin does. */
export function withoutDependencies(line: string): string {
  return setDependsOn(setTaskId(line, null), []);
}

/** A new id for a task, six letters and digits as the Tasks plugin makes them, unlike any id in use. */
export function newTaskId(taken: ReadonlySet<string>, random: () => number = Math.random): string {
  for (;;) {
    const id = random().toString(36).slice(2, 8);
    if (id.length === 6 && !taken.has(id)) return id;
  }
}

const tagPattern = (tag: string, flags = 'iu') =>
  new RegExp(`(^|\\s)${escapeRegExp(tag)}(?=$|\\s)`, flags);

export function hasTag(text: string, tag: string): boolean {
  return !!tag && tagPattern(tag).test(text);
}

/** Add a tag at the end of the task text, before the dates, as the Tasks plugin expects. */
export function addTag(line: string, tag: string): string {
  const match = TASK_LINE.exec(line);
  if (!match || !tag || hasTag(match[3], tag)) return line;
  const rest = match[3];
  const index = rest.search(SIGNIFIER_START);
  const [before, after] =
    index < 0 ? [rest.trimEnd(), ''] : [rest.slice(0, index).trimEnd(), rest.slice(index)];
  return `${match[1]}${match[2]}]${before} ${tag}${after}`;
}

export function removeTag(line: string, tag: string): string {
  return tag ? line.replace(tagPattern(tag, 'giu'), '').replace(/[ \t]+$/, '') : line;
}

/**
 * Replace the human-readable description of a task line while preserving its indentation,
 * quote prefix, checkbox status, reminder, preserved tags, Tasks signifiers and block ID.
 */
export function setDescription(
  line: string,
  description: string,
  preservedTags: string[] = [],
): string {
  const match = TASK_LINE.exec(line);
  if (!match) return line;
  const clean = description
    .replace(/\s+/g, ' ')
    .replace(/^(?:[-*+]\s+)?(?:\[.\]\s+)?/, '')
    .trim();
  if (!clean) return line;
  const rest = match[3];
  const signifierIndex = rest.search(SIGNIFIER_START);
  const tail = signifierIndex < 0 ? '' : rest.slice(signifierIndex);
  const head = signifierIndex < 0 ? rest : rest.slice(0, signifierIndex);
  const existingReminder = reminderOf(head);
  const keptTags = preservedTags.filter((tag) => tag && hasTag(head, tag) && !hasTag(clean, tag));
  let updated = `${match[1]}${match[2]}] ${clean}${tail}`;
  if (existingReminder && !reminderOf(clean)) updated = setReminder(updated, existingReminder);
  for (const tag of keptTags) updated = addTag(updated, tag);
  return updated;
}

/** A new task line from captured text, ignoring list or checkbox syntax the user typed. */
export function buildTaskLine(
  text: string,
  fields: {
    due?: string;
    scheduled?: string;
    priority?: Priority;
    recurrence?: string;
    reminder?: Reminder;
    tags?: string[];
  } = {},
): string {
  const description = text
    .replace(/\s+/g, ' ')
    .replace(/^(?:[-*+]\s+)?(?:\[.\]\s+)?/, '')
    .trim();
  let line = `- [ ] ${description}`;
  if (fields.reminder) line = setReminder(line, fields.reminder);
  for (const tag of fields.tags ?? []) line = addTag(line, tag);
  if (fields.priority && fields.priority !== 'none') line = setPriority(line, fields.priority);
  if (fields.recurrence) line = setRecurrence(line, fields.recurrence);
  if (fields.scheduled) line = setDate(line, 'scheduled', fields.scheduled);
  if (fields.due) line = setDate(line, 'due', fields.due);
  return line;
}
