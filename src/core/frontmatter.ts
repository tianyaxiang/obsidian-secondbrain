export type FrontmatterValue = string | string[] | number | boolean | undefined;

function yamlScalar(value: string | number | boolean): string {
  if (typeof value !== 'string') return String(value);
  // Dates stay unquoted so Obsidian shows them as date properties; anything YAML could misread is quoted.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const plain =
    /^[\p{L}\p{N}][\p{L}\p{N} _.\-/]*$/u.test(value) &&
    !/^(?:true|false|null|yes|no|on|off|[\d.]+)$/i.test(value);
  return plain ? value : JSON.stringify(value);
}

/** YAML frontmatter in the layout Obsidian's properties editor writes; empty values are left out. */
export function buildFrontmatter(fields: Record<string, FrontmatterValue>): string {
  const lines = ['---'];
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0))
      continue;
    if (Array.isArray(value))
      lines.push(`${key}:`, ...value.map((item) => `  - ${yamlScalar(item)}`));
    else lines.push(`${key}: ${yamlScalar(value)}`);
  }
  lines.push('---', '');
  return lines.join('\n');
}

/** Link targets of a property holding one [[link]] or a list of them. */
export function linkTargets(value: unknown): string[] {
  const values = Array.isArray(value)
    ? value
    : value === undefined || value === null
      ? []
      : [value];
  return values.flatMap((item) =>
    typeof item === 'string'
      ? Array.from(item.matchAll(/\[\[([^\]|#]+)/g), (match) => match[1].trim())
      : [],
  );
}
