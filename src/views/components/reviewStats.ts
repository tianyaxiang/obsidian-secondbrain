import { monthDayLabel } from '../../core/dates';
import { t, type MessageKey } from '../../i18n';
import type { ReviewSnapshot } from '../../services/reviews';

/** Stat tiles: tasks completed in the period, against the period before, and what else was finished or written. */
export function renderStatTiles(parent: HTMLElement, snapshot: ReviewSnapshot): void {
  const tiles = parent.createDiv('sb-tiles');
  const tile = (label: string, value: number) => {
    const element = tiles.createDiv('sb-tile');
    element.createDiv({ cls: 'sb-tile-label', text: label });
    element.createDiv({ cls: 'sb-tile-value', text: value.toLocaleString() });
    return element;
  };
  const completed = tile(t('review.stat.completed'), snapshot.completedTasks);
  // Signed, against a named period, with an arrow, so the change never rests on colour alone.
  const change = snapshot.completedTasks - snapshot.stats.previousCompleted;
  const { period } = snapshot;
  completed.createDiv({
    cls: `sb-tile-delta ${change > 0 ? 'is-up' : change < 0 ? 'is-down' : ''}`,
    text: change
      ? t(`review.delta.${period}` as MessageKey, {
          change: `${change > 0 ? '↑' : '↓'} ${Math.abs(change)}`,
        })
      : t(`review.same.${period}` as MessageKey),
  });
  tile(t('review.stat.projectsDone'), snapshot.completedProjects);
  tile(t('review.stat.milestones'), snapshot.milestones);
  tile(t('review.stat.newNotes'), snapshot.newNotes);
}

/** Which bars get a label under them: every day of a week, every week of a month, every quarter of a year. */
const TICK_EVERY = { week: 1, month: 7, year: 3 };

/**
 * A column per day of the week or month, or per month of the year, of the tasks completed; the highest is labelled,
 * each column tells its number on hover, and a table below holds them all.
 */
export function renderReviewChart(parent: HTMLElement, snapshot: ReviewSnapshot): void {
  const { chart } = snapshot.stats;
  const byMonth = snapshot.period === 'year';
  const nameOf = (bar: (typeof chart)[number]) => (byMonth ? bar.label : monthDayLabel(bar.from));
  const figure = parent.createEl('figure', { cls: 'sb-chart' });
  figure.createEl('figcaption', { text: t(byMonth ? 'review.chart.month' : 'review.chart.day') });
  const max = Math.max(0, ...chart.map((bar) => bar.count));
  const highest = chart.findIndex((bar) => bar.count === max);
  const plot = figure.createDiv('sb-chart-plot');
  const axis = figure.createDiv('sb-chart-axis');
  chart.forEach((bar, index) => {
    const column = plot.createDiv({
      cls: 'sb-chart-col',
      // A picture of a number: its name tells it, on hover in Obsidian too; the table below holds them all.
      attr: {
        role: 'img',
        'aria-label': t('review.chart.bar', { label: nameOf(bar), count: bar.count }),
        'data-count': String(bar.count),
      },
    });
    if (max > 0 && index === highest)
      column.createSpan({ cls: 'sb-chart-value', text: String(bar.count) });
    if (bar.count) {
      const mark = column.createDiv('sb-chart-bar');
      mark.style.setProperty('--sb-bar', `${(bar.count / max) * 100}%`);
    }
    const tick = axis.createDiv('sb-chart-tick');
    if (index % TICK_EVERY[snapshot.period] === 0) tick.createSpan({ text: bar.label });
  });
  // The same numbers as a table, for screen readers and for reading them exactly.
  const details = figure.createEl('details', { cls: 'sb-chart-table' });
  details.createEl('summary', { text: t('review.chart.table') });
  const table = details.createEl('table');
  const head = table.createEl('tr');
  head.createEl('th', { text: t(byMonth ? 'review.chart.whenMonth' : 'review.chart.whenDay') });
  head.createEl('th', { text: t('review.stat.completed') });
  for (const bar of chart) {
    const row = table.createEl('tr');
    row.createEl('td', { text: nameOf(bar) });
    row.createEl('td', { text: String(bar.count) });
  }
}
