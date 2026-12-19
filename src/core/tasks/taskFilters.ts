import { getLanguage, t } from '../../i18n';
import { addDays, daysBetween, monthDayLabel, relativeLabel, weekdayLabel } from '../dates';
import { capitalize, collator, displayText } from '../text';
import { isDone, isOpen, type ParsedTask, type Priority } from './taskLine';

/** Where a task lives; tasks in the inbox file still need processing, and a goal's tasks are its milestones. */
export type TaskSourceKind = 'inbox' | 'project' | 'goal' | 'list' | 'note';

export interface ClassifiedTask extends ParsedTask {
  /** Parked with the configured someday tag; dates are kept for when the task is resumed. */
  someday?: boolean;
  sourceKind: TaskSourceKind;
  /** Vault path of the note the task lives in. */
  sourcePath: string;
  /**
   * The open tasks this one waits for through its ⛔, by their text: the Tasks plugin's "is blocked". Worked out
   * across the vault whenever the tasks are read; see linkDependencies.
   */
  blockedBy?: string[];
  /** How many open tasks wait for this one: the Tasks plugin's "is blocking". */
  blocking?: number;
}

export interface TaskListContext {
  today: string;
  upcomingDays: number;
}

/** A column of the task board, such as 今天 or one project. */
export interface TaskGroupKey {
  id: string;
  label: string;
  rank: number;
  /** The column is one note, so the tasks need not name it again. */
  bySource?: boolean;
}

export interface TaskGroup<T extends ClassifiedTask> extends TaskGroupKey {
  tasks: T[];
}

/** A task list in the dashboard. Register another filter to add a list without changing the pages that show them. */
export interface TaskFilter {
  id: string;
  readonly label: string;
  readonly emptyText: string;
  matches(task: ClassifiedTask, context: TaskListContext): boolean;
  compare?(a: ClassifiedTask, b: ClassifiedTask): number;
  /** How the list splits into board columns; without it the list is a single column. */
  groupBy?(task: ClassifiedTask, context: TaskListContext): TaskGroupKey;
}

const PRIORITY_RANK: Record<Priority, number> = {
  highest: 0,
  high: 1,
  medium: 2,
  none: 3,
  low: 4,
  lowest: 5,
};

/** The earlier of a task's planned and due dates: where the task stands in time. */
function plannedDate(task: ParsedTask): string | undefined {
  const { scheduled, due } = task;
  return scheduled && due ? (scheduled < due ? scheduled : due) : scheduled || due;
}

/** Not to be started yet: the Tasks plugin's start date is still ahead, e.g. a task put off until next week. */
export function isDeferred(task: Pick<ParsedTask, 'start'>, today: string): boolean {
  return !!task.start && task.start > today;
}

/**
 * When a task comes up in the lists: its planned date, or, while it is deferred, its start at the earliest. A task
 * whose start has come and that has no other date has none, like any task without a date.
 */
export function listDate(task: ParsedTask, today: string): string | undefined {
  const planned = plannedDate(task);
  if (!isDeferred(task, today)) return planned;
  return planned && planned > task.start! ? planned : task.start;
}

/** Planned for today or earlier, or due by today: the Ultimate Brain "My Day" list. */
export function isForToday(task: ParsedTask & { someday?: boolean }, today: string): boolean {
  const date = listDate(task, today);
  return !task.someday && isOpen(task) && !!date && date <= today;
}

export function isOverdue(task: ParsedTask & { someday?: boolean }, today: string): boolean {
  return (
    !task.someday && isOpen(task) && !!task.due && task.due < today && !isDeferred(task, today)
  );
}

// Lists test thousands of tasks against the same window, so its end is worked out once.
let horizon = { today: '', days: 0, end: '' };

export function isUpcoming(
  task: ParsedTask & { someday?: boolean },
  today: string,
  days: number,
): boolean {
  if (horizon.today !== today || horizon.days !== days)
    horizon = { today, days, end: addDays(today, days) };
  const date = listDate(task, today);
  return !task.someday && isOpen(task) && !!date && date > today && date <= horizon.end;
}

export function completedWithin(task: ParsedTask, today: string, days: number): boolean {
  if (!isDone(task) || !task.done) return false;
  const age = daysBetween(task.done, today);
  return age >= 0 && age <= days;
}

/**
 * Earliest planned or due date first, undated last; a task waiting for another after those it can start; then by
 * priority and text. Given today, a deferred task counts from when it comes up, as in the lists' columns.
 */
export function compareTasks(a: ClassifiedTask, b: ClassifiedTask, today?: string): number {
  const date = (task: ClassifiedTask) =>
    (today ? listDate(task, today) : plannedDate(task)) ?? '9999-12-31';
  return (
    date(a).localeCompare(date(b)) ||
    Number(!!a.blockedBy) - Number(!!b.blockedBy) ||
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
    collator().compare(a.description, b.description)
  );
}

/**
 * Which open tasks wait for others and which are waited for, as the Tasks plugin's "is blocked" and "is blocking"
 * tell: a task waits while a task it names with ⛔ is still open, in any note. Done and cancelled tasks neither wait
 * nor are waited for. Sets blockedBy and blocking on the tasks, which are worked out again on every call.
 */
export function linkDependencies(tasks: ClassifiedTask[]): void {
  const open = new Map<string, ClassifiedTask[]>();
  for (const task of tasks) {
    delete task.blockedBy;
    delete task.blocking;
    if (!task.id || !isOpen(task)) continue;
    const same = open.get(task.id);
    if (same) same.push(task);
    else open.set(task.id, [task]);
  }
  for (const task of tasks) {
    if (!task.dependsOn?.length || !isOpen(task)) continue;
    const blockers = new Set(task.dependsOn.flatMap((id) => open.get(id) ?? []));
    blockers.delete(task);
    if (!blockers.size) continue;
    task.blockedBy = [...blockers].map((blocker) => blocker.description);
    for (const blocker of blockers) blocker.blocking = (blocker.blocking ?? 0) + 1;
  }
}

/**
 * The tasks that wait for this one, directly or through others: it cannot wait for any of them, or neither could
 * ever start.
 */
export function waitingFor<T extends ClassifiedTask>(task: T, tasks: T[]): Set<T> {
  const found = new Set<T>();
  const ids = task.id ? [task.id] : [];
  while (ids.length) {
    const id = ids.pop()!;
    for (const other of tasks) {
      if (found.has(other) || !other.dependsOn?.includes(id)) continue;
      found.add(other);
      if (other.id) ids.push(other.id);
    }
  }
  return found;
}

const SOURCE_RANK: Record<TaskSourceKind, number> = {
  inbox: 0,
  project: 1,
  goal: 2,
  list: 3,
  note: 4,
};
const noteName = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');

/** One column per note: the inbox, each project, the task list, daily notes … */
export function groupBySource(task: ClassifiedTask): TaskGroupKey {
  const label =
    task.sourceKind === 'inbox'
      ? t('kind.inbox')
      : task.sourceKind === 'list'
        ? t('group.taskList')
        : noteName(task.sourcePath);
  return { id: task.sourcePath, label, rank: SOURCE_RANK[task.sourceKind], bySource: true };
}

/** One column per day of the coming week, with overdue, later and undated tasks in their own columns. */
export function groupByDate(task: ClassifiedTask, { today }: TaskListContext): TaskGroupKey {
  const date = listDate(task, today);
  if (!date) return { id: 'none', label: t('group.noDate'), rank: 100 };
  // Dates compare as text, so only future dates need counting.
  if (date < today) return { id: 'overdue', label: t('group.overdue'), rank: 0 };
  if (date === today) return { id: 'today', label: t('group.today'), rank: 1 };
  const days = daysBetween(today, date);
  if (days === 1) return { id: 'tomorrow', label: t('group.tomorrow'), rank: 2 };
  if (days < 7)
    return { id: date, label: `${weekdayLabel(date)} · ${monthDayLabel(date)}`, rank: 1 + days };
  return { id: 'later', label: t('group.later'), rank: 50 };
}

/** One column per completion day. */
export function groupByDoneDate(task: ClassifiedTask, { today }: TaskListContext): TaskGroupKey {
  return task.done
    ? {
        id: task.done,
        label: capitalize(relativeLabel(task.done, today)),
        rank: daysBetween(task.done, today),
      }
    : { id: 'unknown', label: t('group.earlier'), rank: 1000 };
}

// Labels are getters: the lists are built when the plugin loads, before the interface language is known.
export const TASK_FILTERS: TaskFilter[] = [
  {
    id: 'today',
    get label() {
      return t('filter.today');
    },
    get emptyText() {
      return t('filter.today.empty');
    },
    matches: (task, { today }) => isForToday(task, today),
    groupBy: groupBySource,
  },
  {
    id: 'upcoming',
    get label() {
      return t('filter.upcoming');
    },
    get emptyText() {
      return t('filter.upcoming.empty');
    },
    matches: (task, { today, upcomingDays }) => isUpcoming(task, today, upcomingDays),
    groupBy: groupByDate,
  },
  {
    id: 'inbox',
    get label() {
      return t('kind.inbox');
    },
    get emptyText() {
      return t('filter.inbox.empty');
    },
    matches: (task, { today }) =>
      !task.someday && isOpen(task) && task.sourceKind === 'inbox' && !isDeferred(task, today),
  },
  {
    id: 'undated',
    get label() {
      return t('group.noDate');
    },
    get emptyText() {
      return t('filter.undated.empty');
    },
    // A task whose start has come and that has no other date is one too; a deferred one comes up later.
    matches: (task, { today }) =>
      !task.someday && isOpen(task) && !listDate(task, today) && task.sourceKind !== 'inbox',
    groupBy: groupBySource,
  },
  {
    id: 'someday',
    get label() {
      return t('filter.someday');
    },
    get emptyText() {
      return t('filter.someday.empty');
    },
    matches: (task) => !!task.someday && isOpen(task),
    groupBy: groupBySource,
  },
  {
    id: 'all',
    get label() {
      return t('filter.all');
    },
    get emptyText() {
      return t('filter.all.empty');
    },
    matches: (task) => isOpen(task),
    groupBy: groupByDate,
  },
  {
    id: 'done',
    get label() {
      return t('filter.done');
    },
    get emptyText() {
      return t('filter.done.empty');
    },
    matches: (task, { today }) => completedWithin(task, today, 7),
    compare: (a, b) => (b.done ?? '').localeCompare(a.done ?? ''),
    groupBy: groupByDoneDate,
  },
];

// What was worked out from a list of tasks. The repository hands out the same list while no note changes, so a
// redraw reuses the sorted lists and columns instead of sorting thousands of tasks again.
const worked = new WeakMap<readonly ClassifiedTask[], Map<string, unknown>>();

function remember<T>(tasks: readonly ClassifiedTask[], key: string, compute: () => T): T {
  let results = worked.get(tasks);
  if (!results) {
    results = new Map();
    worked.set(tasks, results);
  }
  if (!results.has(key)) results.set(key, compute());
  return results.get(key) as T;
}

/** Lists depend on the day, the window of upcoming days and, for names and sorting, the language. */
const listKey = (kind: string, filter: TaskFilter, context: TaskListContext) =>
  [kind, filter.id, context.today, context.upcomingDays, getLanguage()].join('\n');

export function applyFilter<T extends ClassifiedTask>(
  filter: TaskFilter,
  tasks: T[],
  context: TaskListContext,
): T[] {
  // A copy, so a caller shortening or sorting it does not change what the next caller gets.
  return [
    ...remember(tasks, listKey('list', filter, context), () =>
      tasks
        .filter((task) => filter.matches(task, context))
        .sort((a, b) =>
          filter.compare ? filter.compare(a, b) : compareTasks(a, b, context.today),
        ),
    ),
  ];
}

/** How many tasks a list holds, e.g. for the count on its tab. */
export function countMatches(
  filter: TaskFilter,
  tasks: ClassifiedTask[],
  context: TaskListContext,
): number {
  return remember(
    tasks,
    listKey('count', filter, context),
    () => tasks.filter((task) => filter.matches(task, context)).length,
  );
}

/** The filter's tasks split into board columns; each column keeps the list order. */
export function groupTasks<T extends ClassifiedTask>(
  filter: TaskFilter,
  tasks: T[],
  context: TaskListContext,
): TaskGroup<T>[] {
  const groups = remember(tasks, listKey('columns', filter, context), () => {
    const sorted = applyFilter(filter, tasks, context);
    if (!filter.groupBy)
      return sorted.length ? [{ id: filter.id, label: filter.label, rank: 0, tasks: sorted }] : [];
    const byId = new Map<string, TaskGroup<T>>();
    for (const task of sorted) {
      const key = filter.groupBy(task, context);
      const group = byId.get(key.id) ?? { ...key, tasks: [] };
      group.tasks.push(task);
      byId.set(key.id, group);
    }
    return [...byId.values()].sort(
      (a, b) => a.rank - b.rank || collator().compare(a.label, b.label),
    );
  });
  return [...groups];
}

/**
 * The tasks whose text or note holds every word of a search, in their order. The same search gives the same list,
 * so what is worked out from it is reused as well.
 */
export function searchTasks<T extends ClassifiedTask>(tasks: T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return tasks;
  return remember(tasks, `search\n${words.join(' ')}`, () =>
    tasks.filter((task) => {
      const text = `${displayText(task.description)} ${noteName(task.sourcePath)}`.toLowerCase();
      return words.every((word) => text.includes(word));
    }),
  );
}
