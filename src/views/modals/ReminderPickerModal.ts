import { Modal, Setting, type App } from 'obsidian';
import { addDays, fullDateLabel } from '../../core/dates';
import { readReminder, reminderAfter, type Reminder } from '../../core/tasks/reminders';
import { t } from '../../i18n';

/** Pick when to be reminded: in an hour, tonight, tomorrow morning, by typing it, or remove the reminder. */
export class ReminderPickerModal extends Modal {
  private submitting = false;

  constructor(
    app: App,
    private readonly today: string,
    private readonly now: () => Date,
    private readonly current: Reminder | null,
    private readonly onPick: (reminder: Reminder | null) => Promise<boolean>,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, today } = this;
    this.titleEl.setText(t('reminderPicker.title'));
    contentEl.addClass('sb-modal');
    const now = this.now();
    const tonight = now.getHours() < 20 ? today : addDays(today, 1);
    const choices: [string, Reminder][] = [
      [t('reminderPicker.inHour'), reminderAfter(now.getTime(), 60)],
      [t('reminderPicker.tonight'), { date: tonight, time: '20:00' }],
      [t('reminderPicker.tomorrowMorning'), { date: addDays(today, 1), time: '09:00' }],
    ];
    const quick = new Setting(contentEl).setName(t('datePicker.quick'));
    for (const [label, reminder] of choices)
      quick.addButton((button) =>
        button.setButtonText(label).onClick(() => void this.pick(reminder)),
      );

    let typed: Reminder | null = null;
    const typing = new Setting(contentEl)
      .setName(t('datePicker.type'))
      .setDesc(t('reminderPicker.hint'));
    typing.addText((text) => {
      text.setPlaceholder(t('reminderPicker.placeholder')).onChange((value) => {
        typed = value.trim() ? readReminder(value, today, this.now()) : null;
        typing.setDesc(
          typed
            ? `${fullDateLabel(typed.date)} ${typed.time}`
            : value.trim()
              ? t('reminderPicker.unknown')
              : t('reminderPicker.hint'),
        );
      });
      text.inputEl.addEventListener('keydown', (event) => {
        // Enter picks the time, except while an input method is composing Chinese text.
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        if (typed) void this.pick(typed);
      });
      window.setTimeout(() => text.inputEl.focus(), 0);
    });

    let date = this.current?.date ?? today;
    let time = this.current?.time ?? '09:00';
    new Setting(contentEl)
      .setName(t('datePicker.pick'))
      .addText((text) => {
        text.inputEl.type = 'date';
        text.setValue(date).onChange((next) => {
          date = next;
        });
      })
      .addText((text) => {
        text.inputEl.type = 'time';
        text.setValue(time).onChange((next) => {
          time = next;
        });
      })
      .addButton((button) =>
        button
          .setButtonText(t('common.confirm'))
          .setCta()
          .onClick(() => {
            if (date && time) void this.pick({ date, time });
          }),
      );
    if (this.current) {
      new Setting(contentEl).addButton((button) =>
        button.setButtonText(t('menu.clearReminder')).onClick(() => void this.pick(null)),
      );
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private async pick(reminder: Reminder | null): Promise<void> {
    if (this.submitting) return;
    this.submitting = true;
    const saved = await this.onPick(reminder);
    this.submitting = false;
    if (saved) this.close();
  }
}
