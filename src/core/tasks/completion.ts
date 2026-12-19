import { addDays, daysBetween } from '../dates';
import { parseRecurrence, nextOccurrence } from './recurrence';
import { reminderOf, setReminder } from './reminders';
import { parseTaskLine, setDate, setStatus, withoutDependencies } from './taskLine';
import { scanTasks } from './taskScan';

/**
 * Lines that replace a task when it is completed. For a recurring task the next occurrence comes first,
 * as the Tasks plugin does. Null when the recurrence is not understood, so the user finishes it in the note.
 * The next occurrence has no block id, 🆔 or ⛔: those stay with the completed one, which others may wait for.
 */
export function completeTask(line: string, today: string): string[] | null {
  const task = parseTaskLine(line);
  if (!task) return null;
  const completed = setDate(setStatus(line, 'x'), 'done', today);
  if (!task.recurrence) return [completed];
  const rule = parseRecurrence(task.recurrence);
  if (!rule) return null;

  let next = withoutDependencies(
    setDate(setStatus(line, ' '), 'done', null).replace(/\s+\^[\w-]+\s*$/, ''),
  );
  const referenceField = (['due', 'scheduled', 'start'] as const).find((field) => task[field]);
  if (!referenceField) {
    const due = nextOccurrence(today, rule);
    return [setDate(shiftReminder(next, daysBetween(today, due)), 'due', due), completed];
  }
  const reference = task[referenceField]!;
  const nextReference = nextOccurrence(rule.whenDone ? today : reference, rule);
  // Keep the distance between dates, e.g. a task scheduled two days before it is due.
  for (const field of ['due', 'scheduled', 'start'] as const) {
    const value = task[field];
    if (value) next = setDate(next, field, addDays(nextReference, daysBetween(reference, value)));
  }
  return [shiftReminder(next, daysBetween(reference, nextReference)), completed];
}

/** A repeated task's reminder, as many days later as its dates, at the same time of day. */
function shiftReminder(line: string, days: number): string {
  const reminder = reminderOf(line);
  return reminder ? setReminder(line, { ...reminder, date: addDays(reminder.date, days) }) : line;
}

/** Repeat an entire checklist, retaining the original children under its completed occurrence. */
export function completeTaskBlock(block: string[], today: string): string[] | null {
  const replacement = completeTask(block[0], today);
  if (!replacement) return null;
  if (replacement.length === 1) return [...replacement, ...block.slice(1)];
  const original = parseTaskLine(block[0])!;
  const next = parseTaskLine(replacement[0])!;
  const reference = (['due', 'scheduled', 'start'] as const).find(
    (field) => original[field] && next[field],
  );
  const days = reference ? daysBetween(original[reference]!, next[reference]!) : 0;
  const repeated = block.slice(1);
  for (const { line, task } of scanTasks(block).filter((item) => item.line > 0)) {
    const withoutId = withoutDependencies(repeated[line - 1].replace(/\s+\^[\w-]+\s*$/, ''));
    let text = task.status === '-' ? withoutId : reopenTask(withoutId);
    for (const field of ['due', 'scheduled', 'start'] as const) {
      if (task[field]) text = setDate(text, field, addDays(task[field], days));
    }
    repeated[line - 1] = shiftReminder(text, days);
  }
  return [replacement[0], ...repeated, replacement[1], ...block.slice(1)];
}

export function reopenTask(line: string): string {
  return setDate(setStatus(line, ' '), 'done', null);
}
