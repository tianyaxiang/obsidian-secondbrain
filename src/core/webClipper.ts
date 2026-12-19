/** A template of Obsidian Web Clipper, in the format its Import accepts (schema 0.1.0). */
export interface WebClipperTemplate {
  schemaVersion: string;
  name: string;
  behavior: 'create';
  noteContentFormat: string;
  properties: { name: string; value: string; type: 'text' | 'date' }[];
  triggers: string[];
  noteNameFormat: string;
  path: string;
}

/**
 * Clipped pages become inbox notes with their type, address and dates, processed like any captured idea.
 * Dates use the YYYY-MM-DD form the plugin writes, e.g. for the project timeline after processing.
 */
export function webClipperTemplate(
  name: string,
  inboxFolder: string,
  clipType: string,
): WebClipperTemplate {
  return {
    schemaVersion: '0.1.0',
    name,
    behavior: 'create',
    noteContentFormat: '{{content}}',
    properties: [
      { name: 'type', value: clipType, type: 'text' },
      { name: 'source', value: '{{url}}', type: 'text' },
      { name: 'author', value: '{{author}}', type: 'text' },
      { name: 'published', value: '{{published|date:"YYYY-MM-DD"}}', type: 'date' },
      { name: 'created', value: '{{date|date:"YYYY-MM-DD"}}', type: 'date' },
      { name: 'description', value: '{{description}}', type: 'text' },
    ],
    triggers: [],
    noteNameFormat: '{{title}}',
    // Vault paths use forward slashes on every system.
    path: inboxFolder,
  };
}
