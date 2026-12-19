import { TFile, type Plugin } from 'obsidian';
import { TASK_LINE_ACTIONS, type CommandHost } from './commands';
import type { BrainArea } from './core/model';
import { parseTaskLine } from './core/tasks/taskLine';
import { t } from './i18n';

/** What the menus need from the plugin. */
export type MenuHost = CommandHost & Pick<Plugin, 'registerEvent'>;

/** An entry of the menu of a note in the file explorer, or of the note's tab. Add one to the list to offer it. */
export interface FileMenuAction {
  readonly icon: string;
  title(file: TFile, host: MenuHost): string;
  visible(file: TFile, host: MenuHost): boolean;
  run(file: TFile, host: MenuHost): void;
}

/** The dashboard page that shows an item of each kind in detail. */
const DETAIL_PAGES: Partial<Record<BrainArea, string>> = {
  project: 'projects',
  goal: 'goals',
  area: 'topics',
  resource: 'topics',
  person: 'people',
};

const detailPage = (file: TFile, host: MenuHost) => {
  const placement = host.brain.layout.placementOf(file.path);
  return placement && !placement.archived ? DETAIL_PAGES[placement.area] : undefined;
};

export const FILE_MENU_ACTIONS: FileMenuAction[] = [
  {
    icon: 'brain',
    title: () => t('menu.showInDashboard'),
    visible: (file, host) => !!detailPage(file, host),
    run: (file, host) => void host.workflows.openDashboard(detailPage(file, host), file.path),
  },
  {
    icon: 'inbox',
    title: () => t('common.processMenu'),
    visible: (file, host) => host.brain.inbox.isInbox(file),
    run: (file, host) => host.workflows.processNote(file),
  },
  {
    icon: 'archive',
    title: () => t('common.archive'),
    visible: (file, host) => host.brain.archiver.canArchive(file),
    run: (file, host) => void host.workflows.archive(file),
  },
  {
    icon: 'archive-restore',
    title: () => t('common.restore'),
    visible: (file, host) => host.brain.archiver.canRestore(file),
    run: (file, host) => void host.workflows.restore(file),
  },
];

/** The brain's entries in Obsidian's menus: of notes in the file explorer, and of task lines in the editor. */
export function registerMenus(host: MenuHost): void {
  host.registerEvent(
    host.app.workspace.on('file-menu', (menu, file) => {
      if (!(file instanceof TFile) || file.extension !== 'md') return;
      for (const action of FILE_MENU_ACTIONS) {
        if (!action.visible(file, host)) continue;
        menu.addItem((item) =>
          item
            .setTitle(action.title(file, host))
            .setIcon(action.icon)
            .setSection('action')
            .onClick(() => action.run(file, host)),
        );
      }
    }),
  );
  host.registerEvent(
    host.app.workspace.on('editor-menu', (menu, editor, view) => {
      const line = editor.getCursor().line;
      const task = parseTaskLine(editor.getLine(line));
      if (!task) return;
      for (const action of TASK_LINE_ACTIONS) {
        menu.addItem((item) =>
          item
            .setTitle(action.menuTitle(task, host))
            .setIcon(action.icon)
            .setSection('secondbrain')
            .onClick(() => action.run(host, editor, line, view)),
        );
      }
    }),
  );
}
