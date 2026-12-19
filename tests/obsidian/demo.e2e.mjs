// A walk through the demo vault of `pnpm seed:vault` in a real Obsidian, in the order of its 使用指南 note: each step
// shows a page, a dialog or a menu, checks that it holds the demo data, and leaves it on screen for the screenshot.
import { generateDemoFiles } from '../../tools/commands/seed.mjs';

export { helpers, pluginData } from './dashboard.e2e.mjs';

export const files = {
  ...generateDemoFiles(new Date()),
  // Menus drawn by Obsidian, not by the system, so the screenshots show them.
  '.obsidian/app.json': JSON.stringify({ nativeMenus: false }),
};

const PROJECT = '第二大脑/项目/发布 2.0 个人知识库系统.md';
const TODAY_TASK = '完成看板拖拽改期与跨列移动体验实测';

/** Text of the elements matching a selector on the current page. */
const texts = (selector) =>
  `[...sbt.page().querySelectorAll('${selector}')].map((element) => element.textContent)`;

export const steps = [
  {
    name: 'home',
    run: `async () => {
      app.commands.executeCommandById('neurapress-secondbrain:open-dashboard');
      await sbt.until(() => sbt.page()?.querySelector('[data-section="my-day"] .sb-task'), 20000, 'My Day');
      // Notices open in the window Obsidian takes as active, which after the trust prompt may be another one.
      await sbt.activate();
      const myDay = ${texts('[data-section="my-day"] .sb-task-text')};
      if (!myDay.includes('${TODAY_TASK}')) throw new Error('My Day: ' + myDay.join(', '));
      await sbt.until(() => sbt.page().querySelector('[data-section="daily-note"] .sb-task'), 5000, "today's note");
      return '我的一天 ' + myDay.length + ' 项';
    }`,
  },
  {
    name: 'complete-task',
    run: `async () => {
      sbt.before = await sbt.read('${PROJECT}');
      sbt.taskRow('${TODAY_TASK}').querySelector('.sb-task-check').click();
      const undo = await sbt.until(() => document.querySelector('.notice .sb-undo'), 5000, 'the undo notice');
      if ((await sbt.read('${PROJECT}')) === sbt.before) throw new Error('the task was not completed');
      await sbt.until(() => !sbt.taskRow('${TODAY_TASK}'), 5000, 'the task to leave My Day');
      return undo.closest('.notice').textContent;
    }`,
  },
  {
    name: 'undo',
    run: `async () => {
      document.querySelector('.notice .sb-undo').click();
      await sbt.until(async () => (await sbt.read('${PROJECT}')) === sbt.before, 5000, 'the undo');
      await sbt.until(() => sbt.taskRow('${TODAY_TASK}'), 5000, 'the task back in My Day');
      return '任务恢复原样';
    }`,
  },
  {
    name: 'capture-hint',
    run: `async () => {
      await sbt.activate();
      const input = document.querySelector('.sb-capture-input');
      input.focus();
      input.value = '下周五提交季度复盘报告';
      input.dispatchEvent(new Event('input'));
      const hint = await sbt.until(() => {
        const element = document.querySelector('.sb-capture-hint');
        return element && element.style.display !== 'none' && element.textContent;
      }, 3000, 'the date hint');
      return hint;
    }`,
  },
  {
    name: 'capture-save',
    run: `async () => {
      const input = document.querySelector('.sb-capture-input');
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const path = '第二大脑/收件箱/任务收件箱.md';
      const line = await sbt.until(
        async () => (await sbt.read(path)).split('\\n').find((text) => text.includes('提交季度复盘报告')),
        5000,
        'the captured task',
      );
      if (!/📅 \\d{4}-\\d{2}-\\d{2}/.test(line)) throw new Error('no due date: ' + line);
      await sbt.until(() => sbt.taskRow('下周五提交季度复盘报告'), 5000, 'the task in the inbox');
      return line;
    }`,
  },
  {
    name: 'process-idea',
    run: `async () => {
      const row = [...sbt.page().querySelectorAll('[data-section="inbox"] .sb-note')].find(
        (note) => note.querySelector('.sb-note-title')?.textContent === '想法 - 将大语言模型 Agent 嵌入第二大脑工作流',
      );
      [...row.querySelectorAll('button')]
        .find((button) => button.getAttribute('aria-label') === '整理' || button.textContent === '整理')
        .click();
      const title = await sbt.until(() => document.querySelector('.modal-container .modal-title')?.textContent, 3000, 'the dialog');
      const buttons = [...document.querySelectorAll('.modal-container button')].map((button) => button.textContent).filter(Boolean);
      if (!buttons.includes('整理并继续')) throw new Error('buttons: ' + buttons.join(', '));
      return title;
    }`,
  },
  {
    name: 'close-dialog',
    run: `async () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await sbt.until(() => !document.querySelector('.modal-container'), 3000, 'the dialog to close');
      return 'closed';
    }`,
  },
  {
    name: 'my-day',
    run: `async () => {
      await sbt.show('tasks', 'today', '.sb-task');
      return ${texts('.sb-task-text')}.length + ' 项';
    }`,
  },
  {
    name: 'all-tasks',
    run: `async () => {
      await sbt.show('tasks', 'all', '.sb-board');
      return ${texts('.sb-board .sb-section-title')}.join('、');
    }`,
  },
  {
    name: 'calendar',
    run: `async () => {
      await sbt.show('tasks', 'view:calendar', '.sb-calendar');
      return sbt.page().querySelectorAll('.sb-calendar .sb-task').length + ' 个任务在日历上';
    }`,
  },
  {
    name: 'task-menu',
    run: `async () => {
      await sbt.show('tasks', 'view:board', '.sb-board');
      const row = await sbt.until(() => sbt.taskRow('优化大库上万篇笔记下的虚拟列表滚动帧率'), 5000, 'the task');
      const box = row.getBoundingClientRect();
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 20, clientY: box.top + 10 }));
      const menu = await sbt.until(() => document.querySelector('.menu'), 3000, 'the menu');
      const items = [...menu.querySelectorAll('.menu-item-title')].map((item) => item.textContent);
      if (!items.includes('留到某天')) throw new Error('menu: ' + items.join(', '));
      return items.length + ' 项菜单';
    }`,
  },
  {
    name: 'close-menu',
    run: `async () => {
      await sbt.closeMenus();
      return 'closed';
    }`,
  },
  {
    name: 'projects-board',
    run: `async () => {
      await sbt.show('projects', 'board', '.sb-card');
      const columns = ${texts('.sb-kanban-title')};
      if (columns.length !== 4) throw new Error('columns: ' + columns.join(', '));
      return columns.join('、');
    }`,
  },
  {
    name: 'projects-timeline',
    run: `async () => {
      await sbt.show('projects', 'timeline', '.sb-timeline-row');
      return sbt.page().querySelectorAll('.sb-timeline-row').length + ' 个项目';
    }`,
  },
  {
    name: 'project-page',
    run: `async () => {
      await sbt.show('projects', 'board', '.sb-kanban');
      [...sbt.page().querySelectorAll('.sb-card-title')].find((link) => link.textContent === '发布 2.0 个人知识库系统').click();
      const page = await sbt.until(() => sbt.page()?.querySelector('[data-project]'), 5000, 'the project page');
      const waiting = [...page.querySelectorAll('.sb-chip')].map((chip) => chip.textContent).find((text) => text.startsWith('⛔'));
      if (!waiting) throw new Error('no task waiting for another');
      return waiting;
    }`,
  },
  {
    name: 'goal',
    run: `async () => {
      await sbt.show('goals', '第二大脑/目标/构建个人数字花园与知识飞轮.md', '[data-goal]');
      if (!sbt.page().textContent.includes('发布 2.0 个人知识库系统')) throw new Error('no project under the goal');
      if (!sbt.page().textContent.includes('已达成 1/3 个里程碑')) throw new Error('no milestones');
      return '目标下有「发布 2.0 个人知识库系统」，已达成 1/3 个里程碑';
    }`,
  },
  {
    name: 'notes',
    run: `async () => {
      await sbt.show('notes', '', '.sb-note');
      return sbt.page().querySelectorAll('.sb-note').length + ' 篇笔记';
    }`,
  },
  {
    name: 'area',
    run: `async () => {
      await sbt.show('topics', '第二大脑/领域/技术与知识工程.md', '[data-topic]');
      return sbt.page().querySelectorAll('.sb-task').length + ' 个任务，' + sbt.page().querySelectorAll('.sb-note').length + ' 篇笔记';
    }`,
  },
  {
    name: 'person',
    run: `async () => {
      await sbt.show('people', '第二大脑/人员/林夕.md', '[data-person]');
      if (!sbt.page().textContent.includes('知识库系统 2.0 架构评审')) throw new Error('no meeting note');
      return '林夕的会议记录';
    }`,
  },
  {
    name: 'keep-in-touch',
    run: `async () => {
      await sbt.show('home', undefined, '[data-section="people"]');
      sbt.page().querySelector('[data-section="people"]').scrollIntoView({ block: 'center' });
      const names = ${texts('[data-section="people"] .sb-note-title')};
      for (const name of ['林夕', '陈默']) if (!names.includes(name)) throw new Error('reminders: ' + names.join(', '));
      return names.join('、');
    }`,
  },
  {
    name: 'review',
    run: `async () => {
      await sbt.show('review', 'week', '.sb-step');
      return ${texts('.sb-step-title')}.join('、');
    }`,
  },
  {
    name: 'monthly-review',
    run: `async () => {
      await sbt.show('review', 'month', '.sb-chart');
      sbt.page().querySelector('.sb-chart').scrollIntoView({ block: 'center' });
      const tiles = ${texts('.sb-tile-value')};
      return '完成的任务 ' + tiles[0] + '，完成的项目 ' + tiles[1];
    }`,
  },
  {
    name: 'archive',
    run: `async () => {
      await sbt.show('archive', '', '.sb-section');
      if (!sbt.page().textContent.includes('个人博客 1.0')) throw new Error('no archived project');
      return '已归档的项目、目标和笔记';
    }`,
  },
  {
    name: 'guide',
    run: `async () => {
      const leaf = app.workspace.getLeaf('tab');
      await leaf.setViewState({ type: 'markdown', state: { file: 'SecondBrain 使用指南.md', mode: 'preview' }, active: true });
      const sections = await sbt.until(
        () => leaf.view.containerEl.querySelectorAll('.markdown-preview-view h2').length,
        5000,
        'the guide',
      );
      // The name above the note is its only title.
      if (leaf.view.containerEl.querySelector('.markdown-preview-view h1')) throw new Error('a heading repeats the title');
      return leaf.view.file.basename + '，' + sections + ' 节';
    }`,
  },
];
