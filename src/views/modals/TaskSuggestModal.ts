import { FuzzySuggestModal, type App } from 'obsidian';
import { displayText } from '../../core/text';
import type { TaskItem } from '../../services/taskRepository';

/** Choose a task, e.g. the one another task waits for; each shows with the note it is in. */
export class TaskSuggestModal extends FuzzySuggestModal<TaskItem> {
  constructor(
    app: App,
    private readonly tasks: TaskItem[],
    placeholder: string,
    private readonly onChoose: (task: TaskItem) => void,
  ) {
    super(app);
    this.setPlaceholder(placeholder);
  }

  getItems(): TaskItem[] {
    return this.tasks;
  }

  getItemText(task: TaskItem): string {
    return `${displayText(task.description)} · ${task.file.basename}`;
  }

  onChooseItem(task: TaskItem): void {
    this.onChoose(task);
  }
}
