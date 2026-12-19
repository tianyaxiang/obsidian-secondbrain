import type { Priority } from '../core/tasks/taskLine';
import { InboxBatch } from './components/inboxBatch';
import { TaskBatch } from './components/taskBatch';

export type TaskSortKey = 'default' | 'due' | 'priority' | 'source' | 'description';
export type NoteSortKey = 'mtime' | 'ctime' | 'title';

export interface TaskExtraFilters {
  priority: Priority | '';
  project: string;
  area: string;
  tag: string;
  onlyBlocked: boolean;
  onlyReminder: boolean;
  sort: TaskSortKey;
}

export interface ProjectExtraFilters {
  query: string;
  area: string;
  goal: string;
}

export interface NoteExtraFilters {
  link: string;
  sort: NoteSortKey;
}

export function defaultTaskExtraFilters(): TaskExtraFilters {
  return {
    priority: '',
    project: '',
    area: '',
    tag: '',
    onlyBlocked: false,
    onlyReminder: false,
    sort: 'default',
  };
}

/**
 * Per-view ephemeral UI state. Keeping it on each DashboardView / TodayView instance prevents
 * cross-window state pollution when multiple dashboard tabs or popout windows are open.
 */
export class ViewStateStore {
  readonly taskBatch = new TaskBatch();
  readonly inboxBatch = new InboxBatch();
  readonly collapsedSubtasks = new Set<string>();
  timelineMonth: string | null = null;
  taskFilters: TaskExtraFilters = defaultTaskExtraFilters();
  projectFilters: ProjectExtraFilters = { query: '', area: '', goal: '' };
  noteFilters: NoteExtraFilters = { link: '', sort: 'mtime' };
}
