// The dashboard on a phone, as far as the desktop app shows one: Obsidian's own phone emulation (app.emulateMobile,
// which it offers for plugin developers) in a phone-sized window. Real touch and speed still need a real phone.
import { files as dashboardFiles, helpers, pluginData } from './dashboard.e2e.mjs';

export { helpers, pluginData };

export const files = {
  ...dashboardFiles,
  '第二大脑/目标/增长.md':
    '---\nstatus: 进行中\n---\n## 里程碑\n\n- [ ] 一个很长很长很长很长的里程碑名称，要能在手机上折行\n',
  '第二大脑/人员/张三.md': '---\nbirthday: 1990-01-01\ncontact_every: 7\n---\n',
};

const PLUGIN = 'neurapress-secondbrain';

/** Nothing of the dashboard reaches past the right edge of the window. */
const fits = `
  const width = document.documentElement.clientWidth;
  const outside = [...sbt.page().querySelectorAll('*')].filter((element) => {
    if (element.closest('.sb-kanban, .sb-calendar-scroll, .sb-timeline-scroll, .sb-nav, .sb-chart-tick')) return false;
    return element.getBoundingClientRect().right > width + 1;
  });
  if (outside.length) throw new Error('past the edge: ' + outside.slice(0, 3).map((element) => element.className).join(', '));
`;

export const steps = [
  {
    name: 'phone-window',
    // A phone-sized window, then Obsidian's phone emulation, which reloads the window.
    reloads: true,
    run: `async () => {
      require('electron').remote.getCurrentWindow().setSize(400, 860);
      setTimeout(() => app.emulateMobile(true), 300);
      return 'reloading as a phone';
    }`,
  },
  {
    name: 'phone-ready',
    run: `async () => {
      if (!app.isMobile) throw new Error('not emulating a phone');
      return [...document.body.classList].filter((name) => /mobile|phone|tablet/.test(name)).join(' ');
    }`,
  },
  {
    name: 'home',
    run: `async () => {
      app.commands.executeCommandById('${PLUGIN}:open-dashboard');
      await sbt.until(() => sbt.page()?.querySelector('.sb-home'), 20000, 'the home page');
      ${fits}
      const nav = sbt.view().contentEl.querySelector('.sb-nav');
      const rows = new Set([...nav.children].map((tab) => tab.offsetTop)).size;
      if (rows !== 1) throw new Error('the pages take ' + rows + ' rows');
      return 'one row of pages, scrolling: ' + (nav.scrollWidth > nav.clientWidth);
    }`,
  },
  {
    name: 'tap-to-move',
    run: `async () => {
      await sbt.show('tasks', 'all', '.sb-board');
      const row = sbt.taskRow('交周报');
      const pick = [...row.querySelectorAll('.sb-button')].find((button) => button.getAttribute('aria-label') === '移动（再点一次取消）');
      if (!pick) throw new Error('no button to move the task');
      const size = pick.getBoundingClientRect();
      if (size.width < 36 || size.height < 36) throw new Error('the button is ' + Math.round(size.width) + '×' + Math.round(size.height));
      pick.click();
      const column = [...sbt.page().querySelectorAll('.sb-board > .sb-slot')].find((slot) => slot.querySelector('.sb-section-title')?.firstChild?.textContent === '明天');
      const here = await sbt.until(() => column?.querySelector('.sb-move-here'), 3000, 'move here');
      here.click();
      const text = await sbt.until(
        // An undated task moved to a day is planned for it.
        async () => (await sbt.read('第二大脑/任务.md')).split('\\n').find((line) => line.includes('交周报') && line.includes('⏳')),
        5000,
        'the task moved',
      );
      return text;
    }`,
  },
  {
    name: 'project-page',
    run: `async () => {
      await sbt.show('projects', '第二大脑/项目/发布.md', '[data-project]');
      ${fits}
      return 'fits';
    }`,
  },
  {
    name: 'goal',
    run: `async () => {
      await sbt.show('goals', '第二大脑/目标/增长.md', '[data-goal]');
      ${fits}
      return 'fits';
    }`,
  },
  {
    name: 'people',
    run: `async () => {
      await sbt.show('people', '', '[data-person]');
      ${fits}
      return [...sbt.page().querySelectorAll('[data-person] .sb-chip')].map((chip) => chip.textContent).filter((text) => /^[🎂⏰]/u.test(text)).join('、');
    }`,
  },
  {
    name: 'monthly-review',
    run: `async () => {
      await sbt.show('review', 'month', '.sb-chart');
      ${fits}
      sbt.page().querySelector('.sb-chart').scrollIntoView({ block: 'center' });
      return sbt.page().querySelectorAll('.sb-chart-col').length + ' columns';
    }`,
  },
  {
    name: 'my-day-drawer',
    run: `async () => {
      app.commands.executeCommandById('${PLUGIN}:open-my-day-sidebar');
      const view = await sbt.until(() => app.workspace.getLeavesOfType('secondbrain-today')[0]?.view, 5000, 'My Day');
      await sbt.until(() => view.contentEl.querySelector('.sb-today-title'), 5000, 'its list');
      const right = view.contentEl.getBoundingClientRect().right;
      const outside = [...view.contentEl.querySelectorAll('*')]
        .filter((element) => element.getBoundingClientRect().right > right + 1)
        .map((element) => element.className + ' ' + Math.round(element.getBoundingClientRect().right - right) + 'px');
      if (view.contentEl.scrollWidth > view.contentEl.clientWidth + 1 || outside.length)
        throw new Error('My Day scrolls sideways: ' + JSON.stringify({
          scroll: view.contentEl.scrollWidth, client: view.contentEl.clientWidth,
          padding: getComputedStyle(view.contentEl).padding, outside: outside.slice(0, 5),
        }));
      return [...view.contentEl.querySelectorAll('.sb-task-text')].map((text) => text.textContent).join('、');
    }`,
  },
];
