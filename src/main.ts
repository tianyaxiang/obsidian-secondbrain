import {
  moment,
  Notice,
  Platform,
  Plugin,
  TFolder,
  type TAbstractFile,
  type WorkspaceLeaf,
} from 'obsidian';
import { createSecondBrain, type SecondBrain } from './brain';
import { displayText } from './core/text';
import { IndexedDbTaskCache } from './services/taskCacheStore';
import { COMMANDS, registerCommands } from './commands';
import { URI_ACTION } from './core/uri';
import { resolveLanguage, setLanguage, t } from './i18n';
import { registerMenus } from './menus';
import { getVaultId } from './platform/obsidianInternals';
import { normalizeSettings, type SecondBrainSettings } from './settings';
import { SecondBrainSettingTab } from './settingTab';
import { TodayStatus } from './statusBar';
import { SecondBrainEmbedChild } from './views/codeBlock';
import { DashboardView, VIEW_TYPE_DASHBOARD } from './views/DashboardView';
import { NoteHeaderManager } from './views/noteHeader';
import { createPages } from './views/pages';
import { ReminderNotifier } from './views/reminderNotifier';
import { TodayView, VIEW_TYPE_TODAY } from './views/TodayView';
import { Workflows } from './workflows';

const REFRESH_DELAY = 300;
/** At the latest this long after startup, the status bar counts My Day even if Obsidian is never idle. */
const STATUS_DELAY = 5000;
/** Edits that only make a note newer, e.g. typing a paragraph, redraw once the typing pauses. */
const EDITED_DELAY = 3000;
const MINUTE = 60 * 1000;
/** How long the vault stays quiet before the tasks read are kept for the next session. */
const SAVE_DELAY = 5000;

const isNote = (path: string) => path.toLowerCase().endsWith('.md');

export default class SecondBrainPlugin extends Plugin {
  settings!: SecondBrainSettings;
  brain!: SecondBrain;
  workflows!: Workflows;
  private todayStatus: TodayStatus | null = null;
  private reminders: ReminderNotifier | null = null;
  private noteHeaders: NoteHeaderManager | null = null;
  private refreshTimer: number | null = null;
  private refreshDelay = 0;
  /** The status bar counts tasks once Obsidian has started; until then refreshes leave it alone. */
  private statusStarted = false;
  private statusIdle: number | null = null;
  /** The tasks of each note, kept on this device between sessions. */
  private taskCache!: IndexedDbTaskCache;
  private saveTimer: number | null = null;
  /** Settles once the plugin has started with the vault, e.g. for checks that wait for it. */
  private started: Promise<void> = Promise.resolve();
  private day = '';

  async onload(): Promise<void> {
    const saved: unknown = await this.loadData();
    const savedLanguage = (saved as { language?: unknown } | null)?.language;
    // Commands, ribbon and pages read their labels once, so the language is set before anything is registered.
    const language = resolveLanguage(
      savedLanguage === 'zh' || savedLanguage === 'en' ? savedLanguage : 'auto',
      moment.locale(),
      navigator.language,
    );
    setLanguage(language);
    this.settings = normalizeSettings(saved, language);
    // Remember the language of the default folder names from the first run on.
    if (
      (saved as { contentLanguage?: unknown } | null)?.contentLanguage !==
      this.settings.contentLanguage
    ) {
      await this.saveData(this.settings);
    }
    this.brain = createSecondBrain(this.app, () => this.settings, {
      save: () => this.saveData(this.settings),
      formatDate: (date, pattern) =>
        (moment as unknown as (d: Date) => { format(fmt: string): string })(date).format(pattern),
      onFocusFinished: (task) => {
        const name = displayText(task.description) || task.file.basename;
        const fragment = createFragment((frag) => {
          frag.createDiv({ cls: 'sb-reminder-title', text: t('focus.finished', { name }) });
          const actions = frag.createDiv('sb-reminder-actions');
          const doneBtn = actions.createEl('button', { cls: 'sb-undo', text: t('focus.complete') });
          doneBtn.addEventListener('click', () => {
            notice.hide();
            void this.workflows.toggleTask(task, true);
          });
        });
        const notice = new Notice(fragment, 0);
      },
    });
    const vault = getVaultId(this.app);
    this.taskCache = new IndexedDbTaskCache(`secondbrain-tasks-${vault}`, this.manifest.version);
    this.workflows = new Workflows(this.app, this.brain, {
      open: (pageId, state) => this.openDashboard(pageId, state),
      openToday: () => this.openToday(),
    });

    this.registerView(
      VIEW_TYPE_DASHBOARD,
      (leaf) => new DashboardView(leaf, this.brain, this.workflows, createPages()),
    );
    // My Day in a sidebar, beside the notes being written.
    this.registerView(VIEW_TYPE_TODAY, (leaf) => new TodayView(leaf, this.brain, this.workflows));
    this.registerMarkdownCodeBlockProcessor('secondbrain', (source, el, ctx) => {
      ctx.addChild(new SecondBrainEmbedChild(el, source, this.app, this.brain, this.workflows));
    });
    this.noteHeaders = new NoteHeaderManager(this.app, this.brain, this.workflows);
    this.registerEvent(
      this.app.workspace.on('active-leaf-change', () => this.noteHeaders?.refreshAll()),
    );
    this.register(this.brain.events.on('refresh', () => this.noteHeaders?.refreshAll()));
    this.addRibbonIcon('brain', t('command.openDashboard'), () => void this.openDashboard());
    registerCommands(this, COMMANDS);
    // The task under the cursor in the editor's menu, and notes of the brain in the file explorer's menu.
    registerMenus(this);
    // obsidian://secondbrain?text=… captures from other apps, shortcuts and the phone's share sheet.
    this.registerObsidianProtocolHandler(
      URI_ACTION,
      (params) => void this.workflows.openUri(params),
    );
    this.addSettingTab(new SecondBrainSettingTab(this.app, this));
    if (Platform.isDesktop) {
      this.todayStatus = new TodayStatus(
        this.addStatusBarItem(),
        this.brain,
        () => void this.openDashboard('tasks', 'today'),
      );
    }

    const refresh = () => this.scheduleRefresh();
    // Typing in a note unrelated to the dashboard does not redraw it, nor does typing text it does not show.
    this.registerEvent(
      this.app.metadataCache.on('changed', (file, text) => {
        const change = this.brain.changeOf(file, text);
        if (change === 'content') refresh();
        else if (change === 'edited') this.scheduleRefresh(EDITED_DELAY);
      }),
    );
    // "Today" moves at midnight even when nothing in the vault changes.
    this.day = this.brain.today();
    this.registerInterval(
      window.setInterval(() => {
        if (this.brain.today() === this.day) return;
        this.day = this.brain.today();
        this.scheduleRefresh();
      }, MINUTE),
    );

    this.app.workspace.onLayoutReady(() => {
      this.started = this.start(refresh);
    });
  }

  /** Once the vault has loaded: the tasks kept from the last session, the vault's events and the status bar. */
  private async start(refresh: () => void): Promise<void> {
    // Only notes changed since the last session are read again.
    try {
      this.brain.tasks.restore(await this.taskCache.load());
    } catch (error) {
      console.warn('[SecondBrain] Tasks of the last session are not available:', error);
    }
    // Obsidian reports every file as created while it loads the vault, so this listens from now on.
    // Images, PDFs and other attachments are not on the dashboard.
    const onFile = (file: TAbstractFile, oldPath = '') => {
      if (file instanceof TFolder || isNote(file.path) || isNote(oldPath)) refresh();
    };
    this.registerEvent(this.app.vault.on('create', (file) => onFile(file)));
    this.registerEvent(
      this.app.vault.on('delete', (file) => {
        if (isNote(file.path)) this.brain.forget(file.path);
        onFile(file);
      }),
    );
    this.registerEvent(
      this.app.vault.on('rename', (file, oldPath) => {
        if (isNote(file.path) || isNote(oldPath)) this.brain.rename(oldPath, file.path);
        onFile(file, oldPath);
      }),
    );
    this.scheduleRefresh();
    if (this.settings.openOnStartup) void this.openDashboard();
    this.startStatus();
    // Reminders of tasks, at their time; missed ones from the last day come once Obsidian is open.
    this.reminders = new ReminderNotifier(this.app, this.brain.reminders, this.workflows);
    this.reminders.start();
  }

  onunload(): void {
    this.reminders?.stop();
    this.brain?.focus.stop();
    this.brain?.events.clear();
    this.noteHeaders?.clearAll();
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
    if (this.statusIdle !== null) window.cancelIdleCallback(this.statusIdle);
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.taskCache.close();
  }

  /** Keep the tasks read for the next session, once the vault has been quiet for a moment. */
  private saveTasksSoon(): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      this.brain.tasks.save(this.taskCache).catch((error: unknown) => {
        console.warn('[SecondBrain] Could not keep the tasks for the next session:', error);
      });
    }, SAVE_DELAY);
  }

  /**
   * Counting My Day reads every note with tasks, so the status bar starts once Obsidian is idle after loading the
   * vault, not while it starts.
   */
  private startStatus(): void {
    if (!this.todayStatus) return;
    this.statusIdle = window.requestIdleCallback(
      () => {
        this.statusIdle = null;
        this.statusStarted = true;
        void this.todayStatus?.update().then(() => this.saveTasksSoon());
      },
      { timeout: STATUS_DELAY },
    );
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    // Cached tasks are checked against the settings they were read with, so they stay valid.
    this.scheduleRefresh();
  }

  /** Show the dashboard and the settings in the language now chosen; commands keep their names until a reload. */
  applyLanguage(): void {
    setLanguage(resolveLanguage(this.settings.language, moment.locale(), navigator.language));
    this.scheduleRefresh();
  }

  async openDashboard(pageId?: string, state?: string): Promise<void> {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | undefined = workspace.getLeavesOfType(VIEW_TYPE_DASHBOARD)[0];
    if (!leaf) {
      leaf = workspace.getLeaf('tab');
      await leaf.setViewState({ type: VIEW_TYPE_DASHBOARD, active: true });
    }
    await workspace.revealLeaf(leaf);
    if (pageId && leaf.view instanceof DashboardView) leaf.view.show(pageId, state);
  }

  /** Show My Day in the right sidebar, opening it there the first time. */
  async openToday(): Promise<void> {
    await this.app.workspace.ensureSideLeaf(VIEW_TYPE_TODAY, 'right', {
      active: true,
      reveal: true,
    });
  }

  /**
   * Vault changes come in bursts; update the dashboards and the status bar once they settle. A refresh already
   * due sooner shows a later change too, so an edit that can wait never delays one that cannot.
   */
  private scheduleRefresh(delay = REFRESH_DELAY): void {
    if (this.refreshTimer !== null) {
      if (this.refreshDelay < delay) return;
      window.clearTimeout(this.refreshTimer);
    }
    this.refreshDelay = delay;
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      this.brain.events.emit('refresh', { reason: 'vault' });
      if (this.statusStarted) void this.todayStatus?.update();
      // A reminder added or moved may come before the one waited for.
      void this.reminders?.check();
      this.saveTasksSoon();
    }, delay);
  }
}
