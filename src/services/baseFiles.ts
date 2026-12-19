import type { TFile } from 'obsidian';
import {
  baseYaml,
  expressionString,
  retargetBase,
  type BaseSpec,
  type BaseView,
} from '../core/bases';
import { joinPath, parentFolder } from '../core/files';
import type { ItemType } from '../core/itemTypes';
import type { BrainLayout } from '../core/layout';
import { kindsLabel, type ItemKind } from '../core/model';
import type { Vocabulary } from '../core/vocabulary';
import { t } from '../i18n';
import type { NoteStore } from './noteStore';

/** Kinds whose notes have properties worth a table. */
export const BASE_KINDS: ItemKind[] = ['project', 'goal', 'person', 'note'];

/** The base of a folder's notes, beside the folder: 第二大脑/项目.base for 第二大脑/项目. */
const baseBeside = (folder: string) =>
  joinPath(parentFolder(folder), `${folder.slice(folder.lastIndexOf('/') + 1)}.base`);

export interface BaseFilesResult {
  created: TFile[];
  /** Paths of bases that were there already. */
  existing: string[];
}

/** Bases of projects, goals, people and notes, to filter, sort and group them in Obsidian's own tables. */
export class BaseFiles {
  constructor(
    private readonly store: NoteStore,
    private readonly layout: BrainLayout,
    private readonly itemTypes: () => Record<ItemKind, ItemType>,
    private readonly vocabulary: () => Vocabulary,
  ) {}

  /** A kind's base sits beside its folder, e.g. 第二大脑/项目.base next to 第二大脑/项目. */
  pathOf(kind: ItemKind): string {
    return baseBeside(this.layout.folderOf(kind));
  }

  /**
   * After a folder moved: the base beside it moves along, and the bases of the kinds filter where their notes
   * went now, including kinds whose folders were inside the moved one. Other bases are the user's own.
   */
  async followMove(from: string, to: string): Promise<void> {
    const beside = this.store.file(baseBeside(from));
    if (beside && !this.store.exists(baseBeside(to)))
      await this.store.moveFile(beside, baseBeside(to));
    for (const kind of BASE_KINDS) {
      const base = this.store.file(this.pathOf(kind));
      if (base)
        await this.store.editLines(base, (lines) =>
          lines.map((line) => retargetBase(line, from, to)),
        );
    }
  }

  /** The notes of the kind's folder, with a column per property of the kind and a few ready-made views. */
  spec(kind: ItemKind): BaseSpec {
    const { fields } = this.itemTypes()[kind];
    const has = (key: string) => fields.some((field) => field.key === key);
    const columns = [
      { property: 'file.name', label: t('common.name') },
      ...fields.map((field) => ({ property: field.key, label: field.label })),
      { property: 'created', label: t('field.created') },
      ...(kind === 'note' ? [{ property: 'file.mtime', label: t('field.modified') }] : []),
    ];
    const order: BaseView['sort'] = has('deadline')
      ? { property: 'deadline', direction: 'ASC' }
      : kind === 'note'
        ? { property: 'file.mtime', direction: 'DESC' }
        : { property: 'file.name', direction: 'ASC' };
    const views: BaseView[] = [{ name: t('bases.all', { label: kindsLabel(kind) }), sort: order }];
    if (has('status')) {
      const active = this.vocabulary().activeStatus;
      views.push(
        { name: active, filter: `status == ${expressionString(active)}`, sort: order },
        { name: t('bases.byStatus'), groupBy: 'status', sort: order },
      );
    }
    if (has('type')) views.push({ name: t('bases.byType'), groupBy: 'type', sort: order });
    return {
      filters: [
        `file.inFolder(${expressionString(this.layout.folderOf(kind))})`,
        'file.ext == "md"',
      ],
      columns,
      views,
    };
  }

  /** Write the bases that are missing; existing ones may hold the user's own views and stay as they are. */
  async create(): Promise<BaseFilesResult> {
    const result: BaseFilesResult = { created: [], existing: [] };
    for (const kind of BASE_KINDS) {
      const path = this.pathOf(kind);
      if (this.store.exists(path)) result.existing.push(path);
      else result.created.push(await this.store.ensureFile(path, baseYaml(this.spec(kind))));
    }
    return result;
  }
}
