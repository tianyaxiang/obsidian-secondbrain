/** Line-level edits of Markdown text that keep the file's line endings (Windows files use CRLF). */

export interface TextLines {
  lines: string[];
  eol: string;
  bom?: boolean;
}

export function splitLines(text: string): TextLines {
  return {
    lines: text.replace(/^\uFEFF/, '').split(/\r?\n/),
    eol: text.includes('\r\n') ? '\r\n' : '\n',
    bom: text.startsWith('\uFEFF'),
  };
}

export function joinLines({ lines, eol, bom }: TextLines): string {
  return `${bom ? '\uFEFF' : ''}${lines.join(eol)}`;
}

/** Where a line is now: where it was read, or the nearest identical line after edits above it; -1 if it changed. */
export function locateLine(lines: string[], index: number, raw: string): number {
  if (lines[index] === raw) return index;
  let best = -1;
  lines.forEach((line, position) => {
    if (line === raw && (best < 0 || Math.abs(position - index) < Math.abs(best - index)))
      best = position;
  });
  return best;
}

/** Where a run of lines is now, as `locateLine` finds one line: where it was, or the nearest identical run. */
export function locateBlock(lines: string[], index: number, block: string[]): number {
  const startsAt = (start: number) => block.every((line, offset) => lines[start + offset] === line);
  if (startsAt(index)) return index;
  let best = -1;
  for (let start = 0; start + block.length <= lines.length; start++) {
    if (startsAt(start) && (best < 0 || Math.abs(start - index) < Math.abs(best - index)))
      best = start;
  }
  return best;
}

const QUOTE_PREFIX = /^(?:[ \t]*>)*/;

/** Where a line sits: inside how many blockquote or callout levels, and how far indented within them. */
export function lineNesting(line: string): { quotes: number; width: number; blank: boolean } {
  const quote = QUOTE_PREFIX.exec(line)![0];
  const rest = line.slice(quote.length);
  return {
    quotes: (quote.match(/>/g) ?? []).length,
    width: /^\s*/.exec(rest)![0].replace(/\t/g, '    ').length,
    blank: rest.trim() === '',
  };
}

/** A list item with the more-indented lines under it (sub-tasks and details), as [start, end); also inside callouts. */
export function blockRange(lines: string[], index: number): [number, number] {
  const base = lineNesting(lines[index]);
  let end = index + 1;
  for (let cursor = end; cursor < lines.length; cursor++) {
    const rest = stripQuotes(lines[cursor], base.quotes);
    if (rest === null) break;
    if (!rest.trim()) continue;
    const width = /^[ \t]*/.exec(rest)![0].replace(/\t/g, '    ').length;
    if (width <= base.width) break;
    end = cursor + 1;
  }
  return [index, end];
}

/** Remove only the enclosing quotes; quotes nested inside the item remain part of its content. */
function stripQuotes(line: string, depth: number): string | null {
  let rest = line;
  for (let level = 0; level < depth; level++) {
    const quote = /^[ \t]*>/.exec(rest);
    if (!quote) return null;
    rest = rest.slice(quote[0].length);
  }
  return rest;
}

/** Remove the block's own indentation and quote markers so it can be filed at the top level of another section. */
export function dedent(block: string[]): string[] {
  const depth = lineNesting(block[0] ?? '').quotes;
  const unquote = (line: string) => stripQuotes(line, depth) ?? line;
  const prefix = /^\s*/.exec(unquote(block[0] ?? ''))![0];
  return block.map((line) => {
    const rest = unquote(line);
    return rest.startsWith(prefix) ? rest.slice(prefix.length) : rest.trimStart();
  });
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;
const headingLevel = (line: string) => HEADING.exec(line)?.[1].length ?? Infinity;

/** A list placed after a paragraph, heading or comment gets a blank line before it; after another list item it continues that list. */
const separatorBefore = (previous: string | undefined) =>
  previous !== undefined && previous.trim() !== '' && !LIST_ITEM.test(previous) ? [''] : [];

/** Append lines at the end of a note, after any trailing blank lines, ending with a newline. */
export function appendBlock(lines: string[], block: string[]): string[] {
  const result = [...lines];
  while (result.length && result[result.length - 1].trim() === '') result.pop();
  return [...result, ...separatorBefore(result[result.length - 1]), ...block, ''];
}

/** Append lines at the end of the section under a heading, adding the heading at the end of the note when missing. */
export function insertUnderHeading(lines: string[], heading: string, block: string[]): string[] {
  const start = lines.findIndex((line) => HEADING.exec(line)?.[2] === heading);
  if (start < 0) return appendBlock(lines, [`## ${heading}`, '', ...block]);
  const level = headingLevel(lines[start]);
  let end = start + 1;
  while (end < lines.length && headingLevel(lines[end]) > level) end++;
  let insertAt = end;
  while (insertAt > start + 1 && lines[insertAt - 1].trim() === '') insertAt--;
  // Keep a blank line before the next heading too.
  const tail = insertAt === end && end < lines.length ? [''] : [];
  const result = [...lines];
  result.splice(insertAt, 0, ...separatorBefore(lines[insertAt - 1]), ...block, ...tail);
  return result;
}
