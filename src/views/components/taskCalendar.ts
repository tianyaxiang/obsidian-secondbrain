import { calendarDate, taskCalendar, taskWeekCalendar } from '../../core/calendar';
import {
  addDays,
  addMonths,
  dateParts,
  monthDayLabel,
  monthLabel,
  startOfWeek,
  weekdayLabel,
} from '../../core/dates';
import { isOpen } from '../../core/tasks/taskLine';
import { t } from '../../i18n';
import type { TaskItem } from '../../services/taskRepository';
import type { DashboardContext } from '../context';
import { renderTaskList } from './taskList';
import { taskDateDrag } from './taskDates';
import { button, emptyState, section, tabs } from './ui';

/** A day shows its first few tasks in month view; week view has vertical space for more. */
const DAY_PAGE_MONTH = 5;
const DAY_PAGE_WEEK = 20;

export function renderTaskCalendar(
  parent: HTMLElement,
  tasks: TaskItem[],
  context: DashboardContext,
  anchor: string,
  changeDate: (date: string) => void,
  mode: 'month' | 'week' = 'month',
  changeMode?: (mode: 'month' | 'week') => void,
): void {
  const { year, month: number } = dateParts(anchor);
  const weekStart = startOfWeek(anchor);
  const weekEnd = addDays(weekStart, 6);
  const bar = parent.createDiv('sb-calendar-bar');
  button(
    bar,
    t(mode === 'week' ? 'calendar.previousWeek' : 'calendar.previousMonth'),
    'chevron-left',
    () => changeDate(mode === 'week' ? addDays(anchor, -7) : addMonths(anchor, -1, 1)),
    true,
  );
  bar.createSpan({
    cls: 'sb-calendar-heading',
    text:
      mode === 'week'
        ? `${monthDayLabel(weekStart)} — ${monthDayLabel(weekEnd)}`
        : t('calendar.heading', { year, monthName: monthLabel(number) }),
  });
  button(
    bar,
    t(mode === 'week' ? 'calendar.nextWeek' : 'calendar.nextMonth'),
    'chevron-right',
    () => changeDate(mode === 'week' ? addDays(anchor, 7) : addMonths(anchor, 1, 1)),
    true,
  );
  button(bar, t('group.today'), 'sun', () => changeDate(context.brain.today()));
  if (changeMode) {
    tabs(
      bar,
      [
        { id: 'month', label: t('calendar.monthView') },
        { id: 'week', label: t('calendar.weekView') },
      ],
      mode,
      (next) => changeMode(next as 'month' | 'week'),
    );
  }
  parent.createDiv({ cls: 'sb-section-description', text: t('calendar.description') });
  const viewport = parent.createDiv('sb-calendar-scroll');
  const grid = viewport.createDiv(mode === 'week' ? 'sb-calendar is-week' : 'sb-calendar');
  for (let index = 0; index < 7; index++)
    grid.createDiv({
      cls: 'sb-calendar-weekday',
      text: weekdayLabel(addDays(weekStart, index)),
    });
  const drag = taskDateDrag(parent, context, 'due');
  const today = context.brain.today();
  const days =
    mode === 'week' ? taskWeekCalendar(tasks, anchor, today) : taskCalendar(tasks, anchor, today);
  const dayPage = mode === 'week' ? DAY_PAGE_WEEK : DAY_PAGE_MONTH;
  for (const day of days) {
    const cell = grid.createDiv(mode === 'week' ? 'sb-calendar-day is-week' : 'sb-calendar-day');
    cell.toggleClass('is-outside', !day.inMonth);
    cell.toggleClass('is-today', day.date === today);
    drag.dropOn(cell, day.date);
    const capture = () => context.workflows.quickCapture({ kind: 'task', due: day.date });
    const dayOfMonth = String(dateParts(day.date).day);
    // The name starts with the number shown, so "click 27" works for voice control too.
    const date = cell.createEl('button', {
      cls: 'sb-calendar-date',
      text: mode === 'week' ? `${dayOfMonth} · ${monthDayLabel(day.date)}` : dayOfMonth,
      attr: {
        type: 'button',
        'aria-label': t('calendar.dateButton', { day: dayOfMonth, date: day.date }),
      },
    });
    date.addEventListener('click', capture);
    // The same as clicking the date, shown on hover so a day plainly takes new tasks.
    button(cell, t('calendar.captureOn', { date: day.date }), 'plus', capture, true).addClass(
      'sb-calendar-add',
    );
    renderTaskList(cell, day.tasks, context, {
      ...drag.options,
      showSource: true,
      paging: { key: `calendar:${mode}:${day.date}`, size: dayPage },
    });
  }
  const undated = tasks.filter(
    (task) => isOpen(task) && !task.someday && !calendarDate(task, today),
  );
  const footer = section(parent, t('group.noDate'), { count: undated.length });
  footer.addClass('sb-calendar-undated');
  drag.dropOn(footer, null);
  if (undated.length)
    renderTaskList(footer, undated, context, {
      ...drag.options,
      showSource: true,
      paging: { key: 'calendar:undated' },
    });
  else emptyState(footer, t('calendar.undatedHint'));
}
