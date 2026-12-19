// A 360-pixel phone pane: nothing overflows it, the calendar and timeline scroll inside their own frames,
// and tasks and project cards move by tapping instead of dragging.
import { Platform } from 'obsidian';
import { t } from '../../src/i18n';
import {
  namedButton,
  openDashboard,
  project,
  scenario,
  screenshot,
  taskRow,
  wait,
} from './harness.mjs';

await scenario(async (result) => {
  const { fake, brain, view, show } = await openDashboard({
    '第二大脑/项目/发布.md': project(
      '进行中',
      '- [ ] 逾期 📅 2026-10-20\n- [ ] 今天 ⏳ 2026-10-27\n',
      'created: 2026-10-01\ndeadline: 2026-11-15\n',
    ),
    '第二大脑/项目/学习.md': project('计划中'),
    '第二大脑/任务.md': '- [ ] 明天 📅 2026-10-28\n- [ ] 无日期\n',
    '第二大脑/人员/张三.md':
      '---\norganization: 公司\nrole: 研发\nemail: a@example.com\nbirthday: 1990-10-30\ncontact_every: 7\n---\n',
    '第二大脑/目标/增长.md':
      '---\nstatus: 进行中\n---\n## 里程碑\n\n- [x] 第一版 ✅ 2026-10-03\n- [ ] 一个很长很长很长很长很长很长的里程碑名称，要能在手机上折行 📅 2026-12-31\n',
  });
  document.body.classList.add('is-mobile');
  view.containerEl.style.width = '360px';
  await show('people', '第二大脑/人员/张三.md');
  const bounds = view.containerEl.getBoundingClientRect();
  result.mobileFits = ['.sb-capture', '.sb-nav', '.sb-page-bar', '.sb-people'].every(
    (selector) =>
      document.querySelector(selector).getBoundingClientRect().right <= bounds.right + 1,
  );
  result.mobileScroll = view.contentEl.scrollWidth <= 360;
  // The pages are one row that scrolls sideways, brought round to the page shown.
  const nav = document.querySelector('.sb-nav');
  result.mobileNav = [
    new Set([...nav.children].map((tab) => tab.offsetTop)).size,
    nav.scrollWidth > nav.clientWidth,
    nav.scrollLeft > 0,
  ];
  // The refresh button stays beside quick capture instead of taking a line of its own.
  const capture = document.querySelector('.sb-capture').getBoundingClientRect();
  const refresh = document.querySelector('.sb-header > .sb-button').getBoundingClientRect();
  const middle = (refresh.top + refresh.bottom) / 2;
  result.mobileHeader = middle > capture.top && middle < capture.bottom;
  await screenshot('people', view.containerEl);

  Platform.isMobile = true;
  const scrolls = (selector) => {
    const element = document.querySelector(selector);
    return element.scrollWidth > element.clientWidth;
  };
  await show('tasks', 'all');
  await show('tasks', 'view:calendar');
  result.mobileCalendar = [
    view.contentEl.scrollWidth <= 360,
    scrolls('.sb-calendar-scroll'),
    [...document.querySelectorAll('.sb-task')].every((row) => !row.draggable),
  ];

  // Tapping a task's move button shows "Move here" in each day; tapping one moves the task there.
  const shown = () =>
    [...document.querySelectorAll('.sb-move-here')].filter((button) => button.offsetParent).length;
  const hidden = shown();
  namedButton(taskRow('无日期'), t('move.pick')).click();
  result.tapPicked = [hidden, shown() > 30, taskRow('无日期').classList.contains('is-picked')];
  await screenshot('calendar-moving', view.containerEl);
  namedButton(
    document.querySelector('.sb-calendar-day[data-date="2026-10-31"]'),
    t('move.here'),
  ).click();
  await wait(100);
  result.tapMovedTask = (await brain.tasks.all()).find(
    (task) => task.description === '无日期',
  ).scheduled;

  // Project cards move between status columns the same way.
  await show('projects', 'board');
  const card = [...document.querySelectorAll('.sb-kanban-card')].find((element) =>
    element.textContent.includes('学习'),
  );
  namedButton(card, t('move.pick')).click();
  await screenshot('board-moving', view.containerEl);
  namedButton(
    document.querySelector('.sb-kanban-column[data-column="进行中"]'),
    t('move.here'),
  ).click();
  await wait(100);
  result.tapMovedCard = [
    document.querySelector('.sb-kanban-column[data-column="进行中"]').contains(card),
    /status: (\S+)/.exec(fake.file('第二大脑/项目/学习.md').content)[1],
  ];

  await show('projects', 'timeline');
  await screenshot('timeline', view.containerEl);
  result.mobileTimeline = [view.contentEl.scrollWidth <= 360, scrolls('.sb-timeline-scroll')];

  // The project page, a goal, the reviews and the reminders on the home page stay inside the pane too.
  const pages = [
    ['project', 'projects', '第二大脑/项目/发布.md'],
    ['goal', 'goals', '第二大脑/目标/增长.md'],
    ['review-week', 'review', 'week'],
    ['review-month', 'review', 'month'],
    ['review-year', 'review', 'year'],
    ['home', 'home'],
  ];
  result.mobilePages = {};
  for (const [name, page, state] of pages) {
    await show(page, state);
    const right = view.containerEl.getBoundingClientRect().right;
    const outside = [...view.contentEl.querySelectorAll('.sb-page *')].filter(
      (element) =>
        element.getBoundingClientRect().right > right + 1 &&
        !element.closest('.sb-kanban, .sb-calendar-scroll, .sb-timeline-scroll, .sb-chart-tick'),
    );
    result.mobilePages[name] = [
      view.contentEl.scrollWidth <= 360,
      outside.map((element) => element.className).slice(0, 3),
    ];
    await screenshot(name, view.containerEl);
  }
  // Every day of a month keeps a column that can be seen and pointed at.
  await show('review', 'month');
  result.mobileChart = [
    document.querySelectorAll('.sb-chart-col').length,
    document.querySelector('.sb-chart-col').getBoundingClientRect().width >= 6,
  ];
  // Row actions need no hover on a phone: they keep a finger's size in the reminders.
  await show('home');
  const reminder = document.querySelector('[data-section="people"] .sb-note-actions .sb-button');
  result.mobileReminder = reminder ? reminder.getBoundingClientRect().height >= 36 : null;
});
