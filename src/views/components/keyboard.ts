import type { SecondBrain } from '../../brain';
import type { TaskItem } from '../../services/taskRepository';
import type { Workflows } from '../../workflows';

/** Rows of a page that the arrow keys move between, and the control of each row that takes the focus. */
const ROWS = '.sb-task, .sb-note';
const FOCUS = ':scope > .sb-task-check, :scope > .sb-select-check, .sb-note-title';

/** Associates rendered task DOM rows with their TaskItem for single-key row shortcuts (E/T/D/P/M). */
const rowTasks = new WeakMap<HTMLElement, TaskItem>();

export function bindRowTask(row: HTMLElement, task: TaskItem): void {
  rowTasks.set(row, task);
}

export interface RowShortcutContext {
  brain: SecondBrain;
  workflows: Workflows;
}

/**
 * Keys in the lists of a page:
 * - Up / Down move to the row above or below (also into the next column).
 * - Enter on a task opens its note; Space completes it; Shift+F10 / ContextMenu opens its menu.
 * - Single-key task actions on a focused task row: E edit, T toggle My Day, D pick due date, P toggle high priority, M move to project.
 */
export function listKeys(
  page: HTMLElement,
  event: KeyboardEvent,
  context?: RowShortcutContext,
): void {
  const target = event.target as HTMLElement;
  // In a search box or a field the keys move the cursor instead.
  if (target.matches('input:not([type="checkbox"]), textarea, select, [contenteditable="true"]'))
    return;
  const row = target.closest<HTMLElement>(ROWS);
  if (!row || !page.contains(row)) return;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const rows = Array.from(page.querySelectorAll<HTMLElement>(ROWS));
    const next = rows[rows.indexOf(row) + (event.key === 'ArrowDown' ? 1 : -1)];
    if (!next) return;
    event.preventDefault();
    (next.querySelector<HTMLElement>(FOCUS) ?? next).focus();
  } else if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
    event.preventDefault();
    const box = row.getBoundingClientRect();
    // In the row's window, so the menu opens there when the dashboard is in a window of its own.
    row.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: box.left,
        clientY: box.bottom,
        view: row.win,
      }),
    );
  } else if (event.key === 'Enter' && target.matches('.sb-task-check')) {
    event.preventDefault();
    row.querySelector<HTMLElement>('.sb-task-text')?.click();
  } else if (context && !event.metaKey && !event.ctrlKey && !event.altKey) {
    const task = rowTasks.get(row);
    if (!task) return;
    const key = event.key.toLowerCase();
    if (key === 'e') {
      event.preventDefault();
      void context.workflows.editTask(task);
    } else if (key === 't') {
      event.preventDefault();
      const today = context.brain.today();
      const inMyDay = !task.someday && !!task.scheduled && task.scheduled <= today;
      void context.workflows.planTask(task, { myDay: !inMyDay });
    } else if (key === 'd') {
      event.preventDefault();
      context.workflows.pickDate(task, 'due');
    } else if (key === 'p') {
      event.preventDefault();
      void context.workflows.planTask(task, {
        priority: task.priority === 'high' ? 'none' : 'high',
      });
    } else if (key === 'm') {
      event.preventDefault();
      context.workflows.moveTask(task);
    }
  }
}
