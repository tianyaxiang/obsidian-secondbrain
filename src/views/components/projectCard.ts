import { daysBetween, relativeLabel } from '../../core/dates';
import { statusRole, type StatusRole, type Vocabulary } from '../../core/vocabulary';
import { t } from '../../i18n';
import type { ProjectSummary } from '../../services/paraCatalog';
import type { DashboardContext } from '../context';
import { contextMenu, showMenu, type MenuAction } from './menu';
import { button, chip, fileLink, progressBar, type ChipVariant } from './ui';

const ROLE_VARIANTS: Record<StatusRole, ChipVariant> = {
  active: 'accent',
  planned: 'default',
  paused: 'warning',
  done: 'success',
};

/** The project menu: one entry per status of the vocabulary, then archiving and opening. */
export function projectMenuActions(vocabulary: Vocabulary): MenuAction<ProjectSummary>[] {
  return [
    ...vocabulary.projectStatuses.map((status): MenuAction<ProjectSummary> => ({
      group: 'status',
      icon: 'circle-dot',
      title: () => t('project.status', { status }),
      visible: (project) => !project.archived,
      checked: (project) => project.status === status,
      run: (project, context) => void context.workflows.setProjectStatus(project.file, status),
    })),
    ...PROJECT_MENU_ACTIONS,
  ];
}

export const PROJECT_MENU_ACTIONS: MenuAction<ProjectSummary>[] = [
  {
    group: 'lifecycle',
    icon: 'archive',
    title: () => t('common.archive'),
    visible: (project) => !project.archived,
    run: (project, context) => void context.workflows.archive(project.file),
  },
  {
    group: 'lifecycle',
    icon: 'archive-restore',
    title: () => t('common.restore'),
    visible: (project) => project.archived,
    run: (project, context) => void context.workflows.restore(project.file),
  },
  {
    group: 'lifecycle',
    icon: 'layout-list',
    title: () => t('project.detail'),
    run: (project, context) => context.navigate('projects', project.file.path),
  },
  {
    group: 'lifecycle',
    icon: 'file-text',
    title: () => t('common.open'),
    run: (project, context) => void context.workflows.openFile(project.file),
  },
];

export interface ProjectCardOptions {
  /** A board column already names the status. */
  showStatus?: boolean;
}

/** A project's name, which shows the project's page in the dashboard; with Ctrl or Cmd it opens the note. */
export function projectLink(
  parent: HTMLElement,
  project: ProjectSummary,
  context: DashboardContext,
  cls = 'sb-card-title',
): HTMLElement {
  const link = parent.createEl('a', { cls, text: project.file.basename, href: '#' });
  link.setAttr('title', t('project.linkHint'));
  link.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.metaKey || event.ctrlKey) void context.workflows.openFile(project.file);
    else context.navigate('projects', project.file.path);
  });
  return link;
}

/** The status, the deadline as seen from today, and the goals and areas of a project. */
export function renderProjectMeta(
  meta: HTMLElement,
  project: ProjectSummary,
  context: DashboardContext,
  { showStatus = true }: ProjectCardOptions = {},
): void {
  const today = context.brain.today();
  const role = statusRole(project.status, context.brain.settings().vocabulary);
  const open = (file = project.file) => void context.workflows.openFile(file);
  if (showStatus) chip(meta, project.status, ROLE_VARIANTS[role]);
  if (project.deadline) {
    const late = daysBetween(project.deadline, today);
    const finished = role === 'done';
    chip(
      meta,
      late > 0 && !finished
        ? t('task.overdue', { count: late })
        : t('project.due', { when: relativeLabel(project.deadline, today) }),
      finished ? 'default' : late > 0 ? 'danger' : late >= -3 ? 'warning' : 'default',
    );
  }
  for (const link of [...project.goals, ...project.areas])
    fileLink(meta, link, open, 'sb-chip is-accent');
}

export function renderProjectCard(
  parent: HTMLElement,
  project: ProjectSummary,
  context: DashboardContext,
  { showStatus = true }: ProjectCardOptions = {},
): void {
  const vocabulary = context.brain.settings().vocabulary;
  const role = statusRole(project.status, vocabulary);
  const card = parent.createDiv('sb-card');
  const actions = projectMenuActions(vocabulary);
  contextMenu(card, project, actions, context);
  const header = card.createDiv('sb-card-header');
  projectLink(header, project, context);
  if (showStatus) chip(header, project.status, ROLE_VARIANTS[role]);
  button(
    header,
    t('common.more'),
    'more-horizontal',
    (event) => showMenu(event, project, actions, context),
    true,
  );

  const meta = card.createDiv('sb-card-meta');
  renderProjectMeta(meta, project, context, { showStatus: false });
  if (!meta.childElementCount) meta.remove();

  const total = project.openTasks + project.doneTasks;
  if (total)
    progressBar(card, project.doneTasks, total, t('progress.of', { name: project.file.basename }));
  else if (!project.archived) card.createDiv({ cls: 'sb-card-hint', text: t('project.noTasks') });
}
