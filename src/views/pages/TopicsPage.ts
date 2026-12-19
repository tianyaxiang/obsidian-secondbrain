import type { TFile } from 'obsidian';
import { kindLabel, kindsLabel } from '../../core/model';
import { t } from '../../i18n';
import type { TopicSummary } from '../../services/paraCatalog';
import type { DashboardContext, DashboardPage } from '../context';
import { contextMenu, showMenu } from '../components/menu';
import { NOTE_MENU_ACTIONS, renderNoteList } from '../components/noteList';
import { renderProjectCard } from '../components/projectCard';
import { renderTaskList } from '../components/taskList';
import { button, chip, emptyState, fileLink, section } from '../components/ui';

/** PARA's areas and resources (Ultimate Brain's tags), with the projects and notes linked to each. */
export class TopicsPage implements DashboardPage {
  readonly id = 'topics';
  get label(): string {
    return t('page.topics');
  }

  readonly icon = 'library';
  private selected = '';

  setState(state: string): void {
    this.selected = state;
  }

  getState(): string[] {
    return [this.selected];
  }

  async render(container: HTMLElement, context: DashboardContext): Promise<void> {
    for (const kind of ['area', 'resource'] as const) {
      const topic = context.catalog.topics(kind).find((item) => item.file.path === this.selected);
      if (topic) {
        await this.renderDetail(container, topic, kind, context);
        return;
      }
    }
    for (const kind of ['area', 'resource'] as const) {
      const topics = context.catalog.topics(kind);
      const body = section(container, kindsLabel(kind), {
        count: topics.length,
        description: t(kind === 'area' ? 'topics.areaDescription' : 'topics.resourceDescription'),
        actions: [
          {
            label: t('common.newItem', { label: kindLabel(kind) }),
            icon: 'plus',
            onClick: () => context.workflows.createItem(kind),
          },
        ],
      });
      if (!topics.length) {
        emptyState(body, t('topics.empty', { label: kindsLabel(kind) }));
        continue;
      }
      const grid = body.createDiv('sb-card-grid');
      for (const topic of topics) this.renderTopic(grid, topic, context);
    }
  }

  private renderTopic(grid: HTMLElement, topic: TopicSummary, context: DashboardContext): void {
    const open = (file: TFile) => void context.workflows.openFile(file);
    const card = grid.createDiv('sb-card');
    contextMenu(card, topic.file, NOTE_MENU_ACTIONS, context);
    const header = card.createDiv('sb-card-header');
    fileLink(header, topic.file, open, 'sb-card-title');
    button(
      header,
      t('common.more'),
      'more-horizontal',
      (event) => showMenu(event, topic.file, NOTE_MENU_ACTIONS, context),
      true,
    );
    const meta = card.createDiv('sb-card-meta');
    chip(meta, t('topics.projects', { count: topic.projects.length }));
    chip(meta, t('topics.notes', { count: topic.notes.length }));
    button(card, t('topics.detail'), 'arrow-right', () =>
      context.navigate(this.id, topic.file.path),
    );
  }

  private async renderDetail(
    container: HTMLElement,
    topic: TopicSummary,
    kind: 'area' | 'resource',
    context: DashboardContext,
  ): Promise<void> {
    const bar = container.createDiv('sb-page-bar');
    button(bar, t('topics.back'), 'arrow-left', () => context.navigate(this.id, ''));
    button(bar, t('common.open'), 'file-text', () => void context.workflows.openFile(topic.file));
    button(bar, t('common.newItem', { label: kindLabel('note') }), 'plus', () =>
      context.workflows.createItem('note', { [kind]: topic.file.path }),
    );
    if (kind === 'area')
      button(bar, t('common.newItem', { label: kindLabel('project') }), 'plus', () =>
        context.workflows.createItem('project', { area: topic.file.path }),
      );
    const body = section(container, topic.file.basename);
    body.dataset.topic = topic.file.path;
    const paths = new Set([topic.file, ...topic.projects, ...topic.notes].map((file) => file.path));
    const tasks = (await context.tasks()).filter((task) => paths.has(task.file.path));
    const projects = context.catalog
      .projects()
      .filter((project) => topic.projects.some((file) => file.path === project.file.path));
    const projectBody = section(body, kindsLabel('project'), { count: projects.length });
    if (!projects.length) emptyState(projectBody, t('topics.noProjects'));
    const grid = projectBody.createDiv('sb-card-grid');
    for (const project of projects) renderProjectCard(grid, project, context);
    const taskBody = section(body, t('page.tasks'), { count: tasks.length });
    if (tasks.length)
      renderTaskList(taskBody, tasks, context, {
        showSource: true,
        paging: { key: `topics:${topic.file.path}:tasks` },
      });
    else emptyState(taskBody, t('topics.noTasks'));
    const notes = context.catalog.notes().filter((note) => paths.has(note.file.path));
    const noteBody = section(body, kindsLabel('note'), { count: notes.length });
    if (notes.length)
      renderNoteList(noteBody, notes, context, {
        paging: { key: `topics:${topic.file.path}:notes` },
      });
    else emptyState(noteBody, t('topics.noNotes'));
  }
}
