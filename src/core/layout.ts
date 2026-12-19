import { isInFolder, joinPath } from './files';
import { BRAIN_AREAS, type BrainArea } from './model';

export interface FolderSettings {
  inboxFolder: string;
  projectsFolder: string;
  goalsFolder: string;
  areasFolder: string;
  resourcesFolder: string;
  peopleFolder: string;
  notesFolder: string;
  /** Where the dashboard creates daily notes, beside the notes. */
  dailyFolder: string;
  archiveFolder: string;
  /** Where quickly captured tasks go. */
  inboxTaskFile: string;
  /** Where processed tasks without a project go. */
  taskFile: string;
}

export interface Placement {
  area: BrainArea;
  archived: boolean;
}

const lastSegment = (path: string) => path.slice(path.lastIndexOf('/') + 1);

const FOLDER_OF: Record<BrainArea, keyof FolderSettings> = {
  inbox: 'inboxFolder',
  project: 'projectsFolder',
  goal: 'goalsFolder',
  area: 'areasFolder',
  resource: 'resourcesFolder',
  person: 'peopleFolder',
  note: 'notesFolder',
};

/** Where each kind of Second Brain item lives, from the folder settings. */
export class BrainLayout {
  constructor(private readonly settings: () => FolderSettings) {}

  folderOf(area: BrainArea): string {
    return this.settings()[FOLDER_OF[area]];
  }

  get archiveFolder(): string {
    return this.settings().archiveFolder;
  }

  get dailyFolder(): string {
    return this.settings().dailyFolder;
  }

  get inboxTaskFile(): string {
    return this.settings().inboxTaskFile;
  }

  get taskFile(): string {
    return this.settings().taskFile;
  }

  allFolders(): string[] {
    return [
      ...BRAIN_AREAS.map((area) => this.folderOf(area)),
      this.dailyFolder,
      this.archiveFolder,
    ];
  }

  /** What a path holds. Archived items keep the kind of the folder they were filed under. */
  placementOf(path: string): Placement | null {
    const archive = this.archiveFolder;
    if (isInFolder(path, archive)) {
      const subfolder = path.slice(archive.length + 1).split('/')[0];
      const area = BRAIN_AREAS.find(
        (candidate) => lastSegment(this.folderOf(candidate)) === subfolder,
      );
      return area ? { area, archived: true } : null;
    }
    // The most specific folder wins when folders are nested, e.g. an inbox inside the notes folder.
    let area: BrainArea | null = null;
    let length = -1;
    for (const candidate of BRAIN_AREAS) {
      const folder = this.folderOf(candidate);
      if (folder.length > length && isInFolder(path, folder)) {
        area = candidate;
        length = folder.length;
      }
    }
    return area ? { area, archived: false } : null;
  }

  /** Whether the path is any brain folder, the task list, the daily notes or the archive. */
  contains(path: string): boolean {
    return (
      !!this.placementOf(path) ||
      path === this.taskFile ||
      isInFolder(path, this.dailyFolder) ||
      isInFolder(path, this.archiveFolder)
    );
  }

  /** Archive keeps one subfolder per kind, e.g. 归档/项目, so archived items can be restored to the right place. */
  archiveFolderFor(area: BrainArea): string {
    return this.archiveSubfolder(this.folderOf(area));
  }

  /** The archive subfolder of the kind kept in a folder, named like that folder. */
  archiveSubfolder(folder: string): string {
    return joinPath(this.archiveFolder, lastSegment(folder));
  }
}

/** The kind whose folder a setting holds, e.g. project for projectsFolder; none for the archive and files. */
export function areaOfSetting(key: string): BrainArea | undefined {
  return BRAIN_AREAS.find((area) => FOLDER_OF[area] === key);
}
