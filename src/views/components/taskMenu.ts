import { addDays } from '../../core/dates';
import { isDeferred } from '../../core/tasks/taskFilters';
import { reminderOf } from '../../core/tasks/reminders';
import { PRIORITY_SIGNIFIERS, priorityLabel } from '../../core/tasks/taskLine';
import { t, type MessageKey } from '../../i18n';
import type { TaskItem } from '../../services/taskRepository';
import type { MenuAction } from './menu';

const plannedForToday = (task: TaskItem, today: string) =>
  !task.someday && !!task.scheduled && task.scheduled <= today;

const dueIn = (days: number, title: MessageKey, icon: string): MenuAction<TaskItem> => ({
  group: 'due',
  icon,
  title: () => t(title),
  run: (task, context) =>
    void context.workflows.planTask(task, { due: addDays(context.brain.today(), days) }),
});

const priority = (level: 'high' | 'medium' | 'low'): MenuAction<TaskItem> => ({
  group: 'priority',
  icon: 'flag',
  title: () =>
    t('menu.priority', { label: priorityLabel(level), emoji: PRIORITY_SIGNIFIERS[level] }),
  checked: (task) => task.priority === level,
  // Choosing the current priority again clears it.
  run: (task, context) =>
    void context.workflows.planTask(task, { priority: task.priority === level ? 'none' : level }),
});

export const TASK_MENU_ACTIONS: MenuAction<TaskItem>[] = [
  {
    group: 'edit',
    icon: 'pencil',
    title: () => t('menu.editTask'),
    run: (task, context) => void context.workflows.editTask(task),
  },
  {
    group: 'edit',
    icon: 'timer',
    title: () => t('menu.focusTask'),
    run: (task, context) => context.brain.focus.start(task),
  },
  {
    group: 'today',
    icon: 'archive-restore',
    title: (task) => t(task.someday ? 'menu.resumeTask' : 'menu.somedayTask'),
    run: (task, context) => void context.workflows.setTaskSomeday(task, !task.someday),
  },
  {
    group: 'today',
    icon: 'sun',
    title: (task, context) =>
      t(plannedForToday(task, context.brain.today()) ? 'menu.removeFromMyDay' : 'task.addToMyDay'),
    run: (task, context) =>
      void context.workflows.planTask(task, {
        myDay: !plannedForToday(task, context.brain.today()),
      }),
  },
  // Put off: the task leaves the lists until its start date, as the Tasks plugin's 🛫 means.
  {
    group: 'today',
    icon: 'alarm-clock',
    title: () => t('menu.defer'),
    run: (task, context) => context.workflows.pickDate(task, 'start'),
  },
  {
    group: 'today',
    icon: 'alarm-clock-off',
    title: () => t('menu.undefer'),
    visible: (task, context) => isDeferred(task, context.brain.today()),
    run: (task, context) => void context.workflows.planTask(task, { start: null }),
  },
  dueIn(0, 'menu.dueToday', 'calendar'),
  dueIn(1, 'menu.dueTomorrow', 'calendar-plus'),
  dueIn(7, 'menu.dueNextWeek', 'calendar-range'),
  {
    group: 'due',
    icon: 'calendar-days',
    title: () => t('menu.pickDue'),
    run: (task, context) => context.workflows.pickDate(task, 'due'),
  },
  {
    group: 'due',
    icon: 'calendar-x',
    title: () => t('menu.clearDue'),
    visible: (task) => !!task.due,
    run: (task, context) => void context.workflows.planTask(task, { due: null }),
  },
  {
    group: 'due',
    icon: 'repeat',
    title: () => t('menu.repeat'),
    run: (task, context) => context.workflows.pickRecurrence(task),
  },
  {
    group: 'due',
    icon: 'bell',
    title: () => t('menu.remind'),
    run: (task, context) => context.workflows.pickReminder(task),
  },
  {
    group: 'due',
    icon: 'bell-off',
    title: () => t('menu.clearReminder'),
    visible: (task) => !!reminderOf(task.description),
    run: (task, context) => void context.workflows.planTask(task, { reminder: null }),
  },
  priority('high'),
  priority('medium'),
  priority('low'),
  {
    group: 'organize',
    icon: 'inbox',
    title: () => t('common.processMenu'),
    visible: (task) => task.sourceKind === 'inbox',
    run: (task, context) => context.workflows.processTask(task),
  },
  {
    group: 'organize',
    icon: 'folder-input',
    title: () => t('menu.moveToProject'),
    run: (task, context) => context.workflows.moveTask(task),
  },
  // The Tasks plugin's dependencies: this task waits until another is done.
  {
    group: 'organize',
    icon: 'git-merge',
    title: () => t('menu.addDependency'),
    run: (task, context) => void context.workflows.pickDependency(task),
  },
  {
    group: 'organize',
    icon: 'unlink',
    title: () => t('menu.removeDependencies'),
    visible: (task) => !!task.dependsOn?.length,
    run: (task, context) => void context.workflows.removeDependencies(task),
  },
  {
    group: 'organize',
    icon: 'file-text',
    title: () => t('menu.openNote'),
    run: (task, context) => void context.workflows.openTask(task),
  },
];
