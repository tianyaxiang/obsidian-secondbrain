import { Modal, Setting, type App, type TFile } from 'obsidian';
import { recurrenceChoices } from '../../core/tasks/recurrence';
import { readReminder, reminderOf, type Reminder } from '../../core/tasks/reminders';
import { isDone, PRIORITIES, priorityLabel, type Priority } from '../../core/tasks/taskLine';
import { displayText } from '../../core/text';
import { t } from '../../i18n';
import type { TaskItem } from '../../services/taskRepository';

export interface TaskEditResult {
  description: string;
  myDay: boolean;
  due: string | null;
  start: string | null;
  priority: Priority;
  recurrence: string | null;
  reminder: Reminder | null;
  /** Target project path; empty means keep in current note, '__list__' means move to task list. */
  projectPath: string;
}

export interface TaskEditCallbacks {
  onSave(result: TaskEditResult): Promise<boolean>;
  onAddSubtask(text: string): Promise<TaskItem[] | null>;
  onToggleSubtask(subtask: TaskItem, done: boolean): Promise<boolean>;
  onOpenNote(): void;
  onStartFocus?(): void;
}

/**
 * In-place task inspector and editor: edit text, dates, priority, repeat, reminder, project,
 * and manage/add subtasks directly from the dashboard without leaving flow.
 */
export class TaskEditModal extends Modal {
  private description: string;
  private myDay: boolean;
  private due: string;
  private start: string;
  private priority: Priority;
  private recurrence: string;
  private reminderText: string;
  private projectPath = '';
  private subtasks: TaskItem[];
  private submitting = false;

  constructor(
    app: App,
    private readonly task: TaskItem,
    private readonly today: string,
    private readonly projects: TFile[],
    initialSubtasks: TaskItem[],
    private readonly callbacks: TaskEditCallbacks,
  ) {
    super(app);
    this.description = displayText(task.description);
    this.myDay = !task.someday && !!task.scheduled && task.scheduled <= today;
    this.due = task.due ?? '';
    this.start = task.start ?? '';
    this.priority = task.priority;
    this.recurrence = task.recurrence ?? '';
    const existingReminder = reminderOf(task.description);
    this.reminderText = existingReminder ? `${existingReminder.date} ${existingReminder.time}` : '';
    this.subtasks = [...initialSubtasks];
  }

  onOpen(): void {
    const { contentEl } = this;
    this.titleEl.setText(t('task.editTitle'));
    contentEl.addClass('sb-modal', 'sb-task-edit-modal');

    const descInput = contentEl.createEl('input', {
      type: 'text',
      cls: 'sb-edit-desc',
      attr: {
        'aria-label': t('task.description'),
        placeholder: t('task.description'),
      },
    });
    descInput.value = this.description;
    descInput.addEventListener('input', () => {
      this.description = descInput.value;
    });
    descInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        void this.submit();
      }
    });

    new Setting(contentEl).setName(t('task.addToMyDay')).addToggle((toggle) =>
      toggle.setValue(this.myDay).onChange((value) => {
        this.myDay = value;
      }),
    );

    new Setting(contentEl).setName(t('task.due')).addText((text) => {
      text.inputEl.type = 'date';
      text.setValue(this.due).onChange((value) => {
        this.due = value;
      });
    });

    new Setting(contentEl).setName(t('task.deferUntil')).addText((text) => {
      text.inputEl.type = 'date';
      text.setValue(this.start).onChange((value) => {
        this.start = value;
      });
    });

    new Setting(contentEl).setName(t('capture.priority')).addDropdown((dropdown) => {
      for (const level of PRIORITIES) dropdown.addOption(level, priorityLabel(level));
      dropdown.setValue(this.priority).onChange((value) => {
        this.priority = value as Priority;
      });
    });

    new Setting(contentEl).setName(t('capture.recurrence')).addDropdown((dropdown) => {
      dropdown.addOption('', t('common.none'));
      const presets = recurrenceChoices(false);
      for (const choice of presets) {
        if (choice.value) dropdown.addOption(choice.value, choice.label);
      }
      if (this.recurrence && !presets.some((c) => c.value === this.recurrence)) {
        dropdown.addOption(this.recurrence, this.recurrence);
      }
      dropdown.setValue(this.recurrence).onChange((value) => {
        this.recurrence = value;
      });
    });

    new Setting(contentEl).setName(t('capture.reminder')).addText((text) => {
      text
        .setPlaceholder(t('capture.reminderPlaceholder'))
        .setValue(this.reminderText)
        .onChange((value) => {
          this.reminderText = value;
        });
    });

    new Setting(contentEl).setName(t('menu.moveToProject')).addDropdown((dropdown) => {
      dropdown.addOption('', t('process.keep'));
      dropdown.addOption('__list__', t('group.taskList'));
      for (const project of this.projects) {
        if (project.path !== this.task.file.path)
          dropdown.addOption(project.path, project.basename);
      }
      dropdown.setValue(this.projectPath).onChange((value) => {
        this.projectPath = value;
      });
    });

    // Subtasks management block
    const subSection = contentEl.createDiv('sb-edit-subtasks');
    subSection.createDiv({ cls: 'sb-edit-subtasks-title', text: t('task.subtasksHeading') });
    const subListEl = subSection.createDiv('sb-edit-subtasks-list');
    const renderSubtasks = () => {
      subListEl.empty();
      for (const sub of this.subtasks) {
        const row = subListEl.createDiv('sb-edit-subtask-row');
        const box = row.createEl('input', {
          type: 'checkbox',
          cls: 'task-list-item-checkbox',
          attr: { 'aria-label': displayText(sub.description) || t('task.empty') },
        });
        box.checked = isDone(sub);
        row.toggleClass('is-done', box.checked);
        box.addEventListener('change', () => {
          const done = box.checked;
          box.disabled = true;
          row.toggleClass('is-done', done);
          void this.callbacks.onToggleSubtask(sub, done).then((saved) => {
            box.disabled = false;
            if (!saved) {
              box.checked = !done;
              row.toggleClass('is-done', !done);
            }
          });
        });
        row.createSpan({ text: displayText(sub.description) || t('task.empty') });
      }
    };
    renderSubtasks();

    const addRow = subSection.createDiv('sb-edit-subtask-add');
    const subInput = addRow.createEl('input', {
      type: 'text',
      attr: {
        placeholder: t('task.addSubtaskPlaceholder'),
        'aria-label': t('task.addSubtask'),
      },
    });
    const addBtn = addRow.createEl('button', {
      text: t('task.addSubtask'),
      attr: { type: 'button' },
    });
    const submitSubtask = async () => {
      const value = subInput.value.trim();
      if (!value || subInput.disabled) return;
      subInput.disabled = true;
      addBtn.disabled = true;
      const updated = await this.callbacks.onAddSubtask(value);
      subInput.disabled = false;
      addBtn.disabled = false;
      if (updated) {
        this.subtasks = updated;
        subInput.value = '';
        renderSubtasks();
      }
      subInput.focus();
    };
    subInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        void submitSubtask();
      }
    });
    addBtn.addEventListener('click', () => void submitSubtask());

    const footer = new Setting(contentEl);
    footer.addButton((btn) =>
      btn.setButtonText(t('menu.openNote')).onClick(() => {
        this.close();
        this.callbacks.onOpenNote();
      }),
    );
    if (this.callbacks.onStartFocus) {
      footer.addButton((btn) =>
        btn.setButtonText(t('task.startFocus')).onClick(() => {
          this.close();
          this.callbacks.onStartFocus?.();
        }),
      );
    }
    footer.addButton((btn) =>
      btn
        .setButtonText(t('common.save'))
        .setCta()
        .onClick(() => void this.submit()),
    );

    window.setTimeout(() => descInput.focus(), 0);
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private async submit(): Promise<void> {
    const clean = this.description.trim();
    if (!clean || this.submitting) return;
    const reminderRaw = this.reminderText.trim();
    const parsedReminder = reminderRaw
      ? (reminderOf(`(@${reminderRaw})`) ?? readReminder(reminderRaw, this.today, new Date()))
      : null;
    this.submitting = true;
    const saved = await this.callbacks.onSave({
      description: clean,
      myDay: this.myDay,
      due: this.due || null,
      start: this.start || null,
      priority: this.priority,
      recurrence: this.recurrence || null,
      reminder: parsedReminder,
      projectPath: this.projectPath,
    });
    this.submitting = false;
    if (saved) this.close();
  }
}
