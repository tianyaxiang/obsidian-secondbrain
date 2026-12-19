import type { CaptureField } from '../../core/captureParse';
import { t } from '../../i18n';
import type { Workflows } from '../../workflows';
import type { CaptureInput } from '../modals/CaptureModal';
import { button } from './ui';

/** Ultimate Brain's quick capture: one line at the top of the dashboard with dismissible NLP chips & #Project autocomplete. */
export function renderCaptureBar(
  parent: HTMLElement,
  workflows: Workflows,
  initial: Partial<CaptureInput> = {},
): void {
  const kinds: { kind: CaptureInput['kind']; label: string; placeholder: string }[] = [
    { kind: 'task', label: t('capture.task'), placeholder: t('capture.taskPlaceholder') },
    { kind: 'note', label: t('capture.idea'), placeholder: t('capture.ideaPlaceholder') },
  ];
  const bar = parent.createDiv('sb-capture');
  let current = kinds.find((option) => option.kind === initial.kind) ?? kinds[0];
  const ignored = new Set<CaptureField>();
  const switcher = bar.createDiv({
    cls: 'sb-segmented',
    attr: { role: 'radiogroup', 'aria-label': t('capture.kind') },
  });
  const input = bar.createEl('input', {
    type: 'text',
    cls: 'sb-capture-input',
    attr: { 'aria-label': t('command.quickCapture') },
  });
  input.value = initial.text ?? '';
  // Live parsed chips (date, repeat, priority, reminder, #project); click any chip to dismiss false positives.
  const hintsEl = bar.createDiv({
    cls: 'sb-capture-hints sb-capture-hint',
    attr: { 'aria-live': 'polite' },
  });
  // `#Project` inline autocomplete popover.
  const suggestEl = bar.createDiv({ cls: 'sb-capture-suggest' });
  suggestEl.toggle(false);
  let suggestions: string[] = [];
  let suggestIndex = 0;

  const hideSuggest = () => {
    suggestions = [];
    suggestEl.empty();
    suggestEl.toggle(false);
  };

  const applySuggestion = (name: string) => {
    const pos = input.selectionStart ?? input.value.length;
    const before = input.value.slice(0, pos);
    const match = /(^|\s)#([^\s#]*)$/.exec(before);
    if (!match) return;
    const token = /\s/.test(name) ? `#[[${name}]] ` : `#${name} `;
    const start = pos - match[2].length - 1;
    input.value = input.value.slice(0, start) + token + input.value.slice(pos);
    const nextPos = start + token.length;
    input.setSelectionRange(nextPos, nextPos);
    ignored.delete('project');
    hideSuggest();
    showHint();
    input.focus();
  };

  const updateSuggest = () => {
    if (current.kind !== 'task') {
      hideSuggest();
      return;
    }
    const pos = input.selectionStart ?? input.value.length;
    const before = input.value.slice(0, pos);
    const match = /(^|\s)#([^\s#]*)$/.exec(before);
    if (!match) {
      hideSuggest();
      return;
    }
    const query = match[2].toLowerCase();
    const names = workflows.projectNames?.() ?? [];
    suggestions = names.filter((name) => name.toLowerCase().includes(query)).slice(0, 6);
    if (!suggestions.length) {
      hideSuggest();
      return;
    }
    suggestIndex = Math.min(suggestIndex, suggestions.length - 1);
    suggestEl.empty();
    suggestions.forEach((name, idx) => {
      const item = suggestEl.createEl('button', {
        cls: idx === suggestIndex ? 'sb-suggest-item is-selected' : 'sb-suggest-item',
        text: `#${name}`,
        attr: { type: 'button' },
      });
      item.addEventListener('mousedown', (event) => {
        event.preventDefault();
        applySuggestion(name);
      });
    });
    suggestEl.toggle(true);
  };

  const showHint = () => {
    hintsEl.empty();
    if (current.kind !== 'task') {
      hintsEl.toggle(false);
      return;
    }
    const chips = workflows.captureHints ? workflows.captureHints(input.value, ignored) : [];
    if (!chips.length) {
      // Fallback for older mocks that only expose captureHint()
      const legacy = !workflows.captureHints ? workflows.captureHint(input.value) : null;
      if (legacy) {
        hintsEl.createSpan({ cls: 'sb-chip is-accent sb-capture-hint', text: legacy });
        hintsEl.toggle(true);
        return;
      }
      hintsEl.toggle(false);
      return;
    }
    for (const chipItem of chips) {
      const el = hintsEl.createEl('button', {
        cls: 'sb-chip is-accent sb-capture-chip is-dismissible',
        text: chipItem.label,
        attr: {
          type: 'button',
          title: t('capture.dismissHint', { label: chipItem.label }),
        },
      });
      el.addEventListener('click', (event) => {
        event.stopPropagation();
        ignored.add(chipItem.field);
        showHint();
        input.focus();
      });
    }
    hintsEl.toggle(true);
  };

  input.addEventListener('input', () => {
    if (!input.value.trim()) ignored.clear();
    showHint();
    updateSuggest();
  });
  input.addEventListener('blur', () => {
    window.setTimeout(hideSuggest, 120);
  });

  const options = kinds.map((option) => {
    const element = switcher.createEl('button', {
      text: option.label,
      attr: { type: 'button', role: 'radio' },
    });
    element.addEventListener('click', () => {
      current = option;
      update();
      input.focus();
    });
    return { option, element };
  });
  const update = () => {
    bar.dataset.kind = current.kind;
    for (const { option, element } of options) {
      element.toggleClass('is-active', option === current);
      element.setAttr('aria-checked', String(option === current));
    }
    input.placeholder = current.placeholder;
    showHint();
    updateSuggest();
  };

  const submit = async () => {
    const text = input.value.trim();
    if (!text || input.disabled) return;
    hideSuggest();
    input.disabled = true;
    const saved = await workflows.capture({
      kind: current.kind,
      text,
      myDay: false,
      ignore: ignored.size ? new Set(ignored) : undefined,
    });
    input.disabled = false;
    if (saved) {
      input.value = '';
      ignored.clear();
    }
    showHint();
    input.focus();
  };
  input.addEventListener('keydown', (event) => {
    if (suggestions.length) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        suggestIndex = (suggestIndex + 1) % suggestions.length;
        updateSuggest();
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        suggestIndex = (suggestIndex - 1 + suggestions.length) % suggestions.length;
        updateSuggest();
        return;
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && !event.isComposing) {
        event.preventDefault();
        applySuggestion(suggestions[suggestIndex]);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        hideSuggest();
        return;
      }
    }
    // Enter saves, except while an input method is composing Chinese text.
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      void submit();
    }
  });
  button(bar, t('common.save'), 'corner-down-left', () => void submit(), true);
  button(
    bar,
    t('capture.more'),
    'maximize-2',
    () => {
      const draft = input.value;
      workflows.quickCapture({ kind: current.kind, text: draft }, () => {
        if (input.value === draft) {
          input.value = '';
          ignored.clear();
        }
        showHint();
      });
    },
    true,
  );
  update();
}
