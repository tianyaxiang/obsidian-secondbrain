import { MarkdownView, type App, type TFile } from 'obsidian';
import type { SecondBrain } from '../brain';
import { kindLabel } from '../core/model';
import { t } from '../i18n';
import type { Workflows } from '../workflows';
import { button, chip, progressBar } from './components/ui';

const HEADER_CLASS = 'sb-note-header';

/**
 * Renders a compact, optional contextual summary banner at the top of project, goal, area,
 * resource, and person notes inside regular MarkdownView panes.
 */
export class NoteHeaderManager {
  constructor(
    private readonly app: App,
    private readonly brain: SecondBrain,
    private readonly workflows: Workflows,
  ) {}

  refreshAll(): void {
    const enabled = this.brain.settings().showNoteHeader;
    const catalog = enabled ? this.brain.catalog.snapshot() : null;
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
      if (!(leaf.view instanceof MarkdownView)) continue;
      this.updateView(leaf.view, catalog);
    }
  }

  clearAll(): void {
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
      if (!(leaf.view instanceof MarkdownView)) continue;
      leaf.view.contentEl.querySelector(`.${HEADER_CLASS}`)?.remove();
    }
  }

  private updateView(
    view: MarkdownView,
    catalog: ReturnType<SecondBrain['catalog']['snapshot']> | null,
  ): void {
    const existing = view.contentEl.querySelector(`.${HEADER_CLASS}`);
    const file = view.file;
    if (!catalog || !file) {
      existing?.remove();
      return;
    }
    const placement = this.brain.layout.placementOf(file.path);
    if (!placement || !['project', 'goal', 'area', 'resource', 'person'].includes(placement.area)) {
      existing?.remove();
      return;
    }

    const bar = createDiv(HEADER_CLASS);
    const meta = bar.createDiv('sb-note-header-meta');
    chip(meta, kindLabel(placement.area), 'accent');

    let targetPage = 'home';
    let targetState: string | undefined = file.path;

    if (placement.area === 'project') {
      targetPage = 'projects';
      const project = catalog.findProject(file.path);
      if (project) {
        chip(meta, project.status);
        const total = project.openTasks + project.doneTasks;
        if (total) {
          chip(meta, t('noteHeader.tasksProgress', { done: project.doneTasks, total }));
          progressBar(meta, project.doneTasks, total, t('progress.of', { name: file.basename }));
        }
        if (project.deadline) chip(meta, `📅 ${project.deadline}`);
      }
    } else if (placement.area === 'goal') {
      targetPage = 'goals';
      const goal = catalog.goals().find((g) => g.file.path === file.path);
      if (goal) {
        chip(meta, goal.status);
        const totalMilestones = goal.milestones.open + goal.milestones.done;
        if (totalMilestones) {
          chip(
            meta,
            t('noteHeader.milestonesProgress', {
              done: goal.milestones.done,
              total: totalMilestones,
            }),
          );
        }
        chip(meta, t('noteHeader.projectsCount', { count: goal.projects.length }));
      }
    } else if (placement.area === 'area' || placement.area === 'resource') {
      targetPage = 'topics';
      const topic = catalog.topics(placement.area).find((item) => item.file.path === file.path);
      if (topic) {
        chip(meta, t('noteHeader.projectsCount', { count: topic.projects.length }));
        chip(meta, t('noteHeader.notesCount', { count: topic.notes.length }));
      }
    } else if (placement.area === 'person') {
      targetPage = 'people';
      const person = catalog.people().find((item) => item.file.path === file.path);
      if (person) {
        if (person.organization) chip(meta, person.organization);
        chip(meta, t('noteHeader.notesCount', { count: person.notes.length }));
      }
    }

    const actions = bar.createDiv('sb-note-header-actions');
    button(actions, t('noteHeader.openInBrain'), 'layout-dashboard', () => {
      void this.workflows.openDashboard(targetPage, targetState);
    });

    if (existing) existing.replaceWith(bar);
    else view.contentEl.prepend(bar);
  }
}

export function isHeaderEligible(brain: SecondBrain, file: TFile | null): boolean {
  if (!file) return false;
  const placement = brain.layout.placementOf(file.path);
  return !!placement && ['project', 'goal', 'area', 'resource', 'person'].includes(placement.area);
}
