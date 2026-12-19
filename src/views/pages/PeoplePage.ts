import { kindLabel, kindsLabel } from '../../core/model';
import { t } from '../../i18n';
import type { PersonSummary } from '../../services/paraCatalog';
import type { DashboardContext, DashboardPage } from '../context';
import { contextMenu, showMenu } from '../components/menu';
import { NOTE_MENU_ACTIONS, renderNoteList } from '../components/noteList';
import { renderPersonDates } from '../components/personDates';
import { button, chip, emptyState, fileLink, pageRows, section } from '../components/ui';

/** A small CRM: people, contact details and linked meeting or contact notes. */
export class PeoplePage implements DashboardPage {
  readonly id = 'people';
  readonly icon = 'users';
  private query = '';
  private selected = '';

  get label(): string {
    return kindsLabel('person');
  }

  setState(state: string): void {
    this.selected = state;
  }

  getState(): string[] {
    return [this.selected];
  }

  async render(container: HTMLElement, context: DashboardContext): Promise<void> {
    const people = context.catalog.people();
    const selected = people.find((person) => person.file.path === this.selected);
    const bar = container.createDiv('sb-page-bar');
    if (selected) button(bar, t('people.back'), 'arrow-left', () => context.navigate(this.id, ''));
    button(bar, t('common.newItem', { label: kindLabel('person') }), 'plus', () =>
      context.workflows.createItem('person'),
    );
    const search = bar.createEl('input', {
      type: 'search',
      cls: 'sb-search',
      attr: {
        placeholder: t('people.search'),
        'aria-label': t('people.search'),
        'data-keep-focus': 'people-search',
      },
    });
    search.value = this.query;
    search.hidden = !!selected;
    const results = container.createDiv('sb-people');
    const paging = { key: 'people' };
    const renderResults = () => {
      results.empty();
      const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
      const visible = selected
        ? [selected]
        : people.filter((person) => {
            const text = [person.file.basename, person.organization, person.role, person.email]
              .join(' ')
              .toLowerCase();
            return words.every((word) => text.includes(word));
          });
      if (!visible.length)
        emptyState(results, people.length ? t('people.noMatch') : t('people.empty'));
      const list = results.createDiv();
      pageRows(results, visible.length, context.listSizes, paging, (from, to) => {
        for (const person of visible.slice(from, to))
          this.renderPerson(list, person, selected, context);
      });
    };
    search.addEventListener('input', () => {
      this.query = search.value;
      // Other results start at their first page.
      context.listSizes.delete(paging.key);
      renderResults();
    });
    renderResults();
  }

  private renderPerson(
    list: HTMLElement,
    person: PersonSummary,
    selected: PersonSummary | undefined,
    context: DashboardContext,
  ): void {
    const body = section(list, person.file.basename);
    body.dataset.person = person.file.path;
    contextMenu(body.parentElement ?? body, person.file, NOTE_MENU_ACTIONS, context);
    const meta = body.createDiv('sb-card-meta');
    fileLink(meta, person.file, (file) => void context.workflows.openFile(file));
    for (const value of [person.organization, person.role, person.email].filter(Boolean))
      chip(meta, value);
    renderPersonDates(meta, person, context.brain.today(), context.brain.settings().upcomingDays);
    button(
      meta,
      t('common.more'),
      'more-horizontal',
      (event) => showMenu(event, person.file, NOTE_MENU_ACTIONS, context),
      true,
    );
    const actions = body.createDiv('sb-person-actions');
    button(actions, t('people.newRecord'), 'pencil', () =>
      context.workflows.createItem('note', { person: person.file.path }),
    );
    button(
      actions,
      t('people.markContacted'),
      'check',
      () => void context.workflows.markContacted(person.file),
    );
    if (!selected) {
      button(actions, t('people.records', { count: person.notes.length }), 'arrow-right', () =>
        context.navigate(this.id, person.file.path),
      );
      return;
    }
    if (!person.notes.length) emptyState(body, t('people.noRecords'));
    renderNoteList(
      body,
      person.notes.map((file) => ({ file })),
      context,
      { paging: { key: `people:${person.file.path}` } },
    );
    if (person.projects.length) {
      const projects = section(body, kindsLabel('project'), { count: person.projects.length });
      for (const project of person.projects)
        fileLink(projects.createDiv(), project, (file) => void context.workflows.openFile(file));
    }
  }
}
