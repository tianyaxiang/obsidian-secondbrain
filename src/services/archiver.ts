import type { TFile } from 'obsidian';
import type { BrainLayout } from '../core/layout';
import { t } from '../i18n';
import type { NoteStore } from './noteStore';

/** Archive and restore: archived items move to the archive folder and disappear from every list. */
export class Archiver {
  constructor(
    private readonly store: NoteStore,
    private readonly layout: BrainLayout,
    private readonly today: () => string,
  ) {}

  canArchive(file: TFile): boolean {
    const placement = this.layout.placementOf(file.path);
    return !!placement && !placement.archived && placement.area !== 'inbox';
  }

  canRestore(file: TFile): boolean {
    return !!this.layout.placementOf(file.path)?.archived;
  }

  async archive(file: TFile): Promise<TFile> {
    const placement = this.layout.placementOf(file.path);
    if (!placement || placement.archived || placement.area === 'inbox')
      throw new Error(t('error.cannotArchive'));
    const moved = await this.store.moveTo(file, this.layout.archiveFolderFor(placement.area));
    await this.store.updateProperties(moved, (properties) => {
      properties.archived = this.today();
    });
    return moved;
  }

  async restore(file: TFile): Promise<TFile> {
    const placement = this.layout.placementOf(file.path);
    if (!placement?.archived) throw new Error(t('error.notArchived'));
    const moved = await this.store.moveTo(file, this.layout.folderOf(placement.area));
    await this.store.updateProperties(moved, (properties) => {
      delete properties.archived;
    });
    return moved;
  }
}
