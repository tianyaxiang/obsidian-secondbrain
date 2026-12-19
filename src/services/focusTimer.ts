import { displayText } from '../core/text';
import type { TaskItem } from './taskRepository';

export interface FocusState {
  readonly task: TaskItem;
  readonly taskName: string;
  readonly totalSeconds: number;
  readonly remainingSeconds: number;
  readonly paused: boolean;
}

export function formatFocusClock(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Lightweight Pomodoro / Focus timer bound to a task.
 * Emits updates every second while active and triggers `onFinish` when countdown hits zero.
 */
export class FocusTimer {
  private current: FocusState | null = null;
  private timer: number | null = null;

  constructor(
    private readonly defaultMinutes: () => number,
    private readonly onChange: (state: FocusState | null) => void,
    private readonly onFinish?: (task: TaskItem) => void,
  ) {}

  state(): FocusState | null {
    return this.current;
  }

  start(task: TaskItem, minutes = this.defaultMinutes()): void {
    this.stopTimer();
    const totalSeconds = Math.max(60, Math.round(minutes) * 60);
    this.current = {
      task,
      taskName: displayText(task.description) || task.file.basename,
      totalSeconds,
      remainingSeconds: totalSeconds,
      paused: false,
    };
    this.startTimer();
    this.onChange(this.current);
  }

  toggle(): boolean {
    if (!this.current) return false;
    if (this.current.paused) {
      this.current = { ...this.current, paused: false };
      this.startTimer();
    } else {
      this.stopTimer();
      this.current = { ...this.current, paused: true };
    }
    this.onChange(this.current);
    return true;
  }

  stop(): void {
    this.stopTimer();
    if (!this.current) return;
    this.current = null;
    this.onChange(null);
  }

  private startTimer(): void {
    this.stopTimer();
    this.timer = window.setInterval(() => this.tick(), 1000);
  }

  private stopTimer(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  private tick(): void {
    if (!this.current || this.current.paused) return;
    const next = this.current.remainingSeconds - 1;
    if (next <= 0) {
      const finishedTask = this.current.task;
      this.stopTimer();
      this.current = null;
      this.onChange(null);
      this.onFinish?.(finishedTask);
      return;
    }
    this.current = { ...this.current, remainingSeconds: next };
    this.onChange(this.current);
  }
}
