import { kindLabel, kindsLabel } from '../../core/model';
import { collator } from '../../core/text';
import { t } from '../../i18n';
import type { NoteSummary } from '../../services/paraCatalog';
import type { DashboardContext, DashboardPage } from '../context';
import type { NoteSortKey } from '../viewState';
import { renderNoteList } from '../components/noteList';
import { button, emptyState, section, tabs } from '../components/ui';

const NOTES_PER_PAGE = 100;
const ALL = '';

/** Whether a note matches every word of a search, in its title, type or linked items. */
export function matchesQuery(note: NoteSummary, query: string): boolean {
  const haystack = [note.file.basename, note.type, ...note.links.map((link) => link.basename)]
    .join(' ')
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

function sortNotes(notes: NoteSummary[], sort: NoteSortKey): NoteSummary[] {
  if (sort === 'mtime') return notes;
  const copy = [...notes];
  if (sort === 'ctime') return copy.sort((a, b) => b.file.stat.ctime - a.file.stat.ctime);
  return copy.sort((a, b) => collator().compare(a.file.basename, b.file.basename));
}

/** The notes library, filtered by note type and linked item, sorted, and searched by title, a page at a time. */
export class NotesPage implements DashboardPage {
  readonly id = 'notes';
  readonly icon = 'file-text';
  private type = ALL;
  private query = '';

  get label(): string {
    return kindsLabel('note');
  }

  setState(state: string): void {
    this.type = state;
  }

  getState(): string[] {
    return [this.type];
  }

  async render(container: HTMLElement, context: DashboardContext): Promise<void> {
    const notes = context.catalog.notes();
    const noteFilters = context.state?.noteFilters ?? { link: '', sort: 'mtime' };
    // Built-in types first, then any type the user typed by hand.
    const types = [
      ...new Set<string>([
        ...context.brain.settings().vocabulary.noteTypes,
        ...notes.map((note) => note.type),
      ]),
    ].filter((type) => notes.some((note) => note.type === type));
    if (this.type !== ALL && !types.includes(this.type)) this.type = ALL;
    const bar = container.createDiv('sb-page-bar');
    tabs(
      bar,
      [
        { id: ALL, label: t('common.all'), count: notes.length },
        ...types.map((type) => ({
          id: type,
          label: type,
          count: notes.filter((note) => note.type === type).length,
        })),
      ],
      this.type,
      (id) => context.navigate(this.id, id),
    );
    const search = bar.createEl('input', {
      type: 'search',
      cls: 'sb-search',
      attr: {
        placeholder: t('notes.search'),
        'aria-label': t('notes.search'),
        // A redraw while typing, e.g. after a note changed, keeps the cursor here.
        'data-keep-focus': 'notes-search',
      },
    });
    search.value = this.query;

    // Optional linked item filter (projects, areas, resources).
    const linkTargets = [
      ...context.catalog.items('project'),
      ...context.catalog.items('area'),
      ...context.catalog.items('resource'),
    ];
    if (linkTargets.length) {
      const linkSelect = bar.createEl('select', {
        cls: 'sb-select',
        attr: { 'aria-label': t('common.allLinks') },
      });
      linkSelect.createEl('option', { value: '', text: t('common.allLinks') });
      for (const item of linkTargets)
        linkSelect.createEl('option', { value: item.path, text: item.basename });
      linkSelect.value = noteFilters.link;
      linkSelect.addEventListener('change', () => {
        noteFilters.link = linkSelect.value;
        context.listSizes.delete(`notes:${this.type}`);
        renderResults();
      });
    }

    const sortSelect = bar.createEl('select', {
      cls: 'sb-select',
      attr: { 'aria-label': t('common.sort') },
    });
    for (const key of ['mtime', 'ctime', 'title'] as NoteSortKey[]) {
      sortSelect.createEl('option', { value: key, text: t(`notes.sort.${key}`) });
    }
    sortSelect.value = noteFilters.sort;
    sortSelect.addEventListener('change', () => {
      noteFilters.sort = sortSelect.value as NoteSortKey;
      renderResults();
    });

    button(bar, t('common.newItem', { label: kindLabel('note') }), 'plus', () =>
      context.workflows.createItem('note'),
    );

    const ofType = this.type === ALL ? notes : notes.filter((note) => note.type === this.type);
    const body = section(container, this.type || t('home.allNotes'), { count: ofType.length });
    if (!ofType.length) {
      emptyState(body, t('notes.empty'));
      return;
    }
    // Only the list redraws while typing, so the search box keeps its focus.
    const results = body.createDiv();
    const paging = { key: `notes:${this.type}`, size: NOTES_PER_PAGE };
    const renderResults = () => {
      results.empty();
      let visible = this.query.trim()
        ? ofType.filter((note) => matchesQuery(note, this.query))
        : ofType;
      if (noteFilters.link) {
        visible = visible.filter((note) =>
          note.links.some((link) => link.path === noteFilters.link),
        );
      }
      visible = sortNotes(visible, noteFilters.sort);
      if (!visible.length) emptyState(results, t('notes.noMatch'));
      else renderNoteList(results, visible, context, { paging });
    };
    search.addEventListener('input', () => {
      this.query = search.value;
      // Other results start at their first page.
      context.listSizes.delete(paging.key);
      renderResults();
    });
    renderResults();
  }
}
