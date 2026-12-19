import { addDays, addMonths, daysBetween, isValidDate, startOfWeek } from './dates';
import { isDeferred, type ClassifiedTask } from './tasks/taskFilters';
import { isDone, isOpen, type ParsedTask } from './tasks/taskLine';
import type { TaskPlan } from './tasks/taskPlan';

export interface CalendarDay<T> {
  date: string;
  inMonth: boolean;
  tasks: T[];
}

/**
 * Calendar uses completion dates for completed tasks, otherwise the deadline or scheduled date; a task deferred to a
 * later start without either shows on its start, given today.
 */
export function calendarDate(task: ParsedTask, today?: string): string | undefined {
  if (isDone(task)) return task.done;
  if (!isOpen(task)) return undefined;
  const date = task.due ?? task.scheduled;
  // A deferred task comes up on its start at the earliest, as in the lists.
  if (today && isDeferred(task, today)) return !date || date < task.start! ? task.start : date;
  return date;
}

/** Six Monday-first weeks, including the adjoining months, so the calendar never jumps in height. */
export function taskCalendar<T extends ClassifiedTask>(
  tasks: T[],
  month: string,
  today?: string,
): CalendarDay<T>[] {
  const first = startOfWeek(addMonths(month, 0, 1));
  const byDate = groupByCalendarDate(tasks, today);
  return Array.from({ length: 42 }, (_, index) => {
    const date = addDays(first, index);
    return { date, inMonth: date.slice(0, 7) === month.slice(0, 7), tasks: byDate.get(date) ?? [] };
  });
}

/** One Monday-first week containing `anchor`, for detailed weekly planning. */
export function taskWeekCalendar<T extends ClassifiedTask>(
  tasks: T[],
  anchor: string,
  today?: string,
): CalendarDay<T>[] {
  const first = startOfWeek(anchor);
  const byDate = groupByCalendarDate(tasks, today);
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(first, index);
    return { date, inMonth: true, tasks: byDate.get(date) ?? [] };
  });
}

function groupByCalendarDate<T extends ClassifiedTask>(
  tasks: T[],
  today?: string,
): Map<string, T[]> {
  const byDate = new Map<string, T[]>();
  for (const task of tasks) {
    if (task.someday && isOpen(task)) continue;
    const date = calendarDate(task, today);
    if (!date) continue;
    const day = byDate.get(date);
    if (day) day.push(task);
    else byDate.set(date, [task]);
  }
  return byDate;
}

/** Move a task to a date, keeping the distance between its deadline, schedule and start. */
export function moveTaskDates(
  task: ParsedTask,
  date: string | null,
  reference: 'earliest' | 'due' = 'earliest',
): TaskPlan {
  if (date === null) return { due: null, scheduled: null, start: null };
  if (!isValidDate(date)) throw new Error(`Invalid date: ${date}`);
  const dates = [task.due, task.scheduled].filter((value): value is string => !!value).sort();
  const from = reference === 'due' ? (task.due ?? task.scheduled) : dates[0];
  if (!from) return task.start ? { scheduled: date, start: date } : { scheduled: date };
  const distance = daysBetween(from, date);
  const plan: TaskPlan = {};
  for (const field of ['due', 'scheduled', 'start'] as const) {
    if (task[field]) plan[field] = addDays(task[field], distance);
  }
  // A task deferred past the day it is dropped on would come up later than there.
  if (plan.start && plan.start > date) plan.start = date;
  return plan;
}

export interface TimelineSpan {
  start: number;
  width: number;
  before: boolean;
  after: boolean;
}

export interface ProjectPeriod {
  created: string;
  deadline: string;
}

/** A project's period after dragging its bar (both dates) or one of its edges; an edge stops at the other one. */
export function shiftPeriod(
  period: ProjectPeriod,
  part: 'move' | 'start' | 'end',
  days: number,
): ProjectPeriod {
  if (part === 'move')
    return { created: addDays(period.created, days), deadline: addDays(period.deadline, days) };
  if (part === 'start') {
    const created = addDays(period.created, days);
    return {
      created: created > period.deadline ? period.deadline : created,
      deadline: period.deadline,
    };
  }
  const deadline = addDays(period.deadline, days);
  return {
    created: period.created,
    deadline: deadline < period.created ? period.created : deadline,
  };
}

/** A project period clipped to the displayed window; null denotes invalid or disjoint dates. */
export function timelineSpan(
  created: string,
  deadline: string,
  from: string,
  to: string,
): TimelineSpan | null {
  if (![created, deadline, from, to].every(isValidDate)) return null;
  if (deadline < created || to < from || deadline < from || created > to) return null;
  const total = daysBetween(from, to) + 1;
  const start = Math.max(0, daysBetween(from, created));
  const end = Math.min(total - 1, daysBetween(from, deadline));
  return {
    start: (start / total) * 100,
    width: ((end - start + 1) / total) * 100,
    before: created < from,
    after: deadline > to,
  };
}
