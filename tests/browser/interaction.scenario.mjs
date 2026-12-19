// Everyday actions take fewer steps and forgive slips: completing and archiving can be undone, right-clicking opens
// an item's menu, a task's date changes from the date shown under it, the dashboard reopens where it was, quick
// capture shows the date it read, and My Day takes new tasks directly.
import { t } from '../../src/i18n';
import { DashboardView } from '../../src/views/DashboardView';
import { createPages } from '../../src/views/pages';
import {
  dialog,
  field,
  input,
  namedButton,
  openDashboard,
  project,
  scenario,
  screenshot,
  taskRow,
  texts,
  wait,
} from './harness.mjs';

await scenario(async (result) => {
  const { fake, brain, workflows, view, opened, show, history, back } = await openDashboard({
    '第二大脑/项目/发布.md': project(
      '进行中',
      '- [ ] 写提纲 📅 2026-10-28\n- [ ] 联系设计 ⏳ 2026-10-27\n',
    ),
    '第二大脑/任务.md': '- [ ] 交周报\n- [ ] 订会议室\n',
    '第二大脑/领域/健康.md': '',
    '第二大脑/笔记/读书笔记.md': '---\ntype: 读书笔记\n---\n',
    '第二大脑/收件箱/想法一.md': '第一个想法',
    '第二大脑/收件箱/想法二.md': '第二个想法',
  });
  const notices = () => document.querySelectorAll('.test-notice');
  const content = (path) => fake.file(path)?.content;
  const menu = () =>
    [...document.querySelectorAll('.test-menu [role="menuitem"]')].map((item) => item.textContent);
  const rightClick = (element) =>
    element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

  // Completing a task offers to undo it; a second completion replaces the first notice.
  await show('tasks', 'all');
  const tick = async (description) => {
    const box = taskRow(description).querySelector('.sb-task-check');
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await wait(100);
  };
  await tick('交周报');
  await tick('订会议室');
  result.undoCompleted = [notices().length, notices()[0].textContent];
  await screenshot('undo-notice');
  namedButton(notices()[0], t('common.undo')).click();
  await wait(100);
  result.undoCompleted.push(notices().length, content('第二大脑/任务.md'));

  // Right-clicking a task, a note or a project card opens the same menu as its "more" button.
  const sameMenus = (element) => {
    rightClick(element);
    const viaRightClick = menu();
    namedButton(element, t('common.more')).click();
    const viaButton = menu();
    document.querySelector('.test-menu')?.remove();
    return viaRightClick.length > 0 && viaRightClick.join() === viaButton.join();
  };
  result.menus = [sameMenus(taskRow('写提纲'))];
  rightClick(taskRow('写提纲'));
  await screenshot('task-menu');
  document.querySelector('.test-menu')?.remove();

  // The date under a task opens the picker of that date: the due date, or the planned one of My Day.
  const chip = (description) => taskRow(description).querySelector('.sb-chip.is-date');
  result.dates = [chip('写提纲').textContent];
  chip('写提纲').click();
  result.dates.push(dialog().querySelector('h2').textContent);
  await screenshot('date-picker');
  namedButton(dialog(), t('datePicker.nextWeek')).click();
  await wait(100);
  chip('联系设计').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  result.dates.push(dialog().querySelector('h2').textContent);
  namedButton(dialog(), t('group.tomorrow')).click();
  await wait(100);
  result.dates.push(
    content('第二大脑/项目/发布.md')
      .split('\n')
      .filter((line) => line.startsWith('- [ ]')),
  );

  await show('projects', 'board');
  result.menus.push(
    sameMenus(
      [...document.querySelectorAll('.sb-card')].find((card) => card.textContent.includes('发布')),
    ),
  );
  await show('notes');
  result.menus.push(sameMenus(document.querySelector('.sb-note')));

  // Archiving from the menu of an area can be undone too.
  await show('topics', '');
  const area = [...document.querySelectorAll('.sb-card')].find((card) =>
    card.textContent.includes('健康'),
  );
  rightClick(area);
  result.archive = [menu()];
  namedButton(document.querySelector('.test-menu'), t('common.archive')).click();
  await wait(100);
  result.archive.push(!!content('第二大脑/归档/领域/健康.md'), notices()[0].textContent);
  namedButton(notices()[0], t('common.undo')).click();
  await wait(100);
  result.archive.push(
    !!content('第二大脑/领域/健康.md'),
    /archived/.test(content('第二大脑/领域/健康.md')),
  );

  // The page and its filters are saved with the workspace: a dashboard opened from them shows the same.
  await show('tasks', 'view:calendar');
  // Everything clickable shows the pointing hand, also where buttons and checkboxes keep the arrow by default.
  result.cursors = [
    '.sb-tab',
    '.sb-segmented button',
    '.sb-calendar-date',
    '.sb-task-check',
    '.sb-nav .sb-button',
    '.sb-task-text',
  ].map((selector) => getComputedStyle(document.querySelector(selector)).cursor);
  const saved = view.getState();
  const restored = new DashboardView({ app: fake.app }, brain, workflows, createPages());
  document.body.appendChild(restored.containerEl);
  await restored.setState(saved, {});
  await restored.onOpen();
  result.restored = [
    saved,
    !!restored.contentEl.querySelector('.sb-calendar'),
    restored.contentEl.querySelector('.sb-nav [aria-selected="true"]').dataset.page,
  ];
  // Restored while open, the page changes at once.
  await restored.setState({ page: 'notes', states: ['读书笔记'] }, {});
  await wait(100);
  result.restored.push(texts('.sb-tab.is-active', restored.contentEl)[0]);
  restored.containerEl.remove();
  await show('tasks', 'view:board');

  // Quick capture shows the date it reads from a task, and nothing for ideas or a date written with 📅.
  const bar = document.querySelector('.sb-capture');
  const hint = bar.querySelector('.sb-capture-hint');
  const shownHint = () => (hint.style.display === 'none' ? '' : hint.textContent);
  const capture = bar.querySelector('.sb-capture-input');
  input(capture, '明天交报告');
  result.captureHint = [shownHint()];
  await screenshot('capture-hint');
  namedButton(bar, t('capture.idea')).click();
  result.captureHint.push(shownHint());
  namedButton(bar, t('capture.task')).click();
  input(capture, '交报告 📅 2026-11-01');
  result.captureHint.push(shownHint());
  input(capture, '');
  result.captureHint.push(shownHint());

  // My Day on the home page takes a new task directly, with "Add to My Day" on.
  await show('home');
  namedButton(document.querySelector('[data-section="my-day"]'), t('tasks.capture')).click();
  result.myDayCapture = [
    dialog().querySelector('h2').textContent,
    field(t('task.addToMyDay')).checked,
  ];
  namedButton(dialog(), 'Close dialog').click();

  // A column of the board and a day of the calendar take new tasks due that day.
  await show('tasks', 'all');
  const column = (title) =>
    [...document.querySelectorAll('.sb-board > .sb-slot')].find(
      (slot) => texts('.sb-section-title', slot)[0] === title,
    );
  namedButton(
    column(t('group.tomorrow')),
    t('board.addIn', { column: t('group.tomorrow') }),
  ).click();
  result.addInPlace = [field(t('task.due')).value];
  namedButton(dialog(), 'Close dialog').click();
  await show('tasks', 'view:calendar');
  document.querySelector('.sb-calendar-day[data-date="2026-10-30"] .sb-calendar-add').click();
  result.addInPlace.push(field(t('task.due')).value);
  namedButton(dialog(), 'Close dialog').click();
  await show('tasks', 'view:board');

  // Searching the tasks narrows the board and the counts; typing goes on in the same box.
  const search = document.querySelector('.sb-search[data-keep-focus="tasks-search"]');
  search.focus();
  input(search, '提纲');
  await wait(400);
  const searched = document.querySelector('.sb-search[data-keep-focus="tasks-search"]');
  result.taskSearch = [
    document.activeElement === searched,
    searched.value,
    [...document.querySelectorAll('.sb-board .sb-task-text')].map((text) => text.textContent),
    document.querySelector('.sb-tab.is-active .sb-count').textContent,
  ];
  input(searched, '没有这个任务');
  await wait(400);
  result.taskSearch.push(document.querySelector('.sb-page .sb-empty')?.textContent);
  input(document.querySelector('.sb-search[data-keep-focus="tasks-search"]'), '');
  await wait(400);
  result.taskSearch.push(document.querySelectorAll('.sb-board .sb-task').length > 1);

  // "Process and next" goes on with the next inbox note, newest first, and tells when the inbox is empty.
  await show('home');
  const firstNote = document.querySelector('[data-section="inbox"] .sb-note');
  namedButton(firstNote, t('common.process')).click();
  result.inboxFlow = [dialog().querySelector('h2').textContent];
  namedButton(dialog(), t('process.continue')).click();
  await wait(200);
  result.inboxFlow.push(dialog()?.querySelector('h2').textContent);
  namedButton(dialog(), t('process.continue')).click();
  await wait(200);
  result.inboxFlow.push(
    !!dialog(),
    ['想法一', '想法二'].every((name) => !!content(`第二大脑/笔记/${name}.md`)),
  );

  // The keyboard moves between the tasks of the board, opens one, and opens its menu.
  await show('tasks', 'all');
  const boxes = () => [...document.querySelectorAll('.sb-board .sb-task-check')];
  const press = (key, options = {}) =>
    document.activeElement.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }),
    );
  boxes()[0].focus();
  press('ArrowDown');
  result.keys = [boxes().indexOf(document.activeElement)];
  press('ArrowUp');
  result.keys.push(boxes().indexOf(document.activeElement));
  press('Enter');
  await wait(100);
  result.keys.push(opened.at(-1));
  press('F10', { shiftKey: true });
  result.keys.push(menu().length > 0);
  result.menuKeyWindow = window.menuWindows.at(-1);
  document.querySelector('.test-menu')?.remove();

  // Moves between pages and into an area go into the tab's history; Back returns to them.
  await show('topics', '');
  const moves = history.length;
  [...document.querySelectorAll('.sb-card .sb-button')]
    .find((button) => button.textContent === t('topics.detail'))
    .click();
  await wait(100);
  const inDetail = !!document.querySelector('[data-topic]');
  view.show('topics');
  await wait(100);
  result.history = [history.length - moves, inDetail, history.at(-1)];
  await back();
  result.history.push(!document.querySelector('[data-topic]'), view.getState());
  await back();
  result.history.push(view.getState().page);
});
