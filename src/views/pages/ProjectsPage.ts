import { kindLabel, kindsLabel } from '../../core/model';
import { t } from '../../i18n';
import type { DashboardContext, DashboardPage } from '../context';
import { renderProjectCard } from '../components/projectCard';
import { button, emptyState, pageRows, tabs } from '../components/ui';
import { renderProjectDetail } from './projectDetail';
import type { ProjectView } from './projectViews';

/** Active projects in the chosen view, with search & area/goal filters, archive folded away, or one project in detail. */
export class ProjectsPage implements DashboardPage {
  readonly id = 'projects';
  get label(): string {
    return kindsLabel('project');
  }

  readonly icon = 'folder-kanban';
  private viewId: string;
  private archiveOpen = false;
  /** The project shown in detail, by its path; none shows them all. */
  private selected = '';

  constructor(private readonly views: ProjectView[]) {
    this.viewId = views[0].id;
  }

  /** A view shows all projects in it; any other state is the path of the project to show, or '' for none. */
  setState(state: string): void {
    if (this.views.some((view) => view.id === state)) {
      this.viewId = state;
      this.selected = '';
    } else this.selected = state;
  }

  getState(): string[] {
    return [this.viewId, this.selected];
  }

  async render(container: HTMLElement, context: DashboardContext): Promise<void> {
    const selected = this.selected ? context.catalog.findProject(this.selected) : undefined;
    if (selected) {
      await renderProjectDetail(container, selected, context);
      return;
    }
    this.selected = '';
    const allProjects = context.catalog.projects();
    const filters = context.state?.projectFilters ?? { query: '', area: '', goal: '' };
    const view = this.views.find((candidate) => candidate.id === this.viewId) ?? this.views[0];
    const bar = container.createDiv('sb-page-bar');
    tabs(
      bar,
      this.views.map((candidate) => ({ id: candidate.id, label: candidate.label })),
      view.id,
      (id) => context.navigate(this.id, id),
    );
    const search = bar.createEl('input', {
      type: 'search',
      cls: 'sb-search',
      attr: {
        placeholder: t('projects.search'),
        'aria-label': t('projects.search'),
        'data-keep-focus': 'projects-search',
      },
    });
    search.value = filters.query;
    const areas = context.catalog.items('area');
    if (areas.length) {
      const areaSelect = bar.createEl('select', {
        cls: 'sb-select',
        attr: { 'aria-label': t('tasks.filterArea') },
      });
      areaSelect.createEl('option', { value: '', text: t('common.allAreas') });
      for (const area of areas)
        areaSelect.createEl('option', { value: area.path, text: area.basename });
      areaSelect.value = filters.area;
      areaSelect.addEventListener('change', () => {
        filters.area = areaSelect.value;
        context.redraw?.();
      });
    }
    const goals = context.catalog.items('goal');
    if (goals.length) {
      const goalSelect = bar.createEl('select', {
        cls: 'sb-select',
        attr: { 'aria-label': kindsLabel('goal') },
      });
      goalSelect.createEl('option', { value: '', text: t('common.allGoals') });
      for (const goal of goals)
        goalSelect.createEl('option', { value: goal.path, text: goal.basename });
      goalSelect.value = filters.goal;
      goalSelect.addEventListener('change', () => {
        filters.goal = goalSelect.value;
        context.redraw?.();
      });
    }
    button(bar, t('common.newItem', { label: kindLabel('project') }), 'plus', () =>
      context.workflows.createItem('project'),
    );

    const content = container.createDiv('sb-projects-content');
    const renderFiltered = () => {
      content.empty();
      const words = filters.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const filtered = allProjects.filter((project) => {
        if (filters.area && !project.areas.some((area) => area.path === filters.area)) return false;
        if (filters.goal && !project.goals.some((goal) => goal.path === filters.goal)) return false;
        if (words.length) {
          const hay = [
            project.file.basename,
            project.status,
            ...project.areas.map((a) => a.basename),
            ...project.goals.map((g) => g.basename),
          ]
            .join(' ')
            .toLowerCase();
          if (!words.every((w) => hay.includes(w))) return false;
        }
        return true;
      });
      if (!filtered.length && (words.length || filters.area || filters.goal)) {
        emptyState(content, t('projects.noMatch'));
        return;
      }
      view.render(content, filtered, context);
    };
    search.addEventListener('input', () => {
      filters.query = search.value;
      renderFiltered();
    });
    renderFiltered();

    // Archived projects are only counted until the archive is opened.
    const count = context.catalog.items('project', true).length;
    if (!count) return;
    const details = container.createEl('details', { cls: 'sb-archive' });
    details.createEl('summary', { text: t('projects.archived', { count }) });
    let rendered = false;
    const renderArchive = () => {
      if (rendered || !details.open) return;
      rendered = true;
      const archived = context.catalog.projects(true);
      const grid = details.createDiv('sb-card-grid');
      pageRows(
        details,
        archived.length,
        context.listSizes,
        { key: 'projects:archived' },
        (from, to) => {
          for (const project of archived.slice(from, to)) renderProjectCard(grid, project, context);
        },
      );
    };
    details.open = this.archiveOpen;
    details.addEventListener('toggle', () => {
      this.archiveOpen = details.open;
      renderArchive();
    });
    renderArchive();
  }
}
