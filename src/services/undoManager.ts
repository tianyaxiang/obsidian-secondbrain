/** One reversible user action on the undo stack. */
export interface UndoEntry {
  readonly id: number;
  readonly label: string;
  readonly run: () => Promise<unknown>;
  readonly createdAt: number;
}

const DEFAULT_MAX_HISTORY = 20;

/**
 * Multi-step undo stack shared across dashboard notices and Mod+Z shortcuts.
 * Notices can undo their specific entry while Mod+Z pops the most recent entry.
 */
export class UndoManager {
  private readonly stack: UndoEntry[] = [];
  private nextId = 1;

  constructor(
    private readonly maxHistory = DEFAULT_MAX_HISTORY,
    private readonly onChange?: (depth: number) => void,
  ) {}

  push(label: string, run: () => Promise<unknown>): UndoEntry {
    const entry: UndoEntry = { id: this.nextId++, label, run, createdAt: Date.now() };
    this.stack.push(entry);
    if (this.stack.length > this.maxHistory)
      this.stack.splice(0, this.stack.length - this.maxHistory);
    this.onChange?.(this.stack.length);
    return entry;
  }

  canUndo(): boolean {
    return this.stack.length > 0;
  }

  depth(): number {
    return this.stack.length;
  }

  peek(): UndoEntry | undefined {
    return this.stack[this.stack.length - 1];
  }

  /**
   * Execute and remove either a specific entry (clicked from a notice) or the latest entry (Mod+Z).
   * If running the undo fails, the entry is still removed to prevent stuck retries on diverged notes.
   */
  async undo(entry?: UndoEntry): Promise<UndoEntry | null> {
    const index = entry
      ? this.stack.findIndex((item) => item.id === entry.id)
      : this.stack.length - 1;
    if (index < 0) return null;
    const [target] = this.stack.splice(index, 1);
    this.onChange?.(this.stack.length);
    await target.run();
    return target;
  }

  clear(): void {
    if (!this.stack.length) return;
    this.stack.length = 0;
    this.onChange?.(0);
  }
}
