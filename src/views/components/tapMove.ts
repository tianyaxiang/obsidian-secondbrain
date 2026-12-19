import { t } from '../../i18n';
import { button } from './ui';

/**
 * Moving by tapping, where dragging is not available as on phones: pick an item with its move button, then tap
 * "Move here" where it goes. Tapping the move button again puts the item back.
 */
export class TapMove<T> {
  private picked: { item: T; element: HTMLElement } | null = null;

  /** `root` holds the items and their targets; while an item is picked, it shows the targets. */
  constructor(private readonly root: HTMLElement) {}

  /** The button that picks an item shown by `element`. */
  pickButton(parent: HTMLElement, element: HTMLElement, item: T): void {
    button(
      parent,
      t('move.pick'),
      'move',
      () => {
        const again = this.picked?.item === item;
        this.cancel();
        if (again) return;
        this.picked = { item, element };
        element.addClass('is-picked');
        this.root.addClass('is-moving');
      },
      true,
    );
  }

  /** A "Move here" button at the end of a place an item can go; `move` gets the item and the element showing it. */
  target(element: HTMLElement, move: (item: T, shown: HTMLElement) => void): void {
    const here = element.createEl('button', {
      cls: 'sb-move-here',
      text: t('move.here'),
      attr: { type: 'button' },
    });
    here.addEventListener('click', (event) => {
      event.stopPropagation();
      const picked = this.picked;
      this.cancel();
      if (picked) move(picked.item, picked.element);
    });
  }

  cancel(): void {
    this.picked?.element.removeClass('is-picked');
    this.picked = null;
    this.root.removeClass('is-moving');
  }
}
