/**
 * An in-memory stand-in for the parts of the Obsidian API the services use.
 * Like Obsidian it refuses to create a file whose folder is missing or whose name differs only in case.
 */

export class TAbstractFile {
  constructor(path) {
    this.path = path;
  }

  get name() {
    return this.path.slice(this.path.lastIndexOf('/') + 1);
  }
}

export class TFolder extends TAbstractFile {}

export class TFile extends TAbstractFile {
  constructor(path, content, time) {
    super(path);
    this.content = content;
    this.stat = { ctime: time, mtime: time, size: content.length };
  }

  get basename() {
    return this.name.replace(/\.[^.]*$/, '');
  }

  get extension() {
    return this.name.slice(this.name.lastIndexOf('.') + 1);
  }
}

const FRONTMATTER = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

function parseScalar(text) {
  const value = text.trim();
  if (value.startsWith('"')) return JSON.parse(value);
  if (value.startsWith("'")) return value.slice(1, -1);
  return value;
}

/** Enough YAML for properties: scalars and lists of scalars. */
export function parseFrontmatter(content) {
  const match = FRONTMATTER.exec(content);
  if (!match) return undefined;
  const result = {};
  let listKey = null;
  for (const line of match[1].split(/\r?\n/)) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && listKey) {
      result[listKey].push(parseScalar(item[1]));
      continue;
    }
    const pair = /^([^:#\s][^:]*):\s*(.*)$/.exec(line);
    if (!pair) continue;
    listKey = null;
    if (pair[2] === '') {
      listKey = pair[1];
      result[listKey] = [];
    } else {
      result[pair[1]] = parseScalar(pair[2]);
    }
  }
  return result;
}

function serializeFrontmatter(data) {
  const scalar = (value) =>
    /^[\p{L}\p{N}][\p{L}\p{N} _.\-/]*$/u.test(String(value))
      ? String(value)
      : JSON.stringify(value);
  const lines = ['---'];
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value)) lines.push(`${key}:`, ...value.map((item) => `  - ${scalar(item)}`));
    else lines.push(`${key}: ${scalar(value)}`);
  }
  lines.push('---');
  return lines.join('\n');
}

/**
 * List items and sections as Obsidian's metadata cache reports them: fenced code is skipped, items in blockquotes count,
 * and a root item's parent is minus the first line of its list.
 */
function metadata(content) {
  const items = [];
  const sections = [];
  const tags = [];
  const open = [];
  let fenced = false;
  let listStart = 0;
  const frontmatter = FRONTMATTER.exec(content);
  const bodyStart = frontmatter ? frontmatter[0].split(/\r?\n/).length - 1 : 0;
  content
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .forEach((line, index) => {
      if (index < bodyStart) return;
      if (/^(?:\s*>)*\s*(```|~~~)/.test(line)) fenced = !fenced;
      if (fenced) return;
      for (const match of line.matchAll(/(?:^|\s)(#[\p{L}\p{N}_/-]+)/gu)) {
        tags.push({ tag: match[1], position: { start: { line: index } } });
      }
      if (/^\s*>/.test(line))
        sections.push({ type: /^\s*>\s*\[!/.test(line) ? 'callout' : 'blockquote' });
      const match = /^((?:\s*>)*\s*)(?:[-*+]|\d+[.)])\s+(?:\[(.)\])?/.exec(line);
      if (!match) {
        if (line.trim() && !/^\s/.test(line)) open.length = 0;
        return;
      }
      const col = match[1].length;
      while (open.length && open[open.length - 1].col >= col) open.pop();
      if (!open.length)
        listStart =
          items.length && items[items.length - 1].position.start.line === index - 1
            ? listStart
            : index;
      const parent = open.length ? open[open.length - 1].line : -listStart;
      items.push({ task: match[2], parent, position: { start: { line: index, col } } });
      open.push({ col, line: index });
    });
  return { listItems: items, sections, tags };
}

export function createFakeApp(initialFiles = {}) {
  const entries = new Map();
  let clock = 1000;
  const parentOf = (path) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
  const markdownFiles = () =>
    [...entries.values()].filter((file) => file instanceof TFile && file.extension === 'md');

  const vault = {
    getName: () => '测试 Vault',
    getAbstractFileByPath: (path) => entries.get(path) ?? null,
    getAllLoadedFiles: () => [...entries.values()],
    getMarkdownFiles: markdownFiles,
    async createFolder(path) {
      if (entries.has(path)) throw new Error(`Folder already exists: ${path}`);
      entries.set(path, new TFolder(path));
    },
    async create(path, content) {
      if ([...entries.keys()].some((existing) => existing.toLowerCase() === path.toLowerCase())) {
        throw new Error(`File already exists: ${path}`);
      }
      const parent = parentOf(path);
      if (parent && !(entries.get(parent) instanceof TFolder))
        throw new Error(`Folder missing: ${parent}`);
      const file = new TFile(path, content, ++clock);
      entries.set(path, file);
      return file;
    },
    async cachedRead(file) {
      return file.content;
    },
    async process(file, update) {
      file.content = update(file.content);
      file.stat.mtime = ++clock;
      file.stat.size = file.content.length;
      return file.content;
    },
  };

  const metadataCache = {
    getFileCache: (file) => ({
      frontmatter: parseFrontmatter(file.content),
      ...metadata(file.content),
    }),
    fileToLinktext(file) {
      const unique =
        markdownFiles().filter((other) => other.basename === file.basename).length === 1;
      return unique ? file.basename : file.path.replace(/\.md$/, '');
    },
    getFirstLinkpathDest(linkpath) {
      const path = linkpath.replace(/\.md$/, '');
      return (
        markdownFiles().find((file) => file.path.replace(/\.md$/, '') === path) ??
        markdownFiles().find((file) => file.basename === path) ??
        null
      );
    },
  };

  const fileManager = {
    async processFrontMatter(file, update) {
      const data = parseFrontmatter(file.content) ?? {};
      update(data);
      const eol = file.content.includes('\r\n') ? '\r\n' : '\n';
      const bom = file.content.startsWith('\uFEFF') ? '\uFEFF' : '';
      const body = file.content.replace(FRONTMATTER, '').replace(/^\uFEFF/, '');
      file.content = `${bom}${serializeFrontmatter(data).replace(/\n/g, eol)}${eol}${body}`;
      file.stat.mtime = ++clock;
      file.stat.size = file.content.length;
    },
    async trashFile(file) {
      entries.delete(file.path);
    },
    async renameFile(file, path) {
      const parent = parentOf(path);
      if (parent && !(entries.get(parent) instanceof TFolder))
        throw new Error(`Folder missing: ${parent}`);
      if (entries.has(path)) throw new Error(`File already exists: ${path}`);
      // A folder takes everything inside it along, as in Obsidian.
      const moved = [...entries.values()].filter(
        (entry) => entry === file || entry.path.startsWith(`${file.path}/`),
      );
      const from = file.path;
      for (const entry of moved) entries.delete(entry.path);
      for (const entry of moved) {
        entry.path = path + entry.path.slice(from.length);
        entries.set(entry.path, entry);
      }
    },
  };

  const app = { vault, metadataCache, fileManager };
  const add = async (path, content) => {
    const parts = parentOf(path).split('/').filter(Boolean);
    for (let index = 1; index <= parts.length; index++) {
      const folder = parts.slice(0, index).join('/');
      if (!entries.has(folder)) entries.set(folder, new TFolder(folder));
    }
    return vault.create(path, content);
  };
  return {
    app,
    obsidian: { TFile, TFolder, TAbstractFile },
    entries,
    add,
    file: (path) => entries.get(path),
    async seed() {
      for (const [path, content] of Object.entries(initialFiles)) await add(path, content);
    },
  };
}
