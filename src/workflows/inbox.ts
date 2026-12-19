import { Notice, type TFile } from 'obsidian';
import type { FieldOption, FieldValues, ItemField, ItemType } from '../core/itemTypes';
import { ITEM_KINDS, type ItemKind } from '../core/model';
import {
  PRIORITIES,
  PRIORITY_SIGNIFIERS,
  priorityLabel,
  type Priority,
} from '../core/tasks/taskLine';
import { applyFilter, TASK_FILTERS } from '../core/tasks/taskFilters';
import type { TaskPlan } from '../core/tasks/taskPlan';
import { capitalize, displayText, withoutTags } from '../core/text';
import { t } from '../i18n';
import type { ProcessedNote } from '../services/inboxProcessor';
import type { TaskItem } from '../services/taskRepository';
import { FormModal, type FormOptions } from '../views/modals/FormModal';
import type { WorkflowKit } from './kit';

const priorityChoices = (): FieldOption[] =>
  PRIORITIES.map((priority) => ({
    value: priority,
    label:
      priority === 'none'
        ? priorityLabel(priority)
        : `${PRIORITY_SIGNIFIERS[priority]} ${priorityLabel(priority)}`,
  }));

/** What an inbox note can become, the usual answer first. */
const PROCESS_KINDS: ItemKind[] = ['note', ...ITEM_KINDS.filter((kind) => kind !== 'note')];

/** Where a processed task goes: a project, or the task list when none is chosen. */
const destinationField = (): ItemField => ({
  key: 'project',
  label: t('processTask.destination'),
  input: 'link',
  linkKind: 'project',
  emptyLabel: t('taskList.choice'),
});

/** Fields showing what an item already has. */
const startingFrom = (fields: ItemField[], values: FieldValues): ItemField[] =>
  fields.map((field) =>
    values[field.key] === undefined ? field : { ...field, initial: values[field.key] },
  );

/** A field for several items at once: it starts empty, and left empty it keeps each item's own value. */
function keepingValues(field: ItemField): ItemField {
  if (field.input === 'select')
    return {
      ...field,
      initial: '',
      // Left at "keep", or chosen; an option meaning "none", such as no reminders, would clear nothing here.
      options: [
        { value: '', label: t('process.keep') },
        ...(field.options ?? []).filter(
          (option) => typeof option === 'string' || option.value !== '0',
        ),
      ],
    };
  if (field.input === 'link')
    return { ...field, initial: undefined, emptyLabel: t('process.keep') };
  return { ...field, initial: undefined };
}

const processLabel = (type: ItemType) =>
  type.kind === 'note' ? t('processNote.submit') : t('process.convertTo', { label: type.label });

const processedNotice = (type: ItemType, file: TFile) =>
  type.kind === 'note'
    ? t('notice.noteProcessed')
    : t('notice.convertedTo', { label: type.label, name: file.basename });

/** Processing the inbox: filing notes and tasks, or turning them into projects and other items, one or several at once. */
export class InboxWorkflows {
  constructor(private readonly kit: WorkflowKit) {}

  /** Process an inbox note: file it as a note, or turn it into a project, an area or another item. */
  processNote(file: TFile): void {
    const { brain } = this.kit;
    const types = brain.itemTypes();
    const current = Object.fromEntries(
      ITEM_KINDS.map((kind) => [kind, brain.inbox.currentValues(file, types[kind])]),
    ) as Record<ItemKind, FieldValues>;
    const options: FormOptions = {
      title: t('processNote.title', { name: file.basename }),
      description: t('processNote.description'),
      choice: {
        label: t('process.as'),
        initial: 'note',
        options: PROCESS_KINDS.map((kind) => ({
          value: kind,
          label: capitalize(types[kind].label),
          nameLabel: t('common.name'),
          initialName: file.basename,
          fields: startingFrom(types[kind].fields, current[kind]),
          submitLabel: processLabel(types[kind]),
          continueLabel: t('process.continue'),
        })),
      },
    };
    new FormModal(
      this.kit.app,
      options,
      this.kit.linkOptions(),
      async ({ name, values, choice, next }) => {
        const type = types[choice as ItemKind];
        // A name left as it was stays exactly so; only a new one is made safe for a file.
        const filed = await this.kit.attempt(() =>
          brain.inbox.process(file, type, values, {
            name: name === file.basename ? undefined : name,
            current: current[type.kind],
          }),
        );
        // Undone, the note goes back to the inbox with its properties as they were.
        if (filed)
          this.kit.offerUndo(processedNotice(type, filed.file), () => brain.inbox.revert(filed));
        if (filed && next) this.continueWith('note');
        return filed !== null;
      },
    ).open();
  }

  /** Process several inbox notes alike; a field left empty keeps each note's own value. */
  processNotes(files: TFile[], onDone?: () => void): void {
    const { brain } = this.kit;
    const types = brain.itemTypes();
    const options: FormOptions = {
      title: t('processNotes.title', { count: files.length }),
      description: t('process.batchDescription'),
      choice: {
        label: t('process.as'),
        initial: 'note',
        options: PROCESS_KINDS.map((kind) => ({
          value: kind,
          label: capitalize(types[kind].label),
          fields: types[kind].fields.map(keepingValues),
          submitLabel: processLabel(types[kind]),
        })),
      },
    };
    new FormModal(this.kit.app, options, this.kit.linkOptions(), async ({ values, choice }) => {
      const type = types[choice as ItemKind];
      const errors: unknown[] = [];
      const filed: ProcessedNote[] = [];
      // One by one, so a note that cannot move does not stop the others.
      for (const file of files) {
        try {
          filed.push(await brain.inbox.process(file, type, values));
        } catch (error) {
          errors.push(error);
        }
      }
      this.kit.reportBatch(files.length, errors, async () => {
        // A note changed since stays as it is; the others go back all the same.
        const refused: unknown[] = [];
        for (const change of filed.reverse()) {
          try {
            await brain.inbox.revert(change);
          } catch (error) {
            refused.push(error);
          }
        }
        if (refused.length) throw refused[0];
      });
      onDone?.();
      return true;
    }).open();
  }

  /** Process an inbox task: plan it and file it under a project or the task list, or turn it into a project. */
  processTask(task: TaskItem): void {
    const { brain } = this.kit;
    const today = brain.today();
    const project = brain.itemTypes().project;
    const fields: ItemField[] = [
      {
        key: 'myDay',
        label: t('task.addToMyDay'),
        input: 'toggle',
        initial: task.scheduled && task.scheduled <= today ? 'true' : '',
      },
      { key: 'due', label: t('task.due'), input: 'date', initial: task.due },
      {
        key: 'priority',
        label: t('task.priority'),
        input: 'select',
        options: priorityChoices(),
        initial: task.priority,
      },
      destinationField(),
    ];
    const options: FormOptions = {
      title: t('processTask.title'),
      description: displayText(task.description),
      choice: {
        label: t('process.as'),
        initial: 'task',
        options: [
          {
            value: 'task',
            label: t('capture.task'),
            fields,
            submitLabel: t('common.process'),
            continueLabel: t('process.continue'),
          },
          {
            value: 'project',
            label: capitalize(project.label),
            nameLabel: t('common.name'),
            initialName: withoutTags(displayText(task.description)),
            // The task's due date is where the project ends.
            fields: startingFrom(project.fields, { deadline: task.due }),
            submitLabel: processLabel(project),
            continueLabel: t('process.continue'),
          },
        ],
      },
    };
    new FormModal(
      this.kit.app,
      options,
      this.kit.linkOptions(),
      async ({ name, values, choice, next }) => {
        let done: boolean;
        if (choice === 'project') {
          const created = await this.kit.attempt(async () => {
            const file = await brain.creator.create(project, name, values);
            return { file, changes: await brain.taskActions.promote(task, file) };
          });
          // Undone, the task is back in the inbox and the new project goes to the trash.
          if (created) {
            const [source, target] = created.changes;
            this.kit.offerUndo(processedNotice(project, created.file), () =>
              brain.taskActions.revertPromotion(source, target),
            );
          }
          done = created !== null;
        } else {
          const plan: TaskPlan = {
            myDay: values.myDay === 'true',
            due: values.due ?? null,
            priority: (values.priority ?? 'none') as Priority,
          };
          const changes = await this.kit.attempt(() =>
            brain.taskActions.process(task, plan, this.destination(values)),
          );
          if (changes)
            this.kit.offerUndo(t('notice.taskProcessed'), () =>
              brain.taskActions.restoreNotes(changes),
            );
          done = changes !== null;
        }
        if (done && next) this.continueWith('task');
        return done;
      },
    ).open();
  }

  /**
   * After "process and next": once the dialog has closed, process the next inbox item, of the same kind first, in
   * the order of the home page; tell when the inbox is empty.
   */
  private continueWith(kind: 'note' | 'task'): void {
    window.setTimeout(() => {
      void (async () => {
        const { brain } = this.kit;
        const note = brain.catalog.inboxNotes()[0];
        const inbox = TASK_FILTERS.find((filter) => filter.id === 'inbox')!;
        const [task] = applyFilter(inbox, await brain.tasks.all(), {
          today: brain.today(),
          upcomingDays: brain.settings().upcomingDays,
        });
        if (kind === 'note' && note) this.processNote(note);
        else if (task) this.processTask(task);
        else if (note) this.processNote(note);
        else new Notice(t('filter.inbox.empty'));
      })();
    }, 0);
  }

  /** Process several inbox tasks alike; a field left empty keeps each task's own value. */
  processTasks(tasks: TaskItem[], onDone?: () => void): void {
    const keep = { value: '', label: t('process.keep') };
    const fields: ItemField[] = [
      { key: 'myDay', label: t('task.addToMyDay'), input: 'toggle' },
      { key: 'due', label: t('task.due'), input: 'date' },
      {
        key: 'priority',
        label: t('task.priority'),
        input: 'select',
        options: [keep, ...priorityChoices()],
        initial: '',
      },
      destinationField(),
    ];
    const options: FormOptions = {
      title: t('processTasks.title', { count: tasks.length }),
      description: t('process.batchDescription'),
      fields,
      submitLabel: t('common.process'),
    };
    new FormModal(this.kit.app, options, this.kit.linkOptions(), async ({ values }) => {
      // Empty fields and "keep as is" leave each task's own value.
      const plan: TaskPlan = {
        myDay: values.myDay === 'true' ? true : undefined,
        due: values.due || undefined,
        priority: (values.priority || undefined) as Priority | undefined,
      };
      const { errors, changes } = await this.kit.brain.taskActions.processEach(
        tasks,
        plan,
        this.destination(values),
      );
      this.kit.reportBatch(tasks.length, errors, () =>
        this.kit.brain.taskActions.restoreNotes(changes),
      );
      onDone?.();
      return true;
    }).open();
  }

  /** The project chosen in a processing form; none means the task list. */
  private destination(values: FieldValues): TFile | null {
    return values.project ? this.kit.brain.store.file(values.project) : null;
  }
}
