import { Notice, type App, type TFile } from 'obsidian';
import type { SecondBrain } from '../brain';
import type { CaptureField } from '../core/captureParse';
import { relativeLabel } from '../core/dates';
import type { ReviewRange } from '../core/reviews';
import type { FieldValues, ItemField } from '../core/itemTypes';
import type { ItemKind } from '../core/model';
import { locateLine, splitLines } from '../core/tasks/taskBlocks';
import { recurrenceChoices, recurrenceLabel } from '../core/tasks/recurrence';
import { reminderOf } from '../core/tasks/reminders';
import { waitingFor } from '../core/tasks/taskFilters';
import { isOpen, PRIORITY_SIGNIFIERS } from '../core/tasks/taskLine';
import type { TaskPlan } from '../core/tasks/taskPlan';
import { displayText } from '../core/text';
import { parseUri } from '../core/uri';
import { normalizeStatus } from '../core/vocabulary';
import { t } from '../i18n';
import { BUILT_IN_TEMPLATE } from '../services/itemCreator';
import { byName } from '../services/paraCatalog';
import type { NoteChange } from '../services/taskActions';
import type { TaskItem } from '../services/taskRepository';
import type { PathKey } from '../settings';
import {
  CaptureModal,
  type CaptureHintChip,
  type CaptureInput,
} from '../views/modals/CaptureModal';
import { ChoiceModal } from '../views/modals/ChoiceModal';
import { DatePickerModal } from '../views/modals/DatePickerModal';
import { ReminderPickerModal } from '../views/modals/ReminderPickerModal';
import { FormModal } from '../views/modals/FormModal';
import { ProjectSuggestModal } from '../views/modals/ProjectSuggestModal';
import { buildJumpItems, QuickJumpModal } from '../views/modals/QuickJumpModal';
import { ShortcutHelpModal } from '../views/modals/ShortcutHelpModal';
import { TaskEditModal } from '../views/modals/TaskEditModal';
import { TaskSuggestModal } from '../views/modals/TaskSuggestModal';
import { EditorWorkflows } from './editor';
import { InboxWorkflows } from './inbox';
import { WorkflowKit, type DashboardOpener } from './kit';
import { SetupWorkflows } from './setup';

export type { DashboardOpener };

/** The form field that chooses the template of a new item; not a property. */
const TEMPLATE_FIELD = 'template';

/**
 * What the user does in the Second Brain: dialogs, services and notices put together.
 * Processing the inbox and setting up the vault live in their own modules; this class is what the views call.
 */
export class Workflows {
  /** Actions on the task under the cursor of a note being edited. */
  readonly editor: EditorWorkflows;
  private readonly kit: WorkflowKit;
  private readonly inbox: InboxWorkflows;
  private readonly setup: SetupWorkflows;

  constructor(
    private readonly app: App,
    private readonly brain: SecondBrain,
    private readonly dashboard: DashboardOpener,
  ) {
    this.kit = new WorkflowKit(app, brain);
    this.inbox = new InboxWorkflows(this.kit);
    this.setup = new SetupWorkflows(this.kit);
    this.editor = new EditorWorkflows(this.kit, this);
  }

  openDashboard(pageId?: string, state?: string): Promise<void> {
    return this.dashboard.open(pageId, state);
  }

  /** Show My Day in the sidebar, beside the notes; where there is no sidebar, in the dashboard. */
  openToday(): Promise<void> {
    return this.dashboard.openToday?.() ?? this.openDashboard('tasks', 'today');
  }

  /** Current local calendar date (YYYY-MM-DD). */
  today(): string {
    return this.brain.today();
  }

  /** Undo the most recent action on the multi-step undo stack. */
  async undo(): Promise<boolean> {
    if (!this.brain.undo.canUndo()) {
      new Notice(t('notice.nothingToUndo'));
      return false;
    }
    return this.kit.undoLast();
  }

  /** Open the fuzzy Quick Jump modal across projects, goals, areas, resources, people, and open tasks. */
  async quickJump(): Promise<void> {
    const tasks = await this.brain.tasks.all();
    const items = buildJumpItems(this.brain.catalog.snapshot(), tasks, {
      navigate: (pageId, state) => void this.openDashboard(pageId, state),
      openTask: (task) => void this.openTask(task),
    });
    new QuickJumpModal(this.app, items).open();
  }

  /** Show the dashboard keyboard shortcut guide modal. */
  showShortcuts(): void {
    new ShortcutHelpModal(this.app).open();
  }

  /** Open a note where it is already open, otherwise in a new tab so the dashboard stays open. */
  openFile(file: TFile, line?: number): Promise<void> {
    return this.kit.openFile(file, line);
  }

  /** Open a task's note at the task, also after lines were added or removed above it since the list was drawn. */
  async openTask(task: TaskItem): Promise<void> {
    const { lines } = splitLines(await this.brain.store.read(task.file));
    const line = locateLine(lines, task.line, task.raw);
    await this.openFile(task.file, line < 0 ? task.line : line);
  }

  quickCapture(initial: Partial<CaptureInput> = {}, onSaved?: () => void): void {
    const projects = this.brain.catalog
      .items('project')
      .sort(byName)
      .map((file) => ({ path: file.path, name: file.basename }));
    new CaptureModal(
      this.app,
      initial,
      async (input) => {
        const saved = await this.capture(input);
        if (saved) onSaved?.();
        return saved;
      },
      {
        today: this.brain.today(),
        projects,
        parseHints: (text, ignore) => this.captureHints(text, ignore),
      },
    ).open();
  }

  /** Active project names for `#Project` quick capture autocomplete and parsing. */
  projectNames(): string[] {
    return this.brain.catalog
      .items('project')
      .sort(byName)
      .map((file) => file.basename);
  }

  capture(input: CaptureInput): Promise<boolean> {
    if (input.kind === 'note')
      return this.kit.run(
        () => this.brain.capture.note(input.text, { title: input.title, source: input.source }),
        t('notice.capturedNote'),
      );
    const projectFiles = this.brain.catalog.items('project');
    const names = projectFiles.map((file) => file.basename);
    const parsed = this.brain.capture.parse(input.text, {
      projects: names,
      ignore: input.ignore,
    });
    const explicitProject = input.projectPath
      ? (projectFiles.find((file) => file.path === input.projectPath) ?? null)
      : null;
    const matchedProject =
      explicitProject ??
      (parsed.project
        ? (projectFiles.find(
            (file) => file.basename.toLowerCase() === parsed.project!.toLowerCase(),
          ) ?? null)
        : null);
    const heading = this.brain.settings().vocabulary.tasksHeading;
    const message = matchedProject
      ? t('notice.addedTo', { name: matchedProject.basename })
      : t('notice.capturedTask');
    return this.kit.run(
      () =>
        this.brain.capture.task(input.text, {
          myDay: input.myDay,
          due: input.due,
          priority: input.priority,
          recurrence: input.recurrence,
          reminder: input.reminder,
          project: matchedProject,
          heading,
          projects: names,
          ignore: input.ignore,
        }),
      message,
    );
  }

  /** Structured preview chips for quick capture (each chip can be dismissed to keep text literal). */
  captureHints(text: string, ignore?: ReadonlySet<CaptureField>): CaptureHintChip[] {
    const { due, recurrence, priority, reminder, project } = this.brain.capture.parse(text, {
      projects: this.projectNames(),
      ignore,
    });
    const chips: CaptureHintChip[] = [];
    if (project)
      chips.push({ field: 'project', label: t('capture.projectHint', { name: project }) });
    if (due) chips.push({ field: 'due', label: `📅 ${relativeLabel(due, this.brain.today())}` });
    if (reminder) {
      chips.push({
        field: 'reminder',
        label: `⏰ ${relativeLabel(reminder.date, this.brain.today())} ${reminder.time}`,
      });
    }
    if (recurrence) chips.push({ field: 'recurrence', label: `🔁 ${recurrenceLabel(recurrence)}` });
    if (priority && priority !== 'none') {
      chips.push({
        field: 'priority',
        label: `${PRIORITY_SIGNIFIERS[priority]} ${t(`priority.${priority}`)}`,
      });
    }
    return chips;
  }

  /**
   * What capturing this text as a task sets besides the text, read from it, e.g. "📅 周五 · 🔁 每周五 · ⏫ 高"; null
   * when nothing.
   */
  captureHint(text: string): string | null {
    const chips = this.captureHints(text);
    return chips.length ? chips.map((chip) => chip.label).join(' · ') : null;
  }

  /** Open the in-place task editor modal to rename, edit metadata, or manage/add subtasks. */
  async editTask(task: TaskItem, onStartFocus?: (task: TaskItem) => void): Promise<void> {
    const projects = this.brain.catalog.items('project').sort(byName);
    const noteTasks = await this.brain.tasks.inNote(task.file);
    const subtasks = noteTasks.filter((item) => item.parent?.line === task.line);
    const taskTag = this.brain.settings().taskTag;
    new TaskEditModal(this.app, task, this.brain.today(), projects, subtasks, {
      onSave: async (result) => {
        const updated = await this.kit.run(async () => {
          const change = await this.brain.taskActions.update(task, {
            description: result.description,
            plan: {
              myDay: result.myDay,
              due: result.due,
              start: result.start,
              priority: result.priority,
              recurrence: result.recurrence,
              reminder: result.reminder,
            },
            taskTag,
          });
          if (result.projectPath) {
            const latestTask: TaskItem = { ...task, raw: change.after[0] };
            const target =
              result.projectPath === '__list__'
                ? null
                : (projects.find((file) => file.path === result.projectPath) ?? null);
            const moveChanges = await this.brain.taskActions.moveTo(latestTask, target);
            this.kit.offerUndo(t('notice.updated', { name: result.description }), async () => {
              await this.brain.taskActions.restoreNotes(moveChanges);
              await this.brain.taskActions.revert(change);
            });
          } else {
            this.kit.offerUndo(t('notice.updated', { name: result.description }), () =>
              this.brain.taskActions.revert(change),
            );
          }
        });
        return updated;
      },
      onAddSubtask: async (text) => {
        const ok = await this.addSubtask(task, text);
        if (!ok) return null;
        const refreshed = await this.brain.tasks.inNote(task.file);
        return refreshed.filter((item) => item.parent?.line === task.line);
      },
      onToggleSubtask: (subtask, done) => this.toggleTask(subtask, done),
      onOpenNote: () => void this.openTask(task),
      onStartFocus: onStartFocus ? () => onStartFocus(task) : () => this.brain.focus.start(task),
    }).open();
  }

  /** Append a subtask indented under `task` with undo support. */
  addSubtask(task: TaskItem, text: string): Promise<boolean> {
    return this.kit.run(async () => {
      const change = await this.brain.taskActions.addSubtask(task, text, {
        taskTag: this.brain.settings().taskTag,
      });
      this.kit.offerUndo(t('notice.subtaskAdded'), () => this.brain.taskActions.revert(change));
    });
  }

  /** Reorder a task block before/after another task in the same note with undo support. */
  reorderTasks(source: TaskItem, target: TaskItem, before: boolean): Promise<boolean> {
    return this.kit.run(async () => {
      const changes = await this.brain.taskActions.reorderInNote(source, target, before);
      if (!changes.length) return;
      this.kit.offerUndo(t('notice.reordered'), () => this.brain.taskActions.restoreNotes(changes));
    });
  }

  /** Add a task to a note under a heading, e.g. to a project under its tasks heading, which is the default. */
  addTask(file: TFile, text: string, heading?: string): Promise<boolean> {
    return this.kit.run(
      () =>
        this.brain.capture.taskIn(
          file,
          text,
          heading ?? this.brain.settings().vocabulary.tasksHeading,
        ),
      t('notice.addedTo', { name: file.basename }),
    );
  }

  /** A link such as obsidian://secondbrain?text=…: capture into the inbox, or open a page of the dashboard. */
  async openUri(params: Record<string, string | undefined>): Promise<void> {
    const request = parseUri(params, this.brain.today());
    if (request.type === 'open') await this.openDashboard(request.page, request.state);
    else if (request.type === 'dialog') this.quickCapture(request.input);
    else await this.capture(request.input);
  }

  /**
   * Create an item; preset values fill its fields, e.g. the status of the board column clicked. With several templates
   * for the kind, the form asks which one, the first by default.
   */
  createItem(kind: ItemKind, preset: FieldValues = {}): void {
    const type = this.brain.itemTypes()[kind];
    const templates = this.brain.creator.templatesOf(kind);
    const fields: ItemField[] = type.fields.map((field) =>
      preset[field.key] === undefined ? field : { ...field, initial: preset[field.key] },
    );
    if (templates.length > 1)
      fields.unshift({
        key: TEMPLATE_FIELD,
        label: t('field.template'),
        input: 'select',
        options: [
          ...templates.map((file) => ({ value: file.path, label: file.basename })),
          { value: BUILT_IN_TEMPLATE, label: t('template.builtIn') },
        ],
        initial: templates[0].path,
      });
    const options = {
      title: t('common.newItem', { label: type.label }),
      nameLabel: t('common.name'),
      fields,
      submitLabel: t('common.create'),
    };
    new FormModal(this.app, options, this.kit.linkOptions(), async ({ name, values }) => {
      const { [TEMPLATE_FIELD]: template, ...properties } = values;
      const file = await this.kit.attempt(() =>
        this.brain.creator.create(type, name, properties, template),
      );
      if (file) await this.openFile(file);
      return file !== null;
    }).open();
  }

  processNote(file: TFile): void {
    this.inbox.processNote(file);
  }

  processNotes(files: TFile[], onDone?: () => void): void {
    this.inbox.processNotes(files, onDone);
  }

  processTask(task: TaskItem): void {
    this.inbox.processTask(task);
  }

  processTasks(tasks: TaskItem[], onDone?: () => void): void {
    this.inbox.processTasks(tasks, onDone);
  }

  toggleTask(task: TaskItem, done: boolean): Promise<boolean> {
    if (done && !this.brain.taskActions.canComplete(task)) {
      new Notice(t('task.unknownRecurrence'));
      void this.openTask(task);
      return Promise.resolve(false);
    }
    return this.kit.run(async () => {
      const change = await this.brain.taskActions.setDone(task, done);
      // A completed task leaves most lists at once, so a slip of the finger is undone from the notice.
      if (done)
        this.kit.offerUndo(t('notice.completed', { name: displayText(task.description) }), () =>
          this.brain.taskActions.revert(change),
        );
    });
  }

  /** Change a task's dates, priority or My Day, e.g. from its menu or by dragging it; the notice can undo it. */
  planTask(task: TaskItem, plan: TaskPlan): Promise<boolean> {
    return this.kit.run(async () => {
      const change = await this.brain.taskActions.planChange(task, plan);
      this.offerTaskUndo(task, () => this.brain.taskActions.revert(change));
    });
  }

  setTaskSomeday(task: TaskItem, someday: boolean): Promise<boolean> {
    return this.kit.run(async () => {
      const change = await this.brain.taskActions.setSomeday(task, someday);
      this.offerTaskUndo(task, () => this.brain.taskActions.revert(change));
    });
  }

  /** Tick a step of a review off or on; without a range, of this week's review. */
  setReviewStep(step: string, done: boolean, range?: ReviewRange): Promise<boolean> {
    return this.kit.run(() => this.brain.review.setStepDone(step, done, range));
  }

  /** Change a task's due, planned or start date in a dialog with quick choices, e.g. from the date under the task. */
  pickDate(task: TaskItem, field: 'due' | 'scheduled' | 'start' = 'due'): void {
    const titles = {
      due: 'task.due',
      scheduled: 'task.scheduled',
      start: 'task.deferUntil',
    } as const;
    const plan = (date: string | null): TaskPlan =>
      field === 'due'
        ? { due: date }
        : field === 'scheduled'
          ? { scheduled: date }
          : { start: date };
    new DatePickerModal(this.app, t(titles[field]), this.brain.today(), task[field], (date) =>
      this.planTask(task, plan(date)),
    ).open();
  }

  /** Choose a task this one waits for: an open task, but none that already waits for this one. */
  async pickDependency(task: TaskItem): Promise<void> {
    const tasks = await this.brain.tasks.all();
    // The task as this list has it: the one given may come from a list drawn before.
    const same = (other: TaskItem) =>
      other.file.path === task.file.path && other.line === task.line;
    const current = tasks.find(same) ?? task;
    const waiting = waitingFor(current, tasks);
    const candidates = tasks.filter(
      (other) =>
        isOpen(other) &&
        !same(other) &&
        !waiting.has(other) &&
        !(other.id && current.dependsOn?.includes(other.id)),
    );
    if (!candidates.length) {
      new Notice(t('dependency.none'));
      return;
    }
    new TaskSuggestModal(this.app, candidates, t('dependency.placeholder'), (blocker) => {
      const taken = new Set(tasks.map((other) => other.id).filter((id): id is string => !!id));
      void this.kit.run(async () => {
        const changes = await this.brain.taskActions.addDependency(task, blocker, taken);
        this.kit.offerUndo(
          t('notice.waitsFor', {
            name: displayText(task.description),
            other: displayText(blocker.description),
          }),
          async () => {
            for (const change of changes) await this.brain.taskActions.revert(change);
          },
        );
      });
    }).open();
  }

  /** Stop a task waiting for others; the notice can undo it. */
  removeDependencies(task: TaskItem): Promise<boolean> {
    return this.kit.run(async () => {
      const change = await this.brain.taskActions.removeDependencies(task);
      this.offerTaskUndo(task, () => this.brain.taskActions.revert(change));
    });
  }

  /** Change several tasks alike, e.g. those selected in a list; the notice can undo them all. */
  planTasks(tasks: TaskItem[], plan: TaskPlan): Promise<boolean> {
    const { taskActions } = this.brain;
    return this.changeTasks(tasks, (task) => taskActions.plan(task, plan));
  }

  /** Complete several tasks; those that cannot be, as their rule is not understood, are reported. */
  completeTasks(tasks: TaskItem[]): Promise<boolean> {
    const { taskActions } = this.brain;
    return this.changeTasks(tasks, (task) => taskActions.setDone(task, true));
  }

  /** Park several tasks for someday. */
  parkTasks(tasks: TaskItem[]): Promise<boolean> {
    const { taskActions } = this.brain;
    return this.changeTasks(tasks, (task) => taskActions.setSomeday(task, true));
  }

  /** Pick one due date or start for several tasks in a dialog. */
  pickTasksDate(tasks: TaskItem[], field: 'due' | 'start', onDone?: () => void): void {
    new DatePickerModal(
      this.app,
      t(field === 'due' ? 'task.due' : 'task.deferUntil'),
      this.brain.today(),
      undefined,
      async (date) => {
        const saved = await this.planTasks(
          tasks,
          field === 'due' ? { due: date } : { start: date },
        );
        if (saved) onDone?.();
        return saved;
      },
    ).open();
  }

  /** Move several tasks to a project or the task list, chosen in a dialog; each takes its sub-tasks along. */
  moveTasks(tasks: TaskItem[], onMoved?: () => void): void {
    const projects = this.brain.catalog.items('project').sort(byName);
    new ProjectSuggestModal(this.app, projects, (project) => {
      void this.kit.run(async () => {
        const { errors, changes } = await this.brain.taskActions.processEach(tasks, {}, project);
        this.reportChanged(tasks.length, errors, changes);
        onMoved?.();
      });
    }).open();
  }

  /** Change several tasks and tell how it went. */
  private changeTasks(
    tasks: TaskItem[],
    change: (task: TaskItem) => Promise<unknown>,
  ): Promise<boolean> {
    return this.kit.run(async () => {
      const { errors, changes } = await this.brain.taskActions.changeEach(tasks, change);
      this.reportChanged(tasks.length, errors, changes);
    });
  }

  private reportChanged(total: number, errors: unknown[], changes: NoteChange[]): void {
    this.kit.reportBatch(
      total,
      errors,
      () => this.brain.taskActions.restoreNotes(changes),
      t('notice.batchUpdated', { count: total }),
    );
  }

  /** Choose how a task repeats, or stop it repeating; the notice can undo it. */
  /** Choose when to be reminded of a task, or remove its reminder; the notice can undo it. */
  pickReminder(task: TaskItem): void {
    new ReminderPickerModal(
      this.app,
      this.brain.today(),
      () => new Date(),
      reminderOf(task.description),
      (reminder) => this.planTask(task, { reminder }),
    ).open();
  }

  pickRecurrence(task: TaskItem): void {
    new ChoiceModal(
      this.app,
      t('recurrence.placeholder'),
      recurrenceChoices(!!task.recurrence),
      (rule) => void this.planTask(task, { recurrence: rule }),
    ).open();
  }

  moveTask(task: TaskItem): void {
    const projects = this.brain.catalog.items('project').sort(byName);
    new ProjectSuggestModal(this.app, projects, (project) => {
      void this.kit.run(async () => {
        const changes = await this.brain.taskActions.moveTo(task, project);
        this.kit.offerUndo(
          project ? t('notice.movedTo', { name: project.basename }) : t('notice.movedToList'),
          () => this.brain.taskActions.restoreNotes(changes),
        );
      });
    }).open();
  }

  /** Change a project's status, e.g. by dragging its card; a project finished gets the day as `completed`. */
  setProjectStatus(file: TFile, status: string): Promise<boolean> {
    const vocabulary = this.brain.settings().vocabulary;
    return this.kit.run(async () => {
      const change = await this.brain.items.setStatus(file, status, {
        isDone: (value) => normalizeStatus(value, vocabulary) === vocabulary.doneStatus,
        today: this.brain.today(),
      });
      this.kit.offerUndo(t('notice.statusChanged', { name: file.basename, status }), () =>
        this.brain.items.revert(change),
      );
    });
  }

  /** Change a project's start or deadline, e.g. by dragging it on the timeline. */
  setProjectDates(file: TFile, dates: { created?: string; deadline?: string }): Promise<boolean> {
    return this.kit.run(async () => {
      const change = await this.brain.items.setDates(file, dates);
      this.kit.offerUndo(t('notice.updated', { name: file.basename }), () =>
        this.brain.items.revert(change),
      );
    });
  }

  /** Note today as the last contact with a person; the notice can undo it. */
  markContacted(file: TFile): Promise<boolean> {
    return this.kit.run(async () => {
      const change = await this.brain.items.markContacted(file, this.brain.today());
      this.kit.offerUndo(t('notice.contacted', { name: file.basename }), () =>
        this.brain.items.revert(change),
      );
    });
  }

  /** A notice that a task changed, with a button that undoes it. */
  private offerTaskUndo(task: TaskItem, undo: () => Promise<unknown>): void {
    this.kit.offerUndo(t('notice.updated', { name: displayText(task.description) }), undo);
  }

  archive(file: TFile): Promise<boolean> {
    return this.kit.run(async () => {
      const archived = await this.brain.archiver.archive(file);
      this.kit.offerUndo(t('notice.archived', { name: archived.basename }), () =>
        this.brain.archiver.restore(archived),
      );
    });
  }

  restore(file: TFile): Promise<boolean> {
    return this.kit.run(
      () => this.brain.archiver.restore(file),
      t('notice.restored', { name: file.basename }),
    );
  }

  /** Open the note of a review, created on first use; without a range, of this week's review. */
  async openReviewNote(range?: ReviewRange): Promise<void> {
    const file = await this.kit.attempt(() => this.brain.review.note(range));
    if (file) await this.openFile(file);
  }

  /** Open today's daily note, created first from the daily notes template when missing. */
  async openDailyNote(): Promise<void> {
    const file = await this.kit.attempt(() => this.brain.daily.ensureToday());
    if (file) await this.openFile(file);
  }

  createFolders(): Promise<boolean> {
    return this.setup.createFolders();
  }

  offerToMove(key: PathKey, from: string, to: string, onMoved?: () => void): void {
    this.setup.offerToMove(key, from, to, onMoved);
  }

  createBases(): Promise<boolean> {
    return this.setup.createBases();
  }

  copyWebClipperTemplate(): Promise<boolean> {
    return this.setup.copyWebClipperTemplate();
  }

  openSetupWizard(onDone?: () => void): void {
    this.setup.openSetupWizard(onDone);
  }

  dismissOnboarding(): Promise<void> {
    return this.setup.dismissOnboarding();
  }

  exportCalendar(): Promise<boolean> {
    return this.setup.exportCalendar();
  }

  /** Pause/resume an active focus session, or start focusing on the first open task in My Day. */
  async toggleFocus(): Promise<void> {
    if (this.brain.focus.toggle()) return;
    const today = this.brain.today();
    const all = await this.brain.tasks.all();
    const first = all.find(
      (task) =>
        isOpen(task) &&
        !task.someday &&
        ((task.scheduled && task.scheduled <= today) || (task.due && task.due <= today)),
    );
    if (first) this.brain.focus.start(first);
    else await this.openDashboard('tasks', 'today');
  }
}
