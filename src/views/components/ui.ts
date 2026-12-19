import { setIcon, type TFile } from 'obsidian';
import { t } from '../../i18n';

export type ChipVariant = 'default' | 'accent' | 'success' | 'warning' | 'danger';

export interface SectionAction {
  label: string;
  icon: string;
  onClick: (event: MouseEvent) => void;
}

export interface SectionOptions {
  count?: number;
  description?: string;
  actions?: SectionAction[];
}

/** A titled block of the dashboard; returns the element its content goes into. */
export function section(
  parent: HTMLElement,
  title: string,
  options: SectionOptions = {},
): HTMLElement {
  const wrapper = parent.createDiv('sb-section');
  const header = wrapper.createDiv('sb-section-header');
  const heading = header.createEl('h3', { cls: 'sb-section-title', text: title });
  if (options.count !== undefined)
    heading.createSpan({ cls: 'sb-count', text: String(options.count) });
  if (options.actions?.length) {
    const actions = header.createDiv('sb-section-actions');
    for (const action of options.actions)
      button(actions, action.label, action.icon, action.onClick);
  }
  if (options.description)
    wrapper.createDiv({ cls: 'sb-section-description', text: options.description });
  return wrapper.createDiv('sb-section-body');
}

export function emptyState(parent: HTMLElement, text: string): void {
  parent.createDiv({ cls: 'sb-empty', text });
}

export function chip(
  parent: HTMLElement,
  text: string,
  variant: ChipVariant = 'default',
): HTMLElement {
  return parent.createSpan({ cls: `sb-chip is-${variant}`, text });
}

/** A button with an icon and a visible label, or only an icon with the label for screen readers and tooltips. */
export function button(
  parent: HTMLElement,
  label: string,
  icon: string,
  onClick: (event: MouseEvent) => void,
  iconOnly = false,
): HTMLButtonElement {
  const element = parent.createEl('button', {
    cls: iconOnly ? 'sb-button is-icon clickable-icon' : 'sb-button',
    attr: { type: 'button', 'aria-label': label },
  });
  setIcon(element.createSpan('sb-button-icon'), icon);
  if (!iconOnly) element.createSpan({ text: label });
  element.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick(event);
  });
  return element;
}

/** A note name that opens the note. */
export function fileLink(
  parent: HTMLElement,
  file: TFile,
  open: (file: TFile) => void,
  cls = 'sb-link',
): HTMLElement {
  const link = parent.createEl('a', { cls, text: file.basename, href: '#' });
  link.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    open(file);
  });
  return link;
}

/** A bar of how much is done, named for screen readers, e.g. "发布的进度", which they read as "1/3". */
export function progressBar(parent: HTMLElement, done: number, total: number, name: string): void {
  const percent = total ? Math.round((done / total) * 100) : 0;
  const wrapper = parent.createDiv({
    cls: 'sb-progress',
    attr: {
      role: 'progressbar',
      'aria-label': name,
      'aria-valuemin': '0',
      'aria-valuemax': '100',
      'aria-valuenow': String(percent),
      'aria-valuetext': `${done}/${total}`,
    },
  });
  wrapper.createDiv('sb-progress-track').createDiv('sb-progress-fill');
  wrapper.style.setProperty('--sb-progress', `${percent}%`);
  wrapper.createSpan({ cls: 'sb-progress-label', text: `${done}/${total}` });
}

export interface Tab {
  id: string;
  label: string;
  count?: number;
}

/** A row of filter tabs; selecting one calls back with its id. */
export function tabs(
  parent: HTMLElement,
  items: Tab[],
  activeId: string,
  onSelect: (id: string) => void,
): void {
  const bar = parent.createDiv({ cls: 'sb-tabs', attr: { role: 'tablist' } });
  for (const item of items) {
    const active = item.id === activeId;
    const tab = bar.createEl('button', {
      cls: active ? 'sb-tab is-active' : 'sb-tab',
      attr: { type: 'button', role: 'tab', 'aria-selected': String(active) },
    });
    tab.createSpan({ text: item.label });
    if (item.count !== undefined) tab.createSpan({ cls: 'sb-count', text: String(item.count) });
    tab.addEventListener('click', () => onSelect(item.id));
  }
}

/** "N more" under a shortened list, linking to the full list. */
export function moreLink(parent: HTMLElement, remaining: number, onClick: () => void): void {
  if (remaining <= 0) return;
  const link = parent.createEl('a', {
    cls: 'sb-more-link',
    text: t('common.moreItems', { count: remaining }),
    href: '#',
  });
  link.addEventListener('click', (event) => {
    event.preventDefault();
    onClick();
  });
}

/**
 * A part folded under a line, such as the tasks already done, that stays open or shut while the page redraws: `sizes`
 * is the page's map of list sizes, which remembers it under `key`.
 */
export function foldable(
  parent: HTMLElement,
  summary: string,
  sizes: Map<string, number>,
  key: string,
): HTMLElement {
  const details = parent.createEl('details', { cls: 'sb-archive' });
  details.createEl('summary', { text: summary });
  details.open = sizes.has(key);
  details.addEventListener('toggle', () => {
    if (details.open) sizes.set(key, 1);
    else sizes.delete(key);
  });
  return details;
}

/** How many rows a long list shows at first, and how many each "Show more" adds. */
export const PAGE_SIZE = 50;

/** Showing a long list a page at a time. */
export interface Paging {
  /**
   * Names the list on its page, e.g. `tasks:all:none`, so a redraw keeps showing as many rows as were shown;
   * without a key a redraw starts at the first page again.
   */
  key?: string;
  size?: number;
}

/**
 * The rows of a long list a page at a time, so a list of thousands of tasks still draws quickly: `renderRows(from,
 * to)` adds those rows to the list, and "Show more" after it adds the next page in place, without redrawing the page.
 * `sizes` remembers how far each keyed list was expanded.
 */
export function pageRows(
  parent: HTMLElement,
  total: number,
  sizes: Map<string, number>,
  { key, size = PAGE_SIZE }: Paging,
  renderRows: (from: number, to: number) => void,
): void {
  let shown = Math.min(total, Math.max(size, (key && sizes.get(key)) || 0));
  renderRows(0, shown);
  if (shown >= total) return;
  const label = () => t('common.showMore', { count: Math.min(size, total - shown) });
  const more = button(parent, label(), 'chevrons-down', () => {
    const next = Math.min(total, shown + size);
    renderRows(shown, next);
    shown = next;
    if (key) sizes.set(key, shown);
    if (shown >= total) {
      more.remove();
      return;
    }
    more.setAttr('aria-label', label());
    more.lastElementChild?.setText(label());
  });
  more.addClass('sb-more-button');
}
