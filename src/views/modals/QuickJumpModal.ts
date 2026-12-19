import { FuzzySuggestModal, type App, type FuzzyMatch } from 'obsidian';
import { kindLabel } from '../../core/model';
import { isOpen } from '../../core/tasks/taskLine';
import { displayText } from '../../core/text';
import { t } from '../../i18n';
import type { ParaCatalog } from '../../services/paraCatalog';
import type { TaskItem } from '../../services/taskRepository';

export interface JumpItem {
  kind: 'project' | 'goal' | 'area' | 'resource' | 'person' | 'task';
  title: string;
  subtitle: string;
  searchText: string;
  run(): void;
}

export interface JumpActions {
  navigate(pageId: string, state?: string): void;
  openTask(task: TaskItem): void;
}

/** Build the unified searchable index for Quick Jump (projects, goals, areas, resources, people, open tasks). */
export function buildJumpItems(
  catalog: ParaCatalog,
  tasks: TaskItem[],
  actions: JumpActions,
): JumpItem[] {
  const items: JumpItem[] = [];
  for (const project of catalog.projects()) {
    const total = project.openTasks + project.doneTasks;
    const progress = total ? ` · ${project.doneTasks}/${total}` : '';
    const subtitle = `${kindLabel('project')} · ${project.status}${progress}`;
    items.push({
      kind: 'project',
      title: project.file.basename,
      subtitle,
      searchText: `${project.file.basename} ${project.status} ${kindLabel('project')}`,
      run: () => actions.navigate('projects', project.file.path),
    });
  }
  for (const goal of catalog.goals()) {
    const subtitle = `${kindLabel('goal')} · ${goal.status} · ${goal.completedProjects}/${goal.projects.length}`;
    items.push({
      kind: 'goal',
      title: goal.file.basename,
      subtitle,
      searchText: `${goal.file.basename} ${goal.status} ${kindLabel('goal')}`,
      run: () => actions.navigate('goals', goal.file.path),
    });
  }
  for (const kind of ['area', 'resource'] as const) {
    for (const topic of catalog.topics(kind)) {
      const subtitle = `${kindLabel(kind)} · ${topic.projects.length} / ${topic.notes.length}`;
      items.push({
        kind,
        title: topic.file.basename,
        subtitle,
        searchText: `${topic.file.basename} ${kindLabel(kind)}`,
        run: () => actions.navigate('topics', topic.file.path),
      });
    }
  }
  for (const person of catalog.people()) {
    const extra = [person.organization, person.role].filter(Boolean).join(' · ');
    const subtitle = extra ? `${kindLabel('person')} · ${extra}` : kindLabel('person');
    items.push({
      kind: 'person',
      title: person.file.basename,
      subtitle,
      searchText: `${person.file.basename} ${person.organization} ${person.role} ${kindLabel('person')}`,
      run: () => actions.navigate('people', person.file.path),
    });
  }
  for (const task of tasks) {
    if (!isOpen(task)) continue;
    const title = displayText(task.description) || t('task.empty');
    const due = task.due ? ` · 📅 ${task.due}` : '';
    items.push({
      kind: 'task',
      title,
      subtitle: `${t('page.tasks')} · ${task.file.basename}${due}`,
      searchText: `${title} ${task.file.basename}`,
      run: () => actions.openTask(task),
    });
  }
  return items;
}

/** Fuzzy omnibox modal to jump straight to any project, goal, area, resource, person, or task. */
export class QuickJumpModal extends FuzzySuggestModal<JumpItem> {
  constructor(
    app: App,
    private readonly items: JumpItem[],
  ) {
    super(app);
    this.setPlaceholder(t('quickJump.placeholder'));
    this.emptyStateText = t('quickJump.empty');
  }

  getItems(): JumpItem[] {
    return this.items;
  }

  getItemText(item: JumpItem): string {
    return item.searchText;
  }

  renderSuggestion(match: FuzzyMatch<JumpItem>, el: HTMLElement): void {
    const item = match.item;
    el.addClass('sb-jump-item');
    el.createDiv({ cls: 'sb-jump-title', text: item.title });
    el.createDiv({ cls: 'sb-jump-sub', text: item.subtitle });
  }

  onChooseItem(item: JumpItem): void {
    item.run();
  }
}
