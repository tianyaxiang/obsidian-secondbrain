import { addDays } from '../../core/dates';
import { t } from '../../i18n';
import type { TaskItem } from '../../services/taskRepository';
import type { DashboardContext } from '../context';
import { renderSelectionBar, Selection } from './selection';
import { button, type SectionAction } from './ui';

/**
 * Changing several tasks at once from a list of the task page: reschedule, defer, park, move or complete them. One
 * selection serves every list, and lasts while the dashboard redraws.
 */
export class TaskBatch {
  readonly tasks = new Selection<TaskItem>(
    (task) => `${task.file.path}\n${task.line}\n${task.raw}`,
  );
  selecting = false;

  /**
   * Keep the selected tasks that are still listed; leaving selection clears it. Lists can hold thousands of tasks, so
   * they are only looked through while selecting.
   */
  sync(tasks: TaskItem[]): void {
    if (this.selecting) this.tasks.retain(tasks);
    else if (this.tasks.size) this.tasks.clear();
  }

  /** The button that starts and stops selecting. */
  toggle(refresh: () => void): SectionAction {
    return {
      label: this.selecting ? t('tasks.stopSelecting') : t('tasks.select'),
      icon: this.selecting ? 'x' : 'list-checks',
      onClick: () => {
        this.selecting = !this.selecting;
        refresh();
      },
    };
  }

  /** Select all, the number selected, and what can be done with them. */
  renderBar(
    parent: HTMLElement,
    tasks: TaskItem[],
    context: DashboardContext,
    refresh: () => void,
  ): void {
    const { workflows, brain } = context;
    // Done with these: selecting ends, as the tasks may leave this list.
    const finish = () => {
      this.selecting = false;
      this.tasks.clear();
      refresh();
    };
    const then = (done: Promise<boolean>) => void done.then((saved) => saved && finish());
    this.tasks.onChange = renderSelectionBar(parent, {
      listed: tasks.length,
      selectedHere: () => tasks.filter((task) => this.tasks.has(task)).length,
      selected: () => this.tasks.size,
      selectAll: (checked) => {
        for (const task of tasks) this.tasks.set(task, checked);
        refresh();
      },
      renderActions: (actions) => {
        const items = this.tasks.items();
        if (!items.length) return;
        const dueIn = (days: number) =>
          then(workflows.planTasks(items, { due: addDays(brain.today(), days) }));
        button(actions, t('menu.dueToday'), 'calendar', () => dueIn(0));
        button(actions, t('menu.dueTomorrow'), 'calendar-plus', () => dueIn(1));
        button(actions, t('tasks.pickDue'), 'calendar-days', () =>
          workflows.pickTasksDate(items, 'due', finish),
        );
        button(actions, t('tasks.defer'), 'alarm-clock', () =>
          workflows.pickTasksDate(items, 'start', finish),
        );
        button(actions, t('tasks.park'), 'archive-restore', () => then(workflows.parkTasks(items)));
        button(actions, t('tasks.moveTo'), 'folder-input', () =>
          workflows.moveTasks(items, finish),
        );
        button(actions, t('tasks.complete'), 'check', () => then(workflows.completeTasks(items)));
      },
    });
  }
}

export const taskBatch = new TaskBatch();
