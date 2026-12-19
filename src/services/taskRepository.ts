import type { TFile } from 'obsidian';
import { isInFolder } from '../core/files';
import type { BrainLayout } from '../core/layout';
import { splitLines } from '../core/tasks/taskBlocks';
import {
  linkDependencies,
  type ClassifiedTask,
  type TaskSourceKind,
} from '../core/tasks/taskFilters';
import { hasTag, isDone, isOpen, removeTag } from '../core/tasks/taskLine';
import { scanTasks } from '../core/tasks/taskScan';
import { templatePaths, type SecondBrainSettings } from '../settings';
import type { NoteStore } from './noteStore';

export interface TaskItem extends ClassifiedTask {
  file: TFile;
  /** 0-based line, and its text when read, to find the task again before editing it. */
  line: number;
  raw: string;
  /** The task this one is nested under, in the same note. */
  parent?: { line: number; description: string };
  subtasks: { open: number; done: number };
}

/** What is kept of a task between sessions: all but the file, found again by its path, and what other notes tell. */
type SavedTask = Omit<TaskItem, 'file' | 'blockedBy' | 'blocking'>;

/** A note's tasks as kept between sessions. */
export interface SavedTasks {
  path: string;
  mtime: number;
  size: number;
  signature: string;
  tasks: SavedTask[];
}

/** Where the tasks read from notes are kept between sessions, e.g. in the device's IndexedDB. */
export interface TaskCacheStore {
  load(): Promise<SavedTasks[]>;
  save(changed: SavedTasks[], removed: string[]): Promise<void>;
}

export type TaskSettings = Pick<
  SecondBrainSettings,
  'taskScope' | 'excludedFolders' | 'taskTag' | 'templates' | 'vocabulary'
>;

/** Excluded paths are folders, or notes named without .md as template settings do. */
const isExcluded = (file: TFile, excluded: string[]) =>
  excluded.some((path) => isInFolder(file.path, path) || file.path === `${path}.md`);

/** Reads tasks from the vault, re-reading only notes that changed since the last time. */
export class TaskRepository {
  private readonly cache = new Map<
    string,
    { mtime: number; size: number; signature: string; tasks: TaskItem[] }
  >();
  /** Notes read, and notes gone, since the cache was last saved. */
  private readonly unsaved = new Set<string>();
  private readonly dropped = new Set<string>();
  /** Counts the notes read, so a list built before a read is never handed out after it. */
  private reads = 0;
  /** The last list handed out, without and with the archive. */
  private last: { reads: number; paths: string[]; tasks: TaskItem[] } | null = null;
  private lastWithArchive: { reads: number; paths: string[]; tasks: TaskItem[] } | null = null;

  constructor(
    private readonly store: NoteStore,
    private readonly layout: BrainLayout,
    private readonly settings: () => TaskSettings,
  ) {}

  /**
   * Every task in scope. While no note changed, this is the very same list as last time, so what callers work out
   * from it, such as sorted lists, can be kept by the list.
   */
  all(): Promise<TaskItem[]> {
    return this.shared(false);
  }

  /**
   * Every task in scope and in the archive, e.g. for the tasks completed this year, some of them in projects archived
   * since. Archived items stay out of every list, so which tasks wait for others is not worked out for these.
   */
  withArchive(): Promise<TaskItem[]> {
    return this.shared(true);
  }

  /** The list being built, for callers that ask while it is, e.g. the dashboard and the status bar on one refresh. */
  private readonly building = new Map<boolean, Promise<TaskItem[]>>();

  private shared(archive: boolean): Promise<TaskItem[]> {
    const pending = this.building.get(archive);
    if (pending) return pending;
    const list = this.collect(archive).finally(() => this.building.delete(archive));
    this.building.set(archive, list);
    return list;
  }

  private async collect(archive: boolean): Promise<TaskItem[]> {
    const excluded = this.excludedPaths();
    const candidates = this.store
      .markdownFiles()
      .filter((file) => this.inScope(file, excluded, true) && this.store.mayHaveTasks(file));
    // Notes gone, or out of scope even with the archive, are forgotten.
    const known = new Set(candidates.map((file) => file.path));
    for (const path of this.cache.keys()) {
      if (known.has(path)) continue;
      this.cache.delete(path);
      this.unsaved.delete(path);
      this.dropped.add(path);
    }
    const files = archive
      ? candidates
      : candidates.filter((file) => !this.layout.placementOf(file.path)?.archived);
    const paths = files.map((file) => file.path);
    // Most notes are unchanged since the last time: their tasks come from the cache without waiting.
    const lists: TaskItem[][] = [];
    const reads: Promise<void>[] = [];
    files.forEach((file, index) => {
      const cached = this.cached(file);
      if (cached) lists[index] = cached;
      else reads.push(this.read(file).then((tasks) => void (lists[index] = tasks)));
    });
    const last = archive ? this.lastWithArchive : this.last;
    if (
      !reads.length &&
      last?.reads === this.reads &&
      last.paths.length === paths.length &&
      last.paths.every((path, index) => path === paths[index])
    )
      return last.tasks;
    await Promise.all(reads);
    const tasks = lists.flat();
    const built = { reads: this.reads, paths, tasks };
    if (archive) this.lastWithArchive = built;
    else {
      // Waiting for a task in another note: worked out from every task, whenever one of them changed.
      linkDependencies(tasks);
      this.last = built;
    }
    return tasks;
  }

  /** Forget cached results, e.g. after the folder settings change what a file is. */
  invalidate(): void {
    this.cache.clear();
    this.last = null;
    this.lastWithArchive = null;
  }

  /**
   * Take back tasks read in an earlier session, so that only notes changed since are read again; a note is read
   * again anyway when its time, size or the settings its tasks depend on differ.
   */
  restore(saved: SavedTasks[]): void {
    for (const { path, mtime, size, signature, tasks } of saved) {
      const file = this.store.file(path);
      if (!file || this.cache.has(path)) continue;
      this.cache.set(path, {
        mtime,
        size,
        signature,
        tasks: tasks.map((task) => ({ ...task, file })),
      });
    }
  }

  /** Keep what was read or dropped since the last time, for the next session. */
  async save(store: TaskCacheStore): Promise<void> {
    const changed: SavedTasks[] = [];
    for (const path of this.unsaved) {
      const entry = this.cache.get(path);
      if (!entry) continue;
      const { mtime, size, signature, tasks } = entry;
      changed.push({
        path,
        mtime,
        size,
        signature,
        tasks: tasks.map(
          ({ file: _file, blockedBy: _blockedBy, blocking: _blocking, ...task }) => task,
        ),
      });
    }
    const removed = [...this.dropped];
    this.unsaved.clear();
    this.dropped.clear();
    if (!changed.length && !removed.length) return;
    try {
      await store.save(changed, removed);
    } catch (error) {
      // Kept for the next try.
      for (const { path } of changed) this.unsaved.add(path);
      for (const path of removed) this.dropped.add(path);
      throw error;
    }
  }

  /** Whether a note had tasks when it was last read, e.g. to notice that its last task was removed. */
  hadTasks(path: string): boolean {
    return (this.cache.get(path)?.tasks.length ?? 0) > 0;
  }

  /**
   * The tasks of one note, e.g. today's daily note, whatever the task scope; none in an excluded note. Asking leaves
   * the list of all() as it is unless the note is part of it and changed: a note without checkboxes is not read, and
   * one outside the scope is read on its own. Which tasks wait for others is as all() last worked it out, so a page
   * asks all() first.
   */
  async inNote(file: TFile): Promise<TaskItem[]> {
    const excluded = this.excludedPaths();
    if (isExcluded(file, excluded) || !this.store.mayHaveTasks(file)) return [];
    if (this.inScope(file, excluded, true)) return this.cached(file) ?? this.read(file);
    return (await this.parse(file)).tasks;
  }

  /** Folders and notes whose checkboxes are not tasks: the user's exclusions and every template. */
  private excludedPaths(): string[] {
    const settings = this.settings();
    return [
      ...settings.excludedFolders,
      // A template path is a note or a folder: what is excluded are the notes it stands for.
      ...Object.values(settings.templates).flatMap((value) =>
        templatePaths(value).flatMap((path) =>
          this.store.templateNotes(path).map((file) => file.path),
        ),
      ),
      ...this.store.templatePaths(),
    ].filter((path): path is string => !!path);
  }

  /** Whether a note's tasks count; archived items stay out of every list, as in Ultimate Brain, unless asked for. */
  private inScope(file: TFile, excluded: string[], archive = false): boolean {
    if (isExcluded(file, excluded)) return false;
    if (this.layout.placementOf(file.path)?.archived) return archive;
    return this.settings().taskScope === 'vault' || this.layout.contains(file.path);
  }

  /** What the cached tasks of a note were read with; a note read under other settings is read again. */
  private signature(file: TFile): string {
    const { taskTag, vocabulary } = this.settings();
    return `${this.sourceKindOf(file)}\n${taskTag}\n${vocabulary.somedayTag}`;
  }

  /** The note's tasks as last read, if the note and the settings they depend on are unchanged since. */
  private cached(file: TFile): TaskItem[] | null {
    const cached = this.cache.get(file.path);
    return cached &&
      cached.mtime === file.stat.mtime &&
      cached.size === file.stat.size &&
      cached.signature === this.signature(file)
      ? cached.tasks
      : null;
  }

  /** A note's tasks, kept for the next time. */
  private async read(file: TFile): Promise<TaskItem[]> {
    const entry = await this.parse(file);
    this.cache.set(file.path, entry);
    this.unsaved.add(file.path);
    this.dropped.delete(file.path);
    this.reads++;
    return entry.tasks;
  }

  private async parse(
    file: TFile,
  ): Promise<{ mtime: number; size: number; signature: string; tasks: TaskItem[] }> {
    const { taskTag: tag, vocabulary } = this.settings();
    const somedayTag = vocabulary.somedayTag;
    const sourceKind = this.sourceKindOf(file);
    const signature = this.signature(file);
    // Taken before reading: a note saved meanwhile then looks changed next time, and is read again.
    const { mtime, size } = file.stat;
    const { lines } = splitLines(await this.store.read(file));
    const allScanned = scanTasks(lines);
    const ancestors = new Map(allScanned.map((task) => [task.line, task.parent]));
    const scanned = allScanned.filter(({ task }) => !tag || hasTag(task.description, tag));
    const tasks = scanned.map(({ line, task }): TaskItem => ({
      ...task,
      description: removeTag(removeTag(task.description, tag), somedayTag),
      someday: hasTag(task.description, somedayTag),
      sourceKind,
      sourcePath: file.path,
      file,
      line,
      raw: lines[line],
      subtasks: { open: 0, done: 0 },
    }));
    const byLine = new Map(tasks.map((task) => [task.line, task]));
    scanned.forEach(({ parent }, index) => {
      while (parent !== undefined && !byLine.has(parent)) parent = ancestors.get(parent);
      const parentTask = parent === undefined ? undefined : byLine.get(parent);
      if (!parentTask) return;
      const task = tasks[index];
      task.parent = { line: parentTask.line, description: parentTask.description };
      if (isOpen(task)) parentTask.subtasks.open++;
      else if (isDone(task)) parentTask.subtasks.done++;
    });
    return { mtime, size, signature, tasks };
  }

  private sourceKindOf(file: TFile): TaskSourceKind {
    if (file.path === this.layout.inboxTaskFile) return 'inbox';
    if (file.path === this.layout.taskFile) return 'list';
    const area = this.layout.placementOf(file.path)?.area;
    return area === 'project' || area === 'goal' ? area : 'note';
  }
}
