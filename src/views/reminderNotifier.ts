import { Notice, requireApiVersion, type App } from 'obsidian';
import { addDays } from '../core/dates';
import { reminderAfter, type Reminder } from '../core/tasks/reminders';
import { displayText } from '../core/text';
import { t } from '../i18n';
import { isCommunityPluginEnabled } from '../platform/obsidianInternals';
import type { DueReminder, ReminderService } from '../services/reminderService';
import type { Workflows } from '../workflows';

/** Checked at least this often, so edits, a clock change or waking from sleep are seen in time. */
const CHECK_EVERY = 60 * 1000;
const SNOOZE_MINUTES = 10;
/** The reminders shown, kept per vault on this device so a restart does not show them again. */
const SHOWN_KEY = 'secondbrain-reminders-shown';
const KEEP_SHOWN = 200;
/** The community plugin "Reminder", whose way of writing reminders this follows. */
const REMINDER_PLUGIN = 'obsidian-reminder-plugin';

/**
 * Shows each task's reminder once when its time comes: a notice in Obsidian with Done, Snooze and Open, and a system
 * notification as well when Obsidian is not the window in front.
 */
export class ReminderNotifier {
  private timer: number | null = null;
  private shown: string[];
  private checking = false;

  constructor(
    private readonly app: App,
    private readonly reminders: ReminderService,
    private readonly workflows: Workflows,
    private readonly now: () => number = () => Date.now(),
  ) {
    // Kept on this device from Obsidian 1.8.7 on; before, a restart may show a reminder of the last day again.
    const saved: unknown = requireApiVersion('1.8.7') ? app.loadLocalStorage(SHOWN_KEY) : null;
    this.shown = Array.isArray(saved) ? saved.filter((key) => typeof key === 'string') : [];
  }

  start(): void {
    void this.check();
  }

  stop(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }

  /** Show what has come, then wait for the next reminder, or a minute at most. */
  async check(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      const now = this.now();
      // The Reminder plugin reads the same "(@…)" and reminds of them itself; two notices for one task are one too many.
      if (!this.otherReminders())
        for (const item of await this.reminders.due(now, new Set(this.shown))) this.show(item);
      const next = await this.reminders.next(now);
      this.stop();
      const wait = next === null ? CHECK_EVERY : Math.min(Math.max(next - now, 1000), CHECK_EVERY);
      this.timer = window.setTimeout(() => void this.check(), wait);
    } catch (error) {
      console.warn('[SecondBrain] Could not check reminders:', error);
    } finally {
      this.checking = false;
    }
  }

  private otherReminders(): boolean {
    return isCommunityPluginEnabled(this.app, REMINDER_PLUGIN);
  }

  private remember(key: string): void {
    this.shown = [...this.shown.filter((other) => other !== key), key].slice(-KEEP_SHOWN);
    if (requireApiVersion('1.8.7')) this.app.saveLocalStorage(SHOWN_KEY, this.shown);
  }

  private show(item: DueReminder): void {
    this.remember(item.key);
    const text = displayText(item.task.description) || t('task.empty');
    const fragment = createFragment();
    fragment.createDiv({ cls: 'sb-reminder-title', text: `⏰ ${text}` });
    fragment.createDiv({ cls: 'sb-reminder-meta', text: item.task.file.basename });
    const actions = fragment.createDiv('sb-reminder-actions');
    // Shown until acted on or dismissed: a reminder that disappears by itself is easily missed.
    const notice = new Notice(fragment, 0);
    const action = (label: string, run: () => void) => {
      const button = actions.createEl('button', { cls: 'sb-undo', text: label });
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        notice.hide();
        run();
      });
    };
    const snoozeTo = (reminder: Reminder) => {
      void this.workflows.planTask(item.task, { reminder }).then(() => void this.check());
    };
    const nowDate = new Date(this.now());
    const today = this.workflows.today();
    const hour = nowDate.getHours();
    action(t('reminder.done'), () => void this.workflows.toggleTask(item.task, true));
    action(t('reminder.snooze', { count: SNOOZE_MINUTES }), () =>
      snoozeTo(reminderAfter(this.now(), SNOOZE_MINUTES)),
    );
    action(t('reminder.snoozeHour'), () => snoozeTo(reminderAfter(this.now(), 60)));
    if (hour < 20) {
      action(t('reminder.snoozeTonight'), () => snoozeTo({ date: today, time: '20:00' }));
    } else {
      action(t('reminder.snoozeTomorrow'), () =>
        snoozeTo({ date: addDays(today, 1), time: '09:00' }),
      );
    }
    action(t('reminder.open'), () => void this.workflows.openTask(item.task));
    this.notifySystem(text, item);
  }

  /** A notification of the system too when Obsidian is in the background, where a notice inside it goes unseen. */
  private notifySystem(text: string, item: DueReminder): void {
    if (activeDocument.hasFocus() || typeof Notification === 'undefined') return;
    const send = () => {
      const notification = new Notification(t('reminder.title'), {
        body: `${text} · ${item.task.file.basename}`,
        tag: item.key,
        silent: false,
      });
      notification.onclick = () => {
        window.focus();
        void this.workflows.openTask(item.task);
      };
    };
    if (Notification.permission === 'granted') send();
    else if (Notification.permission !== 'denied')
      void Notification.requestPermission().then((permission) => {
        if (permission === 'granted') send();
      });
  }
}
