import { Platform } from 'obsidian';
import { t } from '../../i18n';
import { TapMove } from './tapMove';
import { button } from './ui';

export interface BoardColumn<T> {
  id: string;
  label: string;
  items: T[];
}

export interface BoardOptions<T> {
  renderCard(container: HTMLElement, item: T): void;
  /** Dropping a card on another column; without it cards cannot be dragged. */
  onMove?(item: T, columnId: string): Promise<unknown> | void;
  /** A "+" in each column header, e.g. to create an item with that column's status. */
  onAdd?(columnId: string): void;
  emptyText?: string;
}

// A private type, so dropping a card on a note or another app inserts nothing.
const DRAG_TYPE = 'application/x-secondbrain-card';

/** A kanban board: columns side by side, cards dragged between them with the mouse, or moved by tapping on phones. */
export function renderBoard<T>(
  parent: HTMLElement,
  columns: BoardColumn<T>[],
  options: BoardOptions<T>,
): void {
  const board = parent.createDiv('sb-kanban');
  let dragged: { item: T; from: string; card: HTMLElement } | null = null;
  const mover = Platform.isMobile && options.onMove ? new TapMove<T>(board) : null;
  const columnOf = new Map<T, string>();
  // Each column's count and cards, kept right when a card moves before the dashboard redraws.
  const columnEls = new Map<string, { count: HTMLElement; cards: HTMLElement }>();
  const empty = (cards: HTMLElement) =>
    cards.createDiv({ cls: 'sb-kanban-empty', text: options.emptyText ?? t('common.empty') });
  const recount = (id: string) => {
    const parts = columnEls.get(id);
    if (!parts) return;
    const shown = parts.cards.querySelectorAll('.sb-kanban-card').length;
    parts.count.setText(String(shown));
    if (!shown && !parts.cards.querySelector('.sb-kanban-empty')) empty(parts.cards);
  };
  const clearTargets = () =>
    board
      .querySelectorAll('.is-drop-target')
      .forEach((element) => element.removeClass('is-drop-target'));

  for (const column of columns) {
    const columnEl = board.createDiv({
      cls: 'sb-kanban-column',
      attr: { 'data-column': column.id },
    });
    const header = columnEl.createDiv('sb-kanban-header');
    header.createSpan({ cls: 'sb-kanban-title', text: column.label });
    const count = header.createSpan({ cls: 'sb-count', text: String(column.items.length) });
    if (options.onAdd)
      button(
        header,
        t('board.addIn', { column: column.label }),
        'plus',
        () => options.onAdd!(column.id),
        true,
      );
    const cards = columnEl.createDiv('sb-kanban-cards');
    columnEls.set(column.id, { count, cards });

    for (const item of column.items) {
      const card = cards.createDiv('sb-kanban-card');
      options.renderCard(card, item);
      columnOf.set(item, column.id);
      if (!options.onMove) continue;
      if (mover) {
        mover.pickButton(card.createDiv('sb-card-move'), card, item);
        continue;
      }
      card.draggable = true;
      card.addEventListener('dragstart', (event) => {
        dragged = { item, from: column.id, card };
        event.dataTransfer?.setData(DRAG_TYPE, column.id);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
        card.addClass('is-dragging');
      });
      card.addEventListener('dragend', () => {
        card.removeClass('is-dragging');
        dragged = null;
        clearTargets();
      });
    }
    if (!column.items.length) empty(cards);
    if (!options.onMove) continue;
    const moveHere = (item: T, card: HTMLElement) => {
      const from = columnOf.get(item);
      if (from === column.id) return;
      columnOf.set(item, column.id);
      // Show the card in its new column at once; the dashboard redraws after the note is saved.
      cards.querySelector('.sb-kanban-empty')?.remove();
      cards.appendChild(card);
      if (from !== undefined) recount(from);
      recount(column.id);
      void options.onMove!(item, column.id);
    };
    if (mover) {
      mover.target(columnEl, moveHere);
      continue;
    }

    columnEl.addEventListener('dragover', (event) => {
      if (!dragged || dragged.from === column.id) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      columnEl.addClass('is-drop-target');
    });
    columnEl.addEventListener('dragleave', (event) => {
      if (!columnEl.contains(event.relatedTarget as Node | null))
        columnEl.removeClass('is-drop-target');
    });
    columnEl.addEventListener('drop', (event) => {
      event.preventDefault();
      clearTargets();
      if (dragged) moveHere(dragged.item, dragged.card);
    });
  }
}
