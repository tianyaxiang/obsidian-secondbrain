import { isValidDate } from '../dates';
import { t } from '../../i18n';
import { clockTime, setReminder, type Reminder } from './reminders';
import {
  parseTaskLine,
  PRIORITIES,
  setDate,
  setPriority,
  setRecurrence,
  type Priority,
} from './taskLine';

/** Changes to a task's schedule; undefined leaves a field as it is. */
export interface TaskPlan {
  due?: string | null;
  scheduled?: string | null;
  start?: string | null;
  /** Ultimate Brain's "My Day": planned for today, i.e. scheduled today. */
  myDay?: boolean;
  priority?: Priority;
  /** A recurrence rule such as "every week"; null stops repeating. */
  recurrence?: string | null;
  /** A reminder at a time of a day; null removes it. */
  reminder?: Reminder | null;
}

/** New signifiers go to the end of the line, priority first, as the Tasks plugin orders them. */
export function applyTaskPlan(line: string, plan: TaskPlan, today: string): string {
  let next = line;
  for (const field of ['due', 'scheduled', 'start'] as const) {
    const date = plan[field];
    if (typeof date === 'string' && !isValidDate(date))
      throw new Error(t('task.invalidDate', { date }));
  }
  const { reminder } = plan;
  if (reminder) {
    const [hours, minutes] = reminder.time.split(':').map(Number);
    if (!isValidDate(reminder.date) || clockTime(hours, minutes) !== reminder.time)
      throw new Error(t('task.invalidDate', { date: `${reminder.date} ${reminder.time}` }));
  }
  if (reminder !== undefined) next = setReminder(next, reminder);
  // Nothing but a known priority is written into a note.
  if (plan.priority !== undefined && !PRIORITIES.includes(plan.priority))
    throw new Error(`Unknown priority: ${String(plan.priority)}`);
  if (plan.priority !== undefined) next = setPriority(next, plan.priority);
  if (plan.start !== undefined) next = setDate(next, 'start', plan.start);
  if (plan.scheduled !== undefined) next = setDate(next, 'scheduled', plan.scheduled);
  if (plan.myDay === true) next = setDate(next, 'scheduled', today);
  else if (plan.myDay === false) {
    const scheduled = parseTaskLine(next)?.scheduled;
    if (scheduled && scheduled <= today) next = setDate(next, 'scheduled', null);
  }
  if (plan.due !== undefined) next = setDate(next, 'due', plan.due);
  // Planned or due earlier than it was deferred to, e.g. added to My Day: the start gives way, or the task would stay
  // out of sight until then.
  if (plan.start === undefined && (plan.myDay === true || plan.due || plan.scheduled)) {
    const task = parseTaskLine(next);
    const earliest = [task?.due, task?.scheduled]
      .filter((date): date is string => !!date)
      .sort()[0];
    if (task?.start && earliest && task.start > earliest) next = setDate(next, 'start', null);
  }
  if (plan.recurrence !== undefined) {
    next = setRecurrence(next, plan.recurrence);
    // The Tasks plugin repeats from a date, so a task without one is due today.
    const task = parseTaskLine(next);
    if (plan.recurrence && task && !task.due && !task.scheduled && !task.start)
      next = setDate(next, 'due', today);
  }
  return next;
}
