import { Notice } from 'obsidian';
import { addDays } from '../core/dates';
import { joinPath, parentFolder } from '../core/files';
import { generateTasksIcs } from '../core/ics';
import { webClipperTemplate } from '../core/webClipper';
import { t } from '../i18n';
import { isFileKey, type PathKey } from '../settings';
import { ConfirmModal } from '../views/modals/ConfirmModal';
import { SetupWizardModal, type SetupWizardResult } from '../views/modals/SetupWizardModal';
import type { WorkflowKit } from './kit';

/** Setting up the vault: folders, Bases files, the Web Clipper template, and moving notes when a folder changes. */
export class SetupWorkflows {
  constructor(private readonly kit: WorkflowKit) {}

  createFolders(): Promise<boolean> {
    return this.kit.run(() => this.kit.brain.ensureFolders(), t('notice.foldersCreated'));
  }

  /**
   * After a folder or file setting changed, offer to move what the old place holds, so its notes keep their kind.
   * `onMoved` runs once they moved, e.g. to show settings that followed a moved folder.
   */
  offerToMove(key: PathKey, from: string, to: string, onMoved?: () => void): void {
    const { brain } = this.kit;
    // The template names the inbox folder, and Web Clipper keeps its own copy of it.
    if (key === 'inboxFolder') new Notice(t('notice.clipperOutdated'), 10000);
    const count = brain.migration.filesToMove(key, from, to);
    if (!count) return;
    const options = {
      title: t('relocate.title'),
      message: isFileKey(key)
        ? t('relocate.file', { from, to })
        : t('relocate.folder', { from, to, count }),
      confirmLabel: t('relocate.confirm'),
      cancelLabel: t('relocate.cancel'),
    };
    new ConfirmModal(this.kit.app, options, async () => {
      const moved = await this.kit.attempt(() => brain.migration.move(key, from, to));
      // Cached tasks know which note held them, e.g. the inbox task list.
      brain.tasks.invalidate();
      if (moved === null) return false;
      new Notice(t('notice.moved', { count: moved, to }));
      onMoved?.();
      return true;
    }).open();
  }

  /** Write the Bases files of projects, goals, people and notes, keeping those that exist. */
  async createBases(): Promise<boolean> {
    const result = await this.kit.attempt(() => this.kit.brain.bases.create());
    if (!result) return false;
    const names = (paths: string[]) =>
      paths.map((path) => path.slice(path.lastIndexOf('/') + 1)).join(t('common.listSeparator'));
    if (result.created.length)
      new Notice(
        t('notice.basesCreated', { names: names(result.created.map((file) => file.path)) }),
      );
    if (result.existing.length)
      new Notice(t('notice.basesExist', { names: names(result.existing) }), 6000);
    return true;
  }

  /** Copy the Web Clipper template that files clipped pages in the inbox, to paste into Web Clipper's Import. */
  copyWebClipperTemplate(): Promise<boolean> {
    const { brain } = this.kit;
    const template = webClipperTemplate(
      t('clipper.name'),
      brain.layout.folderOf('inbox'),
      brain.settings().vocabulary.clipNoteType,
    );
    return this.kit.run(
      () => navigator.clipboard.writeText(JSON.stringify(template, null, '\t')),
      t('notice.clipperCopied'),
    );
  }

  /** Open the guided setup wizard to map/create PARA folders and optional starter data. */
  openSetupWizard(onDone?: () => void): void {
    new SetupWizardModal(
      this.kit.app,
      async (result) => {
        await this.applyWizard(result);
        onDone?.();
      },
      async () => {
        await this.dismissOnboarding();
        onDone?.();
      },
    ).open();
  }

  async dismissOnboarding(): Promise<void> {
    const settings = this.kit.brain.settings();
    if (settings.onboardingDismissed) return;
    settings.onboardingDismissed = true;
    await this.kit.brain.saveSettings();
  }

  /** Export open tasks with dates or reminders to a standard `.ics` file inside the vault. */
  async exportCalendar(): Promise<boolean> {
    const { brain, app } = this.kit;
    return this.kit.run(async () => {
      const tasks = await brain.tasks.all();
      const ics = generateTasksIcs(tasks, {
        calendarName: t('app.name'),
        stampDate: brain.today(),
      });
      const rootFolder = parentFolder(brain.layout.folderOf('project'));
      const path = joinPath(rootFolder, 'tasks.ics');
      if (rootFolder) await brain.store.ensureFolder(rootFolder);
      await app.vault.adapter.write(path, ics);
      new Notice(t('notice.calendarExported', { path }));
    });
  }

  private async applyWizard(result: SetupWizardResult): Promise<void> {
    const { brain } = this.kit;
    const settings = brain.settings();
    if (result.mode === 'detect') {
      for (const [key, folder] of Object.entries(result.detected)) {
        if (folder) (settings as unknown as Record<string, unknown>)[key] = folder;
      }
      if (result.detected.inboxFolder) {
        const currentFile = settings.inboxTaskFile.split('/').pop() ?? 'Inbox Tasks.md';
        settings.inboxTaskFile = `${result.detected.inboxFolder}/${currentFile}`;
      }
      brain.tasks.invalidate();
    }
    await brain.ensureFolders();
    if (result.seedStarter) {
      const projectType = brain.itemTypes().project;
      const starterTitle = settings.contentLanguage === 'zh' ? '熟悉第二大脑' : 'Getting Started';
      const starterProject = await brain.creator.create(projectType, starterTitle, {
        status: settings.vocabulary.activeStatus,
        deadline: addDays(brain.today(), 7),
      });
      const heading = settings.vocabulary.tasksHeading;
      const samples =
        settings.contentLanguage === 'zh'
          ? [
              `试试在顶部快速记录一条任务 明天 !高`,
              `右键任意任务或双击进入就地编辑`,
              `周日做一次每周回顾`,
            ]
          : [
              `Try capturing a task from the top bar tomorrow !high`,
              `Double-click or right-click any task to edit it inline`,
              `Run your first weekly review`,
            ];
      for (const line of samples) await brain.capture.taskIn(starterProject, line, heading);
    }
    if (result.createBases) await this.createBases();
    if (result.copyClipper) await this.copyWebClipperTemplate();
    settings.onboardingDismissed = true;
    await brain.saveSettings();
    new Notice(t('notice.setupComplete'));
  }
}
