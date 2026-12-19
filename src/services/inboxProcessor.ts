import type { TFile } from 'obsidian';
import { joinPath, parentFolder } from '../core/files';
import { linkTargets, type FrontmatterValue } from '../core/frontmatter';
import type { FieldValues, ItemType } from '../core/itemTypes';
import type { BrainLayout } from '../core/layout';
import { t } from '../i18n';
import { withWikiLinks } from './linkFields';
import type { NoteStore } from './noteStore';

/** What processing a note changed, to undo it: where it was, and the properties it changed. */
export interface ProcessedNote {
  file: TFile;
  /** Its path before. */
  from: string;
  /** The values of the changed properties before; undefined where the note had none. */
  before: Record<string, unknown>;
  /** The values written; undefined where a property was removed. */
  after: Record<string, FrontmatterValue>;
}

export interface ProcessOptions {
  /** A new name for the note. */
  name?: string;
  /** The values the form started from; properties whose value was left as it was are not rewritten. */
  current?: FieldValues;
}

const isEmpty = (value: unknown) =>
  value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
/** A property as written; YAML reads a bare date as a time at UTC midnight. */
const plain = (value: unknown) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : value;
const sameValue = (a: unknown, b: unknown) =>
  (isEmpty(a) && isEmpty(b)) || JSON.stringify(plain(a)) === JSON.stringify(plain(b));

/**
 * Processing an inbox note: it becomes a note, a project, an area or any other item,
 * with that kind's properties and in that kind's folder.
 */
export class InboxProcessor {
  constructor(
    private readonly store: NoteStore,
    private readonly layout: BrainLayout,
  ) {}

  isInbox(file: TFile): boolean {
    return (
      this.layout.placementOf(file.path)?.area === 'inbox' &&
      file.path !== this.layout.inboxTaskFile
    );
  }

  /** The form values a note's properties stand for, each read from the property named like its field. */
  currentValues(file: TFile, type: ItemType): FieldValues {
    const properties = this.store.properties(file);
    const values: FieldValues = {};
    for (const field of type.fields) {
      const value = properties[field.key];
      if (field.input === 'link') {
        const [target] = linkTargets(value);
        const linked = target ? this.store.resolveLink(target, file.path) : null;
        if (linked) values[field.key] = linked.path;
      } else if (value instanceof Date) {
        // A YAML date-only value is UTC midnight, so its UTC calendar date is the one the user typed.
        values[field.key] = value.toISOString().slice(0, 10);
      } else if (typeof value === 'boolean') {
        values[field.key] = value ? 'true' : '';
      } else if ((typeof value === 'string' && value.trim()) || typeof value === 'number') {
        values[field.key] = String(value).trim();
      }
    }
    return values;
  }

  /**
   * Give the note the kind's properties and move it to the kind's folder.
   * Only properties the user changed are written, so a list of several links or a clipped source stays as it was.
   * Tells what changed, to undo it.
   */
  async process(
    file: TFile,
    type: ItemType,
    values: FieldValues,
    options: ProcessOptions = {},
  ): Promise<ProcessedNote> {
    const folder = this.layout.folderOf(type.kind);
    const from = file.path;
    // Links are written as they read from where the note is going.
    const destination = joinPath(folder, file.name);
    const properties = (input: FieldValues) =>
      type.properties(withWikiLinks(type, input, this.store, destination));
    const current = properties(options.current ?? {});
    const wanted = properties(values);
    const before: Record<string, unknown> = {};
    const after: Record<string, FrontmatterValue> = {};
    await this.store.updateProperties(file, (frontmatter) => {
      for (const [key, value] of Object.entries(wanted)) {
        if (sameValue(value, current[key])) continue;
        before[key] = plain(frontmatter[key]);
        after[key] = isEmpty(value) ? undefined : value;
        if (isEmpty(value)) delete frontmatter[key];
        else frontmatter[key] = value;
      }
    });
    return { file: await this.store.moveTo(file, folder, options.name), from, before, after };
  }

  /**
   * Undo processing a note: back to where it was, under its exact old name, with its properties as they were. When
   * its properties changed again since, or it cannot move, the note stays as it is.
   */
  async revert(change: ProcessedNote): Promise<void> {
    const { file } = change;
    const processed = file.path;
    await this.moveTo(file, change.from);
    try {
      await this.store.updateProperties(file, (frontmatter) => {
        if (
          Object.entries(change.after).some(([key, value]) => !sameValue(frontmatter[key], value))
        )
          throw new Error(t('error.cannotUndo'));
        for (const [key, value] of Object.entries(change.before)) {
          if (value === undefined) delete frontmatter[key];
          else frontmatter[key] = value;
        }
      });
    } catch (error) {
      await this.moveTo(file, processed);
      throw error;
    }
  }

  /** Move a note to a path, or beside it under a free name if something else took the path meanwhile. */
  private async moveTo(file: TFile, path: string): Promise<void> {
    if (file.path === path) return;
    if (!this.store.exists(path)) await this.store.moveFile(file, path);
    else
      await this.store.moveTo(
        file,
        parentFolder(path),
        path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, ''),
      );
  }
}
