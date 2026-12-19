import { reminderOf, reminderTime, type Reminder } from '../core/tasks/reminders';
import { isOpen } from '../core/tasks/taskLine';
import type { TaskItem } from './taskRepository';

/** A reminder whose time has come, with what tells it apart from the next time the task repeats. */
export interface DueReminder {
  task: TaskItem;
  reminder: Reminder;
  /** The moment it comes, as Date.now() counts. */
  at: number;
  /** The same for the same reminder of the same task, across sessions; a new time is a new reminder. */
  key: string;
}

const HOUR = 60 * 60 * 1000;
/** Reminders missed while Obsidian was closed still come once it opens, if they are no older than this. */
export const MISSED_WITHIN = 24 * HOUR;

/** The reminders of open tasks: those due now, and when the next one comes. */
export class ReminderService {
  constructor(
    private readonly tasks: () => Promise<TaskItem[]>,
    /** The time of a reminder written without one, e.g. "(@2026-10-30)". */
    private readonly defaultTime: () => string = () => '09:00',
  ) {}

  private async all(): Promise<DueReminder[]> {
    const reminders: DueReminder[] = [];
    for (const task of await this.tasks()) {
      if (!isOpen(task)) continue;
      const reminder = reminderOf(task.description, this.defaultTime());
      if (!reminder) continue;
      const key = `${task.file.path}\n${reminder.date} ${reminder.time}\n${task.description}`;
      reminders.push({ task, reminder, at: reminderTime(reminder), key });
    }
    return reminders.sort((a, b) => a.at - b.at);
  }

  /** Reminders come by now and not yet shown, earliest first; those missed long ago are let go. */
  async due(now: number, shown: ReadonlySet<string>): Promise<DueReminder[]> {
    return (await this.all()).filter(
      (item) => item.at <= now && item.at > now - MISSED_WITHIN && !shown.has(item.key),
    );
  }

  /** When the next reminder comes after now, if any, to wake up then. */
  async next(now: number): Promise<number | null> {
    return (await this.all()).find((item) => item.at > now)?.at ?? null;
  }
}
