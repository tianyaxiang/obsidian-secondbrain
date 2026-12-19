import type { TFile } from 'obsidian';
import { formatDate, formatTime } from '../core/dates';
import { joinPath, safeFileName } from '../core/files';
import { buildFrontmatter } from '../core/frontmatter';
import type { FieldValues, ItemType } from '../core/itemTypes';
import type { BrainLayout } from '../core/layout';
import type { ItemKind } from '../core/model';
import { fillTemplate } from '../core/templates';
import { collator } from '../core/text';
import { t } from '../i18n';
import { templatePaths } from '../settings';
import { withWikiLinks } from './linkFields';
import type { NoteStore } from './noteStore';

/** Choosing the built-in template in the creation form, where the user's templates are offered too. */
export const BUILT_IN_TEMPLATE = ':built-in';

/** Creates projects, goals, areas, resources, people and notes from their item type definitions. */
export class ItemCreator {
  constructor(
    private readonly store: NoteStore,
    private readonly layout: BrainLayout,
    private readonly clock: () => Date,
    /** The user's templates for each kind: notes, or folders of them. */
    private readonly templates: () => Partial<Record<ItemKind, unknown>> = () => ({}),
  ) {}

  /** The template notes of a kind, in the order of the settings; a folder gives its notes by name. */
  templatesOf(kind: ItemKind): TFile[] {
    const notes = templatePaths(this.templates()[kind]).flatMap((path) =>
      this.store.templateNotes(path).sort((a, b) => collator().compare(a.basename, b.basename)),
    );
    return [...new Map(notes.map((file) => [file.path, file])).values()];
  }

  /**
   * Create an item. `template` is the path of the template chosen, or BUILT_IN_TEMPLATE; without one, the kind's
   * first template is used. A template named in the settings that cannot be found is an error, so no other note is
   * created instead.
   */
  async create(
    type: ItemType,
    title: string,
    values: FieldValues,
    template?: string,
  ): Promise<TFile> {
    const folder = this.layout.folderOf(type.kind);
    const now = this.clock();
    const created = formatDate(now);
    const linked = withWikiLinks(type, values, this.store, joinPath(folder, 'new.md'));
    const properties = { ...type.properties(linked), created };
    const chosen = this.template(type.kind, template);
    if (!chosen)
      return this.store.createNote(
        folder,
        title,
        buildFrontmatter(properties) + type.body(created),
      );

    // The template decides the body; the form's values still become properties, beside the template's own.
    const body = fillTemplate(await this.store.read(chosen), {
      title: safeFileName(title),
      date: created,
      time: formatTime(now),
    });
    const file = await this.store.createNote(folder, title, body);
    const defaults = new Map(type.fields.map((field) => [field.key, field.initial]));
    await this.store.updateProperties(file, (frontmatter) => {
      for (const [key, value] of Object.entries(properties)) {
        if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0))
          continue;
        // A value chosen in the form wins; a default left as it was gives way to what the template says.
        if (frontmatter[key] !== undefined && value === defaults.get(key)) continue;
        frontmatter[key] = value;
      }
    });
    return file;
  }

  /** The template note to use, null for the built-in one. */
  private template(kind: ItemKind, choice: string | undefined): TFile | null {
    if (choice === BUILT_IN_TEMPLATE) return null;
    if (choice !== undefined) {
      const file = this.store.file(choice);
      if (!file) throw new Error(t('error.templateMissing', { path: choice }));
      return file;
    }
    const [first] = templatePaths(this.templates()[kind]);
    if (first === undefined) return null;
    // The first template is the default: when it is gone, no other note takes its place unasked.
    if (!this.store.templateNotes(first).length)
      throw new Error(t('error.templateMissing', { path: first }));
    return this.templatesOf(kind)[0];
  }
}
