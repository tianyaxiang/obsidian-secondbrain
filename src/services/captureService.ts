import type { TFile } from 'obsidian';
import type { BrainLayout } from '../core/layout';
import { parseCapture, type CaptureField, type CaptureParse } from '../core/captureParse';
import { appendBlock, insertUnderHeading } from '../core/tasks/taskBlocks';
import { buildTaskLine, type Priority } from '../core/tasks/taskLine';
import type { Reminder } from '../core/tasks/reminders';
import { inboxNote } from '../core/templates';
import { titleFromText } from '../core/text';
import { t } from '../i18n';
import type { NoteStore } from './noteStore';

export interface CaptureTaskOptions {
  myDay?: boolean;
  due?: string;
  priority?: Priority;
  recurrence?: string;
  reminder?: Reminder;
  /** Target project note to file straight into (skipping the inbox). */
  project?: TFile | null;
  /** Heading under which tasks are appended inside a project note. */
  heading?: string;
  /** Natural-language fields dismissed by the user. */
  ignore?: ReadonlySet<CaptureField>;
  /** Known project names for matching `#Project` tokens. */
  projects?: string[];
}

/** Quick capture: lands in the inbox by default, or straight into a project when `#Project` / project is chosen. */
export class CaptureService {
  constructor(
    private readonly store: NoteStore,
    private readonly layout: BrainLayout,
    private readonly today: () => string,
    /** The Tasks plugin's global filter, added to captured tasks so they count as tasks. */
    private readonly taskTag: () => string = () => '',
    private readonly naturalDates: () => boolean = () => false,
    /** The time now, for a time said without a date, e.g. "下午3点" today or tomorrow. */
    private readonly now: () => Date = () => new Date(),
  ) {}

  async task(text: string, options: CaptureTaskOptions = {}): Promise<TFile> {
    const parsed = this.parse(text, {
      projects: options.projects,
      ignore: options.ignore,
    });
    const tag = this.taskTag();
    const line = buildTaskLine(parsed.text, {
      scheduled: options.myDay ? this.today() : undefined,
      // Explicit choices in the capture dialog take precedence over parsed text.
      due: options.due ?? parsed.due,
      priority: options.priority ?? parsed.priority,
      recurrence: options.recurrence ?? parsed.recurrence,
      reminder: options.reminder ?? parsed.reminder,
      tags: tag ? [tag] : [],
    });
    if (options.project) {
      await this.store.editLines(options.project, (lines) =>
        insertUnderHeading(lines, options.heading ?? 'Tasks', [line]),
      );
      return options.project;
    }
    const file = await this.store.ensureFile(this.layout.inboxTaskFile, t('inboxTasks.intro'));
    await this.store.editLines(file, (lines) => appendBlock(lines, [line]));
    return file;
  }

  /**
   * What a captured task takes from its text when reading it is on: a date such as "明天", a rule such as "每周五",
   * a priority mark such as "!高", a time such as "下午3点", and a project such as "#发布".
   */
  parse(
    text: string,
    options: { projects?: string[]; ignore?: ReadonlySet<CaptureField> } = {},
  ): CaptureParse {
    return parseCapture(text, this.today(), {
      natural: this.naturalDates(),
      now: this.now(),
      projects: options.projects,
      ignore: options.ignore,
    });
  }

  /**
   * A task written straight into a note under one of its headings, which is added when missing, e.g. a project's
   * tasks or a goal's milestones; its text is read as in quick capture.
   */
  async taskIn(file: TFile, text: string, heading: string): Promise<TFile> {
    const parsed = this.parse(text);
    const tag = this.taskTag();
    const line = buildTaskLine(parsed.text, {
      due: parsed.due,
      priority: parsed.priority,
      recurrence: parsed.recurrence,
      reminder: parsed.reminder,
      tags: tag ? [tag] : [],
    });
    await this.store.editLines(file, (lines) => insertUnderHeading(lines, heading, [line]));
    return file;
  }

  /** An idea as an inbox note, titled by its first line unless a title is given, with the address it came from. */
  note(text: string, options: { title?: string; source?: string } = {}): Promise<TFile> {
    return this.store.createNote(
      this.layout.folderOf('inbox'),
      options.title || titleFromText(text) || t('capture.idea'),
      inboxNote(this.today(), text, options.source),
    );
  }
}
