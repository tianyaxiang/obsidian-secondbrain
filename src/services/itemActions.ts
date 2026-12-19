import type { TFile } from 'obsidian';
import { isValidDate } from '../core/dates';
import { t } from '../i18n';
import type { NoteStore } from './noteStore';

/** Properties an action set, with the values they had before, to undo it. */
export interface PropertyChange {
  file: TFile;
  /** The values before; undefined where the note did not have the property. */
  before: Record<string, unknown>;
  /** The values set; null where the property was removed. */
  after: Record<string, string | null>;
}

/** When a project counts as finished, so the day it was finished can be written with its status. */
export interface Completion {
  isDone(status: unknown): boolean;
  today: string;
}

type Values = Record<string, string | null>;

/** Changes to the properties of items that can be undone: a project's status and dates, a person's last contact. */
export class ItemActions {
  constructor(private readonly store: NoteStore) {}

  /**
   * Change a project's status. With `completion`, a project that becomes finished gets today as its `completed` date,
   * for the monthly and yearly reviews; one that is no longer finished loses it.
   */
  setStatus(file: TFile, status: string, completion?: Completion): Promise<PropertyChange> {
    return this.change(file, (properties): Values => {
      if (!completion) return { status };
      const done = completion.isDone(status);
      if (done)
        return completion.isDone(properties.status) && properties.completed
          ? { status }
          : { status, completed: completion.today };
      // Only a finished project's date goes: a user's own `completed` property on other notes stays.
      return completion.isDone(properties.status) && isValidDate(dateText(properties.completed))
        ? { status, completed: null }
        : { status };
    });
  }

  /** Note a day, e.g. today, as the last time a person was contacted. */
  markContacted(file: TFile, date: string): Promise<PropertyChange> {
    if (!isValidDate(date)) throw new Error(t('task.invalidDate', { date }));
    return this.change(file, () => ({ last_contact: date }));
  }

  /** A project's period, e.g. after dragging it on the timeline: valid dates, and a deadline not before the start. */
  async setDates(
    file: TFile,
    dates: { created?: string; deadline?: string },
  ): Promise<PropertyChange> {
    for (const date of [dates.created, dates.deadline])
      if (date !== undefined && !isValidDate(date))
        throw new Error(t('task.invalidDate', { date }));
    const values: Values = {};
    if (dates.created) values.created = dates.created;
    if (dates.deadline) values.deadline = dates.deadline;
    return this.change(file, (properties) => {
      const created = dates.created ?? dateText(properties.created);
      const deadline = dates.deadline ?? dateText(properties.deadline);
      if (created && deadline && deadline < created) throw new Error(t('timeline.invalidDates'));
      return values;
    });
  }

  /** Put back the values a change replaced, unless the note changed them again since. */
  async revert(change: PropertyChange): Promise<void> {
    await this.store.updateProperties(change.file, (properties) => {
      const changed = Object.entries(change.after).some(([key, value]) =>
        value === null ? properties[key] !== undefined : dateText(properties[key]) !== value,
      );
      if (changed) throw new Error(t('error.cannotUndo'));
      for (const [key, value] of Object.entries(change.before)) {
        if (value === undefined) delete properties[key];
        else properties[key] = value;
      }
    });
  }

  /** Set the values `decide` gives for the note's properties as they are; null removes one. */
  private async change(
    file: TFile,
    decide: (properties: Record<string, unknown>) => Values,
  ): Promise<PropertyChange> {
    const before: Record<string, unknown> = {};
    let after: Values = {};
    await this.store.updateProperties(file, (properties) => {
      after = decide(properties);
      for (const [key, value] of Object.entries(after)) {
        // A date YAML read as a time goes back as the date the user wrote.
        before[key] = properties[key] instanceof Date ? dateText(properties[key]) : properties[key];
        if (value === null) delete properties[key];
        else properties[key] = value;
      }
    });
    return { file, before, after };
  }
}

/** A date property as YYYY-MM-DD; YAML reads a bare date as UTC midnight. */
const dateText = (value: unknown) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : typeof value === 'string' ? value : '';
