import { isInFolder, normalizeVaultPath } from './core/files';
import type { FolderSettings } from './core/layout';
import { ITEM_KINDS, type ItemKind } from './core/model';
import {
  DEFAULT_VOCABULARY,
  normalizeList,
  normalizeTag,
  normalizeVocabulary,
  type Vocabulary,
} from './core/vocabulary';
import type { Language, LanguageSetting } from './i18n';
import type { Priority } from './core/tasks/taskLine';

export type TaskScope = 'vault' | 'brain';

export interface SavedTaskView {
  id: string;
  name: string;
  filterId: string;
  query?: string;
  priority?: Priority | '';
  project?: string;
  area?: string;
  tag?: string;
  onlyBlocked?: boolean;
  onlyReminder?: boolean;
  sort?: string;
}

export interface SecondBrainSettings extends FolderSettings {
  language: LanguageSetting;
  /** Language of the default folder names and vocabulary, fixed when the plugin first runs. */
  contentLanguage: Language;
  openOnStartup: boolean;
  /** Whether the user has completed or dismissed the onboarding setup wizard. */
  onboardingDismissed: boolean;
  /** Show a contextual progress/dashboard header inside project, goal, and person notes. */
  showNoteHeader: boolean;
  /** Default focus timer length in minutes. */
  focusMinutes: number;
  /** Gentle overload warning threshold for open tasks in My Day (0 disables). */
  dailyTaskLimit: number;
  /** Saved custom task filter views. */
  savedTaskViews: SavedTaskView[];
  /** Custom manual task ordering keys per list (e.g. "today"). */
  taskOrder: Record<string, string[]>;
  /** Collect tasks from the whole vault (daily notes included) or only from the brain folders. */
  taskScope: TaskScope;
  /** Folders whose notes never count, besides the template folders found automatically. */
  excludedFolders: string[];
  /** Like the Tasks plugin's global filter: only checkboxes with this tag are tasks; empty means all. */
  taskTag: string;
  upcomingDays: number;
  /** Read "tomorrow", "next Friday" or "10月30日" in captured tasks as the due date. */
  naturalDates: boolean;
  vocabulary: Vocabulary;
  /**
   * Templates for new items, by kind: notes, or folders whose notes are all templates; the first is the default.
   * None uses the built-in template.
   */
  templates: Partial<Record<ItemKind, string[]>>;
  /** Steps of reviews that are done, by the key of the review: 2026-W44 for a week, 2026-10 for a month, 2026. */
  reviewProgress: Record<string, string[]>;
  /** The sections of the home page: their order, and those left out; sections not listed follow in their own order. */
  home: { order: string[]; hidden: string[] };
}

const FOLDER_NAMES: Record<Language, Record<keyof FolderSettings, string>> = {
  zh: {
    inboxFolder: '第二大脑/收件箱',
    projectsFolder: '第二大脑/项目',
    goalsFolder: '第二大脑/目标',
    areasFolder: '第二大脑/领域',
    resourcesFolder: '第二大脑/资源',
    peopleFolder: '第二大脑/人员',
    notesFolder: '第二大脑/笔记',
    dailyFolder: '第二大脑/日记',
    archiveFolder: '第二大脑/归档',
    inboxTaskFile: '第二大脑/收件箱/任务收件箱.md',
    taskFile: '第二大脑/任务.md',
  },
  en: {
    inboxFolder: 'Second Brain/Inbox',
    projectsFolder: 'Second Brain/Projects',
    goalsFolder: 'Second Brain/Goals',
    areasFolder: 'Second Brain/Areas',
    resourcesFolder: 'Second Brain/Resources',
    peopleFolder: 'Second Brain/People',
    notesFolder: 'Second Brain/Notes',
    dailyFolder: 'Second Brain/Journal',
    archiveFolder: 'Second Brain/Archive',
    inboxTaskFile: 'Second Brain/Inbox/Inbox Tasks.md',
    taskFile: 'Second Brain/Tasks.md',
  },
};

export const FOLDER_KEYS = [
  'inboxFolder',
  'projectsFolder',
  'goalsFolder',
  'areasFolder',
  'resourcesFolder',
  'peopleFolder',
  'notesFolder',
  'dailyFolder',
  'archiveFolder',
] as const;
export const FILE_KEYS = ['inboxTaskFile', 'taskFile'] as const;
export type PathKey = (typeof FOLDER_KEYS)[number] | (typeof FILE_KEYS)[number];
export const isFileKey = (key: PathKey) => (FILE_KEYS as readonly string[]).includes(key);

/**
 * After a folder moved, settings that pointed inside it point to where it went, e.g. the inbox task list
 * inside a moved inbox. `moved` is the setting that already holds the new place. Returns whether any changed.
 */
export function followMovedFolder(
  settings: SecondBrainSettings,
  from: string,
  to: string,
  moved: PathKey,
): boolean {
  // Files already in the new folder stayed where they were.
  const follow = (path: string) =>
    from && isInFolder(path, from) && !isInFolder(path, to) ? to + path.slice(from.length) : path;
  let changed = false;
  for (const key of [...FOLDER_KEYS, ...FILE_KEYS]) {
    if (key === moved || follow(settings[key]) === settings[key]) continue;
    settings[key] = follow(settings[key]);
    changed = true;
  }
  for (const [kind, value] of Object.entries(settings.templates) as [ItemKind, unknown][]) {
    const paths = templatePaths(value);
    const followed = paths.map(follow);
    if (followed.every((path, index) => path === paths[index])) continue;
    settings.templates[kind] = followed;
    changed = true;
  }
  const excluded = settings.excludedFolders.map(follow);
  if (excluded.some((path, index) => path !== settings.excludedFolders[index])) {
    settings.excludedFolders = excluded;
    changed = true;
  }
  return changed;
}

/** The template paths of a kind; settings of earlier versions held a single one. */
export function templatePaths(value: unknown): string[] {
  const values = Array.isArray(value) ? value : [value];
  return [
    ...new Set(
      values
        .filter((path): path is string => typeof path === 'string')
        .map(normalizeVaultPath)
        .filter(Boolean),
    ),
  ];
}

export function defaultSettings(language: Language): SecondBrainSettings {
  return {
    ...FOLDER_NAMES[language],
    language: 'auto',
    contentLanguage: language,
    openOnStartup: false,
    onboardingDismissed: false,
    showNoteHeader: true,
    focusMinutes: 25,
    dailyTaskLimit: 8,
    savedTaskViews: [],
    taskOrder: {},
    taskScope: 'vault',
    excludedFolders: [],
    taskTag: '',
    upcomingDays: 7,
    naturalDates: true,
    vocabulary: {
      ...DEFAULT_VOCABULARY[language],
      projectStatuses: [...DEFAULT_VOCABULARY[language].projectStatuses],
      noteTypes: [...DEFAULT_VOCABULARY[language].noteTypes],
    },
    templates: {},
    reviewProgress: {},
    home: { order: [], hidden: [] },
  };
}

/** Folders typed with Windows backslashes become vault paths; the vault root is refused because every note would match it. */
export function folderSetting(value: unknown, fallback: string): string {
  const path = typeof value === 'string' ? normalizeVaultPath(value) : '';
  return path || fallback;
}

export function fileSetting(value: unknown, fallback: string): string {
  const path = folderSetting(value, fallback);
  return /\.md$/i.test(path) ? path : `${path}.md`;
}

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const isLanguage = (value: unknown): value is Language => value === 'zh' || value === 'en';

/** The key of a week's, a month's or a year's review: 2026-W44, 2026-10, 2026. */
const REVIEW_KEY = /^\d{4}(?:-W\d{2}|-\d{2})?$/;

/** Review progress by review; before monthly and yearly reviews only this week's was kept, as { week, done }. */
function reviewProgress(value: unknown): Record<string, string[]> {
  const saved = record(value);
  if (typeof saved.week === 'string' && Array.isArray(saved.done))
    return saved.week ? { [saved.week]: normalizeList(saved.done, []) } : {};
  return Object.fromEntries(
    Object.entries(saved)
      .filter(([key, done]) => REVIEW_KEY.test(key) && Array.isArray(done))
      .map(([key, done]) => [key, normalizeList(done, [])]),
  );
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

/**
 * Restore older or hand-edited settings without sharing mutable defaults.
 * Missing values come from the defaults of the language the plugin first ran in: `language` on the first run,
 * Chinese for settings saved before the plugin spoke English.
 */
export function normalizeSettings(raw: unknown, language: Language): SecondBrainSettings {
  const saved = record(raw);
  const firstRun = Object.keys(saved).length === 0;
  const contentLanguage = isLanguage(saved.contentLanguage)
    ? saved.contentLanguage
    : firstRun
      ? language
      : 'zh';
  const defaults = defaultSettings(contentLanguage);
  const settings: SecondBrainSettings = { ...defaults };
  for (const key of FOLDER_KEYS) settings[key] = folderSetting(saved[key], defaults[key]);
  for (const key of FILE_KEYS) settings[key] = fileSetting(saved[key], defaults[key]);
  settings.language = isLanguage(saved.language) ? saved.language : 'auto';
  settings.openOnStartup = saved.openOnStartup === true;
  settings.onboardingDismissed = saved.onboardingDismissed === true;
  settings.showNoteHeader = saved.showNoteHeader !== false;
  settings.focusMinutes =
    typeof saved.focusMinutes === 'number' && Number.isFinite(saved.focusMinutes)
      ? Math.min(180, Math.max(1, Math.round(saved.focusMinutes)))
      : defaults.focusMinutes;
  settings.dailyTaskLimit =
    typeof saved.dailyTaskLimit === 'number' && Number.isFinite(saved.dailyTaskLimit)
      ? Math.min(50, Math.max(0, Math.round(saved.dailyTaskLimit)))
      : defaults.dailyTaskLimit;
  settings.savedTaskViews = Array.isArray(saved.savedTaskViews)
    ? saved.savedTaskViews.filter(
        (view): view is SavedTaskView =>
          !!view &&
          typeof view === 'object' &&
          typeof (view as SavedTaskView).id === 'string' &&
          typeof (view as SavedTaskView).name === 'string' &&
          typeof (view as SavedTaskView).filterId === 'string',
      )
    : [];
  const rawOrder = record(saved.taskOrder);
  settings.taskOrder = Object.fromEntries(
    Object.entries(rawOrder)
      .map(([key, value]): [string, string[]] => [key, strings(value)])
      .filter(([, value]) => value.length > 0),
  );
  settings.taskScope = saved.taskScope === 'brain' ? 'brain' : 'vault';
  settings.excludedFolders = normalizeList(saved.excludedFolders, [])
    .map(normalizeVaultPath)
    .filter(Boolean);
  settings.taskTag = normalizeTag(saved.taskTag);
  settings.upcomingDays =
    typeof saved.upcomingDays === 'number' && Number.isFinite(saved.upcomingDays)
      ? Math.min(30, Math.max(1, Math.round(saved.upcomingDays)))
      : defaults.upcomingDays;
  settings.naturalDates = saved.naturalDates !== false;
  settings.vocabulary = normalizeVocabulary(saved.vocabulary, defaults.vocabulary);
  settings.templates = Object.fromEntries(
    Object.entries(record(saved.templates))
      .filter(([kind]) => ITEM_KINDS.includes(kind as ItemKind))
      .map(([kind, value]): [string, string[]] => [kind, templatePaths(value)])
      .filter(([, paths]) => paths.length),
  );
  settings.reviewProgress = reviewProgress(saved.reviewProgress);
  const home = record(saved.home);
  settings.home = { order: strings(home.order), hidden: strings(home.hidden) };
  return settings;
}
