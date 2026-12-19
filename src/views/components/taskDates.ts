import { Platform } from 'obsidian';
import { moveTaskDates } from '../../core/calendar';
import { isOpen } from '../../core/tasks/taskLine';
import type { TaskItem } from '../../services/taskRepository';
import type { DashboardContext } from '../context';
import { TapMove } from './tapMove';
import type { TaskListOptions } from './taskList';

const DRAG_TYPE = 'application/x-secondbrain-task-date';

/**
 * Moving tasks to another date: by dragging on desktop, in a private drag session so dragging outside the
 * dashboard exposes no task text or note paths; by tapping on phones, where dragging does not work.
 */
export function taskDateDrag(
  parent: HTMLElement,
  context: DashboardContext,
  reference: 'earliest' | 'due' = 'earliest',
) {
  let dragged: TaskItem | null = null;
  const move = (task: TaskItem, date: string | null) =>
    void context.workflows.planTask(task, moveTaskDates(task, date, reference)).then((saved) => {
      if (saved) context.navigate('tasks');
    });
  const clear = () =>
    parent
      .querySelectorAll('.is-drop-target, .is-dragging')
      .forEach((element) => element.removeClass('is-drop-target', 'is-dragging'));
  const mover = Platform.isMobile ? new TapMove<TaskItem>(parent) : null;
  const options: TaskListOptions = mover
    ? {
        pick: (task, row, actions) => {
          if (isOpen(task)) mover.pickButton(actions, row, task);
        },
      }
    : {
        onDragStart: (task, event) => {
          if (!isOpen(task) || !event.dataTransfer) {
            event.preventDefault();
            return;
          }
          event.stopPropagation();
          dragged = task;
          event.dataTransfer.clearData();
          event.dataTransfer.setData(DRAG_TYPE, 'task');
          event.dataTransfer.effectAllowed = 'move';
        },
        onDragEnd: () => {
          dragged = null;
          clear();
        },
      };
  return {
    options,
    dropOn(element: HTMLElement, date: string | null) {
      element.dataset.date = date ?? 'none';
      if (mover) {
        mover.target(element, (task) => move(task, date));
        return;
      }
      element.addEventListener('dragover', (event) => {
        if (!dragged) return;
        event.preventDefault();
        event.stopPropagation();
        element.addClass('is-drop-target');
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      });
      element.addEventListener('dragleave', (event) => {
        if (!element.contains(event.relatedTarget as Node | null))
          element.removeClass('is-drop-target');
      });
      element.addEventListener('drop', (event) => {
        if (!dragged) return;
        event.preventDefault();
        event.stopPropagation();
        const task = dragged;
        dragged = null;
        clear();
        move(task, date);
      });
    },
  };
}
