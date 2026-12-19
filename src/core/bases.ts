/** Files that Obsidian's core Bases plugin opens as tables: YAML with filters, column names and views. */

export interface BaseColumn {
  /** A note property such as status, or a file property such as file.name. */
  property: string;
  label: string;
}

export interface BaseView {
  name: string;
  /** An expression that narrows this view, e.g. status == "Doing". */
  filter?: string;
  sort?: { property: string; direction: 'ASC' | 'DESC' };
  groupBy?: string;
}

export interface BaseSpec {
  /** Expressions every file of the base meets. */
  filters: string[];
  columns: BaseColumn[];
  views: BaseView[];
}

/** A string literal of the Bases expression language, e.g. a folder name. */
export const expressionString = (text: string) => JSON.stringify(text);

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** How a folder name reads in a base's YAML, depending on how the line around the expression is quoted. */
const ENCODINGS: ((path: string) => string)[] = [
  // A plain YAML scalar, as Obsidian writes simple filters.
  (path) => expressionString(path),
  // A single-quoted YAML string, as this plugin writes filters.
  (path) => expressionString(path).replace(/'/g, "''"),
  // A double-quoted YAML string, whose quotes and backslashes are escaped once more.
  (path) => JSON.stringify(expressionString(path)).slice(1, -1),
];

/** A base's text with folder filters on a moved folder, or on folders inside it, pointing to where it went. */
export function retargetBase(text: string, from: string, to: string): string {
  const seen = new Set<string>();
  let result = text;
  for (const encode of ENCODINGS) {
    const [old, next] = [encode(from), encode(to)];
    if (seen.has(old)) continue;
    seen.add(old);
    // The name without its closing quote, followed by that quote or by a slash to a folder inside.
    const close = old.endsWith('\\"') ? '\\"' : '"';
    const [oldOpen, nextOpen] = [old.slice(0, -close.length), next.slice(0, -close.length)];
    const filter = new RegExp(
      `file\\.inFolder\\(${escapeRegExp(oldOpen)}(?=${escapeRegExp(close)}\\)|/)`,
      'g',
    );
    result = result.replace(filter, () => `file.inFolder(${nextOpen}`);
  }
  return result;
}

/** Expressions contain quotes and may start with "!", so they are always quoted in YAML. */
const quoted = (text: string) => `'${text.replace(/'/g, "''")}'`;

/** Names stay readable; anything YAML could misread is quoted. */
function scalar(text: string): string {
  return /^[\p{L}\p{N}][\p{L}\p{N} _.\-/]*$/u.test(text) &&
    !/^(?:true|false|null|yes|no|on|off|[\d.]+)$/i.test(text)
    ? text
    : JSON.stringify(text);
}

/** Bases' own key for a column: file.name stays, a note property becomes note.status. */
const qualified = (property: string) =>
  /^(?:file|note|formula)\./.test(property) ? property : `note.${property}`;

export function baseYaml(spec: BaseSpec): string {
  const lines = ['filters:', '  and:', ...spec.filters.map((filter) => `    - ${quoted(filter)}`)];
  lines.push('properties:');
  for (const column of spec.columns)
    lines.push(`  ${qualified(column.property)}:`, `    displayName: ${scalar(column.label)}`);
  lines.push('views:');
  for (const view of spec.views) {
    lines.push('  - type: table', `    name: ${scalar(view.name)}`);
    if (view.filter) lines.push('    filters:', '      and:', `        - ${quoted(view.filter)}`);
    if (view.groupBy)
      lines.push(
        '    groupBy:',
        `      property: ${qualified(view.groupBy)}`,
        '      direction: ASC',
      );
    lines.push('    order:', ...spec.columns.map((column) => `      - ${column.property}`));
    if (view.sort)
      lines.push(
        '    sort:',
        `      - property: ${view.sort.property}`,
        `        direction: ${view.sort.direction}`,
      );
  }
  return `${lines.join('\n')}\n`;
}
