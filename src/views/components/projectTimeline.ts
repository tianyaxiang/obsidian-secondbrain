import { shiftPeriod, timelineSpan, type ProjectPeriod } from '../../core/calendar';
import { addDays, addMonths, daysBetween, monthDayLabel } from '../../core/dates';
import { t } from '../../i18n';
import type { ProjectSummary } from '../../services/paraCatalog';
import type { DashboardContext } from '../context';
import { contextMenu, showMenu } from './menu';
import { projectMenuActions } from './projectCard';
import { button, chip, emptyState, fileLink } from './ui';

/** A two-month project timeline; dragging a project changes its dates, which stay editable in the note too. */
export function renderProjectTimeline(
  parent: HTMLElement,
  projects: ProjectSummary[],
  context: DashboardContext,
): void {
  if (!projects.length) {
    emptyState(parent, t('projects.empty'));
    return;
  }
  const root = parent.createDiv('sb-project-timeline');
  let month = context.state?.timelineMonth ?? context.brain.today();
  const changeMonth = (date: string) => {
    month = date;
    if (context.state) context.state.timelineMonth = date;
    render();
  };
  const render = () => {
    root.empty();
    const from = addMonths(month, 0, 1);
    const to = addMonths(from, 1, 31);
    const bar = root.createDiv('sb-calendar-bar');
    button(
      bar,
      t('calendar.previousMonth'),
      'chevron-left',
      () => changeMonth(addMonths(month, -1, 1)),
      true,
    );
    bar.createSpan({ cls: 'sb-calendar-heading', text: `${from} — ${to}` });
    button(
      bar,
      t('calendar.nextMonth'),
      'chevron-right',
      () => changeMonth(addMonths(month, 1, 1)),
      true,
    );
    button(bar, t('group.today'), 'sun', () => changeMonth(context.brain.today()));
    root.createDiv({ cls: 'sb-section-description', text: t('timeline.description') });
    const timeline = root.createDiv('sb-timeline-scroll').createDiv('sb-timeline');
    const total = daysBetween(from, to) + 1;
    timeline.style.setProperty('--sb-week-width', `${700 / total}%`);
    const header = timeline.createDiv('sb-timeline-row is-header');
    header.createDiv({ cls: 'sb-timeline-label', text: t('kinds.project') });
    const ruler = header.createDiv('sb-timeline-ruler');
    for (let offset = 0; offset < total; offset += 7) {
      const date = addDays(from, offset);
      const tick = ruler.createSpan({
        cls: 'sb-timeline-tick',
        text: monthDayLabel(date),
        attr: { title: date },
      });
      tick.style.setProperty('left', `${(offset / total) * 100}%`);
    }
    for (const project of projects) {
      const row = timeline.createDiv({
        cls: 'sb-timeline-row',
        attr: { 'data-project': project.file.path },
      });
      const actions = projectMenuActions(context.brain.settings().vocabulary);
      contextMenu(row, project, actions, context);
      const label = row.createDiv('sb-timeline-label');
      fileLink(label, project.file, (file) => void context.workflows.openFile(file));
      chip(label, project.status);
      button(
        label,
        t('common.more'),
        'more-horizontal',
        (event) => showMenu(event, project, actions, context),
        true,
      );
      const track = row.createDiv('sb-timeline-track');
      if (!project.deadline) track.createSpan({ text: t('timeline.noDeadline') });
      else renderPeriod(track, project, project.deadline, from, to, context);
    }
  };
  render();
}

/**
 * The bar of a project's period. Clicking opens the note; dragging the bar moves the period, dragging an edge
 * changes the start or the deadline. Pointer events serve the mouse and touch alike.
 */
function renderPeriod(
  track: HTMLElement,
  project: ProjectSummary,
  deadline: string,
  from: string,
  to: string,
  context: DashboardContext,
): void {
  // A project without a start of its own is shown from the window's start, and only its deadline moves.
  const period: ProjectPeriod = {
    created: project.created ?? (deadline < from ? deadline : from),
    deadline,
  };
  const span = timelineSpan(period.created, period.deadline, from, to);
  if (!span) {
    track.createSpan({
      text: t(deadline < period.created ? 'timeline.invalidDates' : 'timeline.outsideRange'),
    });
    return;
  }
  const dates = `${period.created} → ${period.deadline}`;
  const block = track.createEl('button', {
    cls: 'sb-timeline-block',
    attr: { type: 'button', title: dates },
  });
  const label = block.createSpan();
  const show = (shown: ProjectPeriod) => {
    const current = timelineSpan(shown.created, shown.deadline, from, to);
    if (!current) return;
    block.style.setProperty('--sb-start', `${current.start}%`);
    block.style.setProperty('--sb-width', `${current.width}%`);
    const text = `${current.before ? '‹ ' : ''}${monthDayLabel(shown.deadline)}${current.after ? ' ›' : ''}`;
    label.setText(text);
    // The name starts with the date shown, so voice control finds the bar by what it reads.
    block.setAttr(
      'aria-label',
      t('timeline.bar', {
        label: text,
        name: project.file.basename,
        from: shown.created,
        to: shown.deadline,
      }),
    );
  };
  show(period);
  if (project.created && !span.before)
    block.createSpan({ cls: 'sb-timeline-handle', attr: { 'data-edge': 'start' } });
  if (!span.after) block.createSpan({ cls: 'sb-timeline-handle', attr: { 'data-edge': 'end' } });

  const days = daysBetween(from, to) + 1;
  const moving = project.created ? 'move' : 'end';
  const save = (next: ProjectPeriod) =>
    void context.workflows
      .setProjectDates(project.file, project.created ? next : { deadline: next.deadline })
      .then((saved) => {
        if (saved) context.navigate('projects');
        else show(period);
      });
  let drag: { part: 'move' | 'start' | 'end'; x: number; next: ProjectPeriod } | null = null;
  let dragged = false;
  block.addEventListener('pointerdown', (event) => {
    const edge = (event.target as HTMLElement).closest<HTMLElement>('[data-edge]')?.dataset.edge;
    drag = {
      part: edge === 'start' || edge === 'end' ? edge : moving,
      x: event.clientX,
      next: period,
    };
    dragged = false;
    try {
      block.setPointerCapture(event.pointerId);
    } catch {
      // A pointer that is gone, or one made by a script, cannot be captured; the drag still works.
    }
  });
  block.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const shift = Math.round(
      (event.clientX - drag.x) / (track.getBoundingClientRect().width / days),
    );
    drag.next = shiftPeriod(period, drag.part, shift);
    dragged = shift !== 0;
    block.toggleClass('is-dragging', dragged);
    show(drag.next);
  });
  block.addEventListener('pointerup', () => {
    if (drag && dragged) save(drag.next);
    drag = null;
    block.removeClass('is-dragging');
  });
  block.addEventListener('pointercancel', () => {
    drag = null;
    dragged = false;
    block.removeClass('is-dragging');
    show(period);
  });
  block.addEventListener('click', () => {
    // A drag ends with a click; only a press without moving opens the project.
    if (dragged) {
      dragged = false;
      return;
    }
    void context.workflows.openFile(project.file);
  });
  block.addEventListener('keydown', (event) => {
    // Without a pointer, the arrow keys move the period a day at a time.
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    save(shiftPeriod(period, moving, step));
  });
}
