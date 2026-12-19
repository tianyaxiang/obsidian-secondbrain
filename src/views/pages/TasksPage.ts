import { Notice } from 'obsidian';
import { addDays, isValidDate } from '../../core/dates';
import { reminderOf } from '../../core/tasks/reminders';
import {
  applyFilter,
  countMatches,
  groupTasks,
  searchTasks,
  type TaskFilter,
} from '../../core/tasks/taskFilters';
import { hasTag, PRIORITIES, priorityLabel, type Priority } from '../../core/tasks/taskLine';
import { collator, displayText } from '../../core/text';
import { t } from '../../i18n';
import type { TaskItem } from '../../services/taskRepository';
import type { SavedTaskView } from '../../settings';
import type { DashboardContext, DashboardPage } from '../context';
import { defaultTaskExtraFilters, type TaskExtraFilters, type TaskSortKey } from '../viewState';
import { inboxBatch as defaultInboxBatch } from '../components/inboxBatch';
import { taskBatch as defaultTaskBatch } from '../components/taskBatch';
import { renderTaskList, rollOverAction, taskListContext } from '../components/taskList';
import { renderTaskCalendar } from '../components/taskCalendar';
import { taskDateDrag } from '../components/taskDates';
import { button, emptyState, pageRows, section, tabs } from '../components/ui';
import { FormModal } from '../modals/FormModal';

const COLUMNS_PER_PAGE = 20;
/** How long the search waits for typing to pause before the page redraws. */
const SEARCH_DELAY = 200;

const PRIORITY_RANK: Record<Priority, number> = {
  highest: 0,
  high: 1,
  medium: 2,
  none: 3,
  low: 4,
  lowest: 5,
};

function hasExtraFilters(filters: TaskExtraFilters): boolean {
  return !!(
    filters.priority ||
    filters.project ||
    filters.area ||
    filters.tag.trim() ||
    filters.onlyBlocked ||
    filters.onlyReminder ||
    filters.sort !== 'default'
  );
}

function applyExtraFilters(
  tasks: TaskItem[],
  filters: TaskExtraFilters,
  areaProjectPaths: Set<string> | null,
): TaskItem[] {
  let result = tasks;
  if (filters.priority) result = result.filter((task) => task.priority === filters.priority);
  if (filters.project) result = result.filter((task) => task.file.path === filters.project);
  if (areaProjectPaths) {
    result = result.filter(
      (task) => task.file.path === filters.area || areaProjectPaths.has(task.file.path),
    );
  }
  const tag = filters.tag.trim();
  if (tag) {
    const normalized = tag.startsWith('#') ? tag : `#${tag}`;
    result = result.filter((task) => hasTag(task.raw, normalized));
  }
  if (filters.onlyBlocked) result = result.filter((task) => !!task.blockedBy?.length);
  if (filters.onlyReminder) result = result.filter((task) => !!reminderOf(task.description));
  return result;
}

function sortTaskList(tasks: TaskItem[], sort: TaskSortKey, customOrder?: string[]): TaskItem[] {
  if (sort === 'default') {
    if (!customOrder?.length) return tasks;
    const rank = new Map(customOrder.map((key, index) => [key, index]));
    return [...tasks].sort((a, b) => {
      const ka = `${a.file.path}\n${displayText(a.description)}`;
      const kb = `${b.file.path}\n${displayText(b.description)}`;
      const ra = rank.get(ka) ?? Number.MAX_SAFE_INTEGER;
      const rb = rank.get(kb) ?? Number.MAX_SAFE_INTEGER;
      return ra - rb;
    });
  }
  const copy = [...tasks];
  if (sort === 'due') {
    return copy.sort((a, b) => (a.due ?? '9999-12-31').localeCompare(b.due ?? '9999-12-31'));
  }
  if (sort === 'priority') {
    return copy.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
  }
  if (sort === 'source') {
    return copy.sort((a, b) => collator().compare(a.file.basename, b.file.basename));
  }
  return copy.sort((a, b) =>
    collator().compare(displayText(a.description), displayText(b.description)),
  );
}

/** Task lists as boards & calendars with multi-dimensional filters, sorting, and saved custom views. */
export class TasksPage implements DashboardPage {
  readonly id = 'tasks';
  get label(): string {
    return t('page.tasks');
  }

  readonly icon = 'list-checks';
  private filterId: string;
  private view: 'board' | 'calendar' = 'board';
  private calendarMode: 'month' | 'week' = 'month';
  private month = '';
  private query = '';
  private showFilters = false;
  private searchTimer: number | null = null;

  constructor(private readonly filters: TaskFilter[]) {
    this.filterId = filters[0].id;
  }

  setState(state: string): void {
    if (state === 'view:calendar' || state === 'view:board')
      this.view = state.slice(5) as 'calendar' | 'board';
    else if (state === 'cal:week' || state === 'cal:month')
      this.calendarMode = state.slice(4) as 'week' | 'month';
    if (this.filters.some((filter) => filter.id === state)) this.filterId = state;
  }

  getState(): string[] {
    return this.calendarMode === 'week'
      ? [this.filterId, `view:${this.view}`, 'cal:week']
      : [this.filterId, `view:${this.view}`];
  }

  async render(container: HTMLElement, context: DashboardContext): Promise<void> {
    const extra = context.state?.taskFilters ?? defaultTaskExtraFilters();
    const projects = context.catalog.projects();
    const areas = context.catalog.items('area');
    const areaProjectPaths = extra.area
      ? new Set(
          projects
            .filter((project) => project.areas.some((a) => a.path === extra.area))
            .map((project) => project.file.path),
        )
      : null;

    const allRaw = await context.tasks();
    const searched = searchTasks(allRaw, this.query);
    const tasks = applyExtraFilters(searched, extra, areaProjectPaths);
    const listContext = taskListContext(context);
    const filter =
      this.filters.find((candidate) => candidate.id === this.filterId) ?? this.filters[0];
    const bar = container.createDiv('sb-page-bar');
    tabs(
      bar,
      [
        { id: 'board', label: t('view.board') },
        { id: 'calendar', label: t('view.calendar') },
      ],
      this.view,
      (view) => context.navigate(this.id, `view:${view}`),
    );
    tabs(
      bar,
      this.filters.map((candidate) => ({
        id: candidate.id,
        label: candidate.label,
        count: countMatches(candidate, tasks, listContext),
      })),
      filter.id,
      (id) => context.navigate(this.id, id),
    );
    // Long lists show a page at a time, so a task further down is found by searching.
    const search = bar.createEl('input', {
      type: 'search',
      cls: 'sb-search',
      attr: {
        placeholder: t('tasks.search'),
        'aria-label': t('tasks.search'),
        'data-keep-focus': 'tasks-search',
      },
    });
    search.value = this.query;
    search.addEventListener('input', () => {
      this.query = search.value;
      // The page redraws once typing pauses; the redraw keeps the cursor in the box.
      if (this.searchTimer !== null) window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => {
        this.searchTimer = null;
        context.redraw?.() ?? context.navigate(this.id);
      }, SEARCH_DELAY);
    });

    const filterActive = hasExtraFilters(extra);
    const filterBtn = button(bar, t('common.filter'), 'sliders-horizontal', () => {
      this.showFilters = !this.showFilters;
      context.redraw?.();
    });
    filterBtn.toggleClass('is-active', this.showFilters || filterActive);

    button(bar, t('tasks.capture'), 'plus', () =>
      context.workflows.quickCapture({ kind: 'task', myDay: filter.id === 'today' }),
    );
    const inboxBatch = context.state?.inboxBatch ?? defaultInboxBatch;
    const taskBatch = context.state?.taskBatch ?? defaultTaskBatch;
    const refresh = () => context.redraw?.() ?? context.navigate(this.id);
    // The inbox list processes several tasks at once, like the inbox on the home page.
    const inbox =
      filter.id === 'inbox' && this.view === 'board' ? applyFilter(filter, tasks, listContext) : [];
    if (filter.id === 'inbox' && this.view === 'board') {
      inboxBatch.sync(inbox);
      if (inbox.length) {
        const toggle = inboxBatch.toggle(refresh);
        button(bar, toggle.label, toggle.icon, toggle.onClick);
      }
    }
    const selecting = inbox.length > 0 && inboxBatch.selecting;
    // The other lists of tasks to do change several tasks at once, on the board.
    const batchable = this.view === 'board' && !['inbox', 'done'].includes(filter.id);
    const listed = batchable ? applyFilter(filter, tasks, listContext) : [];
    taskBatch.sync(listed);
    if (listed.length) {
      const toggle = taskBatch.toggle(refresh);
      button(bar, toggle.label, toggle.icon, toggle.onClick);
    }
    const changing = listed.length > 0 && taskBatch.selecting;
    if (filter.id === 'today') {
      const rollOver = rollOverAction(allRaw, context);
      if (rollOver) button(bar, rollOver.label, rollOver.icon, rollOver.onClick);
    }

    const savedViews = context.brain.settings().savedTaskViews;
    if (this.showFilters || filterActive || savedViews.length > 0) {
      this.renderFilterBar(
        container,
        context,
        extra,
        projects.map((p) => p.file),
        areas,
        savedViews,
      );
    }

    // Gentle daily workload warning on My Day.
    if (filter.id === 'today') {
      const limit = context.brain.settings().dailyTaskLimit;
      const todayCount = countMatches(filter, allRaw, listContext);
      if (limit > 0 && todayCount > limit) {
        container.createDiv({
          cls: 'sb-overload-hint',
          text: t('task.overloadHint', { count: todayCount }),
        });
      }
    }

    if (this.view === 'calendar') {
      renderTaskCalendar(
        container,
        applyFilter(filter, tasks, listContext),
        context,
        this.month || context.brain.today(),
        (month) => {
          this.month = month;
          context.redraw?.() ?? context.navigate(this.id);
        },
        this.calendarMode,
        (mode) => {
          this.calendarMode = mode;
          context.navigate(this.id, `cal:${mode}`);
        },
      );
      return;
    }
    const groups = groupTasks(filter, tasks, listContext);
    const customTodayOrder =
      filter.id === 'today' ? context.brain.settings().taskOrder.today : undefined;
    for (const group of groups) {
      group.tasks = sortTaskList(group.tasks, extra.sort, customTodayOrder);
    }
    if (!groups.length) {
      emptyState(
        container,
        this.query.trim() || filterActive ? t('tasks.noMatch') : filter.emptyText,
      );
      return;
    }
    if (selecting) inboxBatch.renderBar(container, inbox, [], context, refresh);
    if (changing) taskBatch.renderBar(container, listed, context, refresh);
    const board = container.createDiv('sb-board');
    const drag = taskDateDrag(board, context);
    if (filter.id === 'all') {
      for (const [id, label, rank] of [
        ['today', t('group.today'), 1],
        ['tomorrow', t('group.tomorrow'), 2],
        ['none', t('group.noDate'), 100],
      ] as const) {
        if (!groups.some((group) => group.id === id)) groups.push({ id, label, rank, tasks: [] });
      }
      groups.sort((a, b) => a.rank - b.rank);
    }
    // Lists split by note can have a column for every note with tasks, so columns come a page at a time too.
    const keyOf = (part: string) =>
      [`tasks:${filter.id}`, this.query, JSON.stringify(extra), part].join('\n');
    const columns = { key: keyOf(''), size: COLUMNS_PER_PAGE };
    pageRows(container, groups.length, context.listSizes, columns, (from, to) => {
      for (const group of groups.slice(from, to)) {
        const slot = board.createDiv('sb-slot');
        const date =
          group.id === 'today'
            ? context.brain.today()
            : group.id === 'tomorrow'
              ? addDays(context.brain.today(), 1)
              : isValidDate(group.id)
                ? group.id
                : null;
        const byDate = ['all', 'upcoming'].includes(filter.id) && (date || group.id === 'none');
        if (byDate) drag.dropOn(slot, date);
        // A column of a day takes new tasks due that day; the one without a date takes undated tasks.
        const add = {
          label: t('board.addIn', { column: group.label }),
          icon: 'plus',
          onClick: () => context.workflows.quickCapture({ kind: 'task', due: date ?? undefined }),
        };
        const body = section(slot, group.label, {
          count: group.tasks.length,
          actions: byDate && !selecting && !changing ? [add] : [],
        });
        const paging = { key: keyOf(group.id) };
        renderTaskList(
          body,
          group.tasks,
          context,
          selecting || changing
            ? { selection: changing ? taskBatch.tasks : inboxBatch.tasks, paging }
            : {
                ...(['all', 'upcoming'].includes(filter.id) ? drag.options : {}),
                reorderKey: filter.id === 'today' && extra.sort === 'default' ? 'today' : undefined,
                showSource: !group.bySource,
                showProcess: true,
                paging,
              },
        );
      }
    });
  }

  private renderFilterBar(
    container: HTMLElement,
    context: DashboardContext,
    extra: TaskExtraFilters,
    projects: { path: string; basename: string }[],
    areas: { path: string; basename: string }[],
    savedViews: SavedTaskView[],
  ): void {
    const panel = container.createDiv('sb-filter-panel');
    if (this.showFilters || hasExtraFilters(extra)) {
      const row = panel.createDiv('sb-filter-row');
      // Priority filter
      const prioritySel = row.createEl('select', {
        cls: 'sb-select',
        attr: { 'aria-label': t('tasks.filterPriority') },
      });
      prioritySel.createEl('option', { value: '', text: t('common.allPriorities') });
      for (const level of PRIORITIES.filter((p) => p !== 'none')) {
        prioritySel.createEl('option', { value: level, text: priorityLabel(level) });
      }
      prioritySel.value = extra.priority;
      prioritySel.addEventListener('change', () => {
        extra.priority = prioritySel.value as Priority | '';
        context.redraw?.();
      });

      // Project filter
      if (projects.length) {
        const projSel = row.createEl('select', {
          cls: 'sb-select',
          attr: { 'aria-label': t('tasks.filterProject') },
        });
        projSel.createEl('option', { value: '', text: t('common.allProjects') });
        for (const p of projects) projSel.createEl('option', { value: p.path, text: p.basename });
        projSel.value = extra.project;
        projSel.addEventListener('change', () => {
          extra.project = projSel.value;
          context.redraw?.();
        });
      }

      // Area filter
      if (areas.length) {
        const areaSel = row.createEl('select', {
          cls: 'sb-select',
          attr: { 'aria-label': t('tasks.filterArea') },
        });
        areaSel.createEl('option', { value: '', text: t('common.allAreas') });
        for (const a of areas) areaSel.createEl('option', { value: a.path, text: a.basename });
        areaSel.value = extra.area;
        areaSel.addEventListener('change', () => {
          extra.area = areaSel.value;
          context.redraw?.();
        });
      }

      // Tag filter
      const tagInput = row.createEl('input', {
        type: 'text',
        cls: 'sb-search sb-filter-tag',
        attr: {
          placeholder: t('tasks.filterTag'),
          'aria-label': t('tasks.filterTag'),
          'data-keep-focus': 'tasks-tag-filter',
        },
      });
      tagInput.value = extra.tag;
      tagInput.addEventListener('change', () => {
        extra.tag = tagInput.value.trim();
        context.redraw?.();
      });

      // Blocked & Reminder toggle pills
      const blockedBtn = button(row, t('tasks.filterBlocked'), 'ban', () => {
        extra.onlyBlocked = !extra.onlyBlocked;
        context.redraw?.();
      });
      blockedBtn.toggleClass('is-active', extra.onlyBlocked);

      const reminderBtn = button(row, t('tasks.filterReminder'), 'bell', () => {
        extra.onlyReminder = !extra.onlyReminder;
        context.redraw?.();
      });
      reminderBtn.toggleClass('is-active', extra.onlyReminder);

      // Sort selector
      const sortSel = row.createEl('select', {
        cls: 'sb-select',
        attr: { 'aria-label': t('common.sort') },
      });
      for (const key of ['default', 'due', 'priority', 'source', 'description'] as TaskSortKey[]) {
        sortSel.createEl('option', { value: key, text: t(`tasks.sort.${key}`) });
      }
      sortSel.value = extra.sort;
      sortSel.addEventListener('change', () => {
        extra.sort = sortSel.value as TaskSortKey;
        context.redraw?.();
      });

      // Save current filter view
      button(row, t('tasks.saveView'), 'bookmark-plus', () => {
        new FormModal(
          context.app,
          {
            title: t('tasks.saveView'),
            nameLabel: t('tasks.saveViewPrompt'),
            fields: [],
            submitLabel: t('common.save'),
          },
          () => [],
          async ({ name }) => {
            const settings = context.brain.settings();
            const view: SavedTaskView = {
              id: `${Date.now()}`,
              name,
              filterId: this.filterId,
              query: this.query || undefined,
              priority: extra.priority || undefined,
              project: extra.project || undefined,
              area: extra.area || undefined,
              tag: extra.tag || undefined,
              onlyBlocked: extra.onlyBlocked || undefined,
              onlyReminder: extra.onlyReminder || undefined,
              sort: extra.sort !== 'default' ? extra.sort : undefined,
            };
            settings.savedTaskViews = [...settings.savedTaskViews, view];
            await context.brain.saveSettings();
            new Notice(t('notice.savedView', { name }));
            return true;
          },
        ).open();
      });

      if (hasExtraFilters(extra)) {
        button(row, t('common.reset'), 'rotate-ccw', () => {
          Object.assign(extra, defaultTaskExtraFilters());
          context.redraw?.();
        });
      }
    }

    if (savedViews.length) {
      const viewsRow = panel.createDiv('sb-saved-views');
      for (const saved of savedViews) {
        const pill = viewsRow.createDiv('sb-saved-view');
        const applyBtn = pill.createEl('button', {
          cls: 'sb-saved-view-btn',
          text: saved.name,
          attr: { type: 'button' },
        });
        applyBtn.addEventListener('click', () => {
          this.filterId = saved.filterId;
          this.query = saved.query ?? '';
          Object.assign(extra, {
            ...defaultTaskExtraFilters(),
            priority: saved.priority ?? '',
            project: saved.project ?? '',
            area: saved.area ?? '',
            tag: saved.tag ?? '',
            onlyBlocked: !!saved.onlyBlocked,
            onlyReminder: !!saved.onlyReminder,
            sort: (saved.sort as TaskSortKey) ?? 'default',
          });
          context.redraw?.();
        });
        const delBtn = pill.createEl('button', {
          cls: 'sb-saved-view-del',
          text: '×',
          attr: { type: 'button', 'aria-label': t('tasks.deleteView', { name: saved.name }) },
        });
        delBtn.addEventListener('click', () => {
          const settings = context.brain.settings();
          settings.savedTaskViews = settings.savedTaskViews.filter((v) => v.id !== saved.id);
          void context.brain.saveSettings();
        });
      }
    }
  }
}
