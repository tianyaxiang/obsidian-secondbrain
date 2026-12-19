import type { TFile } from 'obsidian';
import { formatDate, relativeLabel } from '../../core/dates';
import { t } from '../../i18n';
import type { DashboardContext } from '../context';
import { contextMenu, showMenu, type MenuAction } from './menu';
import { selectionBox, type Selection } from './selection';
import { button, chip, fileLink, pageRows, type Paging } from './ui';

export interface NoteRow {
  file: TFile;
  type?: string;
  links?: TFile[];
}

export const NOTE_MENU_ACTIONS: MenuAction<TFile>[] = [
  {
    group: 'organize',
    icon: 'inbox',
    title: () => t('common.processMenu'),
    visible: (file, context) => context.brain.inbox.isInbox(file),
    run: (file, context) => context.workflows.processNote(file),
  },
  {
    group: 'organize',
    icon: 'check',
    title: () => t('people.markContacted'),
    visible: (file, context) => {
      const placement = context.brain.layout.placementOf(file.path);
      return placement?.area === 'person' && !placement.archived;
    },
    run: (file, context) => void context.workflows.markContacted(file),
  },
  {
    group: 'organize',
    icon: 'archive',
    title: () => t('common.archive'),
    visible: (file, context) => context.brain.archiver.canArchive(file),
    run: (file, context) => void context.workflows.archive(file),
  },
  {
    group: 'organize',
    icon: 'archive-restore',
    title: () => t('common.restore'),
    visible: (file, context) => context.brain.archiver.canRestore(file),
    run: (file, context) => void context.workflows.restore(file),
  },
  {
    group: 'open',
    icon: 'file-text',
    title: () => t('common.open'),
    run: (file, context) => void context.workflows.openFile(file),
  },
];

export interface NoteListOptions {
  /** Offer the inbox "process" action. */
  process?: boolean;
  /** Offer restoring archived notes. */
  restore?: boolean;
  /** Pick notes to process together. */
  selection?: Selection<TFile>;
  /** A page of notes at a time; 50 unless a size is given. */
  paging?: Paging;
}

export function renderNoteList(
  parent: HTMLElement,
  rows: NoteRow[],
  context: DashboardContext,
  options: NoteListOptions = {},
): void {
  const today = context.brain.today();
  const list = parent.createDiv('sb-note-list');
  pageRows(parent, rows.length, context.listSizes, options.paging ?? {}, (from, to) => {
    for (const row of rows.slice(from, to)) renderNote(list, row, today, context, options);
  });
}

function renderNote(
  list: HTMLElement,
  row: NoteRow,
  today: string,
  context: DashboardContext,
  options: NoteListOptions,
): void {
  const open = (file: TFile) => void context.workflows.openFile(file);
  const item = list.createDiv('sb-note');
  if (options.selection) selectionBox(item, options.selection, row.file, row.file.basename);
  else contextMenu(item, row.file, NOTE_MENU_ACTIONS, context);
  const body = item.createDiv('sb-note-body');
  fileLink(body, row.file, open, 'sb-note-title');
  const meta = body.createDiv('sb-note-meta');
  if (row.type) chip(meta, row.type);
  for (const link of row.links ?? []) fileLink(meta, link, open, 'sb-chip is-accent');
  meta.createSpan({
    cls: 'sb-note-time',
    text: t('note.edited', {
      when: relativeLabel(formatDate(new Date(row.file.stat.mtime)), today),
    }),
  });

  const actions = item.createDiv('sb-note-actions');
  if (options.process)
    button(actions, t('common.process'), 'inbox', () => context.workflows.processNote(row.file));
  if (options.restore && context.brain.archiver.canRestore(row.file)) {
    button(
      actions,
      t('common.restoreShort'),
      'archive-restore',
      () => void context.workflows.restore(row.file),
    );
  }
  button(
    actions,
    t('common.more'),
    'more-horizontal',
    (event) => showMenu(event, row.file, NOTE_MENU_ACTIONS, context),
    true,
  );
}
