import { daysBetween, relativeLabel } from '../../core/dates';
import { recurrenceLabel } from '../../core/tasks/recurrence';
import { isDeferred, isOverdue, type TaskListContext } from '../../core/tasks/taskFilters';
import { isDone, isOpen, PRIORITY_SIGNIFIERS, priorityLabel } from '../../core/tasks/taskLine';
import { reminderOf } from '../../core/tasks/reminders';
import { displayText } from '../../core/text';
import { t } from '../../i18n';
import type { TaskItem } from '../../services/taskRepository';
import type { DashboardContext } from '../context';
import { bindRowTask } from './keyboard';
import { contextMenu, showMenu } from './menu';
import { selectionBox, type Selection } from './selection';
import { TASK_MENU_ACTIONS } from './taskMenu';
import {
  button,
  chip,
  pageRows,
  progressBar,
  type ChipVariant,
  type Paging,
  type SectionAction,
} from './ui';

export interface TaskListOptions {
  /** Show which project or note each task belongs to. */
  showSource?: boolean;
  /** Offer the inbox "process" action. */
  showProcess?: boolean;
  /** Pick tasks to process together instead of completing them. */
  selection?: Selection<TaskItem>;
  onDragStart?(task: TaskItem, event: DragEvent): void;
  onDragEnd?(): void;
  /** Add a control that picks the task to move it by tapping, where dragging is not available. */
  pick?(task: TaskItem, row: HTMLElement, actions: HTMLElement): void;
  /** Persist manual drag-and-drop ordering of tasks under this key (e.g. "today"). */
  reorderKey?: string;
  /** Reorder tasks by dragging directly within the same source note (e.g. project detail). */
  reorderInNote?: boolean;
  /** A page of top-level tasks at a time, each with its sub-tasks; 50 unless a size is given. */
  paging?: Paging;
}

interface Badge {
  text: string;
  variant: ChipVariant;
  /** The date or reminder the label shows; clicking it picks another. */
  date?: 'due' | 'scheduled' | 'start' | 'reminder';
}

/** How a task appears in this list: a sub-task shown under its parent need not name the parent. */
export interface TaskPlacement {
  underParent: boolean;
}

type BadgeProvider = (
  task: TaskItem,
  today: string,
  options: TaskListOptions,
  placement: TaskPlacement,
) => Badge | null;

/** The labels under a task. Add a provider to show more about tasks; the list itself stays unchanged. */
export const TASK_BADGES: BadgeProvider[] = [
  (task) => (task.someday ? { text: t('filter.someday'), variant: 'default' } : null),
  // Put off until its start date: shown until the day comes, then the task is like any other.
  (task, today) =>
    task.start && isOpen(task) && !task.someday && isDeferred(task, today)
      ? { text: `🛫 ${relativeLabel(task.start, today)}`, variant: 'default', date: 'start' }
      : null,
  (task) => {
    const [first, ...others] = task.blockedBy ?? [];
    if (first === undefined || !isOpen(task)) return null;
    const name = displayText(first) || t('task.empty');
    return {
      text: others.length
        ? t('task.blockedByMany', { name, count: others.length + 1 })
        : t('task.blockedBy', { name }),
      variant: 'warning',
    };
  },
  (task) =>
    task.blocking && isOpen(task)
      ? { text: t('task.blocking', { count: task.blocking }), variant: 'accent' }
      : null,
  (task, today) => {
    if (!task.scheduled || !isOpen(task) || task.someday) return null;
    if (task.scheduled === today)
      return { text: t('task.myDayBadge'), variant: 'accent', date: 'scheduled' };
    return {
      text: `⏳ ${relativeLabel(task.scheduled, today)}`,
      variant: task.scheduled < today ? 'warning' : 'default',
      date: 'scheduled',
    };
  },
  (task, today) => {
    if (!task.due || !isOpen(task)) return null;
    if (task.someday)
      return { text: `📅 ${relativeLabel(task.due, today)}`, variant: 'default', date: 'due' };
    const late = daysBetween(task.due, today);
    if (late > 0)
      return { text: t('task.overdue', { count: late }), variant: 'danger', date: 'due' };
    return {
      text: `📅 ${relativeLabel(task.due, today)}`,
      variant: late === 0 ? 'warning' : 'default',
      date: 'due',
    };
  },
  // A reminder still to come, with its time; one that has passed was shown already.
  (task, today) => {
    const reminder = isOpen(task) ? reminderOf(task.description) : null;
    if (!reminder || reminder.date < today) return null;
    return {
      text: t('reminder.badge', {
        when: `${relativeLabel(reminder.date, today)} ${reminder.time}`,
      }),
      variant: reminder.date === today ? 'accent' : 'default',
      date: 'reminder',
    };
  },
  (task, today) =>
    isDone(task) && task.done
      ? { text: `✅ ${relativeLabel(task.done, today)}`, variant: 'success' }
      : null,
  (task) =>
    task.priority === 'none'
      ? null
      : {
          text: `${PRIORITY_SIGNIFIERS[task.priority]} ${priorityLabel(task.priority)}`,
          variant: task.priority === 'highest' || task.priority === 'high' ? 'warning' : 'default',
        },
  (task) =>
    task.recurrence ? { text: `🔁 ${recurrenceLabel(task.recurrence)}`, variant: 'default' } : null,
  (task) => {
    const total = task.subtasks.open + task.subtasks.done;
    return total
      ? { text: t('task.subtasks', { done: task.subtasks.done, total }), variant: 'default' }
      : null;
  },
  (task, _today, _options, placement) =>
    task.parent && !placement.underParent
      ? { text: `↳ ${displayText(task.parent.description)}`, variant: 'default' }
      : null,
  (task, _today, options) => {
    if (!options.showSource) return null;
    if (task.sourceKind === 'goal') return { text: `🎯 ${task.file.basename}`, variant: 'accent' };
    return task.sourceKind === 'project' || task.sourceKind === 'note'
      ? { text: task.file.basename, variant: task.sourceKind === 'project' ? 'accent' : 'default' }
      : null;
  },
];

/** How much of today is done, once something is: the tasks completed today beside those still to do. */
export function renderDayProgress(
  parent: HTMLElement,
  tasks: TaskItem[],
  open: number,
  today: string,
): void {
  const done = tasks.filter((task) => isDone(task) && task.done === today).length;
  if (!done) return;
  const wrapper = parent.createDiv('sb-day-progress');
  wrapper.createDiv({ cls: 'sb-section-description', text: t('today.progress', { count: done }) });
  progressBar(wrapper, done, done + open, t('progress.of', { name: t('filter.today') }));
}

/** The button that moves every overdue task to today, when there are any; the notice can undo it. */
export function rollOverAction(tasks: TaskItem[], context: DashboardContext): SectionAction | null {
  const today = context.brain.today();
  const overdue = tasks.filter((task) => isOverdue(task, today));
  if (!overdue.length) return null;
  return {
    label: t('tasks.rollOver', { count: overdue.length }),
    icon: 'calendar-clock',
    onClick: () => void context.workflows.planTasks(overdue, { due: today }),
  };
}

export function taskListContext(context: DashboardContext): TaskListContext {
  return { today: context.brain.today(), upcomingDays: context.brain.settings().upcomingDays };
}

const keyOf = (path: string, line: number) => `${path}:${line}`;
const orderKeyOf = (task: TaskItem) => `${task.file.path}\n${displayText(task.description)}`;

/** Tasks in list order; a sub-task whose parent is in the list too is shown indented under it. */
export function renderTaskList(
  parent: HTMLElement,
  tasks: TaskItem[],
  context: DashboardContext,
  options: TaskListOptions = {},
): void {
  const list = parent.createDiv('sb-task-list');
  const today = context.brain.today();
  const listed = new Set(tasks.map((task) => keyOf(task.file.path, task.line)));
  const children = new Map<string, TaskItem[]>();
  const roots: TaskItem[] = [];
  for (const task of tasks) {
    const parentKey = task.parent ? keyOf(task.file.path, task.parent.line) : null;
    if (!parentKey || !listed.has(parentKey)) {
      roots.push(task);
      continue;
    }
    const siblings = children.get(parentKey);
    if (siblings) siblings.push(task);
    else children.set(parentKey, [task]);
  }
  let draggedRoot: TaskItem | null = null;
  const reorderEnabled =
    !options.onDragStart && !options.selection && (!!options.reorderKey || !!options.reorderInNote);
  const handleReorder = (target: TaskItem, before: boolean) => {
    const source = draggedRoot;
    draggedRoot = null;
    if (!source || source === target) return;
    if (options.reorderInNote && source.file.path === target.file.path) {
      void context.workflows.reorderTasks(source, target, before);
      return;
    }
    if (options.reorderKey) {
      const keys = roots.map(orderKeyOf);
      const fromIndex = keys.indexOf(orderKeyOf(source));
      const toIndex = keys.indexOf(orderKeyOf(target));
      if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return;
      const [moved] = keys.splice(fromIndex, 1);
      const targetIndex = keys.indexOf(orderKeyOf(target));
      keys.splice(before ? targetIndex : targetIndex + 1, 0, moved);
      context.brain.settings().taskOrder[options.reorderKey] = keys;
      void context.brain.saveSettings();
    }
  };
  const renderTree = (container: HTMLElement, task: TaskItem, underParent: boolean) => {
    const taskKey = keyOf(task.file.path, task.line);
    const nested = children.get(taskKey);
    const collapsed = !!nested?.length && (context.state?.collapsedSubtasks.has(taskKey) ?? false);
    const row = renderTask(
      container,
      task,
      today,
      context,
      options,
      { underParent },
      nested?.length
        ? {
            collapsed,
            toggle: () => {
              if (!context.state) return;
              if (context.state.collapsedSubtasks.has(taskKey))
                context.state.collapsedSubtasks.delete(taskKey);
              else context.state.collapsedSubtasks.add(taskKey);
              context.redraw?.();
            },
          }
        : undefined,
    );
    if (reorderEnabled && !underParent && isOpen(task)) {
      row.draggable = true;
      row.addClass('is-reorderable');
      row.addEventListener('dragstart', (event) => {
        draggedRoot = task;
        event.dataTransfer?.setData('text/plain', orderKeyOf(task));
        row.addClass('is-dragging');
      });
      row.addEventListener('dragend', () => {
        draggedRoot = null;
        row.removeClass('is-dragging');
        list.querySelectorAll('.is-drop-before, .is-drop-after').forEach((el) => {
          el.removeClass('is-drop-before', 'is-drop-after');
        });
      });
      row.addEventListener('dragover', (event) => {
        if (!draggedRoot || draggedRoot === task) return;
        event.preventDefault();
        const box = row.getBoundingClientRect();
        const before = event.clientY < box.top + box.height / 2;
        row.toggleClass('is-drop-before', before);
        row.toggleClass('is-drop-after', !before);
      });
      row.addEventListener('dragleave', () => {
        row.removeClass('is-drop-before', 'is-drop-after');
      });
      row.addEventListener('drop', (event) => {
        if (!draggedRoot || draggedRoot === task) return;
        event.preventDefault();
        const box = row.getBoundingClientRect();
        const before = event.clientY < box.top + box.height / 2;
        row.removeClass('is-drop-before', 'is-drop-after');
        handleReorder(task, before);
      });
    }
    if (!nested?.length || collapsed) return;
    const subtasks = container.createDiv('sb-subtasks');
    for (const child of nested) renderTree(subtasks, child, true);
  };
  pageRows(parent, roots.length, context.listSizes, options.paging ?? {}, (from, to) => {
    for (const task of roots.slice(from, to)) renderTree(list, task, false);
  });
}

function renderTask(
  list: HTMLElement,
  task: TaskItem,
  today: string,
  context: DashboardContext,
  options: TaskListOptions,
  placement: TaskPlacement,
  subtaskFold?: { collapsed: boolean; toggle: () => void },
): HTMLElement {
  const row = list.createDiv('sb-task');
  bindRowTask(row, task);
  row.dataset.taskPath = task.file.path;
  row.dataset.taskLine = String(task.line);
  if (options.onDragStart && isOpen(task)) {
    row.draggable = true;
    row.addEventListener('dragstart', (event) => {
      options.onDragStart!(task, event);
      if (!event.defaultPrevented) row.addClass('is-dragging');
    });
    row.addEventListener('dragend', () => {
      row.removeClass('is-dragging');
      options.onDragEnd?.();
    });
  }
  row.toggleClass('is-done', !isOpen(task));
  // Waiting for another task: it cannot be started yet, so it reads quieter.
  row.toggleClass('is-blocked', !!task.blockedBy && isOpen(task));
  if (subtaskFold) {
    const fold = button(
      row,
      t('task.toggleSubtasks'),
      subtaskFold.collapsed ? 'chevron-right' : 'chevron-down',
      subtaskFold.toggle,
      true,
    );
    fold.addClass('sb-subtask-fold');
    fold.setAttr('aria-expanded', String(!subtaskFold.collapsed));
  }
  if (options.selection) selectionBox(row, options.selection, task, displayText(task.description));
  else {
    renderCheckbox(row, task, context);
    contextMenu(row, task, TASK_MENU_ACTIONS, context);
  }

  const body = row.createDiv('sb-task-body');
  const text = body.createDiv({
    cls: 'sb-task-text',
    text: displayText(task.description) || t('task.empty'),
  });
  text.addEventListener('click', () => void context.workflows.openTask(task));
  text.addEventListener('dblclick', (event) => {
    event.stopPropagation();
    void context.workflows.editTask(task);
  });
  const badges = TASK_BADGES.map((provider) => provider(task, today, options, placement)).filter(
    (badge): badge is Badge => badge !== null,
  );
  if (badges.length) {
    const meta = body.createDiv('sb-task-meta');
    for (const badge of badges) {
      // A date changes with a click, except while tasks are picked to process together.
      if (badge.date && !options.selection) dateChip(meta, task, badge, context);
      else chip(meta, badge.text, badge.variant);
    }
  }

  const actions = row.createDiv('sb-task-actions');
  if (options.showProcess && task.sourceKind === 'inbox')
    button(actions, t('common.process'), 'inbox', () => context.workflows.processTask(task));
  options.pick?.(task, row, actions);
  button(
    actions,
    t('common.more'),
    'more-horizontal',
    (event) => showMenu(event, task, TASK_MENU_ACTIONS, context),
    true,
  );
  return row;
}

/** A date under a task that picks another date when clicked, or pressed with Enter or Space. */
function dateChip(
  meta: HTMLElement,
  task: TaskItem,
  { text, variant, date = 'due' }: Badge,
  context: DashboardContext,
): void {
  // A chip acting as a button, so it keeps its colours instead of taking those of the theme's buttons.
  const element = chip(meta, text, variant);
  element.addClass('is-date');
  element.setAttr('role', 'button');
  element.setAttr('tabindex', '0');
  const titles = {
    due: 'task.changeDue',
    scheduled: 'task.changeScheduled',
    start: 'task.changeStart',
    reminder: 'menu.remind',
  } as const;
  element.setAttr('title', t(titles[date]));
  const pick = (event: Event) => {
    event.stopPropagation();
    if (date === 'reminder') context.workflows.pickReminder(task);
    else context.workflows.pickDate(task, date);
  };
  element.addEventListener('click', pick);
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    pick(event);
  });
}

/** Completing a task from the list; the box returns to its state if the note could not be saved. */
function renderCheckbox(row: HTMLElement, task: TaskItem, context: DashboardContext): void {
  const checkbox = row.createEl('input', {
    type: 'checkbox',
    cls: 'sb-task-check task-list-item-checkbox',
  });
  checkbox.checked = isDone(task);
  checkbox.setAttr('aria-label', checkbox.checked ? t('task.markOpen') : t('task.complete'));
  checkbox.addEventListener('change', () => {
    const done = checkbox.checked;
    checkbox.disabled = true;
    row.toggleClass('is-done', done);
    // Optimistically adjust enclosing section count for snappy feedback before debounced vault refresh.
    const countEl = row
      .closest('.sb-section')
      ?.querySelector<HTMLElement>('.sb-section-head .sb-count');
    const prevCount = countEl ? Number.parseInt(countEl.textContent ?? '', 10) : NaN;
    if (countEl && Number.isFinite(prevCount)) {
      countEl.setText(String(Math.max(0, prevCount + (done ? -1 : 1))));
    }
    void context.workflows.toggleTask(task, done).then((saved) => {
      checkbox.disabled = false;
      checkbox.setAttr('aria-label', done && saved ? t('task.markOpen') : t('task.complete'));
      if (saved) return;
      checkbox.checked = !done;
      row.toggleClass('is-done', !done);
      if (countEl && Number.isFinite(prevCount)) countEl.setText(String(prevCount));
    });
  });
}
