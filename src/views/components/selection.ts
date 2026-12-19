import { t } from '../../i18n';

/** Items picked from a list to process together, by key, so the choice survives redrawing the list. */
export class Selection<T> {
  private readonly picked = new Map<string, T>();
  /** Called after an item is picked or dropped, e.g. to update a count. */
  onChange: () => void = () => {};

  constructor(private readonly keyOf: (item: T) => string) {}

  get size(): number {
    return this.picked.size;
  }

  has(item: T): boolean {
    return this.picked.has(this.keyOf(item));
  }

  set(item: T, picked: boolean): void {
    if (picked) this.picked.set(this.keyOf(item), item);
    else this.picked.delete(this.keyOf(item));
    this.onChange();
  }

  items(): T[] {
    return [...this.picked.values()];
  }

  clear(): void {
    this.picked.clear();
    this.onChange();
  }

  /** Keep the items still listed, as they are now; the others were processed or changed meanwhile. */
  retain(listed: T[]): void {
    const current = new Map(listed.map((item) => [this.keyOf(item), item]));
    for (const key of [...this.picked.keys()]) {
      const item = current.get(key);
      if (item) this.picked.set(key, item);
      else this.picked.delete(key);
    }
  }
}

/** The checkbox at the start of a row that picks the row's item. */
export function selectionBox<T>(
  row: HTMLElement,
  selection: Selection<T>,
  item: T,
  name: string,
): void {
  const box = row.createEl('input', {
    type: 'checkbox',
    cls: 'sb-select-check',
    attr: { 'aria-label': t('selection.item', { name }) },
  });
  box.checked = selection.has(item);
  row.toggleClass('is-selected', box.checked);
  box.addEventListener('change', () => {
    row.toggleClass('is-selected', box.checked);
    selection.set(item, box.checked);
  });
}

/** What a bar of selected items shows and does. */
export interface SelectionBar {
  /** Items listed here, and those of them selected. */
  listed: number;
  selectedHere(): number;
  /** All items selected, also those of lists not shown. */
  selected(): number;
  selectAll(checked: boolean): void;
  /** Fill in the buttons for what is selected; called whenever the selection changes. */
  renderActions(actions: HTMLElement): void;
}

/** Select all, the number selected, and the actions on them. Returns what to call when the selection changes. */
export function renderSelectionBar(parent: HTMLElement, bar: SelectionBar): () => void {
  const element = parent.createDiv('sb-batch-bar');
  const label = element.createEl('label', { cls: 'sb-batch-all' });
  const all = label.createEl('input', { type: 'checkbox' });
  label.createSpan({ text: t('inbox.selectAll') });
  const count = element.createSpan({ cls: 'sb-batch-count' });
  const actions = element.createDiv('sb-batch-actions');
  const update = () => {
    const here = bar.selectedHere();
    count.setText(t('inbox.selected', { count: bar.selected() }));
    all.checked = here === bar.listed;
    all.indeterminate = here > 0 && !all.checked;
    actions.empty();
    bar.renderActions(actions);
  };
  // Read once: picking each item updates the box as the count changes.
  all.addEventListener('change', () => bar.selectAll(all.checked));
  update();
  return update;
}
