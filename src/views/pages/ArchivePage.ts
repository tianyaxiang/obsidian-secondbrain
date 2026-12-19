import { ITEM_KINDS, kindsLabel } from '../../core/model';
import { t } from '../../i18n';
import { byName } from '../../services/paraCatalog';
import type { DashboardContext, DashboardPage } from '../context';
import { renderNoteList } from '../components/noteList';
import { emptyState, section } from '../components/ui';

/** Everything archived, by kind, with a way back: archived items are hidden from every other page. */
export class ArchivePage implements DashboardPage {
  readonly id = 'archive';
  readonly icon = 'archive';

  get label(): string {
    return t('page.archive');
  }

  async render(container: HTMLElement, context: DashboardContext): Promise<void> {
    const groups = ITEM_KINDS.map((kind) => ({
      kind,
      files: context.catalog.items(kind, true).sort(byName),
    })).filter((group) => group.files.length);
    if (!groups.length) {
      emptyState(container, t('archive.empty'));
      return;
    }
    container.createDiv({ cls: 'sb-section-description', text: t('archive.description') });
    for (const { kind, files } of groups) {
      const body = section(container, kindsLabel(kind), { count: files.length });
      renderNoteList(
        body,
        files.map((file) => ({ file })),
        context,
        { restore: true, paging: { key: `archive:${kind}` } },
      );
    }
  }
}
