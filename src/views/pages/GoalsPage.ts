import { relativeLabel } from '../../core/dates';
import { kindLabel, kindsLabel } from '../../core/model';
import { compareTasks } from '../../core/tasks/taskFilters';
import { isOpen } from '../../core/tasks/taskLine';
import { displayText } from '../../core/text';
import { t } from '../../i18n';
import type { GoalSummary } from '../../services/paraCatalog';
import type { TaskItem } from '../../services/taskRepository';
import type { DashboardContext, DashboardPage } from '../context';
import { contextMenu, showMenu } from '../components/menu';
import { NOTE_MENU_ACTIONS } from '../components/noteList';
import { renderProjectCard } from '../components/projectCard';
import { renderTaskInput } from '../components/taskInput';
import { renderTaskList } from '../components/taskList';
import {
  button,
  chip,
  emptyState,
  fileLink,
  foldable,
  progressBar,
  section,
} from '../components/ui';

/** A goal's milestones, the tasks of its note: those still open by date, then those reached; sub-tasks follow. */
async function milestonesOf(goal: GoalSummary, context: DashboardContext): Promise<TaskItem[]> {
  const today = context.brain.today();
  const tasks = await context.brain.tasks.inNote(goal.file);
  const milestones = tasks
    .filter((task) => !task.parent)
    .sort(
      (a, b) =>
        Number(!isOpen(a)) - Number(!isOpen(b)) || compareTasks(a, b, today) || a.line - b.line,
    );
  // A list shows a sub-task under its parent wherever it comes in the list.
  return [...milestones, ...tasks.filter((task) => task.parent)];
}

/** Goals, their milestones, the projects that advance them, and the tasks that advance those projects. */
export class GoalsPage implements DashboardPage {
  readonly id = 'goals';
  readonly icon = 'target';
  private selected = '';

  get label(): string {
    return kindsLabel('goal');
  }

  setState(state: string): void {
    this.selected = state;
  }

  getState(): string[] {
    return [this.selected];
  }

  async render(container: HTMLElement, context: DashboardContext): Promise<void> {
    const goals = context.catalog.goals();
    const selected = goals.find((goal) => goal.file.path === this.selected);
    const bar = container.createDiv('sb-page-bar');
    if (selected) button(bar, t('goals.back'), 'arrow-left', () => context.navigate(this.id, ''));
    button(bar, t('common.newItem', { label: kindLabel('goal') }), 'plus', () =>
      context.workflows.createItem('goal'),
    );
    if (!goals.length) {
      emptyState(container, t('goals.empty'));
      return;
    }
    // Every task first: a goal's milestones then know which of them wait for others.
    const tasks = await context.tasks();
    for (const goal of selected ? [selected] : goals) {
      const body = section(container, goal.file.basename);
      body.dataset.goal = goal.file.path;
      contextMenu(body.parentElement ?? body, goal.file, NOTE_MENU_ACTIONS, context);
      const meta = body.createDiv('sb-card-meta');
      fileLink(meta, goal.file, (file) => void context.workflows.openFile(file));
      chip(meta, goal.status);
      if (goal.deadline)
        chip(meta, t('project.due', { when: relativeLabel(goal.deadline, context.brain.today()) }));
      button(
        meta,
        t('common.more'),
        'more-horizontal',
        (event) => showMenu(event, goal.file, NOTE_MENU_ACTIONS, context),
        true,
      );
      const milestones = await milestonesOf(goal, context);
      this.renderProgress(body, goal, milestones, context);
      button(body, t('goals.newProject'), 'plus', () =>
        context.workflows.createItem('project', { goal: goal.file.path }),
      );
      if (!selected) {
        button(body, t('goals.detail'), 'arrow-right', () =>
          context.navigate(this.id, goal.file.path),
        );
        continue;
      }
      this.renderMilestones(body, goal, milestones, context);
      const projects = section(body, kindsLabel('project'), { count: goal.projects.length });
      if (!goal.projects.length) emptyState(projects, t('goals.noProjects'));
      const grid = projects.createDiv('sb-card-grid');
      for (const project of goal.projects) {
        const slot = grid.createDiv('sb-goal-project');
        renderProjectCard(slot, project, context);
        const related = tasks.filter((task) => task.file.path === project.file.path);
        if (related.length)
          renderTaskList(slot, related, context, {
            paging: { key: `goals:${project.file.path}` },
          });
      }
    }
  }

  /** How far the goal is: its projects done, its milestones reached, and the next milestone. */
  private renderProgress(
    body: HTMLElement,
    goal: GoalSummary,
    milestones: TaskItem[],
    context: DashboardContext,
  ): void {
    const { open, done } = goal.milestones;
    const lines: [string, number, number][] = [];
    if (goal.projects.length || !(open + done))
      lines.push([
        t('goals.progress', { done: goal.completedProjects, total: goal.projects.length }),
        goal.completedProjects,
        goal.projects.length,
      ]);
    if (open + done)
      lines.push([t('goals.milestones', { done, total: open + done }), done, open + done]);
    for (const [text, reached, total] of lines) {
      body.createDiv({ cls: 'sb-section-description', text });
      // The line above names the bar, e.g. "已达成 1/3 个里程碑".
      if (total) progressBar(body, reached, total, text);
    }
    const next = milestones.find((task) => isOpen(task) && !task.parent);
    if (!next) return;
    const today = context.brain.today();
    const line = body.createDiv('sb-card-meta');
    chip(line, t('goals.nextMilestone', { name: displayText(next.description) }), 'accent');
    if (next.due)
      chip(line, `📅 ${relativeLabel(next.due, today)}`, next.due < today ? 'danger' : 'default');
  }

  /** The goal's milestones, open ones first by date, with a line to add one under the milestones heading. */
  private renderMilestones(
    body: HTMLElement,
    goal: GoalSummary,
    milestones: TaskItem[],
    context: DashboardContext,
  ): void {
    const roots = milestones.filter((task) => !task.parent);
    // Each milestone with its sub-tasks, open or not: those of a reached milestone show with it.
    const byLine = new Map(milestones.map((task) => [task.line, task]));
    const rootOf = (task: TaskItem) => {
      let current = task;
      while (current.parent) {
        const parent = byLine.get(current.parent.line);
        if (!parent) break;
        current = parent;
      }
      return current;
    };
    const under = (reached: boolean) =>
      milestones.filter((task) => isOpen(rootOf(task)) !== reached);
    const list = section(body, t('goals.milestonesHeading'), {
      count: roots.length,
      description: t('goals.milestonesDescription'),
    });
    renderTaskInput(
      list,
      context,
      { placeholder: t('goals.addMilestone'), focusKey: `goal-milestone:${goal.file.path}` },
      (text) =>
        context.workflows.addTask(
          goal.file,
          text,
          context.brain.settings().vocabulary.milestonesHeading,
        ),
    );
    const open = under(false);
    if (open.length)
      renderTaskList(list, open, context, {
        paging: { key: `goals:${goal.file.path}:milestones` },
      });
    else if (!roots.length) emptyState(list, t('goals.noMilestones'));
    const reached = under(true);
    if (!reached.length) return;
    const count = roots.filter((task) => !isOpen(task)).length;
    const details = foldable(
      list,
      t('goals.reached', { count }),
      context.listSizes,
      `goals:${goal.file.path}:reached-open`,
    );
    renderTaskList(details, reached, context, {
      paging: { key: `goals:${goal.file.path}:reached` },
    });
  }
}
