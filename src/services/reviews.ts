import type { TFile } from 'obsidian';
import { formatDate, isoWeek } from '../core/dates';
import { joinPath, safeFileName } from '../core/files';
import type { BrainLayout } from '../core/layout';
import { dateValue, personReminder } from '../core/people';
import {
  inRange,
  nextRange,
  previousRange,
  reviewBuckets,
  reviewRange,
  type ReviewBucket,
  type ReviewPeriod,
  type ReviewRange,
} from '../core/reviews';
import { isDeferred, isOverdue, isUpcoming, listDate } from '../core/tasks/taskFilters';
import { isDone, isOpen } from '../core/tasks/taskLine';
import { reviewNote, reviewTitle, type ReviewNumbers } from '../core/templates';
import type { SecondBrainSettings } from '../settings';
import type { NoteStore } from './noteStore';
import type { ParaCatalog, ProjectSummary } from './paraCatalog';
import type { TaskItem, TaskRepository } from './taskRepository';

/** What was done in a review's range, compared with the range before. */
export interface ReviewStats {
  /** Tasks completed in the range before, to compare with. */
  previousCompleted: number;
  newProjects: number;
  /** Completed tasks for each bar of the chart: a day of a week or month, a month of a year. */
  chart: (ReviewBucket & { count: number })[];
  /** The notes with the most tasks completed, most first. */
  top: { file: TFile; count: number }[];
}

export interface ReviewSnapshot extends ReviewNumbers {
  range: ReviewRange;
  /** This ISO week, under which the weekly review's progress is kept. */
  week: string;
  stalled: ProjectSummary[];
  areas: number;
  /** Goals not achieved yet. */
  goals: number;
  /** Finished projects not archived yet. */
  finishedProjects: number;
  /** Open tasks parked for someday. */
  someday: number;
  /** People with a birthday this week or a contact due. */
  people: number;
  /** Open tasks coming up in the period after the review's. */
  nextTasks: number;
  stats: ReviewStats;
}

export type ReviewSettings = Pick<
  SecondBrainSettings,
  'upcomingDays' | 'vocabulary' | 'reviewProgress'
>;

/** How many places with the most completed tasks a review lists. */
const TOP = 5;

/**
 * The weekly, monthly and yearly reviews: where the system needs attention, what was done, which steps are done, and
 * a note to record it.
 */
export class Reviews {
  constructor(
    private readonly tasks: TaskRepository,
    private readonly catalog: ParaCatalog,
    private readonly store: NoteStore,
    private readonly layout: BrainLayout,
    private readonly today: () => string,
    private readonly settings: () => ReviewSettings,
    /** Persist the settings, which hold the review progress. */
    private readonly save: () => Promise<void> = async () => {},
  ) {}

  /** The range a review covers now, or `offset` periods before or after it. */
  range(period: ReviewPeriod = 'week', offset = 0): ReviewRange {
    return reviewRange(period, this.today(), offset);
  }

  /**
   * A review's numbers. A page passes the tasks and the catalog snapshot it already has, so the vault is read once;
   * without them the review reads its own. Tasks completed in projects archived since count too.
   */
  async snapshot(
    source: { tasks?: TaskItem[]; catalog?: ParaCatalog } = {},
    range: ReviewRange = this.range(),
  ): Promise<ReviewSnapshot> {
    const today = this.today();
    const { upcomingDays, vocabulary } = this.settings();
    const tasks = source.tasks ?? (await this.tasks.all());
    const catalog = source.catalog ?? this.catalog.snapshot();
    const projects = catalog.projects();
    const active = projects.filter((project) => project.status === vocabulary.activeStatus);
    // The notes with a task still to do, found in one pass instead of one per project.
    const busy = new Set(
      tasks.filter((task) => isOpen(task) && !task.someday).map((task) => task.file.path),
    );
    const stalled = active.filter((project) => !busy.has(project.file.path));
    const notesFolder = this.layout.folderOf('note');
    const stats = await this.stats(range, catalog);
    // What comes after the review's range: the upcoming days of a week, the next month or year.
    const next = range.period === 'week' ? null : nextRange(range);
    return {
      period: range.period,
      key: range.key,
      range,
      week: isoWeek(today),
      created: today,
      inbox:
        catalog.inboxNotes().length +
        tasks.filter(
          (task) =>
            !task.someday &&
            isOpen(task) &&
            task.sourceKind === 'inbox' &&
            !isDeferred(task, today),
        ).length,
      overdue: tasks.filter((task) => isOverdue(task, today)).length,
      activeProjects: active.length,
      stalled,
      stalledProjects: stalled.map((project) =>
        this.store.wikiLink(project.file, joinPath(notesFolder, 'review.md')),
      ),
      completedTasks: stats.completed.length,
      completedProjects: [...projects, ...catalog.projects(true)].filter((project) =>
        inRange(project.completed, range),
      ).length,
      milestones: stats.completed.filter((task) => task.sourceKind === 'goal' && !task.parent)
        .length,
      newNotes: [...catalog.items('note'), ...catalog.items('note', true)].filter((file) =>
        inRange(dateValue(this.store.properties(file).created) ?? created(file), range),
      ).length,
      upcoming: tasks.filter((task) => isUpcoming(task, today, upcomingDays)).length,
      upcomingDays,
      areas: catalog.items('area').length,
      goals: catalog.goals().filter((goal) => goal.status !== vocabulary.doneStatus).length,
      finishedProjects: projects.filter((project) => project.status === vocabulary.doneStatus)
        .length,
      someday: tasks.filter((task) => task.someday && isOpen(task)).length,
      people: catalog.people().filter((person) => personReminder(person, today, 7)).length,
      nextTasks: next
        ? tasks.filter(
            (task) => isOpen(task) && !task.someday && inRange(listDate(task, today), next),
          ).length
        : 0,
      stats: stats.summary,
    };
  }

  /** Steps of a review that are ticked off; the next week, month or year starts empty. */
  doneSteps(range: ReviewRange = this.range()): string[] {
    return [...(this.settings().reviewProgress[range.key] ?? [])];
  }

  /**
   * Tick a step off or on; kept in the settings so it survives restarting Obsidian. Only the reviews around now are
   * kept: of the period a review covers, and of those just before and after it.
   */
  async setStepDone(step: string, done: boolean, range: ReviewRange = this.range()): Promise<void> {
    const previous = this.settings().reviewProgress;
    const steps = new Set(this.doneSteps(range));
    if (done) steps.add(step);
    else steps.delete(step);
    const kept = new Set(
      (['week', 'month', 'year'] as const).flatMap((period) => {
        const current = this.range(period);
        return [current.key, previousRange(current).key, nextRange(current).key];
      }),
    );
    const next = Object.fromEntries(
      Object.entries(previous).filter(([key]) => kept.has(key) && key !== range.key),
    );
    next[range.key] = [...steps];
    this.settings().reviewProgress = next;
    try {
      await this.save();
    } catch (error) {
      if (this.settings().reviewProgress === next) this.settings().reviewProgress = previous;
      throw error;
    }
  }

  /** The note of a review, created on first use and named after the review's type and key. */
  async note(range: ReviewRange = this.range()): Promise<TFile> {
    const snapshot = await this.snapshot({}, range);
    const folder = this.layout.folderOf('note');
    const vocabulary = this.settings().vocabulary;
    const noteType = {
      week: vocabulary.reviewNoteType,
      month: vocabulary.monthlyReviewNoteType,
      year: vocabulary.yearlyReviewNoteType,
    }[range.period];
    const title = reviewTitle(noteType, range.key);
    return (
      this.store.file(joinPath(folder, `${safeFileName(title)}.md`)) ??
      this.store.createNote(folder, title, reviewNote(snapshot, noteType))
    );
  }

  /** What was done in a range: the tasks completed, also in archived notes, by day or month and by note. */
  private async stats(
    range: ReviewRange,
    catalog: ParaCatalog,
  ): Promise<{ completed: TaskItem[]; summary: ReviewStats }> {
    const done = (await this.tasks.withArchive()).filter((task) => isDone(task) && task.done);
    const completed = done.filter((task) => inRange(task.done, range));
    const before = previousRange(range);
    const chart = reviewBuckets(range).map((bucket) => ({ ...bucket, count: 0 }));
    // A bar is a day, or a month of a year: found by the completion date, or its month.
    const month = range.period === 'year';
    const bars = new Map(chart.map((bar) => [month ? bar.from.slice(0, 7) : bar.from, bar]));
    const byNote = new Map<string, { file: TFile; count: number }>();
    for (const task of completed) {
      const bar = bars.get(month ? task.done!.slice(0, 7) : task.done!);
      if (bar) bar.count++;
      const entry = byNote.get(task.file.path) ?? { file: task.file, count: 0 };
      entry.count++;
      byNote.set(task.file.path, entry);
    }
    return {
      completed,
      summary: {
        previousCompleted: done.filter((task) => inRange(task.done, before)).length,
        newProjects: [...catalog.projects(), ...catalog.projects(true)].filter((project) =>
          inRange(project.created, range),
        ).length,
        chart,
        top: [...byNote.values()]
          .sort((a, b) => b.count - a.count || a.file.basename.localeCompare(b.file.basename))
          .slice(0, TOP),
      },
    };
  }
}

/** The day a note was created, by its file, for notes without a `created` property. */
const created = (file: TFile) => formatDate(new Date(file.stat.ctime));
