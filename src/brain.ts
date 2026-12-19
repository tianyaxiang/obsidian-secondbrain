import type { App, TFile } from 'obsidian';
import { formatPattern, type DateFormatter } from './core/dailyNotes';
import { formatDate } from './core/dates';
import { TypedEventBus } from './core/events';
import { createItemTypes, type ItemType } from './core/itemTypes';
import { BrainLayout } from './core/layout';
import type { ItemKind } from './core/model';
import { dashboardFingerprint } from './core/tasks/taskScan';
import { Archiver } from './services/archiver';
import { BaseFiles } from './services/baseFiles';
import { CaptureService } from './services/captureService';
import { DailyNotes } from './services/dailyNotes';
import { InboxProcessor } from './services/inboxProcessor';
import { ItemCreator } from './services/itemCreator';
import { NoteStore } from './services/noteStore';
import { ParaCatalog } from './services/paraCatalog';
import { PathMigration } from './services/pathMigration';
import { ReminderService } from './services/reminderService';
import { ItemActions } from './services/itemActions';
import { TaskActions } from './services/taskActions';
import { TaskRepository } from './services/taskRepository';
import { Reviews } from './services/reviews';
import { FocusTimer, type FocusState } from './services/focusTimer';
import { UndoManager } from './services/undoManager';
import type { SecondBrainSettings } from './settings';

export interface BrainEvents extends Record<string, unknown> {
  refresh: { reason: 'vault' | 'settings' | 'midnight' | 'manual' };
  'undo-change': { depth: number };
  'focus-change': FocusState | null;
}

/** The services of the Second Brain; each has one responsibility. */
export interface SecondBrain {
  readonly layout: BrainLayout;
  readonly store: NoteStore;
  readonly tasks: TaskRepository;
  readonly taskActions: TaskActions;
  readonly capture: CaptureService;
  readonly creator: ItemCreator;
  readonly catalog: ParaCatalog;
  readonly inbox: InboxProcessor;
  readonly archiver: Archiver;
  readonly items: ItemActions;
  readonly review: Reviews;
  readonly daily: DailyNotes;
  readonly bases: BaseFiles;
  readonly migration: PathMigration;
  readonly reminders: ReminderService;
  readonly undo: UndoManager;
  readonly focus: FocusTimer;
  readonly events: TypedEventBus<BrainEvents>;
  settings(): SecondBrainSettings;
  /** Persist the current settings object and notify subscribers. */
  saveSettings(): Promise<void>;
  /** The kinds of items, with fields and wording from the current vocabulary. */
  itemTypes(): Record<ItemKind, ItemType>;
  today(): string;
  /** Create the brain folders; files inside them appear on first use. */
  ensureFolders(): Promise<void>;
  /** Whether a change to this note can change what the dashboard shows; other edits need no redraw. */
  affects(file: TFile): boolean;
  /**
   * What a change to a note's text means for the dashboard, from its new text: nothing to show, only that it was
   * edited (recent notes come first), or other properties, tasks or daily note text.
   */
  changeOf(file: TFile, text: string): NoteChange;
  /** Drop cached fingerprint and catalog snapshot after a file is deleted. */
  forget(path: string): void;
  /** Move cached fingerprint and drop catalog snapshot after a file is renamed. */
  rename(oldPath: string, newPath: string): void;
}

/** How a note's change shows on the dashboard; see SecondBrain.changeOf. */
export type NoteChange = 'none' | 'edited' | 'content';

export interface BrainOptions {
  clock?: () => Date;
  /** Persist the settings after a service changed them, e.g. the weekly review progress. */
  save?: () => Promise<void>;
  /** Obsidian's moment, for daily note names in the user's format. */
  formatDate?: DateFormatter;
  /** Called when a focus timer finishes counting down. */
  onFocusFinished?: (task: import('./services/taskRepository').TaskItem) => void;
}

/** Composition root: wires the services to the vault and the settings. */
export function createSecondBrain(
  app: App,
  settings: () => SecondBrainSettings,
  options: BrainOptions = {},
): SecondBrain {
  const clock = options.clock ?? (() => new Date());
  const today = () => formatDate(clock());
  const vocabulary = () => settings().vocabulary;
  const itemTypes = () => createItemTypes(vocabulary());
  const layout = new BrainLayout(settings);
  const store = new NoteStore(app, () => settings().taskTag);
  const tasks = new TaskRepository(store, layout, settings);
  const catalog = new ParaCatalog(store, layout, vocabulary, () => settings().templates);
  const bases = new BaseFiles(store, layout, itemTypes, vocabulary);
  const daily = new DailyNotes(
    store,
    clock,
    options.formatDate ?? formatPattern,
    () => settings().dailyFolder,
  );
  const affects = (file: TFile) => {
    if (layout.contains(file.path) || file.path === daily.today()?.path) return true;
    // Elsewhere only tasks count: a note with tasks now, or one whose last task was just removed.
    return (
      settings().taskScope === 'vault' && (store.mayHaveTasks(file) || tasks.hadTasks(file.path))
    );
  };
  // What the dashboard showed of each note changed in this session.
  const fingerprints = new Map<string, string>();
  const events = new TypedEventBus<BrainEvents>();
  const undo = new UndoManager(20, (depth) => events.emit('undo-change', { depth }));
  const focus = new FocusTimer(
    () => settings().focusMinutes,
    (state) => events.emit('focus-change', state),
    options.onFocusFinished,
  );
  return {
    layout,
    store,
    tasks,
    catalog,
    taskActions: new TaskActions(
      store,
      layout,
      today,
      () => vocabulary().tasksHeading,
      () => vocabulary().somedayTag,
    ),
    capture: new CaptureService(
      store,
      layout,
      today,
      () => settings().taskTag,
      () => settings().naturalDates,
      clock,
    ),
    creator: new ItemCreator(store, layout, clock, () => settings().templates),
    inbox: new InboxProcessor(store, layout),
    archiver: new Archiver(store, layout, today),
    items: new ItemActions(store),
    review: new Reviews(tasks, catalog, store, layout, today, settings, options.save),
    daily,
    bases,
    migration: new PathMigration(store, layout, settings, bases, options.save),
    reminders: new ReminderService(() => tasks.all()),
    undo,
    focus,
    events,
    settings,
    async saveSettings() {
      await options.save?.();
      events.emit('refresh', { reason: 'settings' });
    },
    itemTypes,
    today,
    async ensureFolders() {
      for (const folder of layout.allFolders()) await store.ensureFolder(folder);
    },
    affects,
    changeOf(file, text) {
      if (!affects(file)) return 'none';
      // The home page shows the beginning of today's daily note.
      if (file.path === daily.today()?.path) {
        catalog.invalidate();
        return 'content';
      }
      const fingerprint = dashboardFingerprint(text);
      const previous = fingerprints.get(file.path);
      fingerprints.set(file.path, fingerprint);
      if (fingerprint !== previous) {
        catalog.invalidate();
        return 'content';
      }
      // Typing in a note of the brain moves it up the recent notes; elsewhere the edit shows nowhere.
      if (layout.contains(file.path)) {
        catalog.invalidate();
        return 'edited';
      }
      return 'none';
    },
    forget(path) {
      fingerprints.delete(path);
      catalog.invalidate();
    },
    rename(oldPath, newPath) {
      const existing = fingerprints.get(oldPath);
      fingerprints.delete(oldPath);
      if (existing !== undefined) fingerprints.set(newPath, existing);
      catalog.invalidate();
    },
  };
}
