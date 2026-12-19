import { Modal, Setting, type App } from 'obsidian';
import { addDays, fullDateLabel } from '../../core/dates';
import { naturalDate } from '../../core/naturalDates';
import { t } from '../../i18n';

/** Pick a date quickly (today, tomorrow, next week), by typing it ("下周五", "next Friday"), from a calendar, or clear it. */
export class DatePickerModal extends Modal {
  private submitting = false;
  constructor(
    app: App,
    private readonly title: string,
    private readonly today: string,
    private readonly current: string | undefined,
    private readonly onPick: (date: string | null) => Promise<boolean>,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, today } = this;
    this.titleEl.setText(this.title);
    contentEl.addClass('sb-modal');
    const quick = new Setting(contentEl).setName(t('datePicker.quick'));
    const choices = [
      [t('group.today'), today],
      [t('group.tomorrow'), addDays(today, 1)],
      [t('datePicker.nextWeek'), addDays(today, 7)],
    ];
    for (const [label, date] of choices) {
      quick.addButton((button) => button.setButtonText(label).onClick(() => void this.pick(date)));
    }
    // The words quick capture understands, e.g. "明天", "下周五", "11月5日"; the date they mean shows below.
    let typed: string | null = null;
    const typing = new Setting(contentEl)
      .setName(t('datePicker.type'))
      .setDesc(t('datePicker.typeHint'));
    typing.addText((text) => {
      text.setPlaceholder(t('datePicker.typePlaceholder')).onChange((value) => {
        typed = value.trim() ? naturalDate(value, today) : null;
        typing.setDesc(
          typed
            ? fullDateLabel(typed)
            : value.trim()
              ? t('datePicker.unknown')
              : t('datePicker.typeHint'),
        );
      });
      text.inputEl.addEventListener('keydown', (event) => {
        // Enter picks the date, except while an input method is composing Chinese text.
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        if (typed) void this.pick(typed);
      });
      window.setTimeout(() => text.inputEl.focus(), 0);
    });
    let value = this.current ?? '';
    new Setting(contentEl)
      .setName(t('datePicker.pick'))
      .addText((text) => {
        text.inputEl.type = 'date';
        text.setValue(value).onChange((next) => {
          value = next;
        });
      })
      .addButton((button) =>
        button
          .setButtonText(t('common.confirm'))
          .setCta()
          .onClick(() => {
            if (value) void this.pick(value);
          }),
      );
    if (this.current) {
      // Clearing a date is undone by picking one again, so the button is not styled as dangerous.
      new Setting(contentEl).addButton((button) =>
        button.setButtonText(t('datePicker.clear')).onClick(() => void this.pick(null)),
      );
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private async pick(date: string | null): Promise<void> {
    if (this.submitting) return;
    this.submitting = true;
    const saved = await this.onPick(date);
    this.submitting = false;
    if (saved) this.close();
  }
}
