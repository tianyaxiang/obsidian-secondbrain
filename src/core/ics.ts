import { addDays } from './dates';
import { reminderOf } from './tasks/reminders';
import { isOpen, type ParsedTask } from './tasks/taskLine';
import { displayText } from './text';

export interface IcsTaskInput extends ParsedTask {
  sourcePath: string;
  line?: number;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function compactDate(date: string): string {
  return date.replace(/-/g, '');
}

function formatLocalDateTime(date: string, time: string): string {
  const [h, m] = time.split(':');
  return `${compactDate(date)}T${h.padStart(2, '0')}${m.padStart(2, '0')}00`;
}

function addMinutesToTime(
  date: string,
  time: string,
  deltaMinutes: number,
): { date: string; time: string } {
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m + deltaMinutes;
  const dayOffset = Math.floor(total / 1440);
  const rem = ((total % 1440) + 1440) % 1440;
  return {
    date: dayOffset ? addDays(date, dayOffset) : date,
    time: `${String(Math.floor(rem / 60)).padStart(2, '0')}:${String(rem % 60).padStart(2, '0')}`,
  };
}

function stableUid(sourcePath: string, title: string, date: string): string {
  const input = `${sourcePath}|${title}|${date}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `sb-${(hash >>> 0).toString(36)}-${compactDate(date)}@secondbrain`;
}

/**
 * Generate a standard RFC 5545 `.ics` calendar string from open tasks that have a due/scheduled date or reminder.
 * Timed reminders become 30-minute events with a VALARM; date-only tasks become all-day events.
 */
export function generateTasksIcs(
  tasks: IcsTaskInput[],
  options: { calendarName?: string; stampDate?: string } = {},
): string {
  const calName = escapeIcsText(options.calendarName ?? 'SecondBrain Tasks');
  const stamp = `${compactDate(options.stampDate ?? '2026-01-01')}T000000Z`;
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//NeuraPress//SecondBrain//EN',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${calName}`,
  ];

  for (const task of tasks) {
    if (!isOpen(task)) continue;
    const reminder = reminderOf(task.description);
    const date = reminder?.date ?? task.due ?? task.scheduled;
    if (!date) continue;
    const summary = displayText(task.description) || 'Untitled task';
    const uid = stableUid(task.sourcePath, summary, date);
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(task.sourcePath)}`);
    if (reminder) {
      const end = addMinutesToTime(reminder.date, reminder.time, 30);
      lines.push(`DTSTART:${formatLocalDateTime(reminder.date, reminder.time)}`);
      lines.push(`DTEND:${formatLocalDateTime(end.date, end.time)}`);
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push(`DESCRIPTION:${escapeIcsText(summary)}`);
      lines.push('TRIGGER:PT0M');
      lines.push('END:VALARM');
    } else {
      lines.push(`DTSTART;VALUE=DATE:${compactDate(date)}`);
      lines.push(`DTEND;VALUE=DATE:${compactDate(addDays(date, 1))}`);
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}
