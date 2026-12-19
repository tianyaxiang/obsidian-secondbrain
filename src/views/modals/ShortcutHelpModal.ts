import { Modal, type App } from 'obsidian';
import { t, type MessageKey } from '../../i18n';

const SHORTCUTS: [string, MessageKey][] = [
  ['Q / N', 'shortcuts.capture'],
  ['/', 'shortcuts.search'],
  ['1–9', 'shortcuts.pages'],
  ['G', 'shortcuts.jump'],
  ['Ctrl/Cmd + Z', 'shortcuts.undo'],
  ['↑ / ↓', 'shortcuts.moveRows'],
  ['Space', 'shortcuts.completeRow'],
  ['E', 'shortcuts.editRow'],
  ['T', 'shortcuts.todayRow'],
  ['D', 'shortcuts.dueRow'],
  ['P', 'shortcuts.priorityRow'],
  ['M', 'shortcuts.moveRow'],
  ['Enter', 'shortcuts.openRow'],
  ['Shift + F10', 'shortcuts.menuRow'],
  ['?', 'shortcuts.help'],
];

/** Keyboard shortcut cheatsheet overlay for keyboard-first power users. */
export class ShortcutHelpModal extends Modal {
  constructor(app: App) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    this.titleEl.setText(t('shortcuts.title'));
    contentEl.addClass('sb-modal', 'sb-shortcuts-modal');
    const grid = contentEl.createDiv('sb-shortcuts-grid');
    for (const [keys, label] of SHORTCUTS) {
      const row = grid.createDiv('sb-shortcut-row');
      row.createEl('kbd', { cls: 'sb-kbd', text: keys });
      row.createSpan({ text: t(label) });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
