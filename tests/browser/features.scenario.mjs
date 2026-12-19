// The second round of features: deferring and dependencies, a project's page, milestones, people to keep in touch
// with, monthly and yearly reviews, My Day in a sidebar, several templates and undoing inbox processing.
import { t } from '../../src/i18n';
import { TodayView } from '../../src/views/TodayView';
import {
  choose,
  contents,
  dialog,
  field,
  input,
  namedButton,
  openDashboard,
  scenario,
  screenshot,
  taskRow,
  texts,
  wait,
} from './harness.mjs';

const enter = (element) =>
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
const rightClick = (element) =>
  element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
const menu = () =>
  [...document.querySelectorAll('.test-menu [role="menuitem"]')].map((item) => item.textContent);
const menuItem = (title) =>
  [...document.querySelectorAll('.test-menu [role="menuitem"]')].find(
    (item) => item.textContent === title,
  );
const chips = (row) => [...row.querySelectorAll('.sb-chip')].map((chip) => chip.textContent);

await scenario(async (result) => {
  const { fake, settings, brain, workflows, view, opened, show } = await openDashboard({
    '第二大脑/项目/发布.md':
      '---\nstatus: 进行中\ngoal:\n  - "[[增长]]"\n---\n## 任务\n\n- [ ] 写提纲 🆔 outline\n- [ ] 审稿 ⛔ outline\n\n## 上线\n\n- [ ] 发公告 📅 2026-10-28\n    - [ ] 配图\n- [x] 定日期 ✅ 2026-10-20\n',
    '第二大脑/目标/增长.md':
      '---\nstatus: 进行中\n---\n## 里程碑\n\n- [x] 第一版 ✅ 2026-10-01\n- [ ] 一千用户 📅 2026-12-31\n',
    '第二大脑/笔记/会议.md':
      '---\ntype: 会议记录\ncreated: 2026-10-20\nproject:\n  - "[[发布]]"\nperson:\n  - "[[张三]]"\n---\n- [ ] 会后跟进\n',
    '第二大脑/人员/张三.md': '---\nbirthday: 1990-10-30\ncontact_every: 7\n---\n',
    '第二大脑/任务.md':
      '- [ ] 推迟的 🛫 2026-11-02\n- [ ] 普通任务\n- [ ] 逾期甲 📅 2026-10-20\n- [ ] 逾期乙 📅 2026-10-25\n- [x] 今天做完 ✅ 2026-10-27\n- [x] 今天也做完 ✅ 2026-10-27\n',
    '第二大脑/项目/说"明".md':
      '---\nstatus: 进行中\n---\n## 任务\n\n- [ ] 第一步\n- [x] 做完的 ✅ 2026-10-26\n',
    '第二大脑/收件箱/想法.md': '一个想法',
    '模板/项目/出差.md': '## 任务\n\n- [ ] 订机票 📅 {{date+3d}}\n',
    '模板/项目/发布.md': '## 任务\n\n- [ ] 写公告\n',
  });
  const content = (path) => fake.file(path)?.content;
  const notices = () => document.querySelectorAll('.test-notice');

  // Deferred tasks wait for their start; dependencies show who waits for whom.
  await show('tasks', 'all');
  result.badges = [
    chips(taskRow('审稿')).filter((text) => text.startsWith('⛔')),
    chips(taskRow('写提纲')).filter((text) => text.startsWith('⏭')),
    chips(taskRow('推迟的')).filter((text) => text.startsWith('🛫')),
    taskRow('审稿').classList.contains('is-blocked'),
  ];
  const column = (task) => texts('.sb-section-title', taskRow(task).closest('.sb-slot'))[0];
  result.badges.push(column('推迟的'));
  await screenshot('dependencies');
  rightClick(taskRow('普通任务'));
  result.deferMenu = [menu().includes(t('menu.defer')), menu().includes(t('menu.addDependency'))];
  menuItem(t('menu.defer')).click();
  result.deferMenu.push(dialog().querySelector('h2').textContent);
  input(field(t('datePicker.type')), '下周五');
  result.deferMenu.push(
    [...dialog().querySelectorAll('.setting-item-description')].map((desc) => desc.textContent)[1],
  );
  enter(field(t('datePicker.type')));
  await wait(150);
  result.deferMenu.push(content('第二大脑/任务.md').split('\n')[1]);
  namedButton(notices()[0], t('common.undo')).click();
  await wait(150);
  result.deferMenu.push(content('第二大脑/任务.md').split('\n')[1]);

  // "普通任务" waits for "推迟的", chosen from the open tasks.
  await show('tasks', 'all');
  rightClick(taskRow('普通任务'));
  menuItem(t('menu.addDependency')).click();
  // The open tasks are read before the choice opens.
  await wait(100);
  result.dependency = [
    [...document.querySelectorAll('.test-suggest [role="option"]')].map(
      (option) => option.textContent,
    ),
  ];
  [...document.querySelectorAll('.test-suggest [role="option"]')]
    .find((option) => option.textContent.startsWith('推迟的'))
    .click();
  await wait(150);
  result.dependency.push(content('第二大脑/任务.md'));
  await show('tasks', 'all');
  result.dependency.push(chips(taskRow('普通任务')).filter((text) => text.startsWith('⛔')));

  // A project's page: its tasks by section, notes linked to it, and a line to add a task.
  await show('projects', 'board');
  const card = [...document.querySelectorAll('.sb-card-title')].find(
    (link) => link.textContent === '发布',
  );
  card.click();
  await wait(150);
  const page = () => document.querySelector('[data-project]');
  result.project = [
    page()?.dataset.project,
    contents('.sb-project-heading', page()),
    [...page().querySelectorAll('.sb-project-group')].map((group) =>
      [...group.querySelectorAll(':scope > .sb-task-list > .sb-task .sb-task-text')].map(
        (text) => text.textContent,
      ),
    ),
    page().querySelector('details summary')?.textContent,
    texts('.sb-note-title'),
  ];
  await screenshot('project-page');
  const add = page().querySelector('.sb-task-input input');
  add.focus();
  input(add, '明天联系设计');
  result.project.push(page().querySelector('.sb-task-input .sb-capture-hint').textContent);
  enter(add);
  await wait(200);
  result.project.push(
    content('第二大脑/项目/发布.md').match(/- \[ \] 审稿 ⛔ outline\n(.*)\n/)?.[1],
  );
  card.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
  namedButton(document, t('projects.back')).click();
  await wait(150);
  result.project.push(!!document.querySelector('.sb-kanban'));

  // A goal's milestones, and one added from the dashboard under its heading.
  await show('goals', '第二大脑/目标/增长.md');
  const goal = document.querySelector('[data-goal]');
  result.goal = [
    contents('.sb-section-description', goal).filter((text) => text.includes('里程碑'))[0],
    chips(goal).filter((text) => text.startsWith('下一个里程碑')),
  ];
  const milestone = goal.querySelector('.sb-task-input input');
  input(milestone, '十万用户 2027年3月1日');
  enter(milestone);
  await wait(200);
  result.goal.push(content('第二大脑/目标/增长.md').split('\n').slice(-3));
  await screenshot('milestones');

  // People: a birthday soon and a contact due, on their page and on the home page.
  await show('people', '');
  const person = document.querySelector('[data-person]');
  result.people = [chips(person).filter((text) => /^[🎂⏰]/u.test(text))];
  namedButton(person, t('people.markContacted')).click();
  await wait(150);
  result.people.push(
    notices()[0].textContent,
    /last_contact: 2026-10-27/.test(content('第二大脑/人员/张三.md')),
  );
  await show('home');
  const reminders = document.querySelector('[data-section="people"]');
  result.people.push(reminders ? chips(reminders) : null);
  await screenshot('people-reminders');

  // The monthly and yearly reviews: their checklists, numbers and charts, and earlier months.
  await show('review', 'month');
  result.review = [
    texts('.sb-column-main .sb-section-title')[0],
    contents('.sb-step-title'),
    document.querySelectorAll('.sb-chart-col').length,
    document.querySelectorAll('.sb-chart-table tr').length,
    contents('.sb-tile-label'),
  ];
  await screenshot('monthly-review');
  namedButton(document.querySelector('.sb-review-nav'), t('review.previous')).click();
  await wait(150);
  result.review.push(document.querySelector('.sb-review-key').textContent);
  namedButton(document.querySelector('.sb-review-nav'), t('review.current')).click();
  await wait(150);
  result.review.push(document.querySelector('.sb-review-key').textContent);
  await show('review', 'year');
  result.review.push(
    document.querySelectorAll('.sb-chart-col').length,
    document.querySelector('.sb-chart-col[aria-label^="10月"]').getAttribute('aria-label'),
  );
  namedButton(document, t('review.record.year')).click();
  await wait(150);
  result.review.push(opened.at(-1));

  // Several templates: the creation form asks which.
  settings.templates = { project: ['模板/项目'] };
  await show('projects', 'board');
  namedButton(
    document.querySelector('.sb-page-bar'),
    t('common.newItem', { label: '项目' }),
  ).click();
  result.templates = [[...field(t('field.template')).options].map((option) => option.textContent)];
  choose(t('field.template'), '模板/项目/出差.md');
  input(dialog().querySelector('.setting-item input'), '上海出差');
  namedButton(dialog(), t('common.create')).click();
  await wait(150);
  result.templates.push(content('第二大脑/项目/上海出差.md')?.match(/订机票 📅 .*/)?.[0]);

  // Processing an inbox note can be undone from its notice.
  await show('home');
  namedButton(
    document.querySelector('[data-section="inbox"] .sb-note'),
    t('common.process'),
  ).click();
  namedButton(dialog(), t('processNote.submit')).click();
  await wait(150);
  result.undoProcess = [!!content('第二大脑/笔记/想法.md')];
  namedButton(notices()[0], t('common.undo')).click();
  await wait(150);
  result.undoProcess.push(!!content('第二大脑/收件箱/想法.md'), !!content('第二大脑/笔记/想法.md'));

  // Several tasks at once: select them on the board and give them one date; the notice undoes them all.
  await show('tasks', 'all');
  namedButton(document.querySelector('.sb-page-bar'), t('tasks.select')).click();
  await wait(100);
  const pick = (name) => {
    const box = taskRow(name).querySelector('.sb-select-check');
    box.checked = true;
    box.dispatchEvent(new Event('change'));
  };
  pick('普通任务');
  pick('发公告');
  const batchBar = document.querySelector('.sb-batch-bar');
  result.batch = [document.querySelector('.sb-batch-count').textContent];
  await screenshot('task-batch');
  namedButton(batchBar, t('menu.dueTomorrow')).click();
  await wait(200);
  result.batch.push(
    content('第二大脑/任务.md').split('\n')[1],
    content('第二大脑/项目/发布.md').match(/- \[ \] 发公告 .*/)[0],
    notices()[0].textContent,
    !!document.querySelector('.sb-batch-bar'),
  );
  namedButton(notices()[0], t('common.undo')).click();
  await wait(200);
  result.batch.push(content('第二大脑/任务.md').split('\n')[1]);

  // Overdue tasks move to today in one go; what is done today shows how far the day is.
  await show('tasks', 'today');
  const rollOver = namedButton(
    document.querySelector('.sb-page-bar'),
    t('tasks.rollOver', { count: 2 }),
  );
  result.rollOver = [!!rollOver];
  rollOver.click();
  await wait(200);
  result.rollOver.push(content('第二大脑/任务.md').match(/逾期[甲乙] 📅 \S+/g));
  await show('home');
  result.rollOver.push(
    document.querySelector('[data-section="my-day"] .sb-day-progress .sb-section-description')
      ?.textContent,
  );

  // Repeating is chosen from the menu; a task without a date starts today.
  await show('tasks', 'all');
  rightClick(taskRow('推迟的'));
  menuItem(t('menu.repeat')).click();
  result.repeat = [
    [...document.querySelectorAll('.test-suggest [role="option"]')].map(
      (option) => option.textContent,
    ),
  ];
  [...document.querySelectorAll('.test-suggest [role="option"]')]
    .find((option) => option.textContent === t('recurrence.week'))
    .click();
  await wait(200);
  result.repeat.push(content('第二大脑/任务.md').split('\n')[0]);
  await show('tasks', 'all');
  result.repeat.push(chips(taskRow('推迟的')).filter((text) => text.startsWith('🔁')));

  // The views reviewer's cases. The tallest column keeps its height beside its label.
  await show('review', 'month');
  const heights = [...document.querySelectorAll('.sb-chart-col')]
    .map((column) => [
      Number(column.dataset.count),
      column.querySelector('.sb-chart-bar')?.getBoundingClientRect().height ?? 0,
    ])
    .filter(([count]) => count);
  const tallest = Math.max(...heights.map(([count]) => count));
  result.views = [
    heights
      .filter(([count]) => count === tallest)
      .every(([, height]) => heights.every(([, other]) => height >= other)),
  ];
  // A quote in a project's name: adding tasks one after another keeps the cursor in the line.
  await show('projects', '第二大脑/项目/说"明".md');
  const quoted = document.querySelector('[data-project] .sb-task-input input');
  quoted.focus();
  input(quoted, '第二步');
  enter(quoted);
  await wait(200);
  view.requestRefresh();
  await wait(200);
  const again = document.querySelector('[data-project] .sb-task-input input');
  result.views.push(
    document.activeElement === again,
    document.body.querySelector('[aria-busy="true"]') === null,
  );
  // Right-clicking in the line keeps the field's own menu.
  again.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  result.views.push(!document.querySelector('.test-menu'));
  // A folded part stays open while the page redraws.
  const done = document.querySelector('[data-project] details');
  done.open = true;
  done.dispatchEvent(new Event('toggle'));
  view.requestRefresh();
  await wait(200);
  result.views.push(document.querySelector('[data-project] details').open);
  // A link to all projects shows the list, not the project shown before.
  await show('home');
  namedButton(
    document.querySelector('[data-section="active-projects"]'),
    t('home.allProjects'),
  ).click();
  await wait(200);
  result.views.push(
    !!document.querySelector('.sb-kanban'),
    !document.querySelector('[data-project]'),
  );
  // While an input method composes text, a redraw waits, then comes.
  const marker = document.querySelector('.sb-page');
  view.contentEl.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
  view.requestRefresh();
  await wait(150);
  result.views.push(document.querySelector('.sb-page') === marker);
  view.contentEl.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
  await wait(700);
  result.views.push(document.querySelector('.sb-page') !== marker);

  // My Day in a sidebar: today's tasks, and a line that adds one to today.
  const leaf = { app: fake.app };
  const sidebar = new TodayView(leaf, brain, workflows);
  document.body.appendChild(sidebar.containerEl);
  sidebar.containerEl.style.width = '300px';
  await sidebar.onOpen();
  await wait(100);
  result.sidebar = [contents('.sb-task-text', sidebar.contentEl)];
  const today = sidebar.contentEl.querySelector('.sb-task-input input');
  input(today, '买咖啡豆');
  enter(today);
  await wait(150);
  result.sidebar.push(content(settings.inboxTaskFile)?.trim().split('\n').at(-1));
  sidebar.requestRefresh();
  await wait(150);
  result.sidebar.push(contents('.sb-task-text', sidebar.contentEl).includes('买咖啡豆'));
  result.sidebar.push(sidebar.contentEl.scrollWidth <= 300);
  // A checkbox with the focus during a redraw gives nothing to the line that adds tasks.
  sidebar.contentEl.querySelector('.sb-task-check').focus();
  sidebar.requestRefresh();
  await wait(150);
  result.sidebar.push(sidebar.contentEl.querySelector('.sb-task-input input').value);
  await screenshot('sidebar', sidebar.containerEl);
});
