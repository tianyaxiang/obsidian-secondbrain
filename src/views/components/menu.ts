import { Menu } from 'obsidian';
import type { DashboardContext } from '../context';

/** An entry of a context menu. Menus are lists of these, so new actions are added without changing the menus. */
export interface MenuAction<T> {
  /** Actions of a group are shown together, separated from the next group. */
  readonly group: string;
  readonly icon: string;
  title(subject: T, context: DashboardContext): string;
  visible?(subject: T, context: DashboardContext): boolean;
  checked?(subject: T, context: DashboardContext): boolean;
  run(subject: T, context: DashboardContext): void;
}

export function showMenu<T>(
  event: MouseEvent,
  subject: T,
  actions: readonly MenuAction<T>[],
  context: DashboardContext,
): void {
  const menu = new Menu();
  let group: string | undefined;
  for (const action of actions) {
    if (action.visible && !action.visible(subject, context)) continue;
    if (group !== undefined && action.group !== group) menu.addSeparator();
    group = action.group;
    menu.addItem((item) => {
      item
        .setTitle(action.title(subject, context))
        .setIcon(action.icon)
        .onClick(() => action.run(subject, context));
      if (action.checked) item.setChecked(action.checked(subject, context));
    });
  }
  menu.showAtMouseEvent(event);
}

/** Right-clicking the element, or a long press where that opens menus, shows the menu of its "more" button. */
export function contextMenu<T>(
  element: HTMLElement,
  subject: T,
  actions: readonly MenuAction<T>[],
  context: DashboardContext,
): void {
  element.addEventListener('contextmenu', (event) => {
    if ((event.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) return;
    // The innermost item shows its menu, e.g. a task listed inside a goal.
    event.preventDefault();
    event.stopPropagation();
    showMenu(event, subject, actions, context);
  });
}
