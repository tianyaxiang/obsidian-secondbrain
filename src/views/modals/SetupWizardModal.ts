import { Modal, Setting, TFolder, type App } from 'obsidian';
import { t } from '../../i18n';
import type { FOLDER_KEYS } from '../../settings';

type FolderKey = (typeof FOLDER_KEYS)[number];

const FOLDER_PATTERNS: Record<FolderKey, RegExp> = {
  inboxFolder: /(?:^|\/)(?:\d+[-_.\s]*)?(?:inbox|收件箱)$/i,
  projectsFolder: /(?:^|\/)(?:\d+[-_.\s]*)?(?:projects?|项目)$/i,
  goalsFolder: /(?:^|\/)(?:\d+[-_.\s]*)?(?:goals?|目标)$/i,
  areasFolder: /(?:^|\/)(?:\d+[-_.\s]*)?(?:areas?|领域)$/i,
  resourcesFolder: /(?:^|\/)(?:\d+[-_.\s]*)?(?:resources?|资源)$/i,
  peopleFolder: /(?:^|\/)(?:\d+[-_.\s]*)?(?:people|contacts?|人员|联系人)$/i,
  notesFolder: /(?:^|\/)(?:\d+[-_.\s]*)?(?:notes?|笔记)$/i,
  dailyFolder: /(?:^|\/)(?:\d+[-_.\s]*)?(?:daily(?:\s*notes?)?|journal|日记)$/i,
  archiveFolder: /(?:^|\/)(?:\d+[-_.\s]*)?(?:archives?|归档)$/i,
};

/** Scan loaded vault folders to auto-detect existing PARA / Second Brain folders. */
export function detectExistingFolders(app: App): Partial<Record<FolderKey, string>> {
  const folders = app.vault
    .getAllLoadedFiles()
    .filter((entry): entry is TFolder => entry instanceof TFolder && !!entry.path)
    .map((folder) => folder.path)
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));

  const detected: Partial<Record<FolderKey, string>> = {};
  for (const [key, pattern] of Object.entries(FOLDER_PATTERNS) as [FolderKey, RegExp][]) {
    const match = folders.find((path) => pattern.test(path));
    if (match) detected[key] = match;
  }
  return detected;
}

export interface SetupWizardResult {
  mode: 'new' | 'detect';
  detected: Partial<Record<FolderKey, string>>;
  seedStarter: boolean;
  createBases: boolean;
  copyClipper: boolean;
}

/** Guided 3-step onboarding wizard for new users: detect or create folders, seed starter items, configure extras. */
export class SetupWizardModal extends Modal {
  private mode: 'new' | 'detect';
  private seedStarter = true;
  private createBases = false;
  private copyClipper = false;
  private readonly detected: Partial<Record<FolderKey, string>>;
  private submitting = false;

  constructor(
    app: App,
    private readonly onComplete: (result: SetupWizardResult) => Promise<void>,
    private readonly onSkip?: () => Promise<void>,
  ) {
    super(app);
    this.detected = detectExistingFolders(app);
    this.mode = Object.keys(this.detected).length >= 2 ? 'detect' : 'new';
  }

  onOpen(): void {
    const { contentEl } = this;
    this.titleEl.setText(t('wizard.title'));
    contentEl.addClass('sb-modal', 'sb-wizard-modal');

    contentEl.createEl('p', { cls: 'sb-wizard-subtitle', text: t('wizard.subtitle') });

    const detectedEntries = Object.values(this.detected);

    new Setting(contentEl).setName(t('wizard.stepFolders')).setHeading();
    new Setting(contentEl)
      .setName(t('wizard.modeNew'))
      .setDesc(t('wizard.modeNewDesc'))
      .addToggle((toggle) =>
        toggle.setValue(this.mode === 'new').onChange((checked) => {
          this.mode = checked ? 'new' : 'detect';
          this.rerender();
        }),
      );

    const detectDesc = detectedEntries.length
      ? `${t('wizard.modeDetectDesc')} ${t('wizard.detected', {
          count: detectedEntries.length,
          names: detectedEntries.slice(0, 5).join(', '),
        })}`
      : `${t('wizard.modeDetectDesc')} ${t('wizard.detectedNone')}`;
    new Setting(contentEl)
      .setName(t('wizard.modeDetect'))
      .setDesc(detectDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.mode === 'detect').onChange((checked) => {
          this.mode = checked ? 'detect' : 'new';
          this.rerender();
        }),
      );

    new Setting(contentEl).setName(t('wizard.stepExtras')).setHeading();
    new Setting(contentEl)
      .setName(t('wizard.seedStarter'))
      .setDesc(t('wizard.seedStarterDesc'))
      .addToggle((toggle) =>
        toggle.setValue(this.seedStarter).onChange((value) => {
          this.seedStarter = value;
        }),
      );
    new Setting(contentEl).setName(t('wizard.createBases')).addToggle((toggle) =>
      toggle.setValue(this.createBases).onChange((value) => {
        this.createBases = value;
      }),
    );
    new Setting(contentEl).setName(t('wizard.copyClipper')).addToggle((toggle) =>
      toggle.setValue(this.copyClipper).onChange((value) => {
        this.copyClipper = value;
      }),
    );

    const footer = new Setting(contentEl);
    if (this.onSkip) {
      footer.addButton((btn) =>
        btn.setButtonText(t('common.skip')).onClick(async () => {
          await this.onSkip?.();
          this.close();
        }),
      );
    }
    footer.addButton((btn) =>
      btn
        .setButtonText(t('wizard.finish'))
        .setCta()
        .onClick(() => void this.finish()),
    );
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private rerender(): void {
    this.contentEl.empty();
    this.onOpen();
  }

  private async finish(): Promise<void> {
    if (this.submitting) return;
    this.submitting = true;
    try {
      await this.onComplete({
        mode: this.mode,
        detected: this.detected,
        seedStarter: this.seedStarter,
        createBases: this.createBases,
        copyClipper: this.copyClipper,
      });
      this.close();
    } finally {
      this.submitting = false;
    }
  }
}
