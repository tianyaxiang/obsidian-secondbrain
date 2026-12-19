import type { TFile } from 'obsidian';
import { t } from '../../i18n';
import type { TaskItem } from '../../services/taskRepository';
import type { DashboardContext } from '../context';
import { renderSelectionBar, Selection } from './selection';
import { button, type SectionAction } from './ui';

/**
 * Processing several inbox items at once. One selection serves the home page and the inbox task list,
 * and lasts while the dashboard redraws.
 */
export class InboxBatch {
  readonly tasks = new Selection<TaskItem>(
    (task) => `${task.file.path}\n${task.line}\n${task.raw}`,
  );
  readonly notes = new Selection<TFile>((file) => file.path);
  selecting = false;

  /**
   * Keep the selected items that are still listed. Pages that list no notes leave the selected notes alone;
   * an empty inbox, or leaving selection, clears the selection.
   */
  sync(tasks: TaskItem[], notes?: TFile[]): void {
    this.tasks.retain(tasks);
    if (notes) this.notes.retain(notes);
    if (!tasks.length && !notes?.length) this.selecting = false;
    if (this.selecting) return;
    this.tasks.clear();
    this.notes.clear();
  }

  /** The button that starts and stops selecting. */
  toggle(refresh: () => void): SectionAction {
    return {
      label: this.selecting ? t('inbox.stopSelecting') : t('inbox.select'),
      icon: this.selecting ? 'x' : 'list-checks',
      onClick: () => {
        this.selecting = !this.selecting;
        refresh();
      },
    };
  }

  /** Select all, the number selected, and a button to process the selected notes or tasks. */
  renderBar(
    parent: HTMLElement,
    tasks: TaskItem[],
    notes: TFile[],
    context: DashboardContext,
    refresh: () => void,
  ): void {
    const update = renderSelectionBar(parent, {
      listed: tasks.length + notes.length,
      selectedHere: () =>
        tasks.filter((task) => this.tasks.has(task)).length +
        notes.filter((note) => this.notes.has(note)).length,
      selected: () => this.tasks.size + this.notes.size,
      selectAll: (checked) => {
        for (const task of tasks) this.tasks.set(task, checked);
        for (const note of notes) this.notes.set(note, checked);
        refresh();
      },
      renderActions: (actions) => {
        if (this.notes.size)
          button(actions, t('inbox.processNotes', { count: this.notes.size }), 'file-input', () =>
            context.workflows.processNotes(this.notes.items(), refresh),
          );
        if (this.tasks.size)
          button(actions, t('inbox.processTasks', { count: this.tasks.size }), 'list-checks', () =>
            context.workflows.processTasks(this.tasks.items(), refresh),
          );
      },
    });
    this.tasks.onChange = update;
    this.notes.onChange = update;
  }
}

export const inboxBatch = new InboxBatch();
