import { t } from '../../i18n';
import type { ProjectSummary } from '../../services/paraCatalog';
import { renderBoard } from '../components/board';
import { renderProjectCard } from '../components/projectCard';
import { renderProjectTimeline } from '../components/projectTimeline';
import { emptyState, section } from '../components/ui';
import type { DashboardContext } from '../context';

/** A way to show the active projects. Register another view (a timeline, a table …) to offer it on the projects page. */
export interface ProjectView {
  readonly id: string;
  readonly label: string;
  render(container: HTMLElement, projects: ProjectSummary[], context: DashboardContext): void;
}

/** Ultimate Brain's project board: one column per status; dragging a card to another column changes its status. */
export const boardView: ProjectView = {
  id: 'board',
  get label() {
    return t('view.board');
  },
  render(container, projects, context) {
    renderBoard(
      container,
      context.brain.settings().vocabulary.projectStatuses.map((status) => ({
        id: status,
        label: status,
        items: projects.filter((project) => project.status === status),
      })),
      {
        renderCard: (card, project) =>
          renderProjectCard(card, project, context, { showStatus: false }),
        onMove: (project, status) => context.workflows.setProjectStatus(project.file, status),
        onAdd: (status) => context.workflows.createItem('project', { status }),
        emptyText: t('board.dropHere'),
      },
    );
  },
};

/** Projects grouped by status, active ones first, as a grid of cards. */
export const listView: ProjectView = {
  id: 'list',
  get label() {
    return t('view.list');
  },
  render(container, projects, context) {
    if (!projects.length) {
      emptyState(container, t('projects.empty'));
      return;
    }
    const vocabulary = context.brain.settings().vocabulary;
    const statuses = [
      vocabulary.activeStatus,
      ...vocabulary.projectStatuses.filter((status) => status !== vocabulary.activeStatus),
    ];
    for (const status of statuses) {
      const group = projects.filter((project) => project.status === status);
      if (!group.length) continue;
      const grid = section(container, status, { count: group.length }).createDiv('sb-card-grid');
      for (const project of group) renderProjectCard(grid, project, context);
    }
  },
};

export const timelineView: ProjectView = {
  id: 'timeline',
  get label() {
    return t('view.timeline');
  },
  render: renderProjectTimeline,
};
export const PROJECT_VIEWS: ProjectView[] = [boardView, listView, timelineView];
