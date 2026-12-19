import type { TFile } from 'obsidian';
import {
  DEFAULT_DAILY_FORMAT,
  dailyNotePath,
  fillDailyTemplate,
  noteExcerpt,
  type DateFormatter,
} from '../core/dailyNotes';
import { t } from '../i18n';
import type { NoteStore } from './noteStore';

/**
 * Today's note for the home page. The dashboard creates it in the brain's own daily folder, beside the notes; its
 * name and template follow the Daily notes core plugin or Periodic Notes when one is on, otherwise YYYY-MM-DD.
 */
export class DailyNotes {
  constructor(
    private readonly store: NoteStore,
    private readonly clock: () => Date,
    private readonly formatDate: DateFormatter,
    /** The brain's folder for daily notes. */
    private readonly folder: () => string,
  ) {}

  /**
   * Today's note, if it exists: in the brain's daily folder, or in the folder of the daily notes plugin, where the
   * plugin itself creates it.
   */
  today(): TFile | null {
    const plugin = this.store.dailyNoteSettings();
    const name = this.formatDate(this.clock(), plugin?.format ?? DEFAULT_DAILY_FORMAT);
    const folders = [this.folder(), ...(plugin ? [plugin.folder] : [])];
    for (const folder of folders) {
      const file = this.store.file(dailyNotePath(folder, name));
      if (file) return file;
    }
    return null;
  }

  /** Today's note, created when missing in the brain's daily folder, from the daily notes plugin's template. */
  async ensureToday(): Promise<TFile> {
    const existing = this.today();
    if (existing) return existing;
    const plugin = this.store.dailyNoteSettings();
    const format = plugin?.format ?? DEFAULT_DAILY_FORMAT;
    const now = this.clock();
    const template = plugin?.template ? this.store.resolveLink(plugin.template, '') : null;
    if (plugin?.template && !template)
      throw new Error(t('error.templateMissing', { path: plugin.template }));
    const content = template
      ? fillDailyTemplate(await this.store.read(template), now, format, this.formatDate)
      : '';
    const file = await this.store.ensureFile(
      dailyNotePath(this.folder(), this.formatDate(now, format)),
      content,
    );
    // A template may hold Templater commands besides the daily notes variables.
    if (content.includes('<%')) await this.store.runTemplater(file);
    return file;
  }

  /** The beginning of a note's Markdown, for a glance on the home page; a heading repeating its name is left out. */
  async excerpt(file: TFile): Promise<string> {
    return noteExcerpt(await this.store.read(file), { title: file.basename });
  }
}
