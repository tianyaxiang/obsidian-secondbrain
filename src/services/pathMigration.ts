import { isInFolder } from '../core/files';
import { areaOfSetting, type BrainLayout } from '../core/layout';
import { followMovedFolder, isFileKey, type PathKey, type SecondBrainSettings } from '../settings';
import type { BaseFiles } from './baseFiles';
import type { NoteStore } from './noteStore';

/** Moving what a folder or file setting held to the place the setting now names, so notes keep their kind. */
export class PathMigration {
  constructor(
    private readonly store: NoteStore,
    private readonly layout: BrainLayout,
    private readonly settings: () => SecondBrainSettings,
    private readonly bases: BaseFiles,
    private readonly save: () => Promise<void> = async () => {},
  ) {}

  /** How many files a move would take along; nothing when the old place is empty or a file's new place is taken. */
  filesToMove(key: PathKey, from: string, to: string): number {
    if (isFileKey(key)) return this.store.file(from) && !this.store.exists(to) ? 1 : 0;
    const archived = this.archiveMove(key, from, to);
    return (
      this.store.filesIn(from).filter((file) => !isInFolder(file.path, to)).length +
      (archived ? this.store.filesIn(archived[0]).length : 0)
    );
  }

  /**
   * Move what the old place holds, once the setting names the new one; Obsidian updates the links.
   * Settings that pointed inside a moved folder follow it, archived items of the kind keep their archive
   * subfolder, which is named after the kind's folder, and the kinds' bases filter the new folders.
   * Returns the number of files moved.
   */
  async move(key: PathKey, from: string, to: string): Promise<number> {
    if (isFileKey(key)) {
      const file = this.store.file(from);
      if (!file) return 0;
      await this.store.moveFile(file, to);
      return 1;
    }
    const archived = this.archiveMove(key, from, to);
    let moved = await this.store.moveFolder(from, to);
    if (followMovedFolder(this.settings(), from, to, key)) await this.save();
    if (archived) moved += await this.store.moveFolder(archived[0], archived[1]);
    await this.bases.followMove(from, to);
    return moved;
  }

  /** The old and new archive subfolder of a kind whose folder changed its name. */
  private archiveMove(key: PathKey, from: string, to: string): [string, string] | null {
    if (!areaOfSetting(key)) return null;
    const [oldArchive, newArchive] = [
      this.layout.archiveSubfolder(from),
      this.layout.archiveSubfolder(to),
    ];
    return oldArchive === newArchive ? null : [oldArchive, newArchive];
  }
}
