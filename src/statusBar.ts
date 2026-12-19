import type { SecondBrain } from './brain';
import { isForToday } from './core/tasks/taskFilters';
import { t } from './i18n';
import { formatFocusClock } from './services/focusTimer';

/** The number of tasks in "My Day", or the live focus timer countdown when focusing, in the status bar. */
export class TodayStatus {
  private lastCount = 0;

  constructor(
    private readonly element: HTMLElement,
    private readonly brain: SecondBrain,
    onClick: () => void,
  ) {
    element.addClass('mod-clickable');
    element.addEventListener('click', onClick);
    brain.events.on('focus-change', () => this.renderText());
  }

  async update(): Promise<void> {
    const today = this.brain.today();
    this.lastCount = (await this.brain.tasks.all()).filter((task) =>
      isForToday(task, today),
    ).length;
    this.renderText();
  }

  private renderText(): void {
    const focus = this.brain.focus.state();
    if (focus) {
      const icon = focus.paused ? '⏸' : '⏱';
      const label = focus.taskName.length > 24 ? `${focus.taskName.slice(0, 23)}…` : focus.taskName;
      this.element.setAttr('aria-label', `${t('focus.title')}: ${focus.taskName}`);
      this.element.setText(`${icon} ${formatFocusClock(focus.remainingSeconds)} · ${label}`);
      return;
    }
    this.element.setAttr('aria-label', t('command.openMyDay'));
    this.element.setText(
      this.lastCount ? t('status.today', { count: this.lastCount }) : t('status.todayNone'),
    );
  }
}
