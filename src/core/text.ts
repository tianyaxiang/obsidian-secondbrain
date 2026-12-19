import { getLanguage } from '../i18n';
import { withoutReminder } from './tasks/reminders';

const COLLATORS = {
  zh: new Intl.Collator('zh-Hans-CN'),
  en: new Intl.Collator('en', { numeric: true }),
};

/** Sorts names as readers of the interface language expect, e.g. Chinese by pinyin. */
export function collator(): Intl.Collator {
  return COLLATORS[getLanguage()];
}

/** Visible text of Markdown: wiki links and links reduced to their labels, without a task's reminder. */
export function displayText(markdown: string): string {
  return withoutReminder(
    markdown
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
      .replace(/\[\[([^\]]+)\]\]/g, (_whole, target: string) =>
        target.split('/').pop()!.replace('#', ' › '),
      )
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'),
  );
}

/** The first line of captured text, short enough for a note title. */
export function titleFromText(text: string, maxLength = 40): string {
  const firstLine = text
    .trim()
    .split(/\r?\n/)[0]
    .replace(/^#+\s*/, '')
    .trim();
  const characters = Array.from(firstLine);
  return characters.length > maxLength ? `${characters.slice(0, maxLength).join('')}…` : firstLine;
}

/** The text with a capital first letter, e.g. an English label shown on its own; Chinese stays as it is. */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Text without its #tags, e.g. a task that becomes the name of a project. */
export function withoutTags(text: string): string {
  return text
    .replace(/(^|\s)#[^\s#]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
