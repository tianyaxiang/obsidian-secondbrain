import { Component, ItemView, Scope, type WorkspaceLeaf } from 'obsidian';
import type { SecondBrain } from '../brain';
import { fullDateLabel } from '../core/dates';
import { applyFilter, TASK_FILTERS } from '../core/tasks/taskFilters';
import { t } from '../i18n';
import type { TaskItem } from '../services/taskRepository';
import type { Workflows } from '../workflows';
import { listKeys } from './components/keyboard';
import { renderTaskInput } from './components/taskInput';
import { renderDayProgress, renderTaskList, taskListContext } from './components/taskList';
import { button, emptyState } from './components/ui';
import type { DashboardContext } from './context';
import { ReactiveShell } from './reactiveShell';
import { ViewStateStore } from './viewState';

export const VIEW_TYPE_TODAY = 'secondbrain-today';

/**
 * My Day in a sidebar, to keep in sight while writing: today's tasks to tick off or open, and a line that adds a
 * task to today. The dashboard holds everything else.
 */
export class TodayView extends ItemView {
  private bodyEl: HTMLElement | null = null;
  /** How far the list was expanded with "Show more"; kept while the view redraws. */
  private readonly listSizes = new Map<string, number>();
  private readonly viewState = new ViewStateStore();
  private shell: ReactiveShell | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly brain: SecondBrain,
    private readonly workflows: Workflows,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_TODAY;
  }

  getDisplayText(): string {
    return t('filter.today');
  }

  getIcon(): string {
    return 'sun';
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass('sb-view', 'sb-today-view');
    const body = this.contentEl.createDiv('sb-today');
    this.bodyEl = body;
    body.createDiv({ cls: 'sb-loading', text: t('common.loading') });
    body.addEventListener('keydown', (event) =>
      listKeys(body, event, { brain: this.brain, workflows: this.workflows }),
    );
    this.scope = new Scope(this.app.scope);
    this.scope.register(['Mod'], 'z', (event) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches('input, textarea, select, [contenteditable="true"]')) return true;
      if (!this.brain.undo.canUndo()) return true;
      void this.workflows.undo();
      return false;
    });
    // TodayView stays concise so it catches up immediately even when a sidebar drawer is collapsed,
    // avoiding stale tasks when the drawer re-opens without emitting active-leaf-change.
    this.shell = new ReactiveShell(
      this,
      async (next, component) => {
        try {
          await this.renderPage(next, this.createContext(component));
        } catch (error) {
          console.error('[SecondBrain] My Day failed:', error);
          next.empty();
          next.createDiv({ cls: 'sb-empty', text: t('common.loadFailed') });
        }
        return { same: true };
      },
      { deferWhenHidden: false },
    );
    this.shell.attach(body);
    this.register(this.brain.events.on('refresh', () => this.requestRefresh()));
    await this.shell.render('sb-today-page');
  }

  async onClose(): Promise<void> {
    this.shell?.dispose();
    this.shell = null;
  }

  /** Called after vault changes. */
  requestRefresh(): void {
    this.shell?.requestRefresh();
  }

  private async renderPage(page: HTMLElement, context: DashboardContext): Promise<void> {
    const today = TASK_FILTERS.find((filter) => filter.id === 'today')!;
    const header = page.createDiv('sb-today-header');
    header.createDiv({ cls: 'sb-date', text: fullDateLabel(this.brain.today()) });
    button(
      header,
      t('today.openDashboard'),
      'layout-dashboard',
      () => void this.workflows.openDashboard('tasks', 'today'),
      true,
    );
    renderTaskInput(
      page,
      context,
      { placeholder: t('today.addTask'), focusKey: 'today-task' },
      (text) => this.workflows.capture({ kind: 'task', text, myDay: true }),
    );
    const all = await context.tasks();
    const tasks = applyFilter(today, all, taskListContext(context));
    const title = page.createDiv('sb-today-title');
    title.createSpan({ text: today.label });
    title.createSpan({ cls: 'sb-count', text: String(tasks.length) });
    renderDayProgress(page, all, tasks.length, this.brain.today());
    if (tasks.length)
      renderTaskList(page, tasks, context, { showSource: true, paging: { key: 'today' } });
    else emptyState(page, today.emptyText);
  }

  private createContext(component: Component): DashboardContext {
    let tasks: Promise<TaskItem[]> | null = null;
    return {
      app: this.app,
      brain: this.brain,
      workflows: this.workflows,
      state: this.viewState,
      tasks: () => (tasks ??= this.brain.tasks.all()),
      catalog: this.brain.catalog.snapshot(),
      component,
      listSizes: this.listSizes,
      // Nothing here is kept across redraws.
      keep: async (_slot, _key, build) => build(component),
      // Other pages are the dashboard's.
      navigate: (pageId, state) => void this.workflows.openDashboard(pageId, state),
      redraw: () => void this.shell?.render('sb-today-page'),
    };
  }
}
