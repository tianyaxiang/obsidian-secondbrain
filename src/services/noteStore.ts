import { TFile, TFolder, type App, type ListItemCache, type TAbstractFile } from 'obsidian';
import { DEFAULT_DAILY_FORMAT } from '../core/dailyNotes';
import {
  isInFolder,
  joinPath,
  normalizeVaultPath,
  parentFolder,
  safeFileName,
  uniquePath,
} from '../core/files';
import { joinLines, splitLines } from '../core/tasks/taskBlocks';
import { getCommunityPlugin, getCorePluginOptions } from '../platform/obsidianInternals';
import { t } from '../i18n';

/** How the daily notes plugin names and fills a day's note. */
export interface DailyNoteSettings {
  folder: string;
  /** A moment.js pattern such as YYYY-MM-DD. */
  format: string;
  template: string;
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** Every vault read and write of the plugin, so the other services stay free of file-system details. */
export class NoteStore {
  constructor(
    private readonly app: App,
    private readonly taskTag: () => string = () => '',
  ) {}

  file(path: string): TFile | null {
    const file = this.app.vault.getAbstractFileByPath(path);
    return file instanceof TFile ? file : null;
  }

  markdownFiles(folder?: string): TFile[] {
    const files = this.app.vault.getMarkdownFiles();
    return folder === undefined ? files : files.filter((file) => isInFolder(file.path, folder));
  }

  /** Windows and macOS ignore case, so "Plan.md" and "plan.md" are the same file there. */
  exists(path: string): boolean {
    if (this.app.vault.getAbstractFileByPath(path)) return true;
    const lower = path.toLowerCase();
    return this.app.vault.getAllLoadedFiles().some((file) => file.path.toLowerCase() === lower);
  }

  async ensureFolder(path: string): Promise<void> {
    let current = '';
    for (const part of path.split('/').filter(Boolean)) {
      current = current ? `${current}/${part}` : part;
      const existing = this.app.vault.getAbstractFileByPath(current);
      if (existing instanceof TFolder) continue;
      if (existing) throw new Error(t('error.fileBlocksFolder', { path: current }));
      try {
        await this.app.vault.createFolder(current);
      } catch (error) {
        // Another action may have created it meanwhile.
        if (!(this.app.vault.getAbstractFileByPath(current) instanceof TFolder)) throw error;
      }
    }
  }

  /** Create a note with a safe, unused file name. */
  async createNote(folder: string, title: string, content: string): Promise<TFile> {
    await this.ensureFolder(folder);
    const path = uniquePath(folder, safeFileName(title), (candidate) => this.exists(candidate));
    return this.app.vault.create(path, content);
  }

  /** The note at a fixed path, created with initial content when missing. */
  async ensureFile(path: string, content: string): Promise<TFile> {
    const existing = this.file(path);
    if (existing) return existing;
    await this.ensureFolder(parentFolder(path));
    return this.app.vault.create(path, content);
  }

  read(file: TFile): Promise<string> {
    return this.app.vault.cachedRead(file);
  }

  /** Put back what a note held before an action, unless it changed since the action; e.g. to undo a move. */
  async restore(file: TFile, before: string, after: string): Promise<void> {
    await this.app.vault.process(file, (current) => {
      if (current !== after) throw new Error(t('error.cannotUndo'));
      return before;
    });
  }

  /**
   * Move a note to the trash the user chose in Obsidian, unless it changed since it held `expected`; e.g. to undo
   * creating it.
   */
  async trash(file: TFile, expected: string): Promise<void> {
    if ((await this.read(file)) !== expected) throw new Error(t('error.cannotUndo'));
    await this.app.fileManager.trashFile(file);
  }

  /** Edit a note line by line, keeping Windows (CRLF) line endings. */
  async editLines(file: TFile, edit: (lines: string[]) => string[]): Promise<void> {
    await this.app.vault.process(file, (data) => {
      const text = splitLines(data);
      return joinLines({ ...text, lines: edit(text.lines) });
    });
  }

  /** Move a note into a folder, renamed if a name is given, under a free name; Obsidian updates links to it. */
  async moveTo(file: TFile, folder: string, name?: string): Promise<TFile> {
    const title = name === undefined ? file.basename : safeFileName(name, file.basename);
    if (parentFolder(file.path) === folder && title === file.basename) return file;
    await this.ensureFolder(folder);
    // The note's own name is free for it, e.g. when only the case of a letter changes.
    const own = file.path.toLowerCase();
    const path = uniquePath(
      folder,
      title,
      (candidate) => candidate.toLowerCase() !== own && this.exists(candidate),
    );
    await this.rename(file, path);
    return file;
  }

  /** The files in a folder and its subfolders. */
  filesIn(folder: string): TFile[] {
    return this.app.vault
      .getAllLoadedFiles()
      .filter((file): file is TFile => file instanceof TFile && isInFolder(file.path, folder));
  }

  /**
   * Move everything in a folder to another one, keeping subfolders; returns how many files moved.
   * A new folder outside the old one is a rename; otherwise files move one by one, under free names.
   */
  async moveFolder(from: string, to: string): Promise<number> {
    const folder = this.app.vault.getAbstractFileByPath(from);
    if (!(folder instanceof TFolder) || !from || from === to) return 0;
    const files = this.filesIn(from).filter((file) => !isInFolder(file.path, to));
    if (!this.exists(to) && !isInFolder(to, from)) {
      await this.ensureFolder(parentFolder(to));
      await this.rename(folder, to);
      return files.length;
    }
    // Names taken, in lower case: Windows and macOS see "Plan.md" and "plan.md" as one file. One pass over the
    // vault serves every file moved, instead of one pass per file.
    const taken = new Set(
      this.app.vault.getAllLoadedFiles().map((entry) => entry.path.toLowerCase()),
    );
    for (const file of files) {
      const target = parentFolder(joinPath(to, file.path.slice(from.length + 1)));
      await this.ensureFolder(target);
      const path = uniquePath(
        target,
        file.basename,
        (candidate) => taken.has(candidate.toLowerCase()),
        file.extension,
      );
      taken.delete(file.path.toLowerCase());
      await this.rename(file, path);
      taken.add(path.toLowerCase());
    }
    return files.length;
  }

  /** Move a file to a path that is free. */
  async moveFile(file: TFile, path: string): Promise<void> {
    if (this.exists(path)) throw new Error(t('error.targetExists', { path }));
    await this.ensureFolder(parentFolder(path));
    await this.rename(file, path);
  }

  /** Rename through Obsidian, which updates links; a file another program holds open on Windows gets a clear message. */
  private async rename(file: TAbstractFile, path: string): Promise<void> {
    try {
      await this.app.fileManager.renameFile(file, path);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code === 'EBUSY' || code === 'EPERM')
        throw new Error(
          t('error.fileInUse', { name: file instanceof TFile ? file.basename : file.name }),
        );
      throw error;
    }
  }

  properties(file: TFile): Record<string, unknown> {
    return this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
  }

  async updateProperties(
    file: TFile,
    update: (properties: Record<string, unknown>) => void,
  ): Promise<void> {
    await this.app.fileManager.processFrontMatter(file, update);
  }

  /**
   * Status characters of the tasks not nested under another task, from the metadata cache without reading the file.
   * A project's progress counts these, so a task and its sub-tasks count once.
   */
  topLevelTaskStatuses(file: TFile): string[] {
    const cache = this.app.metadataCache.getFileCache(file);
    const items = cache?.listItems ?? [];
    const tag = this.taskTag().toLowerCase();
    const taggedLines = new Set(
      (cache?.tags ?? [])
        .filter((item) => item.tag.toLowerCase() === tag)
        .map((item) => item.position.start.line),
    );
    const accepted = (item: ListItemCache) =>
      item.task !== undefined && (!tag || taggedLines.has(item.position.start.line));
    const byLine = new Map(items.map((item) => [item.position.start.line, item]));
    // A root item's parent is minus the list's first line, which is 0 for a list at the top of a note;
    // a real parent comes earlier and is indented less.
    const isSubtask = (item: ListItemCache) => {
      let current = item;
      while (current.parent >= 0) {
        const parent = byLine.get(current.parent);
        if (
          !parent ||
          parent.position.start.line >= current.position.start.line ||
          parent.position.start.col >= current.position.start.col
        )
          break;
        if (accepted(parent)) return true;
        current = parent;
      }
      return false;
    };
    return items
      .filter((item) => accepted(item) && !isSubtask(item))
      .map((item) => item.task as string);
  }

  /** Whether a note can hold tasks: it has checkboxes, or quotes and callouts the cache may not look into. */
  mayHaveTasks(file: TFile): boolean {
    const cache = this.app.metadataCache.getFileCache(file);
    return (
      !cache ||
      !!cache.listItems?.some((item) => item.task !== undefined) ||
      !!cache?.sections?.some(
        (section) => section.type === 'blockquote' || section.type === 'callout',
      )
    );
  }

  /**
   * The notes a template path of the settings stands for: the note, or every note of a folder. A name without .md
   * means the folder when there is one, so a note beside a folder of templates is no template by accident.
   */
  templateNotes(path: string): TFile[] {
    const file = this.file(path);
    if (file) return [file];
    const inFolder = this.markdownFiles(path.replace(/\.md$/i, ''));
    if (inFolder.length) return inFolder;
    const note = this.file(`${path}.md`);
    return note ? [note] : [];
  }

  /** Template folders and files of the core Templates and Daily notes plugins, Periodic Notes and Templater; their tasks are not real. */
  templatePaths(): string[] {
    const options = (id: string) => getCorePluginOptions(this.app, id).options;
    const plugin = (id: string) => getCommunityPlugin(this.app, id)?.settings ?? {};
    const candidates = [
      options('templates').folder,
      options('daily-notes').template,
      (plugin('periodic-notes').daily as Record<string, unknown> | undefined)?.template,
      plugin('templater-obsidian').templates_folder,
    ];
    return candidates
      .map((path) => (typeof path === 'string' ? normalizeVaultPath(path) : ''))
      .filter(Boolean);
  }

  /**
   * The settings of daily notes, from Periodic Notes when it keeps them, otherwise from the core Daily notes plugin;
   * null when neither is turned on.
   */
  dailyNoteSettings(): DailyNoteSettings | null {
    const periodic = getCommunityPlugin(this.app, 'periodic-notes')?.settings?.daily as
      Record<string, unknown> | undefined;
    const core = getCorePluginOptions(this.app, 'daily-notes');
    const options = periodic?.enabled === true ? periodic : core.enabled ? core.options : null;
    if (!options) return null;
    return {
      folder: normalizeVaultPath(text(options.folder)),
      format: text(options.format) || DEFAULT_DAILY_FORMAT,
      template: normalizeVaultPath(text(options.template)),
    };
  }

  /**
   * Run Templater's <% %> commands in a note created from a template. Templater does this itself for new notes
   * when its "Trigger Templater on new file creation" is on, so then, or without Templater, nothing happens.
   */
  async runTemplater(file: TFile): Promise<void> {
    const templater = getCommunityPlugin(this.app, 'templater-obsidian');
    if (!templater || templater.settings?.trigger_on_file_creation === true) return;
    await templater.templater?.overwrite_file_commands?.(file);
  }

  /** A [[wiki link]] as Obsidian would write it from sourcePath; properties only recognize wiki links. */
  wikiLink(file: TFile, sourcePath: string): string {
    return `[[${this.app.metadataCache.fileToLinktext(file, sourcePath, true)}]]`;
  }

  resolveLink(linktext: string, sourcePath: string): TFile | null {
    return this.app.metadataCache.getFirstLinkpathDest(linktext, sourcePath);
  }
}
