import { MarkdownView, Notice, type Editor, type MarkdownFileInfo } from 'obsidian';
import { recurrenceChoices } from '../core/tasks/recurrence';
import { blockRange } from '../core/tasks/taskBlocks';
import { addTag, hasTag, parseTaskLine, removeTag } from '../core/tasks/taskLine';
import { applyTaskPlan } from '../core/tasks/taskPlan';
import { scanTasks } from '../core/tasks/taskScan';
import { t } from '../i18n';
import type { TaskItem } from '../services/taskRepository';
import { ChoiceModal } from '../views/modals/ChoiceModal';
import { DatePickerModal } from '../views/modals/DatePickerModal';
import type { WorkflowKit } from './kit';

/** What editing a task in a note hands over to the dashboard's actions, which work on tasks read from the vault. */
export interface TaskWorkflows {
  moveTask(task: TaskItem): void;
  pickDependency(task: TaskItem): Promise<void>;
}

const editorLines = (editor: Editor) =>
  Array.from({ length: editor.lineCount() }, (_, index) => editor.getLine(index));

/**
 * Actions on the task under the cursor, from the command palette or the editor's menu. Dates and tags change in the
 * editor, so the change shows at once and Undo in the editor takes it back; moving a task or making it wait for
 * another works on the saved note.
 */
export class EditorWorkflows {
  constructor(
    private readonly kit: WorkflowKit,
    private readonly tasks: TaskWorkflows,
  ) {}

  /** Plan the task for today, or take it out of My Day again; a parked task is resumed. */
  toggleMyDay(editor: Editor, line: number): void {
    const text = editor.getLine(line);
    const task = parseTaskLine(text);
    if (!task) return;
    const today = this.kit.brain.today();
    const somedayTag = this.kit.brain.settings().vocabulary.somedayTag;
    const planned =
      !hasTag(task.description, somedayTag) && !!task.scheduled && task.scheduled <= today;
    const updated = applyTaskPlan(text, { myDay: !planned }, today);
    editor.setLine(line, planned ? updated : removeTag(updated, somedayTag));
  }

  /** Pick the task's due date, or the date it is deferred to, e.g. typed as "下周五"; a parked task is resumed. */
  pickDate(editor: Editor, line: number, field: 'due' | 'start'): void {
    const text = editor.getLine(line);
    const task = parseTaskLine(text);
    if (!task) return;
    const { brain } = this.kit;
    new DatePickerModal(
      this.kit.app,
      t(field === 'due' ? 'task.due' : 'task.deferUntil'),
      brain.today(),
      task[field],
      async (date) => {
        // The line may have been edited while the dialog was open.
        if (editor.getLine(line) !== text) {
          new Notice(t('error.taskChanged'));
          return false;
        }
        try {
          const updated = applyTaskPlan(
            text,
            field === 'due' ? { due: date } : { start: date },
            brain.today(),
          );
          editor.setLine(
            line,
            date ? removeTag(updated, brain.settings().vocabulary.somedayTag) : updated,
          );
          return true;
        } catch (error) {
          new Notice(t('notice.failed', { message: (error as Error).message }));
          return false;
        }
      },
    ).open();
  }

  /** Choose how the task repeats, or stop it repeating. */
  pickRecurrence(editor: Editor, line: number): void {
    const text = editor.getLine(line);
    const task = parseTaskLine(text);
    if (!task) return;
    new ChoiceModal(
      this.kit.app,
      t('recurrence.placeholder'),
      recurrenceChoices(!!task.recurrence),
      (rule) => {
        // The line may have been edited while the dialog was open.
        if (editor.getLine(line) !== text) new Notice(t('error.taskChanged'));
        else
          editor.setLine(line, applyTaskPlan(text, { recurrence: rule }, this.kit.brain.today()));
      },
    ).open();
  }

  /** Park the task with its sub-tasks for someday, or resume them, as the dashboard's menu does. */
  toggleSomeday(editor: Editor, line: number): void {
    const task = parseTaskLine(editor.getLine(line));
    if (!task) return;
    const tag = this.kit.brain.settings().vocabulary.somedayTag;
    const park = !hasTag(task.description, tag);
    const lines = editorLines(editor);
    const [start, end] = blockRange(lines, line);
    const changes = scanTasks(lines.slice(start, end)).map(({ line: offset }) => {
      const index = start + offset;
      const text = lines[index];
      return {
        from: { line: index, ch: 0 },
        to: { line: index, ch: text.length },
        text: park ? addTag(text, tag) : removeTag(text, tag),
      };
    });
    // One step of the editor's Undo for the whole tree.
    editor.transaction({
      changes: changes.filter((change) => change.text !== lines[change.from.line]),
    });
  }

  /** Move the task with its sub-tasks to a project or the task list. */
  moveTask(editor: Editor, view: MarkdownFileInfo, line: number): Promise<void> {
    return this.withTask(editor, view, line, (task) => this.tasks.moveTask(task));
  }

  /** Make the task wait for another one. */
  pickDependency(editor: Editor, view: MarkdownFileInfo, line: number): Promise<void> {
    return this.withTask(editor, view, line, (task) => void this.tasks.pickDependency(task));
  }

  /**
   * The task on a line of the note being edited, as the dashboard reads it, once the note is saved. An editor that
   * saves later, e.g. one embedded in another note, may not have saved the line yet: then nothing happens.
   */
  private async withTask(
    editor: Editor,
    view: MarkdownFileInfo,
    line: number,
    action: (task: TaskItem) => void,
  ): Promise<void> {
    const file = view.file;
    if (!file) return;
    if (view instanceof MarkdownView) await view.save();
    await this.kit.brain.tasks.all();
    const task = (await this.kit.brain.tasks.inNote(file)).find((item) => item.line === line);
    if (!task) new Notice(t('editor.notATask'));
    else if (task.raw !== editor.getLine(line)) new Notice(t('editor.notSaved'));
    else action(task);
  }
}
