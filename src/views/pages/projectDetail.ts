import { kindLabel, kindsLabel } from '../../core/model';
import { splitLines } from '../../core/tasks/taskBlocks';
import { isOpen } from '../../core/tasks/taskLine';
import { headingsOf } from '../../core/tasks/taskScan';
import { t } from '../../i18n';
import type { ProjectSummary } from '../../services/paraCatalog';
import type { TaskItem } from '../../services/taskRepository';
import type { DashboardContext } from '../context';
import { contextMenu, showMenu } from '../components/menu';
import { renderNoteList } from '../components/noteList';
import { projectMenuActions, renderProjectMeta } from '../components/projectCard';
import { renderTaskInput } from '../components/taskInput';
import { renderTaskList } from '../components/taskList';
import { button, chip, emptyState, foldable, progressBar, section } from '../components/ui';

/** Groups of tasks in the order they first come, e.g. the sections of a project note. */
function groupBy<T>(items: T[], keyOf: (item: T) => string): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups];
}

/**
 * A project on one page, like its page in Ultimate Brain: status, deadline and progress, its tasks by the sections of
 * its note, the tasks and notes of notes linked to it, and a line to add a task.
 */
export async function renderProjectDetail(
  container: HTMLElement,
  project: ProjectSummary,
  context: DashboardContext,
): Promise<void> {
  const { brain, workflows } = context;
  const path = project.file.path;
  const actions = projectMenuActions(brain.settings().vocabulary);
  const bar = container.createDiv('sb-page-bar');
  button(bar, t('projects.back'), 'arrow-left', () => context.navigate('projects', ''));
  button(bar, t('project.openNote'), 'file-text', () => void workflows.openFile(project.file));
  button(bar, t('common.newItem', { label: kindLabel('note') }), 'plus', () =>
    workflows.createItem('note', { project: path }),
  );
  button(
    bar,
    t('common.more'),
    'more-horizontal',
    (event) => showMenu(event, project, actions, context),
    true,
  );

  const body = section(container, project.file.basename);
  body.dataset.project = path;
  contextMenu(body.parentElement ?? body, project, actions, context);
  const meta = body.createDiv('sb-card-meta');
  renderProjectMeta(meta, project, context);
  if (project.archived) chip(meta, t('project.archived'));
  const total = project.openTasks + project.doneTasks;
  if (total)
    progressBar(body, project.doneTasks, total, t('progress.of', { name: project.file.basename }));

  // The project's own tasks, also of an archived project, as they are written in its note; every task is read first,
  // so these know which of them wait for others.
  const all = await context.tasks();
  const own = await brain.tasks.inNote(project.file);
  if (!project.archived)
    renderTaskInput(
      body,
      context,
      { placeholder: t('project.addTask'), focusKey: `project-task:${path}` },
      (text) => workflows.addTask(project.file, text),
    );
  const headings = headingsOf(splitLines(await brain.store.read(project.file)).lines);
  const open = own.filter((task) => isOpen(task));
  // Sub-tasks stay with their parent's section, even under a later heading.
  const byLine = new Map(own.map((task) => [task.line, task]));
  const topLine = (task: TaskItem) => {
    let current = task;
    while (current.parent) {
      const parent = byLine.get(current.parent.line);
      if (!parent) break;
      current = parent;
    }
    return current.line;
  };
  const taskBody = section(body, t('page.tasks'), { count: open.length });
  if (!own.length) emptyState(taskBody, t('project.noTasks'));
  else if (!open.length) emptyState(taskBody, t('project.allDone'));
  const sections = groupBy(open, (task) => headings[topLine(task)] ?? '');
  for (const [heading, tasks] of sections) {
    const group = taskBody.createDiv('sb-project-group');
    // The sections of the note are named when there are several; one alone needs no name.
    if (sections.length > 1)
      group.createDiv({ cls: 'sb-project-heading', text: heading || t('project.noHeading') });
    renderTaskList(group, tasks, context, {
      reorderInNote: !project.archived,
      paging: { key: `project:${path}:${heading}` },
    });
  }
  const done = own.filter((task) => !isOpen(task));
  if (done.length) {
    const details = foldable(
      taskBody,
      t('project.done', { count: done.length }),
      context.listSizes,
      `project:${path}:done-open`,
    );
    renderTaskList(details, done, context, { paging: { key: `project:${path}:done` } });
  }

  // Notes linked to the project, e.g. meeting notes, and the tasks written in them.
  const notes = context.catalog.linkedNotes(project.file);
  const notePaths = new Set(notes.map((note) => note.path));
  const linked = all.filter((task) => notePaths.has(task.file.path) && isOpen(task));
  if (linked.length) {
    const linkedBody = section(body, t('project.linkedTasks'), { count: linked.length });
    renderTaskList(linkedBody, linked, context, {
      showSource: true,
      paging: { key: `project:${path}:linked` },
    });
  }
  const noteBody = section(container, kindsLabel('note'), {
    count: notes.length,
    actions: [
      {
        label: t('common.newItem', { label: kindLabel('note') }),
        icon: 'plus',
        onClick: () => workflows.createItem('note', { project: path }),
      },
    ],
  });
  if (!notes.length) {
    emptyState(noteBody, t('project.noNotes'));
    return;
  }
  const types = new Map(context.catalog.notes().map((note) => [note.file.path, note.type]));
  renderNoteList(
    noteBody,
    notes.map((file) => ({ file, type: types.get(file.path) })),
    context,
    { paging: { key: `project:${path}:notes` } },
  );
}
