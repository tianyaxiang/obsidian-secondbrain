import { t } from '../../i18n';
import type { DashboardContext } from '../context';
import { button } from './ui';

/**
 * A line that adds a task in place, e.g. to a project: Enter saves it, and the date read from the text, such as
 * "📅 明天", shows beside it before saving. `focusKey` keeps the cursor in the line while the page redraws, so tasks
 * can be added one after another.
 */
export function renderTaskInput(
  parent: HTMLElement,
  context: DashboardContext,
  { placeholder, focusKey }: { placeholder: string; focusKey: string },
  add: (text: string) => Promise<boolean>,
): HTMLInputElement {
  const row = parent.createDiv('sb-capture sb-task-input');
  const input = row.createEl('input', {
    type: 'text',
    cls: 'sb-capture-input',
    attr: { placeholder, 'aria-label': placeholder, 'data-keep-focus': focusKey },
  });
  const hint = row.createSpan({
    cls: 'sb-chip is-accent sb-capture-hint',
    attr: { 'aria-live': 'polite' },
  });
  const showHint = () => {
    const text = context.workflows.captureHint(input.value);
    hint.setText(text ?? '');
    hint.toggle(!!text);
  };
  input.addEventListener('input', showHint);
  const submit = async () => {
    const text = input.value.trim();
    if (!text || input.disabled) return;
    input.disabled = true;
    const saved = await add(text);
    input.disabled = false;
    if (saved) input.value = '';
    showHint();
    input.focus();
  };
  input.addEventListener('keydown', (event) => {
    // Enter saves, except while an input method is composing Chinese text.
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      void submit();
    }
  });
  button(row, t('common.save'), 'corner-down-left', () => void submit(), true);
  showHint();
  return input;
}
