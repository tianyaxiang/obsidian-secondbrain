import { MarkdownRenderer, type TFile } from 'obsidian';
import { kindLabel, kindsLabel } from '../../core/model';
import { personReminder, type PersonReminder } from '../../core/people';
import { applyFilter, TASK_FILTERS, type TaskFilter } from '../../core/tasks/taskFilters';
import { isOpen } from '../../core/tasks/taskLine';
import { collator, displayText } from '../../core/text';
import { t } from '../../i18n';
import type { PersonSummary } from '../../services/paraCatalog';
import type { DashboardContext, HomeSection } from '../context';
import { contextMenu, showMenu } from '../components/menu';
import { inboxBatch as defaultInboxBatch } from '../components/inboxBatch';
import { NOTE_MENU_ACTIONS, renderNoteList } from '../components/noteList';
import { birthdayLabel, contactLabel } from '../components/personDates';
import { renderProjectCard } from '../components/projectCard';
import {
  renderDayProgress,
  renderTaskList,
  rollOverAction,
  taskListContext,
} from '../components/taskList';
import {
  button,
  chip,
  emptyState,
  fileLink,
  moreLink,
  section,
  type SectionAction,
} from '../components/ui';

const filter = (id: string): TaskFilter => TASK_FILTERS.find((candidate) => candidate.id === id)!;
/** Lists on the home page stay short; the full list is one click away. */
const PREVIEW = 8;

export const myDaySection: HomeSection = {
  id: 'my-day',
  get label() {
    return filter('today').label;
  },
  async render(container, context) {
    const today = filter('today');
    const all = await context.tasks();
    const rawTasks = applyFilter(today, all, taskListContext(context));
    const customOrder = context.brain.settings().taskOrder.today;
    const tasks = customOrder?.length
      ? [...rawTasks].sort((a, b) => {
          const rank = new Map(customOrder.map((key, index) => [key, index]));
          const ra =
            rank.get(`${a.file.path}\n${displayText(a.description)}`) ?? Number.MAX_SAFE_INTEGER;
          const rb =
            rank.get(`${b.file.path}\n${displayText(b.description)}`) ?? Number.MAX_SAFE_INTEGER;
          return ra - rb;
        })
      : rawTasks;
    const rollOver = rollOverAction(all, context);
    const body = section(container, today.label, {
      count: tasks.length,
      actions: [
        ...(rollOver ? [rollOver] : []),
        {
          label: t('tasks.capture'),
          icon: 'plus',
          onClick: () => context.workflows.quickCapture({ kind: 'task', myDay: true }),
        },
        {
          label: t('home.allTasks'),
          icon: 'list-checks',
          onClick: () => context.navigate('tasks', 'all'),
        },
      ],
    });
    renderDayProgress(body, all, tasks.length, context.brain.today());
    const dailyLimit = context.brain.settings().dailyTaskLimit;
    if (dailyLimit > 0 && tasks.length > dailyLimit) {
      body.createDiv({
        cls: 'sb-overload-hint',
        text: t('task.overloadHint', { count: tasks.length }),
      });
    }
    if (tasks.length)
      renderTaskList(body, tasks, context, {
        showSource: true,
        reorderKey: 'today',
        paging: { key: 'home:my-day' },
      });
    else emptyState(body, today.emptyText);
  },
};

/** Today's daily note: the beginning of its text and its open tasks, or a button to start it. */
export const dailyNoteSection: HomeSection = {
  id: 'daily-note',
  get label() {
    return t('home.dailyNote');
  },
  async render(container, context) {
    const { daily } = context.brain;
    const file = daily.today();
    const open = () => void context.workflows.openDailyNote();
    const body = section(container, t('home.dailyNote'), {
      actions: [
        file
          ? { label: t('common.open'), icon: 'file-text', onClick: open }
          : { label: t('home.dailyNote.create'), icon: 'plus', onClick: open },
      ],
    });
    if (!file) {
      emptyState(body, t('home.dailyNote.missing', { folder: context.brain.layout.dailyFolder }));
      return;
    }
    fileLink(body, file, open, 'sb-note-title');
    // Rendered once for each version of the note, so a redraw leaves its images and embeds as they are.
    const excerpt = await context.keep(
      'daily-note',
      `${file.path}\n${file.stat.mtime}`,
      async (component) => {
        const text = createDiv('sb-excerpt markdown-rendered');
        const markdown = await daily.excerpt(file);
        if (!markdown) return text;
        await MarkdownRenderer.render(context.app, markdown, text, file.path, component);
        // Links in the excerpt open their notes, as they do in the note itself.
        text.addEventListener('click', (event) => {
          const link = (event.target as HTMLElement).closest<HTMLElement>('a.internal-link');
          if (!link) return;
          event.preventDefault();
          void context.app.workspace.openLinkText(link.dataset.href ?? '', file.path, 'tab');
        });
        return text;
      },
    );
    if (excerpt.hasChildNodes()) body.appendChild(excerpt);
    await context.tasks();
    const tasks = (await context.brain.tasks.inNote(file)).filter(isOpen);
    if (tasks.length) renderTaskList(body, tasks, context, { paging: { key: 'home:daily-note' } });
    if (!excerpt.hasChildNodes() && !tasks.length) emptyState(body, t('home.dailyNote.empty'));
  },
};

export const inboxSection: HomeSection = {
  id: 'inbox',
  get label() {
    return filter('inbox').label;
  },
  async render(container, context) {
    const inbox = filter('inbox');
    const notes = context.catalog.inboxNotes();
    const tasks = applyFilter(inbox, await context.tasks(), taskListContext(context));
    const count = notes.length + tasks.length;
    const inboxBatch = context.state?.inboxBatch ?? defaultInboxBatch;
    inboxBatch.sync(tasks, notes);
    const refresh = () => context.redraw?.() ?? context.navigate('home');
    const actions: SectionAction[] = [
      { label: t('home.capture'), icon: 'plus', onClick: () => context.workflows.quickCapture() },
    ];
    if (count) actions.push(inboxBatch.toggle(refresh));
    const { selecting } = inboxBatch;
    const body = section(container, inbox.label, {
      count,
      description: t('home.inbox.description'),
      actions,
    });
    if (!count) {
      emptyState(body, `${inbox.emptyText} ${t('capture.syntaxTip')}`);
      return;
    }
    if (selecting) inboxBatch.renderBar(body, tasks, notes, context, refresh);
    if (tasks.length)
      renderTaskList(body, tasks, context, {
        ...(selecting ? { selection: inboxBatch.tasks } : { showProcess: true }),
        paging: { key: 'home:inbox-tasks' },
      });
    if (notes.length)
      renderNoteList(
        body,
        // A type shows what came in, e.g. a clipped web page.
        notes.map((file) => ({ file, type: typeOf(context, file) })),
        context,
        {
          ...(selecting ? { selection: inboxBatch.notes } : { process: true }),
          paging: { key: 'home:inbox-notes' },
        },
      );
  },
};

const typeOf = (context: DashboardContext, file: TFile) => {
  const type = context.brain.store.properties(file).type;
  return typeof type === 'string' && type.trim() ? type.trim() : undefined;
};

export const activeProjectsSection: HomeSection = {
  id: 'active-projects',
  get label() {
    return t('home.activeProjects');
  },
  wide: true,
  async render(container, context) {
    const active = context.brain.settings().vocabulary.activeStatus;
    const projects = context.catalog.projects().filter((project) => project.status === active);
    const body = section(container, t('home.activeProjects'), {
      count: projects.length,
      actions: [
        {
          label: t('common.newItem', { label: kindLabel('project') }),
          icon: 'plus',
          onClick: () => context.workflows.createItem('project'),
        },
        {
          label: t('home.allProjects'),
          icon: 'folder-kanban',
          onClick: () => context.navigate('projects', ''),
        },
      ],
    });
    if (!projects.length) {
      emptyState(body, t('home.noActiveProjects'));
      return;
    }
    const grid = body.createDiv('sb-card-grid');
    for (const project of projects) renderProjectCard(grid, project, context);
  },
};

export const upcomingSection: HomeSection = {
  id: 'upcoming',
  get label() {
    return filter('upcoming').label;
  },
  async render(container, context) {
    const upcoming = filter('upcoming');
    const tasks = applyFilter(upcoming, await context.tasks(), taskListContext(context));
    const body = section(container, upcoming.label, {
      count: tasks.length,
      actions: [
        {
          label: t('home.planTasks'),
          icon: 'calendar-range',
          onClick: () => context.navigate('tasks', 'upcoming'),
        },
      ],
    });
    if (!tasks.length) {
      emptyState(body, upcoming.emptyText);
      return;
    }
    renderTaskList(body, tasks.slice(0, PREVIEW), context, { showSource: true });
    moreLink(body, tasks.length - PREVIEW, () => context.navigate('tasks', 'upcoming'));
  },
};

/** People to remember now, birthdays coming up and contacts due, the soonest first. */
function peopleReminders(
  context: DashboardContext,
): { person: PersonSummary; reminder: PersonReminder }[] {
  const today = context.brain.today();
  const days = context.brain.settings().upcomingDays;
  return context.catalog
    .people()
    .map((person) => ({ person, reminder: personReminder(person, today, days) }))
    .filter(
      (entry): entry is { person: PersonSummary; reminder: PersonReminder } => !!entry.reminder,
    )
    .sort(
      (a, b) =>
        a.reminder.soonest - b.reminder.soonest ||
        collator().compare(a.person.file.basename, b.person.file.basename),
    );
}

/** A small CRM on the home page: birthdays within the upcoming days and people it is time to contact. */
export const peopleSection: HomeSection = {
  id: 'people',
  get label() {
    return t('home.people');
  },
  // Shown while there is someone to remember.
  visible: (context) => peopleReminders(context).length > 0,
  async render(container, context) {
    const reminders = peopleReminders(context);
    const today = context.brain.today();
    const body = section(container, t('home.people'), {
      count: reminders.length,
      description: t('home.people.description'),
      actions: [
        {
          label: kindsLabel('person'),
          icon: 'users',
          onClick: () => context.navigate('people', ''),
        },
      ],
    });
    if (!reminders.length) {
      emptyState(body, t('home.people.empty'));
      return;
    }
    const list = body.createDiv('sb-note-list');
    for (const { person, reminder } of reminders.slice(0, PREVIEW)) {
      const row = list.createDiv('sb-note');
      contextMenu(row, person.file, NOTE_MENU_ACTIONS, context);
      const rowBody = row.createDiv('sb-note-body');
      fileLink(
        rowBody,
        person.file,
        () => context.navigate('people', person.file.path),
        'sb-note-title',
      );
      const meta = rowBody.createDiv('sb-note-meta');
      if (reminder.birthday) chip(meta, birthdayLabel(reminder.birthday, today), 'accent');
      if (reminder.contact) chip(meta, contactLabel(reminder.contact, today), 'warning');
      const actions = row.createDiv('sb-note-actions');
      if (reminder.contact)
        button(
          actions,
          t('people.markContacted'),
          'check',
          () => void context.workflows.markContacted(person.file),
          true,
        );
      button(
        actions,
        t('people.newRecord'),
        'pencil',
        () => context.workflows.createItem('note', { person: person.file.path }),
        true,
      );
      button(
        actions,
        t('common.more'),
        'more-horizontal',
        (event) => showMenu(event, person.file, NOTE_MENU_ACTIONS, context),
        true,
      );
    }
    moreLink(body, reminders.length - PREVIEW, () => context.navigate('people', ''));
  },
};

export const recentNotesSection: HomeSection = {
  id: 'recent-notes',
  get label() {
    return t('home.recentNotes');
  },
  async render(container, context) {
    const notes = context.catalog.notes();
    const body = section(container, t('home.recentNotes'), {
      actions: [
        {
          label: t('common.newItem', { label: kindLabel('note') }),
          icon: 'plus',
          onClick: () => context.workflows.createItem('note'),
        },
        { label: t('home.allNotes'), icon: 'file-text', onClick: () => context.navigate('notes') },
      ],
    });
    if (!notes.length) {
      emptyState(body, t('home.noNotes'));
      return;
    }
    renderNoteList(body, notes.slice(0, PREVIEW), context);
    moreLink(body, notes.length - PREVIEW, () => context.navigate('notes'));
  },
};

/**
 * The sections in the order the settings give, without those they hide. Sections the settings do not name, e.g. one
 * added in a later version, follow in their own order.
 */
export function arrangeSections(
  sections: HomeSection[],
  home: { order: string[]; hidden: string[] },
): HomeSection[] {
  const rank = (section: HomeSection) => {
    const index = home.order.indexOf(section.id);
    return index < 0 ? home.order.length + sections.indexOf(section) : index;
  };
  return sections
    .filter((section) => !home.hidden.includes(section.id))
    .sort((a, b) => rank(a) - rank(b));
}

/** The home page in reading order. Add a section here to extend the home page. */
export const HOME_SECTIONS: HomeSection[] = [
  myDaySection,
  dailyNoteSection,
  inboxSection,
  activeProjectsSection,
  upcomingSection,
  peopleSection,
  recentNotesSection,
];
