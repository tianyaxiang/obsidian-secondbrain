import { Component, type ItemView } from 'obsidian';

const BUSY_RETRY = 500;
const DEFAULT_SCROLLERS = '.sb-kanban, .sb-calendar-scroll, .sb-timeline-scroll';

export interface ReactiveShellOptions {
  /** Selectors whose elements block redraw while present (e.g. active drag or tap-move). */
  busySelector?: string;
  /** Selectors whose horizontal scroll positions are preserved across same-page redraws. */
  scrollers?: string;
  /** Defer refreshes while the view is hidden in a collapsed sidebar or background tab. */
  deferWhenHidden?: boolean;
}

export interface SwapState {
  /** Whether the new DOM represents the same logical view/state as the previous render. */
  same: boolean;
}

/**
 * Shared reactive rendering controller for ItemViews (DashboardView, TodayView).
 * Centralises version-guarded off-screen rendering, IME composition & drag deferral,
 * visibility throttling, focus/selection restoration, and Obsidian Component lifecycle.
 */
export class ReactiveShell {
  private renderVersion = 0;
  private composing = false;
  private stale = false;
  private retryTimer: number | null = null;
  private activeComponent: Component | null = null;
  private bodyEl: HTMLElement | null = null;

  constructor(
    private readonly view: ItemView,
    private readonly renderBody: (next: HTMLElement, component: Component) => Promise<SwapState>,
    private readonly options: ReactiveShellOptions = {},
  ) {}

  attach(bodyEl: HTMLElement): void {
    this.bodyEl = bodyEl;
    this.view.contentEl.addEventListener('compositionstart', () => {
      this.composing = true;
    });
    this.view.contentEl.addEventListener('compositionend', () => {
      this.composing = false;
    });
    if (this.options.deferWhenHidden !== false) {
      this.view.registerEvent(
        this.view.app.workspace.on('active-leaf-change', () => {
          if (this.stale && this.view.contentEl.isShown()) this.requestRefresh();
        }),
      );
    }
  }

  dispose(): void {
    this.renderVersion++;
    if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.activeComponent) this.view.removeChild(this.activeComponent);
    this.activeComponent = null;
  }

  requestRefresh(): void {
    if (this.options.deferWhenHidden !== false && !this.view.contentEl.isShown()) {
      this.stale = true;
      return;
    }
    const busySelector = this.options.busySelector;
    if (this.composing || (busySelector && this.bodyEl?.querySelector(busySelector))) {
      if (this.retryTimer === null) {
        this.retryTimer = window.setTimeout(() => {
          this.retryTimer = null;
          this.requestRefresh();
        }, BUSY_RETRY);
      }
      return;
    }
    this.stale = false;
    void this.render();
  }

  async render(pageClass = 'sb-page'): Promise<void> {
    const body = this.bodyEl;
    if (!body) return;
    const version = ++this.renderVersion;
    body.setAttr('aria-busy', 'true');
    const next = createDiv(pageClass);
    const component = this.view.addChild(new Component());
    let swapState: SwapState = { same: true };
    try {
      swapState = await this.renderBody(next, component);
    } catch (error) {
      console.error('[SecondBrain] View render failed:', error);
      next.empty();
      swapState = { same: true };
    }
    if (version !== this.renderVersion) {
      this.view.removeChild(component);
      return;
    }
    this.swap(body, next, swapState.same);
    body.removeAttribute('aria-busy');
    if (this.activeComponent) this.view.removeChild(this.activeComponent);
    this.activeComponent = component;
  }

  private swap(body: HTMLElement, next: HTMLElement, same: boolean): void {
    const scrollers = this.options.scrollers ?? DEFAULT_SCROLLERS;
    const scrollTop = same ? this.view.contentEl.scrollTop : 0;
    const scrolled = same
      ? Array.from(body.querySelectorAll(scrollers), (element) => element.scrollLeft)
      : [];
    const focused = body.ownerDocument.activeElement;
    const typing =
      same &&
      focused?.tagName === 'INPUT' &&
      body.contains(focused) &&
      (focused as HTMLInputElement).dataset.keepFocus
        ? (focused as HTMLInputElement)
        : null;
    const typed = typing && {
      key: typing.dataset.keepFocus!,
      value: typing.value,
      start: typing.selectionStart,
      end: typing.selectionEnd,
    };
    body.replaceChildren(next);
    this.view.contentEl.scrollTop = scrollTop;
    next.querySelectorAll(scrollers).forEach((element, index) => {
      element.scrollLeft = scrolled[index] ?? 0;
    });
    if (!typed) return;
    const input = next.querySelector<HTMLInputElement>(
      `input[data-keep-focus="${CSS.escape(typed.key)}"]`,
    );
    if (!input) return;
    if (input.value !== typed.value) {
      input.value = typed.value;
      input.dispatchEvent(new Event('input'));
    }
    input.focus();
    input.setSelectionRange(typed.start, typed.end);
  }
}
