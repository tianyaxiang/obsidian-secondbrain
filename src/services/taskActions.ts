import type { TFile } from 'obsidian';
import type { BrainLayout } from '../core/layout';
import { completeTaskBlock, reopenTask } from '../core/tasks/completion';
import { parseRecurrence } from '../core/tasks/recurrence';
import {
  blockRange,
  dedent,
  insertUnderHeading,
  lineNesting,
  locateBlock,
  locateLine,
  splitLines,
} from '../core/tasks/taskBlocks';
import { applyTaskPlan, type TaskPlan } from '../core/tasks/taskPlan';
import {
  addTag,
  buildTaskLine,
  newTaskId,
  parseTaskLine,
  removeTag,
  setDependsOn,
  setDescription,
  setTaskId,
} from '../core/tasks/taskLine';
import { scanTasks } from '../core/tasks/taskScan';
import { t } from '../i18n';
import type { NoteStore } from './noteStore';
import type { TaskItem } from './taskRepository';

/** Lines of a note an action replaced, to undo it while the note still holds what the action wrote. */
export interface LineChange {
  file: TFile;
  /** Where the replaced lines started. */
  line: number;
  before: string[];
  after: string[];
}

/** A note before and after an action that rewrote it in several places, e.g. moving a task out of it. */
export interface NoteChange {
  file: TFile;
  before: string;
  after: string;
}

/** Changes to tasks in their notes. */
export class TaskActions {
  constructor(
    private readonly store: NoteStore,
    private readonly layout: BrainLayout,
    private readonly today: () => string,
    /** The heading of project notes that processed tasks are filed under. */
    private readonly tasksHeading: () => string,
    private readonly somedayTag: () => string,
  ) {}

  /** A recurring task whose rule is not understood must be completed in its note, where the user sees the rule. */
  canComplete(task: TaskItem): boolean {
    return !task.recurrence || parseRecurrence(task.recurrence) !== null;
  }

  async setDone(task: TaskItem, done: boolean): Promise<LineChange> {
    if (done && !this.canComplete(task)) throw new Error(t('task.unknownRecurrence'));
    let change: LineChange = { file: task.file, line: task.line, before: [], after: [] };
    await this.store.editLines(task.file, (lines) => {
      const index = this.locate(lines, task);
      const end = done ? blockRange(lines, index)[1] : index + 1;
      const before = lines.slice(index, end);
      const after = done
        ? (completeTaskBlock(before, this.today()) ?? before)
        : [reopenTask(lines[index])];
      change = { file: task.file, line: index, before, after };
      return [...lines.slice(0, index), ...after, ...lines.slice(end)];
    });
    return change;
  }

  /** Undo a change, e.g. a task completed by mistake, unless its lines were edited since. */
  async revert(change: LineChange): Promise<void> {
    await this.store.editLines(change.file, (lines) => {
      const index = locateBlock(lines, change.line, change.after);
      if (index < 0) throw new Error(t('error.cannotUndo'));
      return [
        ...lines.slice(0, index),
        ...change.before,
        ...lines.slice(index + change.after.length),
      ];
    });
  }

  /**
   * Undo a move: the task goes back into its note before it leaves the other, so a failure never loses it. When any
   * of the notes changed since, none is touched.
   */
  async restoreNotes(changes: NoteChange[]): Promise<void> {
    await this.checkUnchanged(changes);
    for (const { file, before, after } of changes) await this.store.restore(file, before, after);
  }

  /** Undo turning a task into a project: the task goes back and the new project to the trash, or neither happens. */
  async revertPromotion(source: NoteChange, project: NoteChange): Promise<void> {
    await this.checkUnchanged([source, project]);
    await this.store.restore(source.file, source.before, source.after);
    await this.store.trash(project.file, project.after);
  }

  private async checkUnchanged(changes: NoteChange[]): Promise<void> {
    for (const { file, after } of changes)
      if ((await this.store.read(file)) !== after) throw new Error(t('error.cannotUndo'));
  }

  async plan(task: TaskItem, plan: TaskPlan): Promise<TaskItem> {
    return (await this.replan(task, plan)).task;
  }

  /** Plan a task as `plan` does, telling which line changed, to undo it. */
  async planChange(task: TaskItem, plan: TaskPlan): Promise<LineChange> {
    return (await this.replan(task, plan)).change;
  }

  /**
   * Edit a task's description and/or planning fields in one atomic line write (undoable).
   * Preserves taskTag and somedayTag on the line when rewriting description.
   */
  async update(
    task: TaskItem,
    patch: { description?: string; plan?: TaskPlan; taskTag?: string },
  ): Promise<LineChange> {
    const preserved = [patch.taskTag ?? '', this.somedayTag()].filter(Boolean);
    return this.editLine(task, (line) => {
      let next =
        patch.description !== undefined ? setDescription(line, patch.description, preserved) : line;
      if (patch.plan) {
        next = applyTaskPlan(next, patch.plan, this.today());
        const dated =
          patch.plan.myDay === true ||
          [patch.plan.due, patch.plan.scheduled, patch.plan.start].some(
            (date) => typeof date === 'string',
          );
        if (dated) next = removeTag(next, this.somedayTag());
      }
      return next;
    });
  }

  /** Append a subtask indented under `task` (preserving quote prefix and nesting), undoable. */
  async addSubtask(
    task: TaskItem,
    text: string,
    options: { taskTag?: string } = {},
  ): Promise<LineChange> {
    const rawSubtask = buildTaskLine(text, {
      tags: options.taskTag ? [options.taskTag] : [],
    });
    let change: LineChange = { file: task.file, line: task.line, before: [], after: [] };
    await this.store.editLines(task.file, (lines) => {
      const index = this.locate(lines, task);
      const [, end] = blockRange(lines, index);
      const parentLine = lines[index];
      const quotePrefix = /^(\s*(?:>\s*)+)/.exec(parentLine)?.[1] ?? '';
      const afterQuote = parentLine.slice(quotePrefix.length);
      const indent = /^([ \t]*)/.exec(afterQuote)?.[1] ?? '';
      const step = indent.includes('\t') ? '\t' : '  ';
      const subtaskLine = `${quotePrefix}${indent}${step}${rawSubtask}`;
      // Insert before any trailing blank lines in the block.
      let insertAt = end;
      while (insertAt > index + 1 && lineNesting(lines[insertAt - 1]).blank) insertAt--;
      const before = lines.slice(index, insertAt);
      const after = [...before, subtaskLine];
      change = { file: task.file, line: index, before, after };
      return [...lines.slice(0, index), ...after, ...lines.slice(insertAt)];
    });
    return change;
  }

  /**
   * Reorder a task block before or after another task block inside the same note.
   * Preserves all sub-items of both blocks and returns a NoteChange for safe undo.
   */
  async reorderInNote(source: TaskItem, target: TaskItem, before: boolean): Promise<NoteChange[]> {
    if (source.file.path !== target.file.path || source.line === target.line) return [];
    const beforeText = await this.store.read(source.file);
    await this.store.editLines(source.file, (lines) => {
      const srcIdx = this.locate(lines, source);
      const tgtIdx = this.locate(lines, target);
      const [srcStart, srcEnd] = blockRange(lines, srcIdx);
      const [tgtStart, tgtEnd] = blockRange(lines, tgtIdx);
      // Do not move a parent into its own subtree or vice versa.
      if (
        (tgtStart >= srcStart && tgtStart < srcEnd) ||
        (srcStart >= tgtStart && srcStart < tgtEnd)
      ) {
        return lines;
      }
      const block = lines.slice(srcStart, srcEnd);
      const without = [...lines.slice(0, srcStart), ...lines.slice(srcEnd)];
      const shift = srcStart < tgtStart ? srcEnd - srcStart : 0;
      const insertAt = (before ? tgtStart : tgtEnd) - shift;
      return [...without.slice(0, insertAt), ...block, ...without.slice(insertAt)];
    });
    const afterText = await this.store.read(source.file);
    return beforeText === afterText
      ? []
      : [{ file: source.file, before: beforeText, after: afterText }];
  }

  /** Park a task without losing its dates, or put it back into the active lists. */
  async setSomeday(task: TaskItem, someday: boolean): Promise<LineChange> {
    let change: LineChange = { file: task.file, line: task.line, before: [], after: [] };
    await this.store.editLines(task.file, (lines) => {
      const index = this.locate(lines, task);
      const next = [...lines];
      const [, end] = blockRange(lines, index);
      for (const offset of scanTasks(lines.slice(index, end)).map((item) => item.line)) {
        next[index + offset] = someday
          ? addTag(lines[index + offset], this.somedayTag())
          : removeTag(lines[index + offset], this.somedayTag());
      }
      change = {
        file: task.file,
        line: index,
        before: lines.slice(index, end),
        after: next.slice(index, end),
      };
      return next;
    });
    return change;
  }

  private async replan(
    task: TaskItem,
    plan: TaskPlan,
  ): Promise<{ task: TaskItem; change: LineChange }> {
    const change = await this.editLine(task, (line) => {
      const updated = applyTaskPlan(line, plan, this.today());
      const dated =
        plan.myDay === true ||
        [plan.due, plan.scheduled, plan.start].some((date) => typeof date === 'string');
      return dated ? removeTag(updated, this.somedayTag()) : updated;
    });
    return { task: { ...task, raw: change.after[0] }, change };
  }

  /**
   * Make a task wait for another, as the Tasks plugin's ⛔ does; the other gets an 🆔 first when it has none.
   * `taken` holds the ids in use, so a new one is unlike them. Returns the lines changed, the last first, to undo.
   */
  async addDependency(
    task: TaskItem,
    blocker: TaskItem,
    taken: ReadonlySet<string>,
  ): Promise<LineChange[]> {
    const changes: LineChange[] = [];
    let id = blocker.id;
    if (!id) {
      const newId = newTaskId(taken);
      changes.unshift(await this.editLine(blocker, (line) => setTaskId(line, newId)));
      id = newId;
    }
    const waiting = id;
    changes.unshift(
      await this.editLine(task, (line) =>
        setDependsOn(line, [...(parseTaskLine(line)?.dependsOn ?? []), waiting]),
      ),
    );
    return changes;
  }

  /** Stop a task waiting for others: its ⛔ goes; the ids of the others stay, other tasks may wait for them too. */
  removeDependencies(task: TaskItem): Promise<LineChange> {
    return this.editLine(task, (line) => setDependsOn(line, []));
  }

  /** Replace a task's line with what `edit` makes of it, where the line is now; tells what changed, to undo it. */
  private async editLine(task: TaskItem, edit: (line: string) => string): Promise<LineChange> {
    let change: LineChange = { file: task.file, line: task.line, before: [], after: [] };
    await this.store.editLines(task.file, (lines) => {
      const index = this.locate(lines, task);
      const updated = edit(lines[index]);
      change = { file: task.file, line: index, before: [lines[index]], after: [updated] };
      return [...lines.slice(0, index), updated, ...lines.slice(index + 1)];
    });
    return change;
  }

  /**
   * Inbox processing: schedule the task, then file it under a project or the general task list. Returns both notes as
   * they were and are, the task's own first, to undo it.
   */
  async process(task: TaskItem, plan: TaskPlan, project: TFile | null): Promise<NoteChange[]> {
    const original = await this.store.read(task.file);
    const moved = await this.moveTo(await this.plan(task, plan), project);
    const source = { file: task.file, before: original, after: await this.store.read(task.file) };
    return [source, ...moved.filter((change) => change.file !== task.file)];
  }

  /**
   * Process tasks alike, e.g. those selected in the inbox: each gets the plan, then each moves
   * unless it is inside another one's block, which takes it along. The tasks keep their order.
   * One task failing does not stop the others; the errors are returned, and every note changed, as it was and is,
   * those the tasks came from first, to undo it.
   */
  async processEach(
    tasks: TaskItem[],
    plan: TaskPlan,
    project: TFile | null,
  ): Promise<{ errors: unknown[]; changes: NoteChange[] }> {
    const target =
      project ??
      (await this.store.ensureFile(
        this.layout.taskFile,
        t('taskList.intro', { heading: this.tasksHeading() }),
      ));
    const files = [
      ...new Map(
        [...tasks.map((task) => task.file), target].map((file) => [file.path, file]),
      ).values(),
    ];
    const before = await Promise.all(files.map((file) => this.store.read(file)));
    const errors: unknown[] = [];
    const planned: TaskItem[] = [];
    const ordered = [...tasks].sort(
      (a, b) => a.file.path.localeCompare(b.file.path) || a.line - b.line,
    );
    const replans = Object.values(plan).some((value) => value !== undefined);
    for (const task of ordered) {
      try {
        planned.push(replans ? await this.plan(task, plan) : task);
      } catch (error) {
        errors.push(error);
      }
    }
    for (const task of await this.outermost(planned)) {
      try {
        await this.moveTo(task, project);
      } catch (error) {
        errors.push(error);
      }
    }
    const after = await Promise.all(files.map((file) => this.store.read(file)));
    const changes = files
      .map((file, index) => ({ file, before: before[index], after: after[index] }))
      .filter((change) => change.before !== change.after);
    return { errors, changes };
  }

  /**
   * Change several tasks alike, e.g. those selected in a list. Each note goes from its last task up, so lines a change
   * adds, or a tag it puts on sub-tasks, never get in the way of the next one. One task failing does not stop the
   * others; the errors are returned, and every note changed, as it was and is, to undo it.
   */
  async changeEach(
    tasks: TaskItem[],
    change: (task: TaskItem) => Promise<unknown>,
  ): Promise<{ errors: unknown[]; changes: NoteChange[] }> {
    const files = [...new Map(tasks.map((task) => [task.file.path, task.file])).values()];
    const before = await Promise.all(files.map((file) => this.store.read(file)));
    const errors: unknown[] = [];
    const ordered = [...tasks].sort(
      (a, b) => a.file.path.localeCompare(b.file.path) || b.line - a.line,
    );
    for (const task of ordered) {
      try {
        await change(task);
      } catch (error) {
        errors.push(error);
      }
    }
    const after = await Promise.all(files.map((file) => this.store.read(file)));
    const changes = files
      .map((file, index) => ({ file, before: before[index], after: after[index] }))
      .filter((item) => item.before !== item.after);
    return { errors, changes };
  }

  /**
   * File a task and its sub-items under the tasks heading of a project, or of the general task list. Returns both
   * notes as they were and are, to undo the move.
   */
  async moveTo(task: TaskItem, project: TFile | null): Promise<NoteChange[]> {
    const heading = this.tasksHeading();
    const target =
      project ??
      (await this.store.ensureFile(this.layout.taskFile, t('taskList.intro', { heading })));
    if (target.path === task.file.path) return [];
    const files = [task.file, target];
    const before = await Promise.all(files.map((file) => this.store.read(file)));
    await this.transfer(task, target, dedent);
    const after = await Promise.all(files.map((file) => this.store.read(file)));
    return files.map((file, index) => ({ file, before: before[index], after: after[index] }));
  }

  /**
   * A task that turned out to be a project: its sub-items become the project's tasks and the task leaves its note.
   * Returns the task's note and the project as they were and are, to undo it.
   */
  async promote(task: TaskItem, project: TFile): Promise<NoteChange[]> {
    const files = [task.file, project];
    const before = await Promise.all(files.map((file) => this.store.read(file)));
    await this.transfer(task, project, (block) => {
      const children = block.slice(1);
      while (children.length && lineNesting(children[0]).blank) children.shift();
      return children.length ? dedent(children) : [];
    });
    const after = await Promise.all(files.map((file) => this.store.read(file)));
    return files.map((file, index) => ({ file, before: before[index], after: after[index] }));
  }

  /**
   * Remove a task block from its note after filing what `filed` keeps of it under the target's tasks heading.
   * The copy is written before the original is removed, so a failure can duplicate but never lose a task.
   */
  private async transfer(
    task: TaskItem,
    target: TFile,
    filed: (block: string[]) => string[],
  ): Promise<void> {
    const { lines } = splitLines(await this.store.read(task.file));
    const [start, end] = blockRange(lines, this.locate(lines, task));
    const block = lines.slice(start, end);
    const copy = filed(block);
    if (copy.length)
      await this.store.editLines(target, (targetLines) =>
        insertUnderHeading(targetLines, this.tasksHeading(), copy),
      );
    await this.store.editLines(task.file, (current) => {
      const index = locateLine(current, start, block[0]);
      if (index < 0) throw new Error(t('error.taskChanged'));
      const [from, to] = blockRange(current, index);
      if (
        to - from !== block.length ||
        block.some((line, offset) => line !== current[from + offset])
      ) {
        throw new Error(t('error.taskChanged'));
      }
      return [...current.slice(0, from), ...current.slice(to)];
    });
  }

  private locate(lines: string[], task: TaskItem): number {
    const index = locateLine(lines, task.line, task.raw);
    if (index < 0) throw new Error(t('error.taskChanged'));
    return index;
  }

  /** The tasks not inside the block of another of them, as their notes read now. */
  private async outermost(tasks: TaskItem[]): Promise<TaskItem[]> {
    const ranges = new Map<TaskItem, [number, number] | null>();
    for (const path of new Set(tasks.map((task) => task.file.path))) {
      const inNote = tasks.filter((task) => task.file.path === path);
      const { lines } = splitLines(await this.store.read(inNote[0].file));
      for (const task of inNote) {
        const index = locateLine(lines, task.line, task.raw);
        ranges.set(task, index < 0 ? null : blockRange(lines, index));
      }
    }
    return tasks.filter((task) => {
      const own = ranges.get(task);
      return !tasks.some((other) => {
        const range = ranges.get(other);
        return (
          other !== task &&
          other.file.path === task.file.path &&
          !!own &&
          !!range &&
          range[0] < own[0] &&
          own[0] < range[1]
        );
      });
    });
  }
}
