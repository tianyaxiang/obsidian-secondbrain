import { MarkdownView, Notice, type App, type TFile } from 'obsidian';
import type { SecondBrain } from '../brain';
import { t } from '../i18n';
import { byName } from '../services/paraCatalog';
import type { LinkOptions } from '../views/modals/fields';

export interface DashboardOpener {
  open(pageId?: string, state?: string): Promise<void>;
  /** Show My Day in the sidebar. */
  openToday?(): Promise<void>;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** How long a notice that offers to undo stays, a little longer than others to reach its button. */
const UNDO_TIMEOUT = 6000;

function reportError(error: unknown): void {
  console.error('[SecondBrain]', error);
  new Notice(t('notice.failed', { message: messageOf(error) }), 6000);
}

/** One notice for items processed together: how many were done, and why the others failed. */
export function reportBatch(total: number, errors: unknown[]): void {
  if (!errors.length) {
    new Notice(t('notice.batchProcessed', { count: total }));
    return;
  }
  for (const error of errors) console.error('[SecondBrain]', error);
  const failed = Math.min(total, errors.length);
  new Notice(
    t('notice.batchFailed', { done: total - failed, failed, message: messageOf(errors[0]) }),
    6000,
  );
}

/** What every workflow builds on: the app and the brain, opening notes, and telling the user how an action went. */
export class WorkflowKit {
  private undoNotice: Notice | null = null;

  constructor(
    readonly app: App,
    readonly brain: SecondBrain,
  ) {}

  /** Open a note where it is already open, otherwise in a new tab so the dashboard stays open. */
  async openFile(file: TFile, line?: number): Promise<void> {
    const existing = this.app.workspace
      .getLeavesOfType('markdown')
      .find((leaf) => leaf.view instanceof MarkdownView && leaf.view.file?.path === file.path);
    const leaf = existing ?? this.app.workspace.getLeaf('tab');
    await leaf.openFile(
      file,
      line === undefined ? { active: true } : { active: true, eState: { line } },
    );
    await this.app.workspace.revealLeaf(leaf);
  }

  /** Choices for link fields: the active projects, goals, areas, resources or people. */
  linkOptions(): LinkOptions {
    return (kind) =>
      this.brain.catalog
        .items(kind)
        .sort(byName)
        .map((file) => ({ value: file.path, label: file.basename }));
  }

  /** Run an action, report a failure in a notice, and tell the caller whether it succeeded. */
  async run(action: () => Promise<unknown>, success?: string): Promise<boolean> {
    try {
      await action();
      if (success) new Notice(success);
      return true;
    } catch (error) {
      reportError(error);
      return false;
    }
  }

  /** Run an action for its result; a failure is reported and gives null. */
  async attempt<T>(action: () => Promise<T>): Promise<T | null> {
    try {
      return await action();
    } catch (error) {
      reportError(error);
      return null;
    }
  }

  /** How changing several items went: all of them can be undone at once, or why some failed. */
  reportBatch(
    total: number,
    errors: unknown[],
    undo: () => Promise<unknown>,
    message = t('notice.batchProcessed', { count: total }),
  ): void {
    if (errors.length) reportBatch(total, errors);
    else this.offerUndo(message, undo);
  }

  /**
   * Tell what was just done, with a button that undoes it, and push the action onto the multi-step undo stack
   * so Mod+Z can undo recent actions even after the notice disappears.
   */
  offerUndo(message: string, undo: () => Promise<unknown>): void {
    const entry = this.brain.undo.push(message, undo);
    this.undoNotice?.hide();
    let notice: Notice | null = null;
    const content = createFragment((fragment) => {
      fragment.createSpan({ text: message });
      const button = fragment.createEl('button', { cls: 'sb-undo', text: t('common.undo') });
      button.addEventListener('click', () => {
        notice?.hide();
        void this.run(() => this.brain.undo.undo(entry), t('notice.undone'));
      });
    });
    notice = new Notice(content, UNDO_TIMEOUT);
    this.undoNotice = notice;
  }

  /** Undo the most recent reversible action on the stack (e.g. via Mod+Z or command palette). */
  async undoLast(): Promise<boolean> {
    if (!this.brain.undo.canUndo()) return false;
    this.undoNotice?.hide();
    this.undoNotice = null;
    return this.run(() => this.brain.undo.undo(), t('notice.undone'));
  }
}
