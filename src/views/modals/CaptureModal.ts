import { Modal, Setting, type App } from 'obsidian';
import type { CaptureField } from '../../core/captureParse';
import { recurrenceChoices } from '../../core/tasks/recurrence';
import { readReminder, reminderOf, type Reminder } from '../../core/tasks/reminders';
import { PRIORITIES, priorityLabel, type Priority } from '../../core/tasks/taskLine';
import type { CaptureInput as BaseCaptureInput } from '../../core/uri';
import { t } from '../../i18n';

export interface CaptureHintChip {
  field: CaptureField;
  label: string;
}

export interface CaptureInput extends BaseCaptureInput {
  priority?: Priority;
  recurrence?: string;
  reminder?: Reminder;
  projectPath?: string;
  ignore?: ReadonlySet<CaptureField>;
}

export interface CaptureModalOptions {
  today?: string;
  projects?: { path: string; name: string }[];
  parseHints?: (text: string, ignore: ReadonlySet<CaptureField>) => CaptureHintChip[];
}

/** Quick capture with full options: live NLP preview chips (dismissible), project, priority, repeat & reminder. */
export class CaptureModal extends Modal {
  private readonly input: CaptureInput;
  private readonly ignored = new Set<CaptureField>();
  private taskOptionsEl: HTMLElement | null = null;
  private hintsEl: HTMLElement | null = null;
  private reminderText = '';
  private submitting = false;

  constructor(
    app: App,
    initial: Partial<CaptureInput>,
    private readonly onSubmit: (input: CaptureInput) => Promise<boolean>,
    private readonly options: CaptureModalOptions = {},
  ) {
    super(app);
    this.input = {
      ...initial,
      kind: initial.kind ?? 'task',
      text: initial.text ?? '',
      myDay: initial.myDay ?? false,
    };
  }

  onOpen(): void {
    const { contentEl } = this;
    this.titleEl.setText(t('command.quickCapture'));
    contentEl.addClass('sb-modal');
    new Setting(contentEl).setName(t('capture.as')).addDropdown((dropdown) =>
      dropdown
        .addOption('task', t('capture.task'))
        .addOption('note', t('capture.ideaOrNote'))
        .setValue(this.input.kind)
        .onChange((value) => {
          this.input.kind = value === 'note' ? 'note' : 'task';
          this.taskOptionsEl?.toggle(this.input.kind === 'task');
          this.updateHints();
        }),
    );

    const textArea = contentEl.createEl('textarea', {
      cls: 'sb-capture-text',
      attr: {
        rows: '4',
        placeholder: t('capture.placeholder'),
        'aria-label': t('capture.content'),
      },
    });
    textArea.value = this.input.text;
    textArea.addEventListener('input', () => {
      this.input.text = textArea.value;
      this.updateHints();
    });
    textArea.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      // A task is one line; notes may span lines and are saved with Ctrl/Cmd + Enter.
      if (event.metaKey || event.ctrlKey || (this.input.kind === 'task' && !event.shiftKey)) {
        event.preventDefault();
        void this.submit();
      }
    });

    this.hintsEl = contentEl.createDiv({
      cls: 'sb-capture-hints',
      attr: { 'aria-live': 'polite' },
    });

    this.taskOptionsEl = contentEl.createDiv();
    new Setting(this.taskOptionsEl).setName(t('task.addToMyDay')).addToggle((toggle) =>
      toggle.setValue(this.input.myDay).onChange((value) => {
        this.input.myDay = value;
      }),
    );
    new Setting(this.taskOptionsEl).setName(t('task.due')).addText((text) => {
      text.inputEl.type = 'date';
      text.setValue(this.input.due ?? '').onChange((value) => {
        this.input.due = value || undefined;
      });
    });

    if (this.options.projects?.length) {
      new Setting(this.taskOptionsEl).setName(t('capture.project')).addDropdown((dropdown) => {
        dropdown.addOption('', t('common.inbox'));
        for (const project of this.options.projects ?? []) {
          dropdown.addOption(project.path, project.name);
        }
        dropdown.setValue(this.input.projectPath ?? '').onChange((value) => {
          this.input.projectPath = value || undefined;
        });
      });
    }

    new Setting(this.taskOptionsEl).setName(t('capture.priority')).addDropdown((dropdown) => {
      for (const level of PRIORITIES) dropdown.addOption(level, priorityLabel(level));
      dropdown.setValue(this.input.priority ?? 'none').onChange((value) => {
        this.input.priority = value === 'none' ? undefined : (value as Priority);
      });
    });

    new Setting(this.taskOptionsEl).setName(t('capture.recurrence')).addDropdown((dropdown) => {
      dropdown.addOption('', t('common.none'));
      for (const choice of recurrenceChoices(false)) {
        if (choice.value) dropdown.addOption(choice.value, choice.label);
      }
      dropdown.setValue(this.input.recurrence ?? '').onChange((value) => {
        this.input.recurrence = value || undefined;
      });
    });

    new Setting(this.taskOptionsEl).setName(t('capture.reminder')).addText((text) => {
      text
        .setPlaceholder(t('capture.reminderPlaceholder'))
        .setValue(this.reminderText)
        .onChange((value) => {
          this.reminderText = value;
        });
    });

    this.taskOptionsEl.toggle(this.input.kind === 'task');
    this.updateHints();

    new Setting(contentEl).addButton((button) =>
      button
        .setButtonText(t('capture.submit'))
        .setCta()
        .onClick(() => void this.submit()),
    );
    window.setTimeout(() => textArea.focus(), 0);
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private updateHints(): void {
    const container = this.hintsEl;
    if (!container) return;
    container.empty();
    if (this.input.kind !== 'task' || !this.options.parseHints) {
      container.toggle(false);
      return;
    }
    const hints = this.options.parseHints(this.input.text, this.ignored);
    container.toggle(hints.length > 0);
    for (const item of hints) {
      const btn = container.createEl('button', {
        cls: 'sb-chip is-accent sb-capture-hint is-dismissible',
        text: `${item.label} ×`,
        attr: {
          type: 'button',
          title: t('capture.dismissHint', { label: item.label }),
        },
      });
      btn.addEventListener('click', () => {
        this.ignored.add(item.field);
        this.updateHints();
      });
    }
  }

  private async submit(): Promise<void> {
    const text = this.input.text.trim();
    if (!text || this.submitting) return;
    const reminderRaw = this.reminderText.trim();
    const reminder =
      reminderRaw && this.options.today
        ? (reminderOf(`(@${reminderRaw})`) ??
          readReminder(reminderRaw, this.options.today, new Date()) ??
          undefined)
        : this.input.reminder;
    this.submitting = true;
    const saved = await this.onSubmit({
      ...this.input,
      text,
      reminder,
      ignore: this.ignored.size ? new Set(this.ignored) : undefined,
    });
    this.submitting = false;
    if (saved) this.close();
  }
}
