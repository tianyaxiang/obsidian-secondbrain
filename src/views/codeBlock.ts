import { MarkdownRenderChild, type App } from 'obsidian';
import type { SecondBrain } from '../brain';
import { applyFilter, TASK_FILTERS } from '../core/tasks/taskFilters';
import { isOpen } from '../core/tasks/taskLine';
import { t } from '../i18n';
import type { TaskItem } from '../services/taskRepository';
import type { Workflows } from '../workflows';
import { renderProjectCard } from './components/projectCard';
import { renderDayProgress, renderTaskList, taskListContext } from './components/taskList';
import { button, emptyState, progressBar } from './components/ui';
import type { DashboardContext } from './context';
import { ViewStateStore } from './viewState';

export interface CodeBlockSpec {
  view: 'today' | 'inbox' | 'upcoming' | 'projects' | 'project' | 'stats';
  target?: string;
  limit?: number;
}

/** Parse a ` ```secondbrain ` code block body into a structured query spec. */
export function parseCodeBlock(source: string): CodeBlockSpec | null {
  const lines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return { view: 'today' };
  let view: CodeBlockSpec['view'] | null = null;
  let target: string | undefined;
  let limit: number | undefined;
  for (const line of lines) {
    const kv = /^([a-z]+)\s*:\s*(.+)$/i.exec(line);
    if (kv) {
      const key = kv[1].toLowerCase();
      const val = kv[2].trim();
      if (key === 'view') {
        const lower = val.toLowerCase();
        if (['today', 'inbox', 'upcoming', 'projects', 'project', 'stats'].includes(lower))
          view = lower as CodeBlockSpec['view'];
      } else if (key === 'project') {
        view = 'project';
        target = val;
      } else if (key === 'limit') {
        const parsed = Number.parseInt(val, 10);
        if (Number.isFinite(parsed) && parsed > 0) limit = parsed;
      }
    } else if (!view) {
      const lower = line.toLowerCase();
      if (['today', 'inbox', 'upcoming', 'projects', 'stats'].includes(lower))
        view = lower as CodeBlockSpec['view'];
    }
  }
  return view ? { view, target, limit } : null;
}

/**
 * Live MarkdownRenderChild for ` ```secondbrain ` code blocks embedded in daily notes or MOCs.
 * Automatically subscribes to `brain.events` and cleans up on unload.
 */
export class SecondBrainEmbedChild extends MarkdownRenderChild {
  private readonly listSizes = new Map<string, number>();
  private readonly viewState = new ViewStateStore();
  private renderVersion = 0;

  constructor(
    containerEl: HTMLElement,
    private readonly source: string,
    private readonly app: App,
    private readonly brain: SecondBrain,
    private readonly workflows: Workflows,
  ) {
    super(containerEl);
  }

  onload(): void {
    this.register(this.brain.events.on('refresh', () => void this.render()));
    void this.render();
  }

  private async render(): Promise<void> {
    const version = ++this.renderVersion;
    const spec = parseCodeBlock(this.source);
    const root = createDiv('sb-embed');
    if (!spec) {
      root.createDiv({ cls: 'sb-empty', text: t('embed.unknown', { view: this.source.trim() }) });
      this.containerEl.replaceChildren(root);
      return;
    }

    let cachedTasks: Promise<TaskItem[]> | null = null;
    const context: DashboardContext = {
      app: this.app,
      brain: this.brain,
      workflows: this.workflows,
      state: this.viewState,
      tasks: () => (cachedTasks ??= this.brain.tasks.all()),
      catalog: this.brain.catalog.snapshot(),
      component: this,
      listSizes: this.listSizes,
      keep: async (_slot, _key, build) => build(this),
      navigate: (pageId, state) => void this.workflows.openDashboard(pageId, state),
      redraw: () => void this.render(),
    };

    const header = root.createDiv('sb-embed-head');
    if (spec.view === 'today' || spec.view === 'inbox' || spec.view === 'upcoming') {
      const filter = TASK_FILTERS.find((item) => item.id === spec.view)!;
      const all = await context.tasks();
      if (version !== this.renderVersion) return;
      const matched = applyFilter(filter, all, taskListContext(context));
      const shown = spec.limit ? matched.slice(0, spec.limit) : matched;
      header.createSpan({ cls: 'sb-embed-title', text: `${filter.label} (${matched.length})` });
      button(
        header,
        t('embed.openDashboard'),
        'arrow-up-right',
        () => void this.workflows.openDashboard('tasks', spec.view),
      );
      if (spec.view === 'today') renderDayProgress(root, all, matched.length, this.brain.today());
      if (shown.length)
        renderTaskList(root, shown, context, {
          showSource: true,
          paging: { key: `embed:${spec.view}` },
        });
      else emptyState(root, filter.emptyText);
    } else if (spec.view === 'projects') {
      const activeStatus = this.brain.settings().vocabulary.activeStatus;
      const projects = context.catalog
        .projects()
        .filter((project) => project.status === activeStatus);
      const shown = spec.limit ? projects.slice(0, spec.limit) : projects;
      header.createSpan({
        cls: 'sb-embed-title',
        text: `${t('home.activeProjects')} (${projects.length})`,
      });
      button(
        header,
        t('embed.openDashboard'),
        'arrow-up-right',
        () => void this.workflows.openDashboard('projects'),
      );
      if (!shown.length) {
        emptyState(root, t('projects.empty'));
      } else {
        const grid = root.createDiv('sb-card-grid');
        for (const project of shown) renderProjectCard(grid, project, context);
      }
    } else if (spec.view === 'project' && spec.target) {
      const project = context.catalog
        .projects()
        .find(
          (item) =>
            item.file.basename.toLowerCase() === spec.target!.toLowerCase() ||
            item.file.path === spec.target,
        );
      if (!project) {
        emptyState(root, t('projects.noMatch'));
      } else {
        header.createSpan({
          cls: 'sb-embed-title',
          text: `${project.file.basename} · ${project.status}`,
        });
        button(
          header,
          t('embed.openDashboard'),
          'arrow-up-right',
          () => void this.workflows.openDashboard('projects', project.file.path),
        );
        const total = project.openTasks + project.doneTasks;
        if (total)
          progressBar(
            root,
            project.doneTasks,
            total,
            t('progress.of', { name: project.file.basename }),
          );
        const tasks = (await this.brain.tasks.inNote(project.file)).filter(isOpen);
        if (version !== this.renderVersion) return;
        const shown = spec.limit ? tasks.slice(0, spec.limit) : tasks;
        if (shown.length) renderTaskList(root, shown, context);
        else emptyState(root, t('project.allDone'));
      }
    } else if (spec.view === 'stats') {
      const all = await context.tasks();
      if (version !== this.renderVersion) return;
      const todayFilter = TASK_FILTERS.find((f) => f.id === 'today')!;
      const inboxFilter = TASK_FILTERS.find((f) => f.id === 'inbox')!;
      const listCtx = taskListContext(context);
      const todayCount = applyFilter(todayFilter, all, listCtx).length;
      const inboxCount =
        applyFilter(inboxFilter, all, listCtx).length + context.catalog.inboxNotes().length;
      const activeProjects = context.catalog
        .projects()
        .filter((p) => p.status === this.brain.settings().vocabulary.activeStatus).length;
      header.createSpan({ cls: 'sb-embed-title', text: t('app.name') });
      button(
        header,
        t('embed.openDashboard'),
        'arrow-up-right',
        () => void this.workflows.openDashboard('home'),
      );
      const tiles = root.createDiv('sb-embed-stats');
      for (const [label, value] of [
        [todayFilter.label, todayCount],
        [inboxFilter.label, inboxCount],
        [t('home.activeProjects'), activeProjects],
      ] as const) {
        const tile = tiles.createDiv('sb-stat-tile');
        tile.createDiv({ cls: 'sb-stat-tile-label', text: label });
        tile.createDiv({ cls: 'sb-stat-tile-value', text: String(value) });
      }
    }

    if (version !== this.renderVersion) return;
    this.containerEl.replaceChildren(root);
  }
}
