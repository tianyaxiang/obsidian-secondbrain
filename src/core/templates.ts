import { t, type MessageKey } from '../i18n';
import { addDays, addMonths } from './dates';
import { buildFrontmatter } from './frontmatter';
import type { ReviewPeriod } from './reviews';

/** A quickly captured idea, waiting in the inbox to be processed. */
export function inboxNote(created: string, body: string, source?: string): string {
  return `${buildFrontmatter({ created, source })}\n${body.trim()}\n`;
}

export interface ReviewNumbers {
  period: ReviewPeriod;
  /** The review's key, e.g. 2026-W44, 2026-10 or 2026; its note is named after it. */
  key: string;
  created: string;
  inbox: number;
  overdue: number;
  activeProjects: number;
  /** Links to active projects without an open task. */
  stalledProjects: string[];
  completedTasks: number;
  upcoming: number;
  /** How far "upcoming" looks ahead. */
  upcomingDays: number;
  completedProjects: number;
  /** Milestones of goals reached. */
  milestones: number;
  newNotes: number;
}

/** Title of a review note, e.g. "每周回顾 2026-W44"; it starts with the note type, so it reads naturally. */
export function reviewTitle(noteType: string, key: string): string {
  return `${noteType} ${key}`;
}

/** A record of a review; the interactive checklist lives in the dashboard so it never adds open tasks. */
export function reviewNote(numbers: ReviewNumbers, noteType: string): string {
  const { period } = numbers;
  const message = (name: string) => `review.note.${name}.${period}` as MessageKey;
  const stalled = numbers.stalledProjects.length
    ? numbers.stalledProjects.map((link) => `  - ${link}`).join('\n')
    : `  - ${t('review.note.none')}`;
  const lines = [
    t(message('completed'), { count: numbers.completedTasks }),
    // A month or a year also counts what was finished and written.
    ...(period === 'week'
      ? []
      : [
          t('review.note.projectsDone', { count: numbers.completedProjects }),
          t('review.note.milestones', { count: numbers.milestones }),
          t('review.note.newNotes', { count: numbers.newNotes }),
        ]),
    t('review.note.inbox', { count: numbers.inbox }),
    t('review.note.overdue', { count: numbers.overdue }),
    t('review.note.active', { count: numbers.activeProjects }),
    ...(period === 'week'
      ? [t('review.note.upcoming', { count: numbers.upcoming, days: numbers.upcomingDays })]
      : []),
  ];
  return `${buildFrontmatter({ type: noteType, created: numbers.created })}
# ${reviewTitle(noteType, numbers.key)}

## ${t(message('numbers'))}
${lines.map((line) => `- ${line}`).join('\n')}
- ${t('review.note.stalled')}
${stalled}

## ${t(message('wins'))}

## ${t(message('focus'))}
`;
}

/**
 * Fill {{title}}, {{date}} and {{time}} in a user's template note, as Obsidian's core templates do, and dates relative
 * to the day, such as {{date+3d}}, {{date-1w}}, {{date+1m}} or {{date+1y}}, e.g. for the due dates of a project's
 * preset tasks.
 */
export function fillTemplate(
  template: string,
  values: { title: string; date: string; time: string },
): string {
  return template
    .replace(
      /\{\{\s*date\s*([+-])\s*(\d+)\s*([dwmy])\s*\}\}/gi,
      (_whole, sign: string, amount: string, unit: string) => {
        const count = Number(amount) * (sign === '-' ? -1 : 1);
        const step = unit.toLowerCase();
        if (step === 'd') return addDays(values.date, count);
        if (step === 'w') return addDays(values.date, count * 7);
        return addMonths(values.date, step === 'm' ? count : count * 12);
      },
    )
    .replace(
      /\{\{\s*(title|date|time)\s*\}\}/gi,
      (_whole, name: string) => values[name.toLowerCase() as keyof typeof values],
    );
}
