// Project board and timeline, goals, people and an area's details.
import { t } from '../../src/i18n';
import {
  contents,
  dialog,
  dragger,
  field,
  input,
  namedButton,
  openDashboard,
  project,
  scenario,
  screenshot,
  texts,
  wait,
} from './harness.mjs';

await scenario(async (result) => {
  const { fake, brain, opened, show } = await openDashboard({
    '第二大脑/项目/发布.md': project(
      '进行中',
      '- [ ] 逾期 📅 2026-10-20\n- [ ] 今天 ⏳ 2026-10-27\n',
      'goal:\n  - "[[发布成功]]"\narea:\n  - "[[工作]]"\ncreated: 2026-10-01\ndeadline: 2026-11-15\n',
    ),
    '第二大脑/项目/学习.md': project('计划中', '', 'goal:\n  - "[[发布成功]]"\n'),
    '第二大脑/项目/装修.md': project('暂停'),
    '第二大脑/目标/发布成功.md': '---\nstatus: 进行中\n---\n',
    '第二大脑/领域/工作.md': '领域说明',
    '第二大脑/人员/张三.md': '---\norganization: 公司\nrole: 研发\nemail: a@example.com\n---\n',
    '第二大脑/笔记/联系记录.md':
      '---\ntype: 会议记录\nperson: "[[张三]]"\nproject: "[[发布]]"\n---\n',
  });

  // Dragging a card to another column changes the project's status.
  await show('projects', 'board');
  await screenshot('board');
  const column = (id) => document.querySelector(`.sb-kanban-column[data-column="${id}"]`);
  result.boardColumns = [...document.querySelectorAll('.sb-kanban-column')].map(
    (element) => element.dataset.column,
  );
  const card = column('计划中').querySelector('.sb-kanban-card');
  const { fire } = dragger();
  fire(card, 'dragstart');
  fire(column('进行中'), 'dragover');
  result.highlighted = column('进行中').classList.contains('is-drop-target');
  fire(column('进行中'), 'drop');
  fire(card, 'dragend');
  result.movedAtOnce = column('进行中').contains(card);
  result.countsAtOnce = ['计划中', '进行中'].map(
    (id) => column(id).querySelector('.sb-kanban-header .sb-count').textContent,
  );
  result.emptiedAtOnce = !!column('计划中').querySelector('.sb-kanban-empty');
  await wait(100);
  result.savedStatus = /status: (\S+)/.exec(fake.file('第二大脑/项目/学习.md').content)[1];
  await show('projects');
  result.doingAfterRefresh = texts('.sb-kanban-column[data-column="进行中"] .sb-card-title');

  await show('projects', 'timeline');
  await screenshot('timeline');
  result.timelineViews = texts('.sb-page-bar .sb-tab');
  result.timeline = [
    document.querySelectorAll('.sb-timeline-row[data-project]').length,
    document.querySelector('.sb-calendar-heading').textContent,
    !!document.querySelector('[data-project="第二大脑/项目/发布.md"] .sb-timeline-block'),
    document.querySelector('[data-project="第二大脑/项目/学习.md"] .sb-timeline-track').textContent,
  ];
  document.querySelector('.sb-timeline-block').click();
  await wait(50);
  result.timelineOpened = opened.at(-1);
  const timelineBar = () => document.querySelector('.sb-project-timeline .sb-calendar-bar');
  namedButton(timelineBar(), t('calendar.nextMonth')).click();
  await show('projects');
  result.timelineKeptMonth = document.querySelector('.sb-calendar-heading').textContent;
  namedButton(timelineBar(), t('group.today')).click();

  // Dragging a bar moves the period, dragging its end moves the deadline, and the arrow keys move it a day.
  await show('projects', 'timeline');
  const row = '[data-project="第二大脑/项目/发布.md"]';
  const bar = () => document.querySelector(`${row} .sb-timeline-block`);
  const dayWidth = () =>
    document.querySelector(`${row} .sb-timeline-track`).getBoundingClientRect().width / 61;
  const pointer = (target, type, x) =>
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, pointerId: 1 }));
  const drag = async (target, days) => {
    const x = target.getBoundingClientRect().left + 2;
    pointer(target, 'pointerdown', x);
    pointer(bar(), 'pointermove', x + days * dayWidth());
    pointer(bar(), 'pointerup', x + days * dayWidth());
    // The click that ends a drag opens nothing.
    bar().click();
    await wait(150);
  };
  const period = () => {
    const content = fake.file('第二大脑/项目/发布.md').content;
    return [/created: (\S+)/.exec(content)[1], /deadline: (\S+)/.exec(content)[1]];
  };
  const openedBefore = opened.length;
  await drag(bar(), 3);
  result.timelineDragged = [period()];
  await drag(bar().querySelector('[data-edge="end"]'), -5);
  result.timelineDragged.push(period());
  bar().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  await wait(150);
  result.timelineDragged.push(period(), opened.length === openedBefore);

  // A goal counts its completed projects, shows their tasks and creates a project linked to it.
  await brain.items.setStatus(fake.file('第二大脑/项目/学习.md'), '已完成');
  await show('goals');
  result.goalProgress = document
    .querySelector('[data-goal] .sb-progress')
    .getAttribute('aria-valuenow');
  namedButton(document.querySelector('[data-goal]'), t('goals.detail')).click();
  await wait(100);
  result.goalTasks = contents('.sb-task-text');
  await screenshot('goal');
  namedButton(document.querySelector('[data-goal]'), t('goals.newProject')).click();
  result.goalPreset = field(t('field.goal')).value;
  input(dialog().querySelector('input'), '后续项目');
  namedButton(dialog(), t('common.create')).click();
  await wait(100);
  result.createdGoal = brain.catalog
    .projects()
    .find((item) => item.file.basename === '后续项目').goals[0].basename;

  await show('people');
  const search = document.querySelector('.sb-search');
  input(search, '公司 研发');
  result.peopleSearch = [
    document.contains(search),
    texts('[data-person] > .sb-card-meta > .sb-link'),
  ];
  namedButton(document.querySelector('[data-person]'), t('people.records', { count: 1 })).click();
  await wait(100);
  result.contactNotes = contents('.sb-note-title');
  await screenshot('people');

  await show('topics', '第二大脑/领域/工作.md');
  await screenshot('area');
  result.topic = [
    texts('[data-topic] .sb-card-title'),
    contents('[data-topic] .sb-task-text'),
    contents('[data-topic] .sb-note-title'),
  ];
});
