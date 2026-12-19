import { Component, ItemView, Scope, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import type { SecondBrain } from '../brain';
import { fullDateLabel } from '../core/dates';
import { getLanguage, t, type Language } from '../i18n';
import { navigateLeafHistory } from '../platform/obsidianInternals';
import { formatFocusClock, type FocusState } from '../services/focusTimer';
import type { TaskItem } from '../services/taskRepository';
import type { Workflows } from '../workflows';
import { renderCaptureBar } from './components/captureBar';
import { listKeys } from './components/keyboard';
import { button } from './components/ui';
import type { DashboardContext, DashboardPage } from './context';
import { ReactiveShell } from './reactiveShell';
import { ViewStateStore } from './viewState';

export const VIEW_TYPE_DASHBOARD = 'secondbrain-dashboard';

/** The dashboard shell: header, quick capture, navigation and the current page. */
export class DashboardView extends ItemView {
  private pageId: string;
  private renderedPageId: string | null = null;
  private headerEl: HTMLElement | null = null;
  private headerLanguage: Language | null = null;
  private dateEl: HTMLElement | null = null;
  private navEl: HTMLElement | null = null;
  private navPageId: string | null = null;
  private focusEl: HTMLElement | null = null;
  private bodyEl: HTMLElement | null = null;
  /** A move started by show, which the tab's history records; other states only restore. */
  private navigating = false;
  /** The state of the page last drawn; another state of the same page, e.g. a project, starts at the top. */
  private renderedState = '';
  /** How far each long list of the shown page was expanded; see DashboardContext.listSizes. */
  private readonly listSizes = new Map<string, number>();
  /** Per-view ephemeral state (batch selections, timeline month, local filters). */
  private readonly viewState = new ViewStateStore();
  /** Parts kept across redraws; see DashboardContext.keep. */
  private readonly kept = new Map<
    string,
    { key: string; element: HTMLElement; component: Component }
  >();
  private listSizesPageId: string | null = null;
  private shell: ReactiveShell | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly brain: SecondBrain,
    private readonly workflows: Workflows,
    private readonly pages: DashboardPage[],
  ) {
    super(leaf);
    this.pageId = pages[0].id;
  }

  getViewType(): string {
    return VIEW_TYPE_DASHBOARD;
  }

  getDisplayText(): string {
    return t('app.name');
  }

  getIcon(): string {
    return 'brain';
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass('sb-view');
    const shellEl = this.contentEl.createDiv('sb-shell');
    // Title, quick capture and refresh share one row on wide panes and wrap on narrow ones.
    this.headerEl = shellEl.createDiv('sb-header');
    this.headerLanguage = null;
    this.navEl = shellEl.createDiv({ cls: 'sb-nav', attr: { role: 'tablist' } });
    this.navEl.addEventListener('keydown', (event) => this.moveNavFocus(event));
    this.focusEl = shellEl.createDiv('sb-focus-bar');
    this.focusEl.toggle(false);
    const body = shellEl.createDiv('sb-body');
    this.bodyEl = body;
    // Shown until the first page is ready, e.g. while the tasks of a large vault are read.
    body.createDiv({ cls: 'sb-loading', text: t('common.loading') });
    body.addEventListener('keydown', (event) =>
      listKeys(body, event, { brain: this.brain, workflows: this.workflows }),
    );
    this.contentEl.addEventListener('keydown', (event) => this.handleDashboardShortcut(event));
    // Back/forward navigation and multi-step undo in the dashboard.
    this.scope = new Scope(this.app.scope);
    for (const [modifiers, key, step] of [
      [['Mod', 'Alt'], 'ArrowLeft', -1],
      [['Mod', 'Alt'], 'ArrowRight', 1],
      [['Mod'], '[', -1],
      [['Mod'], ']', 1],
    ] as const)
      this.scope.register([...modifiers], key, () => this.goInHistory(step));
    this.scope.register(['Mod'], 'z', (event) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches('input, textarea, select, [contenteditable="true"]')) return true;
      if (!this.brain.undo.canUndo()) return true;
      void this.workflows.undo();
      return false;
    });
    this.contentEl.addEventListener('mouseup', (event) => {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      this.goInHistory(event.button === 3 ? -1 : 1);
    });

    this.shell = new ReactiveShell(
      this,
      async (next, component) => this.renderActivePage(next, component),
      { busySelector: '.is-dragging, .is-moving', deferWhenHidden: true },
    );
    this.shell.attach(body);
    this.register(this.brain.events.on('refresh', () => this.requestRefresh()));
    this.register(this.brain.events.on('focus-change', (state) => this.renderFocusBar(state)));
    this.renderFocusBar(this.brain.focus.state());
    await this.shell.render('sb-page');
  }

  async onClose(): Promise<void> {
    this.shell?.dispose();
    this.shell = null;
    for (const kept of this.kept.values()) this.removeChild(kept.component);
    this.kept.clear();
  }

  /**
   * Show a page, with a state such as a filter. The move goes through the tab, which keeps it in its history, so
   * Obsidian's Back and Forward return to it; the tab then gives the state to setState.
   */
  show(pageId: string, state?: string): void {
    const page = this.pages.find((candidate) => candidate.id === pageId);
    if (!page) return;
    // The page's state as it is, then the new one: given in turn, they make the page as it should be.
    const states = [...(page.getState?.() ?? []), ...(state === undefined ? [] : [state])];
    this.navigating = true;
    // Obsidian keeps history only for views meant for navigation. The dashboard is one just for its own moves, so a
    // note opened from elsewhere still opens in another tab instead of replacing it.
    this.navigation = true;
    void this.leaf
      .setViewState({ type: VIEW_TYPE_DASHBOARD, state: { page: pageId, states } })
      .finally(() => {
        this.navigation = false;
      });
  }

  getState(): Record<string, unknown> {
    const page = this.pages.find((candidate) => candidate.id === this.pageId);
    return { page: this.pageId, states: page?.getState?.() ?? [] };
  }

  /** A state from show, from Back or Forward, or from the saved workspace when Obsidian starts. */
  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const saved = (state ?? {}) as { page?: unknown; states?: unknown };
    const page = this.pages.find((candidate) => candidate.id === saved.page);
    if (page) {
      const before = JSON.stringify(this.getState());
      for (const value of Array.isArray(saved.states) ? saved.states : [])
        if (typeof value === 'string') page.setState?.(value);
      this.pageId = page.id;
      // Moving to another page, filter or item goes into the tab's history; a redraw of the same page does not.
      if (this.navigating) result.history = JSON.stringify(this.getState()) !== before;
      // Restored before the view opens, the first render shows the page; once open, it is shown now.
      if (this.bodyEl) void this.shell?.render('sb-page');
      // The page and its filters are part of the saved workspace, so the dashboard reopens where it was.
      this.app.workspace.requestSaveLayout();
    }
    this.navigating = false;
    await super.setState(state, result);
  }

  /** Called after vault changes; defers when hidden, composing, dragging, or tap-moving. */
  requestRefresh(): void {
    this.shell?.requestRefresh();
  }

  private async renderActivePage(
    next: HTMLElement,
    component: Component,
  ): Promise<{ same: boolean }> {
    const page = this.pages.find((candidate) => candidate.id === this.pageId) ?? this.pages[0];
    if (this.listSizesPageId !== page.id) {
      this.listSizes.clear();
      this.listSizesPageId = page.id;
    }
    this.renderChrome(page);
    try {
      await page.render(next, this.createContext(component));
    } catch (error) {
      console.error(`[SecondBrain] Page ${page.id} failed:`, error);
      next.empty();
      next.createDiv({ cls: 'sb-empty', text: t('common.loadFailed') });
    }
    const state = JSON.stringify(page.getState?.() ?? []);
    const same = this.renderedPageId === page.id && this.renderedState === state;
    this.renderedPageId = page.id;
    this.renderedState = state;
    return { same };
  }

  private renderChrome(active: DashboardPage): void {
    if (this.headerEl && this.headerLanguage !== getLanguage()) {
      const draft = this.headerEl.querySelector<HTMLInputElement>('.sb-capture-input')?.value ?? '';
      const kind =
        this.headerEl.querySelector<HTMLElement>('.sb-capture')?.dataset.kind === 'note'
          ? 'note'
          : 'task';
      this.headerEl.empty();
      // No title: the tab already shows the dashboard's name.
      this.dateEl = this.headerEl.createDiv('sb-date');
      renderCaptureBar(this.headerEl, this.workflows, { kind, text: draft });
      button(
        this.headerEl,
        t('common.refresh'),
        'refresh-cw',
        () => void this.shell?.render('sb-page'),
        true,
      );
      button(
        this.headerEl,
        t('command.quickJump'),
        'search',
        () => void this.workflows.quickJump(),
        true,
      ).addClass('sb-header-desktop-btn');
      button(
        this.headerEl,
        t('command.shortcuts'),
        'keyboard',
        () => this.workflows.showShortcuts(),
        true,
      ).addClass('sb-header-desktop-btn');
      this.renderNav();
      this.headerLanguage = getLanguage();
    }
    this.dateEl?.setText(fullDateLabel(this.brain.today()));
    this.markActivePage(active);
  }

  /** One button per page. They stay while pages change, so keyboard focus stays where it was. */
  private renderNav(): void {
    const nav = this.navEl;
    if (!nav) return;
    nav.empty();
    nav.setAttr('aria-label', t('dashboard.pages'));
    for (const page of this.pages) {
      const tab = button(nav, page.label, page.icon, () => this.show(page.id));
      tab.dataset.page = page.id;
      tab.setAttr('role', 'tab');
    }
    this.navPageId = null;
  }

  private markActivePage(active: DashboardPage): void {
    const nav = this.navEl;
    if (!nav) return;
    for (const tab of Array.from(nav.children) as HTMLElement[]) {
      const isActive = tab.dataset.page === active.id;
      tab.toggleClass('is-active', isActive);
      tab.toggleClass('is-inactive', !isActive);
      tab.setAttr('aria-selected', String(isActive));
      // The navigation is one stop of the tab order; the arrow keys move between its pages.
      tab.setAttr('tabindex', isActive ? '0' : '-1');
      // On a phone the navigation is a row that scrolls sideways: bring the page shown into view.
      if (isActive && this.navPageId !== active.id && nav.scrollWidth > nav.clientWidth)
        nav.scrollLeft = tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
    }
    this.navPageId = active.id;
  }

  /** Returns false, as a hotkey of a scope does to tell Obsidian that it took the key. */
  private goInHistory(step: -1 | 1): false {
    navigateLeafHistory(this.leaf, step);
    return false;
  }

  /** Compact persistent focus timer banner shown whenever a focus session is active. */
  private renderFocusBar(state: FocusState | null): void {
    const bar = this.focusEl;
    if (!bar) return;
    bar.empty();
    if (!state) {
      bar.toggle(false);
      return;
    }
    bar.toggle(true);
    bar.createSpan({
      cls: 'sb-focus-badge',
      text: `⏱ ${formatFocusClock(state.remainingSeconds)}`,
    });
    const title = bar.createEl('button', {
      cls: 'sb-focus-task',
      text: `${t('focus.title')}: ${state.taskName}`,
      attr: { type: 'button' },
    });
    title.addEventListener('click', () => void this.workflows.openTask(state.task));
    const actions = bar.createDiv('sb-focus-actions');
    button(
      actions,
      t(state.paused ? 'focus.resume' : 'focus.pause'),
      state.paused ? 'play' : 'pause',
      () => this.brain.focus.toggle(),
    );
    button(actions, t('focus.complete'), 'check', () => {
      const task = state.task;
      this.brain.focus.stop();
      void this.workflows.toggleTask(task, true);
    });
    button(actions, t('focus.stop'), 'square', () => this.brain.focus.stop(), true);
  }

  /** Keyboard-first single-key shortcuts when focus is inside the dashboard and not typing in a field. */
  private handleDashboardShortcut(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target?.matches('input:not([type="checkbox"]), textarea, select, [contenteditable="true"]'))
      return;
    const key = event.key;
    if (key === '?') {
      event.preventDefault();
      this.workflows.showShortcuts();
    } else if (key === 'q' || key === 'Q' || key === 'n' || key === 'N') {
      event.preventDefault();
      this.headerEl?.querySelector<HTMLInputElement>('.sb-capture-input')?.focus();
    } else if (key === '/') {
      const search = this.bodyEl?.querySelector<HTMLInputElement>('.sb-search');
      if (!search) return;
      event.preventDefault();
      search.focus();
      search.select();
    } else if (key === 'g' || key === 'G') {
      event.preventDefault();
      void this.workflows.quickJump();
    } else if (/^[1-9]$/.test(key)) {
      const index = Number(key) - 1;
      const page = this.pages[index];
      if (!page) return;
      event.preventDefault();
      this.show(page.id);
    }
  }

  /** The arrow keys, Home and End move between the page buttons, as in other tab lists. */
  private moveNavFocus(event: KeyboardEvent): void {
    const tabs = Array.from(this.navEl?.children ?? []) as HTMLElement[];
    const index = tabs.indexOf(event.target as HTMLElement);
    const target: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: tabs.length - 1,
    };
    if (index < 0 || !(event.key in target)) return;
    event.preventDefault();
    tabs[(target[event.key] + tabs.length) % tabs.length].focus();
  }

  private createContext(component: Component): DashboardContext {
    let tasks: Promise<TaskItem[]> | null = null;
    return {
      app: this.app,
      brain: this.brain,
      workflows: this.workflows,
      state: this.viewState,
      tasks: () => (tasks ??= this.brain.tasks.all()),
      catalog: this.brain.catalog.snapshot(),
      component,
      listSizes: this.listSizes,
      keep: async (slot, key, build) => {
        const kept = this.kept.get(slot);
        if (kept?.key === key) return kept.element;
        const owner = this.addChild(new Component());
        const element = await build(owner);
        const replaced = this.kept.get(slot);
        if (replaced) this.removeChild(replaced.component);
        this.kept.set(slot, { key, element, component: owner });
        return element;
      },
      navigate: (pageId, state) => this.show(pageId, state),
      redraw: () => void this.shell?.render('sb-page'),
    };
  }
}
