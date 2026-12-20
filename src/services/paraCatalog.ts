import type { TFile } from 'obsidian';
import { formatDate, isValidDate } from '../core/dates';
import { linkTargets } from '../core/frontmatter';
import type { BrainLayout } from '../core/layout';
import { RELATION_PROPERTIES, type BrainArea, type ItemKind } from '../core/model';
import { collator } from '../core/text';
import { contactInterval, dateValue } from '../core/people';
import { normalizeStatus, type Vocabulary } from '../core/vocabulary';
import { templatePaths } from '../settings';
import type { NoteStore } from './noteStore';

export interface ProjectSummary {
  file: TFile;
  /** One of the vocabulary's project statuses. */
  status: string;
  deadline?: string;
  created?: string;
  /** When a finished project was finished: its `completed` date, or the day it was archived. */
  completed?: string;
  goals: TFile[];
  areas: TFile[];
  openTasks: number;
  doneTasks: number;
  archived: boolean;
}

export interface TopicSummary {
  file: TFile;
  projects: TFile[];
  notes: TFile[];
}

export interface NoteSummary {
  file: TFile;
  type: string;
  links: TFile[];
}

export interface GoalSummary {
  file: TFile;
  status: string;
  deadline?: string;
  projects: ProjectSummary[];
  completedProjects: number;
  /** The tasks of the goal note, not counting sub-tasks: its milestones. */
  milestones: { open: number; done: number };
}

export interface PersonSummary extends TopicSummary {
  organization: string;
  role: string;
  email: string;
  /** The `birthday` property as written: a date, or month and day only. */
  birthday?: string;
  /** How often to keep in touch, in days, from `contact_every`. */
  contactEvery?: number;
  /** The latest of `last_contact` and the dates of the contact notes linked to the person. */
  lastContact?: string;
}

const RELATION_KEYS = Object.values(RELATION_PROPERTIES);
export const byName = (a: TFile, b: TFile) => collator().compare(a.basename, b.basename);

function dateProperty(value: unknown): string | undefined {
  // A YAML date-only value is UTC midnight, so its UTC calendar date is the one the user typed.
  const text = value instanceof Date ? value.toISOString().slice(0, 10) : value;
  return typeof text === 'string' && isValidDate(text) ? text : undefined;
}

/**
 * Read-only queries over projects, areas, resources and notes for the dashboard.
 * The catalog itself always reads the vault; a snapshot reads it once and keeps the answers.
 */
export class ParaCatalog {
  private readonly memo: Map<string, unknown> | null;

  constructor(
    private readonly store: NoteStore,
    private readonly layout: BrainLayout,
    private readonly vocabulary: () => Vocabulary,
    /** The user's templates by kind; a template kept in a brain folder is not an item. */
    private readonly templates: () => Partial<Record<ItemKind, unknown>> = () => ({}),
    memoize = false,
  ) {
    this.memo = memoize ? new Map() : null;
  }

  /** Clear memoized results on this catalog instance. */
  invalidate(): void {
    this.memo?.clear();
  }

  /** A catalog for one render of the dashboard: every section asks it, and the vault is read once. */
  snapshot(): ParaCatalog {
    return new ParaCatalog(this.store, this.layout, this.vocabulary, this.templates, true);
  }

  items(area: BrainArea, archived = false): TFile[] {
    // A copy, so a caller sorting it does not reorder what the next caller gets.
    return [...(this.placed().get(`${area}:${archived}`) ?? [])];
  }

  /** Projects, active ones first, then in the order of the statuses; nearest deadline first within a status. */
  projects(archived = false): ProjectSummary[] {
    return this.remember(`projects:${archived}`, () => {
      const { projectStatuses, activeStatus } = this.vocabulary();
      const rank = (status: string) =>
        status === activeStatus ? -1 : projectStatuses.indexOf(status);
      return this.items('project', archived)
        .map((file) => this.project(file, archived))
        .sort(
          (a, b) =>
            rank(a.status) - rank(b.status) ||
            (a.deadline ?? '9999-12-31').localeCompare(b.deadline ?? '9999-12-31') ||
            byName(a.file, b.file),
        );
    });
  }

  /** Goals with their active projects; the project cards supply the next level of task progress. */
  goals(): GoalSummary[] {
    const projects = [...this.projects(), ...this.projects(true)];
    return this.items('goal')
      .sort(byName)
      .map((file) => {
        const properties = this.store.properties(file);
        const related = projects.filter((project) =>
          project.goals.some((goal) => goal.path === file.path),
        );
        const milestones = this.store.topLevelTaskStatuses(file);
        return {
          file,
          status: normalizeStatus(properties.status, this.vocabulary()),
          deadline: dateProperty(properties.deadline),
          projects: related,
          completedProjects: related.filter(
            (project) => project.status === this.vocabulary().doneStatus,
          ).length,
          milestones: {
            open: milestones.filter((status) => !['x', 'X', '-'].includes(status)).length,
            done: milestones.filter((status) => status === 'x' || status === 'X').length,
          },
        };
      });
  }

  /** People and their contact records, kept as ordinary linked notes. */
  people(): PersonSummary[] {
    return this.remember('people', () =>
      this.topics('person').map((topic) => {
        const properties = this.store.properties(topic.file);
        const text = (value: unknown) => (typeof value === 'string' ? value : '');
        const birthday =
          dateValue(properties.birthday) ??
          (typeof properties.birthday === 'string' ? properties.birthday.trim() : undefined);
        // A contact note counts from the day it was written, as its `created` property says.
        const contacts = [
          dateValue(properties.last_contact),
          ...topic.notes.map(
            (note) =>
              dateValue(this.store.properties(note).created) ??
              formatDate(new Date(note.stat.ctime)),
          ),
        ].filter((date): date is string => !!date);
        return {
          ...topic,
          organization: text(properties.organization),
          role: text(properties.role),
          email: text(properties.email),
          birthday: birthday || undefined,
          contactEvery: contactInterval(properties.contact_every),
          lastContact: contacts.length ? contacts.sort()[contacts.length - 1] : undefined,
          notes: topic.notes.sort((a, b) => b.stat.mtime - a.stat.mtime),
        };
      }),
    );
  }

  /** Areas or resources with the projects and notes that link to them. */
  topics(kind: 'area' | 'resource' | 'person'): TopicSummary[] {
    const relations = this.incomingLinks();
    return this.items(kind)
      .sort(byName)
      .map((file) => {
        const projects = relations.get(file.path)?.projects ?? [];
        const notes = new Map(
          (relations.get(file.path)?.notes ?? []).map((note) => [note.path, note]),
        );
        // A note linked to a project belongs in the project's area or resource as well.
        for (const project of projects) {
          for (const note of relations.get(project.path)?.notes ?? []) notes.set(note.path, note);
        }
        return { file, projects, notes: [...notes.values()] };
      });
  }

  /** Notes, most recently edited first; a note's links are resolved when first read, e.g. for the notes shown. */
  notes(): NoteSummary[] {
    return this.remember('notes', () => {
      const fallback = this.vocabulary().noteTypes[0];
      return this.items('note')
        .sort((a, b) => b.stat.mtime - a.stat.mtime)
        .map((file) => {
          const type = this.store.properties(file).type;
          const resolveLinks = () => this.linkedItems(file);
          let links: TFile[] | undefined;
          return {
            file,
            type: typeof type === 'string' && type.trim() ? type.trim() : fallback,
            get links() {
              return (links ??= resolveLinks());
            },
          };
        });
    });
  }

  /** Captured notes waiting to be processed, newest first; the inbox task list is not one of them. */
  inboxNotes(): TFile[] {
    return this.items('inbox')
      .filter((file) => file.path !== this.layout.inboxTaskFile)
      .sort((a, b) => b.stat.ctime - a.stat.ctime);
  }

  /** The project at a path, active or archived, e.g. for its detail page. */
  findProject(path: string): ProjectSummary | undefined {
    return [...this.projects(), ...this.projects(true)].find(
      (project) => project.file.path === path,
    );
  }

  /** Notes that link to an item through their properties, e.g. the meeting notes of a project; most recent first. */
  linkedNotes(file: TFile): TFile[] {
    return [...(this.incomingLinks().get(file.path)?.notes ?? [])].sort(
      (a, b) => b.stat.mtime - a.stat.mtime,
    );
  }

  private project(file: TFile, archived: boolean): ProjectSummary {
    const properties = this.store.properties(file);
    const statuses = this.store.topLevelTaskStatuses(file);
    const status = normalizeStatus(properties.status, this.vocabulary());
    return {
      file,
      archived,
      status,
      deadline: dateProperty(properties.deadline),
      created: dateProperty(properties.created),
      completed:
        status === this.vocabulary().doneStatus
          ? (dateProperty(properties.completed) ??
            (archived ? dateProperty(properties.archived) : undefined))
          : undefined,
      goals: this.resolve(file, linkTargets(properties.goal)),
      areas: this.resolve(file, linkTargets(properties.area)),
      openTasks: statuses.filter((status) => !['x', 'X', '-'].includes(status)).length,
      doneTasks: statuses.filter((status) => status === 'x' || status === 'X').length,
    };
  }

  /** Projects, areas and resources a note or project links to through its properties. */
  private linkedItems(file: TFile): TFile[] {
    return this.remember(`links:${file.path}`, () => {
      const properties = this.store.properties(file);
      return this.resolve(
        file,
        RELATION_KEYS.flatMap((key) => linkTargets(properties[key])),
      );
    });
  }

  private resolve(file: TFile, targets: string[]): TFile[] {
    const files = new Map<string, TFile>();
    for (const target of targets) {
      const resolved = this.store.resolveLink(target, file.path);
      if (resolved) files.set(resolved.path, resolved);
    }
    return [...files.values()];
  }

  private incomingLinks(): Map<string, { projects: TFile[]; notes: TFile[] }> {
    return this.remember('incoming', () => {
      const relations = new Map<string, { projects: TFile[]; notes: TFile[] }>();
      for (const [area, role] of [
        ['project', 'projects'],
        ['note', 'notes'],
      ] as const) {
        for (const source of this.items(area)) {
          for (const target of this.linkedItems(source)) {
            const entry = relations.get(target.path) ?? { projects: [], notes: [] };
            entry[role].push(source);
            relations.set(target.path, entry);
          }
        }
      }
      return relations;
    });
  }

  /** The brain's notes by kind and archive, from one pass over the vault. */
  private placed(): Map<string, TFile[]> {
    return this.remember('placed', () => {
      const groups = new Map<string, TFile[]>();
      const templates = new Set(
        Object.values(this.templates()).flatMap((value) =>
          templatePaths(value).flatMap((path) =>
            this.store.templateNotes(path).map((file) => file.path),
          ),
        ),
      );
      for (const file of this.store.markdownFiles()) {
        const placement = this.layout.placementOf(file.path);
        if (!placement || templates.has(file.path)) continue;
        const key = `${placement.area}:${placement.archived}`;
        const group = groups.get(key);
        if (group) group.push(file);
        else groups.set(key, [file]);
      }
      return groups;
    });
  }

  /** In a snapshot, an answer computed once; the live catalog computes it every time. */
  private remember<T>(key: string, compute: () => T): T {
    if (!this.memo) return compute();
    if (!this.memo.has(key)) this.memo.set(key, compute());
    return this.memo.get(key) as T;
  }
}
