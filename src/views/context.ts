import type { App, Component } from 'obsidian';
import type { SecondBrain } from '../brain';
import type { ParaCatalog } from '../services/paraCatalog';
import type { TaskItem } from '../services/taskRepository';
import type { Workflows } from '../workflows';
import type { ViewStateStore } from './viewState';

/** What a page or section needs while it renders. */
export interface DashboardContext {
  readonly app: App;
  readonly brain: SecondBrain;
  readonly workflows: Workflows;
  /** Per-view ephemeral UI state (batch selection, local filters, timeline viewport, collapsed subtasks). */
  readonly state: ViewStateStore;
  /** Tasks for this render, read once and shared by every section. */
  tasks(): Promise<TaskItem[]>;
  /** Projects, areas, notes … for this render, read once and shared by every section. */
  readonly catalog: ParaCatalog;
  /** The owner of what this render adds beyond plain elements, e.g. rendered Markdown; unloaded with the page. */
  readonly component: Component;
  /**
   * How many rows each long list shows, by the list's paging key. Kept while the page redraws, so a list expanded
   * with "Show more" stays expanded; showing another page starts every list at its first page again.
   */
  readonly listSizes: Map<string, number>;
  /**
   * A part of a page kept across redraws while `key` stays the same, e.g. today's daily note rendered as Markdown
   * until the note changes. `slot` names the part; its latest version is kept, owned by its own component.
   */
  keep(
    slot: string,
    key: string,
    build: (component: Component) => Promise<HTMLElement>,
  ): Promise<HTMLElement>;
  navigate(pageId: string, state?: string): void;
  /** Redraw the current view without pushing a browser history entry (e.g. toggling filters or collapse state). */
  redraw?(): void;
}

/** A page of the dashboard. Register another page to extend the dashboard; the view itself stays unchanged. */
export interface DashboardPage {
  readonly id: string;
  /** Read on every render, so a getter can follow the interface language. */
  readonly label: string;
  readonly icon: string;
  /** State from a link on another page, e.g. which task list to show. */
  setState?(state: string): void;
  /** The states that, given to setState in turn, bring the page back as it is, e.g. after Obsidian restarts. */
  getState?(): string[];
  render(container: HTMLElement, context: DashboardContext): Promise<void>;
}

/** A block of the home page, like the components of Ultimate Brain's dashboard library. */
export interface HomeSection {
  readonly id: string;
  /** Its name in the settings, where the sections are shown, hidden and ordered. */
  readonly label: string;
  /** Take a whole row of the home grid, e.g. for a grid of cards. */
  readonly wide?: boolean;
  /** Whether the section applies at the moment; shown by default. */
  visible?(context: DashboardContext): boolean;
  render(container: HTMLElement, context: DashboardContext): Promise<void>;
}
