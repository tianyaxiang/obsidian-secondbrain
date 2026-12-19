import { lineNesting, splitLines } from './taskBlocks';
import { parseTaskLine, type ParsedTask } from './taskLine';

export interface ScannedTask {
  /** 0-based line of the task. */
  line: number;
  task: ParsedTask;
  /** Line of the task this one is a sub-task of. */
  parent?: number;
}

const FENCE = /^(?:[ \t]*>)*[ \t]*(`{3,}|~{3,})/;
const LIST_ITEM = /^(?:[ \t]*>)*[ \t]*(?:[-*+]|\d+[.)])[ \t]/;
const HEADING = /^(?:[ \t]*>)*[ \t]*#{1,6}\s/;

/** Where the note body starts, after YAML frontmatter. */
function bodyStart(lines: string[]): number {
  if (lines[0]?.trim() !== '---') return 0;
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  return end > 0 ? end + 1 : 0;
}

/**
 * The parts of a note the dashboard shows: its properties, and its tasks with the task each is nested under. Two
 * versions of a note with the same fingerprint differ only in text the dashboard does not show, e.g. a paragraph
 * being typed, even above the tasks.
 */
export function dashboardFingerprint(text: string): string {
  const { lines } = splitLines(text);
  const tasks = scanTasks(lines);
  // Parents by their place among the tasks, not by line, which changes whenever a line is added above.
  const order = new Map(tasks.map((task, index) => [task.line, index]));
  return [
    ...lines.slice(0, bodyStart(lines)),
    ...tasks.map(
      ({ line, parent }) => `${parent === undefined ? '' : order.get(parent)}|${lines[line]}`,
    ),
  ].join('\n');
}

/**
 * Every task of a note with the task it is nested under, also inside blockquotes and callouts.
 * Frontmatter and code blocks are skipped, as Obsidian's metadata cache does.
 */
export function scanTasks(lines: string[]): ScannedTask[] {
  const tasks: ScannedTask[] = [];
  // The list items enclosing the current line, innermost last.
  const open: { quotes: number; width: number; line: number; task: boolean }[] = [];
  let fence: { marker: string; quotes: number } | null = null;
  for (let index = bodyStart(lines); index < lines.length; index++) {
    const line = lines[index];
    const marker = FENCE.exec(line)?.[1];
    const nesting = lineNesting(line);
    // Ending a blockquote also ends its fenced code block, even when its closing fence was omitted.
    if (fence && nesting.quotes < fence.quotes) fence = null;
    if (fence !== null) {
      const trailing = marker ? line.slice(line.indexOf(marker) + marker.length).trim() : '';
      if (
        marker &&
        marker[0] === fence.marker[0] &&
        marker.length >= fence.marker.length &&
        !trailing
      )
        fence = null;
      continue;
    }
    if (marker) {
      fence = { marker, quotes: nesting.quotes };
      continue;
    }
    if (nesting.blank) continue;
    if (!LIST_ITEM.test(line)) {
      // A heading or an unindented paragraph ends the lists above it; indented text continues an item.
      if (HEADING.test(line) || nesting.width === 0) open.length = 0;
      continue;
    }
    while (open.length) {
      const last = open[open.length - 1];
      if (last.quotes === nesting.quotes && last.width < nesting.width) break;
      open.pop();
    }
    const parent = [...open].reverse().find((item) => item.task);
    const task = parseTaskLine(line);
    open.push({ quotes: nesting.quotes, width: nesting.width, line: index, task: !!task });
    if (task) tasks.push({ line: index, task, parent: parent?.line });
  }
  return tasks;
}

const HEADING_TEXT = /^#{1,6}\s+(.*?)\s*#*\s*$/;

/**
 * For each line of a note, the heading it is under: the text of the nearest heading above it, or '' above the first
 * one. Headings in frontmatter or code blocks do not count, e.g. to group a project's tasks by its sections.
 */
export function headingsOf(lines: string[]): string[] {
  const headings: string[] = [];
  let current = '';
  let fence: string | null = null;
  const start = bodyStart(lines);
  lines.forEach((line, index) => {
    if (index >= start) {
      const marker = /^[ \t]*(`{3,}|~{3,})/.exec(line)?.[1];
      if (fence !== null) {
        if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      } else if (marker) fence = marker;
      else current = HEADING_TEXT.exec(line)?.[1] ?? current;
    }
    headings.push(current);
  });
  return headings;
}
