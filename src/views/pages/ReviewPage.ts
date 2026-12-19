import { REVIEW_PERIODS, reviewRange, type ReviewPeriod } from '../../core/reviews';
import { applyFilter, isOverdue, TASK_FILTERS } from '../../core/tasks/taskFilters';
import { t, type MessageKey } from '../../i18n';
import type { ReviewSnapshot } from '../../services/reviews';
import type { DashboardContext, DashboardPage } from '../context';
import { renderNoteList } from '../components/noteList';
import { renderProjectCard } from '../components/projectCard';
import { renderReviewChart, renderStatTiles } from '../components/reviewStats';
import { renderTaskList, rollOverAction, taskListContext } from '../components/taskList';
import { button, chip, emptyState, fileLink, section, tabs } from '../components/ui';

/** One step of a review. Add a step to a period's list to extend its checklist. */
export interface ReviewStep {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  /** How many items the step is about, e.g. inbox items to process; none shows no number. */
  count?(snapshot: ReviewSnapshot): number;
  readonly action?: { readonly label: string; run(context: DashboardContext): void };
}

type StepId =
  | 'inbox'
  | 'overdue'
  | 'projects'
  | 'areas'
  | 'people'
  | 'plan'
  | 'goals'
  | 'finished'
  | 'someday'
  | 'nextMonth'
  | 'yearGoals'
  | 'nextYear';

/** A step whose wording comes from the messages `review.<id>.title` and `review.<id>.description`. */
function step(
  id: StepId,
  count: ((snapshot: ReviewSnapshot) => number) | null,
  action: 'process' | 'view',
  run: (context: DashboardContext) => void,
): ReviewStep {
  return {
    id,
    get title() {
      return t(`review.${id}.title`);
    },
    get description() {
      return t(`review.${id}.description`);
    },
    ...(count ? { count } : {}),
    action: {
      get label() {
        return t(`review.action.${action}`);
      },
      run,
    },
  };
}

const areas = step(
  'areas',
  (snapshot) => snapshot.areas,
  'view',
  (context) => context.navigate('topics', ''),
);
const people = step(
  'people',
  (snapshot) => snapshot.people,
  'view',
  (context) => context.navigate('people', ''),
);
const finished = step(
  'finished',
  (snapshot) => snapshot.finishedProjects,
  'view',
  (context) => context.navigate('projects', 'list'),
);

/** The checklist of each review, after Ultimate Brain's weekly review. */
export const REVIEW_STEPS: Record<ReviewPeriod, ReviewStep[]> = {
  week: [
    step(
      'inbox',
      (snapshot) => snapshot.inbox,
      'process',
      (context) => context.navigate('home'),
    ),
    step(
      'overdue',
      (snapshot) => snapshot.overdue,
      'view',
      (context) => context.navigate('tasks', 'today'),
    ),
    step(
      'projects',
      (snapshot) => snapshot.activeProjects,
      'view',
      (context) => context.navigate('projects', ''),
    ),
    areas,
    people,
    step(
      'plan',
      (snapshot) => snapshot.upcoming,
      'view',
      (context) => context.navigate('tasks', 'upcoming'),
    ),
  ],
  month: [
    step(
      'goals',
      (snapshot) => snapshot.goals,
      'view',
      (context) => context.navigate('goals', ''),
    ),
    finished,
    step(
      'someday',
      (snapshot) => snapshot.someday,
      'view',
      (context) => context.navigate('tasks', 'someday'),
    ),
    areas,
    step(
      'nextMonth',
      (snapshot) => snapshot.nextTasks,
      'view',
      (context) => context.navigate('tasks', 'view:calendar'),
    ),
  ],
  year: [
    step(
      'yearGoals',
      (snapshot) => snapshot.goals,
      'view',
      (context) => context.navigate('goals', ''),
    ),
    areas,
    people,
    finished,
    step('nextYear', null, 'view', (context) => context.navigate('goals', '')),
  ],
};

/** The weekly, monthly and yearly reviews: a checklist with live numbers, inline quick handling, and period history. */
export class ReviewPage implements DashboardPage {
  readonly id = 'review';
  readonly icon = 'calendar-check';
  private period: ReviewPeriod = 'week';
  /** Weeks, months or years before (negative) or after the one a review covers now. */
  private offset = 0;
  /** Which review step has its inline quick-handling drawer open (e.g. "inbox" or "overdue"). */
  private inlineStep: 'inbox' | 'overdue' | null = null;

  constructor(private readonly steps: Record<ReviewPeriod, ReviewStep[]>) {}

  get label(): string {
    return t('page.review');
  }

  /** A period shows its review as of now; `offset:-1` the one before it. */
  setState(state: string): void {
    if ((REVIEW_PERIODS as string[]).includes(state)) {
      this.period = state as ReviewPeriod;
      this.offset = 0;
    }
    const offset = /^offset:(-?\d+)$/.exec(state);
    if (offset) this.offset = Number(offset[1]);
  }

  getState(): string[] {
    return [this.period, `offset:${this.offset}`];
  }

  async render(container: HTMLElement, context: DashboardContext): Promise<void> {
    const { review } = context.brain;
    const today = context.brain.today();
    const range = review.range(this.period, this.offset);
    const allTasks = await context.tasks();
    const snapshot = await review.snapshot({ tasks: allTasks, catalog: context.catalog }, range);
    const done = new Set(review.doneSteps(range));
    const bar = container.createDiv('sb-page-bar');
    tabs(
      bar,
      REVIEW_PERIODS.map((period) => ({ id: period, label: t(`review.period.${period}`) })),
      this.period,
      (period) => context.navigate(this.id, period),
    );
    // Weekly, monthly and yearly reviews all support stepping back into prior periods.
    const nav = bar.createDiv('sb-review-nav');
    button(
      nav,
      t('review.previous'),
      'chevron-left',
      () => context.navigate(this.id, `offset:${this.offset - 1}`),
      true,
    );
    nav.createSpan({ cls: 'sb-review-key', text: range.key });
    const next = reviewRange(this.period, today, this.offset + 1);
    const canGoNext = this.period === 'week' ? next.to <= today : next.from <= today;
    if (canGoNext)
      button(
        nav,
        t('review.next'),
        'chevron-right',
        () => context.navigate(this.id, `offset:${this.offset + 1}`),
        true,
      );
    if (this.offset !== 0)
      button(nav, t('review.current'), 'rotate-ccw', () => context.navigate(this.id, 'offset:0'));

    // The checklist on the left, the period's numbers beside it; the columns stack in a narrow pane.
    const columns = container.createDiv('sb-columns');
    const main = columns.createDiv('sb-column-main');
    const side = columns.createDiv('sb-column-side');
    const message = (name: string) => `review.${name}.${this.period}` as MessageKey;
    const body = section(main, t(message('heading'), { key: range.key }), {
      description: t(message('description')),
    });
    const list = body.createDiv('sb-steps');
    for (const item of this.steps[this.period]) {
      const row = list.createDiv('sb-step');
      row.toggleClass('is-done', done.has(item.id));
      const checkbox = row.createEl('input', {
        type: 'checkbox',
        cls: 'task-list-item-checkbox',
        attr: { 'aria-label': item.title },
      });
      checkbox.checked = done.has(item.id);
      checkbox.addEventListener('change', () => {
        const checked = checkbox.checked;
        checkbox.disabled = true;
        row.toggleClass('is-done', checked);
        void context.workflows.setReviewStep(item.id, checked, range).then((saved) => {
          if (!saved) checkbox.checked = !checked;
          checkbox.disabled = false;
          row.toggleClass('is-done', checkbox.checked);
        });
      });
      const text = row.createDiv('sb-step-body');
      text.createDiv({ cls: 'sb-step-title', text: item.title });
      text.createDiv({ cls: 'sb-step-description', text: item.description });
      const count = item.count?.(snapshot);
      if (count !== undefined) chip(row, String(count), count > 0 ? 'accent' : 'default');
      // Inline drawer toggle for inbox & overdue so users can clear them without leaving the review flow.
      if ((item.id === 'inbox' || item.id === 'overdue') && (count ?? 0) > 0) {
        const open = this.inlineStep === item.id;
        button(
          row,
          t(open ? 'review.hideQuickHandle' : 'review.quickHandle'),
          open ? 'chevron-up' : 'chevron-down',
          () => {
            this.inlineStep = open ? null : (item.id as 'inbox' | 'overdue');
            context.redraw?.();
          },
        );
      }
      if (item.action)
        button(row, item.action.label, 'arrow-right', () => item.action!.run(context));
    }

    // Inline quick-handling panel inside the review flow.
    if (this.inlineStep === 'inbox') {
      const inboxFilter = TASK_FILTERS.find((f) => f.id === 'inbox')!;
      const inboxTasks = applyFilter(inboxFilter, allTasks, taskListContext(context));
      const inboxNotes = context.catalog.inboxNotes();
      const drawer = section(main.createDiv('sb-slot'), inboxFilter.label, {
        count: inboxTasks.length + inboxNotes.length,
      });
      if (!inboxTasks.length && !inboxNotes.length) {
        emptyState(drawer, inboxFilter.emptyText);
      } else {
        if (inboxTasks.length)
          renderTaskList(drawer, inboxTasks, context, {
            showProcess: true,
            paging: { key: 'review:inbox-tasks', size: 20 },
          });
        if (inboxNotes.length)
          renderNoteList(
            drawer,
            inboxNotes.map((file) => ({ file })),
            context,
            { process: true, paging: { key: 'review:inbox-notes', size: 20 } },
          );
      }
    } else if (this.inlineStep === 'overdue') {
      const overdueTasks = allTasks.filter((task) => isOverdue(task, today));
      const rollOver = rollOverAction(allTasks, context);
      const drawer = section(main.createDiv('sb-slot'), t('review.overdue.title'), {
        count: overdueTasks.length,
        actions: rollOver ? [rollOver] : [],
      });
      if (!overdueTasks.length) emptyState(drawer, t('filter.today.empty'));
      else
        renderTaskList(drawer, overdueTasks, context, {
          showSource: true,
          paging: { key: 'review:overdue', size: 25 },
        });
    }

    const numbers = section(side.createDiv('sb-slot'), t(message('numbers')));
    renderStatTiles(numbers, snapshot);
    renderReviewChart(numbers, snapshot);
    // How the system stands now, whatever the period.
    const stats = numbers.createDiv('sb-stats');
    const rows: [string, number][] = [
      [t('review.stat.inbox'), snapshot.inbox],
      [t('review.stat.overdue'), snapshot.overdue],
      [t('review.stat.active'), snapshot.activeProjects],
      [t('review.stat.upcoming'), snapshot.upcoming],
    ];
    for (const [label, value] of rows) {
      stats.createSpan({ text: label });
      stats.createSpan({ cls: 'sb-stat-value', text: String(value) });
    }
    button(
      numbers,
      t(message('record')),
      'pencil',
      () => void context.workflows.openReviewNote(range),
    );

    if (snapshot.stats.top.length) {
      const top = section(side.createDiv('sb-slot'), t('review.top'), {
        description: t('review.top.description'),
      });
      const places = top.createDiv('sb-review-top');
      for (const { file, count } of snapshot.stats.top) {
        fileLink(places, file, (target) => void context.workflows.openFile(target));
        places.createSpan({ cls: 'sb-stat-value', text: String(count) });
      }
    }

    if (!snapshot.stalled.length) return;
    const stalled = section(side.createDiv('sb-slot'), t('review.stalled'), {
      count: snapshot.stalled.length,
      description: t('review.stalled.description'),
    });
    const grid = stalled.createDiv('sb-card-grid');
    for (const project of snapshot.stalled) renderProjectCard(grid, project, context);
  }
}
