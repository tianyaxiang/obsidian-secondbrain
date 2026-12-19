// Redrawing after a vault change keeps what the user is doing: the search being typed, a drag in progress, boards
// scrolled sideways and the focused page button. The first page shows that it is loading, and a task opens where it
// is now.
import { DashboardView } from '../../src/views/DashboardView';
import { createPages } from '../../src/views/pages';
import {
  contents,
  dragger,
  input,
  openDashboard,
  project,
  scenario,
  screenshot,
  taskRow,
  wait,
} from './harness.mjs';

await scenario(async (result) => {
  const { fake, brain, workflows, view, opened, openedLines, show } = await openDashboard({
    '第二大脑/项目/发布.md': project('进行中', '- [ ] 逾期 📅 2026-10-20\n'),
    '第二大脑/项目/学习.md': project('计划中'),
    '第二大脑/项目/搬家.md': project('暂停'),
    '第二大脑/项目/旧版.md': project('已完成'),
    '第二大脑/任务.md': '- [ ] 明天 📅 2026-10-28\n- [ ] 无日期\n',
    '第二大脑/笔记/读书笔记.md': '---\ntype: 读书笔记\n---\n',
    '第二大脑/笔记/会议.md': '---\ntype: 会议记录\n---\n',
  });

  // A second dashboard, opened while the first one stays: until its page is drawn it says it is loading.
  const second = new DashboardView({ app: fake.app }, brain, workflows, createPages());
  document.body.appendChild(second.containerEl);
  const opening = second.onOpen();
  const secondBody = second.contentEl.querySelector('.sb-body');
  result.loading = [
    second.contentEl.querySelector('.sb-loading')?.textContent,
    secondBody.getAttribute('aria-busy'),
  ];
  await opening;
  result.loading.push(
    !!secondBody.querySelector('.sb-loading'),
    secondBody.hasAttribute('aria-busy'),
  );
  second.containerEl.remove();

  // A redraw while typing a search keeps the box, its cursor and the letters typed meanwhile.
  await show('notes');
  const search = document.querySelector('.sb-search');
  search.focus();
  input(search, '读书');
  view.requestRefresh();
  search.value = '读书笔';
  await wait(100);
  const redrawn = document.querySelector('.sb-search');
  result.search = [
    redrawn !== search,
    document.activeElement === redrawn,
    redrawn.value,
    redrawn.selectionStart,
    contents('.sb-note-title'),
  ];
  await screenshot('search-redrawn');

  // A redraw waits while a task is dragged, and happens once it is dropped.
  await show('tasks', 'all');
  const row = taskRow('无日期');
  const drag = dragger();
  drag.fire(row, 'dragstart');
  view.requestRefresh();
  await wait(150);
  const keptWhileDragging = row.isConnected;
  drag.fire(row, 'dragend');
  await wait(700);
  result.drag = [keptWhileDragging, !row.isConnected, !!taskRow('无日期')];

  // The project board scrolled sideways in a narrow pane stays where it was.
  view.containerEl.style.width = '600px';
  await show('projects', 'board');
  const board = document.querySelector('.sb-kanban');
  board.scrollLeft = 120;
  view.requestRefresh();
  await wait(100);
  const redrawnBoard = document.querySelector('.sb-kanban');
  result.scroll = [redrawnBoard !== board, redrawnBoard.scrollLeft];
  await screenshot('board-scrolled', view.containerEl);
  view.containerEl.style.width = '';

  // The page buttons stay while pages change: focus stays on the one pressed, the arrow keys move between them.
  const tab = (id) => document.querySelector(`.sb-nav [data-page="${id}"]`);
  const tasksTab = tab('tasks');
  tasksTab.focus();
  tasksTab.click();
  await wait(100);
  result.nav = [
    tab('tasks') === tasksTab,
    document.activeElement === tasksTab,
    tasksTab.getAttribute('aria-selected'),
    tasksTab.tabIndex,
    tab('home').tabIndex,
  ];
  tasksTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  result.nav.push(document.activeElement.dataset.page);
  tab('projects').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
  result.nav.push(document.activeElement.dataset.page, document.activeElement.textContent);
  await screenshot('nav-focus');

  // Lines added above a task since the board was drawn: its note opens at the task where it is now.
  await show('tasks', 'all');
  const list = fake.file('第二大脑/任务.md');
  list.content = `# 清单\n\n${list.content}`;
  taskRow('无日期').querySelector('.sb-task-text').click();
  await wait(100);
  result.opened = [opened.at(-1), openedLines.at(-1)];
});
