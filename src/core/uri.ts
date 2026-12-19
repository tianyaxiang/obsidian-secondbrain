import { isValidDate } from './dates';
import { naturalDate } from './naturalDates';

/** The action of the plugin's links: obsidian://secondbrain?… */
export const URI_ACTION = 'secondbrain';

/** Something to put into the inbox: a task, or an idea that becomes an inbox note. */
export interface CaptureInput {
  kind: 'task' | 'note';
  text: string;
  myDay: boolean;
  due?: string;
  /** For ideas: a title instead of the first line, and the address the text comes from. */
  title?: string;
  source?: string;
}

export type UriRequest =
  | { type: 'capture'; input: CaptureInput }
  /** Too little to capture without asking, e.g. no text or a date that cannot be read: the capture dialog opens with it. */
  | { type: 'dialog'; input: Partial<CaptureInput> }
  | { type: 'open'; page: string; state?: string };

const YES = /^(?:1|true|yes|on)$/i;

/**
 * What a link asks for; Obsidian has already decoded its parameters.
 *   obsidian://secondbrain?text=买牛奶&due=明天                a task due tomorrow
 *   obsidian://secondbrain?kind=note&url=https://…&title=…   an idea with its source
 *   obsidian://secondbrain?page=tasks&state=today            the My Day list
 */
export function parseUri(params: Record<string, string | undefined>, today: string): UriRequest {
  const value = (...names: string[]) =>
    names.map((name) => params[name]?.trim()).find((text) => !!text);
  const source = value('url', 'source');
  const text = value('text', 'content') ?? source ?? '';
  const page = value('page');
  if (page && !text) return { type: 'open', page, state: value('state') };

  // A shared address is kept as an idea, with the page it came from.
  const kindParam = value('kind');
  const kind = kindParam
    ? /^(?:note|idea)$/i.test(kindParam)
      ? 'note'
      : 'task'
    : source
      ? 'note'
      : 'task';
  const input: Partial<CaptureInput> = {
    kind,
    text,
    myDay: YES.test(value('myday', 'myDay') ?? ''),
  };
  if (kind === 'note') {
    input.title = value('title');
    input.source = source;
  }
  // Only tasks have dates.
  const dueParam = kind === 'task' ? value('due') : undefined;
  const due = dueParam && (isValidDate(dueParam) ? dueParam : naturalDate(dueParam, today));
  if (due) input.due = due;
  if (!text || (dueParam && !due)) return { type: 'dialog', input };
  return { type: 'capture', input: input as CaptureInput };
}

/** A link that captures into this vault; the text, or other values, are appended by whoever opens it. */
export function captureUri(vault: string, params: Record<string, string>): string {
  const query = Object.entries({ vault, ...params })
    // Obsidian decodes %20 but not +, so spaces are encoded the long way.
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join('&');
  return `obsidian://${URI_ACTION}?${query}`;
}
