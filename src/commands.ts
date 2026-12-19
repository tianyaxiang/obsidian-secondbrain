import type { App, Editor, MarkdownFileInfo } from 'obsidian';
import type { SecondBrain } from './brain';
import { ITEM_KINDS, kindLabel, type ItemKind } from './core/model';
import { hasTag, parseTaskLine, type ParsedTask } from './core/tasks/taskLine';
import { t, type MessageKey } from './i18n';
import type { Workflows } from './workflows';

/** What commands need from the plugin. */
export interface CommandHost {
  readonly app: App;
  readonly brain: SecondBrain;
  readonly workflows: Workflows;
  addCommand: import('obsidian').Plugin['addCommand'];
}

/** A command palette entry. Add one to the list to add a command. */
export interface CommandSpec {
  id: string;
  readonly name: string;
  /** Whether the command applies now; Obsidian hides it otherwise. */
  available?(host: CommandHost): boolean;
  run?(host: CommandHost): unknown;
  /** A command on the line under the editor's cursor. */
  editor?(host: CommandHost, editor: Editor, checking: boolean, view?: MarkdownFileInfo): boolean;
}

/**
 * An action on the task under the editor's cursor: a command, and an entry of the editor's menu on a task line. Add
 * one to the list to offer both.
 */
export interface TaskLineAction {
  id: string;
  /** Its name in the command palette. */
  readonly name: string;
  readonly icon: string;
  /** Its entry in the editor's menu, which can say what it does to this task. */
  menuTitle(task: ParsedTask, host: CommandHost): string;
  run(host: CommandHost, editor: Editor, line: number, view?: MarkdownFileInfo): void;
}

const activeFile = (host: CommandHost) => host.app.workspace.getActiveFile();

const plannedForToday = (task: ParsedTask, host: CommandHost) =>
  !hasTag(task.description, host.brain.settings().vocabulary.somedayTag) &&
  !!task.scheduled &&
  task.scheduled <= host.brain.today();

/** An action whose command and menu entry are named by messages. */
const lineAction = (
  id: string,
  name: MessageKey,
  icon: string,
  menuTitle: MessageKey | TaskLineAction['menuTitle'],
  run: TaskLineAction['run'],
): TaskLineAction => ({
  id,
  get name() {
    return t(name);
  },
  icon,
  menuTitle: typeof menuTitle === 'string' ? () => t(menuTitle) : menuTitle,
  run,
});

// Names are getters: this list is built when the plugin loads, before the interface language is known.
export const TASK_LINE_ACTIONS: TaskLineAction[] = [
  lineAction(
    'toggle-my-day',
    'command.toggleMyDay',
    'sun',
    (task, host) => t(plannedForToday(task, host) ? 'menu.removeFromMyDay' : 'task.addToMyDay'),
    (host, editor, line) => host.workflows.editor.toggleMyDay(editor, line),
  ),
  lineAction(
    'set-due-date',
    'command.setDueDate',
    'calendar-days',
    'menu.pickDue',
    (host, editor, line) => host.workflows.editor.pickDate(editor, line, 'due'),
  ),
  lineAction('defer-task', 'command.deferTask', 'alarm-clock', 'menu.defer', (host, editor, line) =>
    host.workflows.editor.pickDate(editor, line, 'start'),
  ),
  lineAction(
    'set-recurrence',
    'command.setRecurrence',
    'repeat',
    'menu.repeat',
    (host, editor, line) => host.workflows.editor.pickRecurrence(editor, line),
  ),
  lineAction(
    'toggle-someday',
    'command.toggleSomeday',
    'archive-restore',
    (task, host) =>
      t(
        hasTag(task.description, host.brain.settings().vocabulary.somedayTag)
          ? 'menu.resumeTask'
          : 'menu.somedayTask',
      ),
    (host, editor, line) => host.workflows.editor.toggleSomeday(editor, line),
  ),
  lineAction(
    'move-task-to-project',
    'command.moveTask',
    'folder-input',
    'menu.moveToProject',
    (host, editor, line, view) => {
      if (view) void host.workflows.editor.moveTask(editor, view, line);
    },
  ),
  lineAction(
    'add-task-dependency',
    'command.addDependency',
    'git-merge',
    'menu.addDependency',
    (host, editor, line, view) => {
      if (view) void host.workflows.editor.pickDependency(editor, view, line);
    },
  ),
];

/** The command of an action on the task under the cursor: offered only on a task line. */
const lineCommand = (action: TaskLineAction): CommandSpec => ({
  id: action.id,
  get name() {
    return action.name;
  },
  editor: (host, editor, checking, view) => {
    const line = editor.getCursor().line;
    if (!parseTaskLine(editor.getLine(line))) return false;
    if (!checking) action.run(host, editor, line, view);
    return true;
  },
});

const newItem = (kind: ItemKind): CommandSpec => ({
  id: `new-${kind}`,
  get name() {
    return t('common.newItem', { label: kindLabel(kind) });
  },
  run: (host) => host.workflows.createItem(kind),
});

// Names are getters: this list is built when the plugin loads, before the interface language is known.
export const COMMANDS: CommandSpec[] = [
  {
    id: 'open-dashboard',
    get name() {
      return t('command.openDashboard');
    },
    run: (host) => host.workflows.openDashboard('home'),
  },
  {
    id: 'quick-capture',
    get name() {
      return t('command.quickCapture');
    },
    run: (host) => host.workflows.quickCapture(),
  },
  {
    id: 'open-my-day',
    get name() {
      return t('command.openMyDay');
    },
    run: (host) => host.workflows.openDashboard('tasks', 'today'),
  },
  {
    id: 'open-my-day-sidebar',
    get name() {
      return t('command.openMyDaySidebar');
    },
    run: (host) => host.workflows.openToday(),
  },
  ...ITEM_KINDS.map(newItem),
  {
    id: 'process-note',
    get name() {
      return t('command.processNote');
    },
    available: (host) => {
      const file = activeFile(host);
      return !!file && host.brain.inbox.isInbox(file);
    },
    run: (host) => host.workflows.processNote(activeFile(host)!),
  },
  {
    id: 'archive-note',
    get name() {
      return t('command.archiveNote');
    },
    available: (host) => {
      const file = activeFile(host);
      return !!file && host.brain.archiver.canArchive(file);
    },
    run: (host) => host.workflows.archive(activeFile(host)!),
  },
  {
    id: 'restore-note',
    get name() {
      return t('command.restoreNote');
    },
    available: (host) => {
      const file = activeFile(host);
      return !!file && host.brain.archiver.canRestore(file);
    },
    run: (host) => host.workflows.restore(activeFile(host)!),
  },
  ...TASK_LINE_ACTIONS.map(lineCommand),
  {
    id: 'weekly-review',
    get name() {
      return t('command.weeklyReview');
    },
    run: (host) => host.workflows.openDashboard('review', 'week'),
  },
  {
    id: 'monthly-review',
    get name() {
      return t('command.monthlyReview');
    },
    run: (host) => host.workflows.openDashboard('review', 'month'),
  },
  {
    id: 'yearly-review',
    get name() {
      return t('command.yearlyReview');
    },
    run: (host) => host.workflows.openDashboard('review', 'year'),
  },
  {
    id: 'open-archive',
    get name() {
      return t('command.openArchive');
    },
    run: (host) => host.workflows.openDashboard('archive'),
  },
  {
    id: 'create-folders',
    get name() {
      return t('command.createFolders');
    },
    run: (host) => host.workflows.createFolders(),
  },
  {
    id: 'copy-web-clipper-template',
    get name() {
      return t('command.copyClipperTemplate');
    },
    run: (host) => host.workflows.copyWebClipperTemplate(),
  },
  {
    id: 'create-bases',
    get name() {
      return t('command.createBases');
    },
    run: (host) => host.workflows.createBases(),
  },
  {
    id: 'quick-jump',
    get name() {
      return t('command.quickJump');
    },
    run: (host) => host.workflows.quickJump(),
  },
  {
    id: 'undo',
    get name() {
      return t('command.undo');
    },
    available: (host) => host.brain.undo.canUndo(),
    run: (host) => host.workflows.undo(),
  },
  {
    id: 'setup-wizard',
    get name() {
      return t('command.setupWizard');
    },
    run: (host) => host.workflows.openSetupWizard(),
  },
  {
    id: 'show-shortcuts',
    get name() {
      return t('command.shortcuts');
    },
    run: (host) => host.workflows.showShortcuts(),
  },
  {
    id: 'toggle-focus',
    get name() {
      return t('command.toggleFocus');
    },
    run: (host) => host.workflows.toggleFocus(),
  },
  {
    id: 'export-calendar',
    get name() {
      return t('command.exportCalendar');
    },
    run: (host) => host.workflows.exportCalendar(),
  },
];

export function registerCommands(host: CommandHost, commands: CommandSpec[] = COMMANDS): void {
  for (const spec of commands) {
    if (spec.editor) {
      host.addCommand({
        id: spec.id,
        name: spec.name,
        editorCheckCallback: (checking, instance, view) =>
          spec.editor?.(host, instance, checking, view) ?? false,
      });
      continue;
    }
    host.addCommand({
      id: spec.id,
      name: spec.name,
      checkCallback: (checking) => {
        if (spec.available && !spec.available(host)) return false;
        if (!checking) void spec.run?.(host);
        return true;
      },
    });
  }
}
