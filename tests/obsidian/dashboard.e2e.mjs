// What the in-Obsidian run checks, with a vault of a few notes: the parts that only the real app shows, such as its
// notices, menus, dialogs and the tab's history, and the plugin's pages as Obsidian draws them.
import { createRequire } from 'node:module';
import { drag, tabWalk } from './harness.mjs';

/** axe-core, loaded into Obsidian's window from the project's dependencies to check accessibility there. */
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');

const pad = (value) => String(value).padStart(2, '0');
const day = (offset) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

export const today = day(0);

export const files = {
  '第二大脑/项目/发布.md': `---\nstatus: 进行中\n---\n## 任务\n\n- [ ] 写提纲 📅 ${day(1)}\n- [ ] 联系设计 ⏳ ${today}\n- [x] 定日期 ✅ ${today}\n`,
  '第二大脑/任务.md': '- [ ] 交周报\n- [ ] 订会议室\n',
  '第二大脑/领域/健康.md': '',
  '第二大脑/收件箱/想法.md': '一个想法\n',
  '第二大脑/笔记/引用.md': '链接到 [[第二大脑/项目/发布]]\n',
  '第二大脑/笔记/提到想法.md': '见 [[第二大脑/收件箱/想法]]\n',
  '第二大脑/收件箱/任务收件箱.md': '- [ ] 收件甲\n- [ ] 收件乙\n',
  '模板/日记.md': '# {{title}}\n日期 {{date}}，明天 {{date+1d:YYYY-MM-DD}}\n- [ ] 模板里的任务\n',
  // Menus drawn by Obsidian, not by the system, so the run can read them; links follow notes that move.
  '.obsidian/app.json': JSON.stringify({ nativeMenus: false, alwaysUpdateLinks: true }),
};

/** Settings of the plugin in the test vault: the Chinese interface the checks read. */
export const pluginData = { language: 'zh' };

/** Helpers for the steps, as `window.sbt` in Obsidian's window. */
export const helpers = `() => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = async (check, timeout = 10000, what = 'a condition') => {
    const deadline = Date.now() + timeout;
    for (;;) {
      const value = await check();
      if (value) return value;
      if (Date.now() > deadline) throw new Error('Timed out waiting for ' + what);
      await wait(100);
    }
  };
  // A vault with plugins opened for the first time asks whether to trust its author: trust it, so the plugin runs.
  const trustPlugins = async (id) => {
    const prompt = await until(
      () => document.querySelector('.modal-container.mod-confirmation') || app.plugins.plugins[id]?._loaded,
      20000,
      'the plugin or the prompt',
    );
    if (prompt instanceof HTMLElement) {
      [...prompt.querySelectorAll('button')].find((button) => !button.classList.contains('mod-cancel')).click();
      await until(() => !document.querySelector('.modal-container.mod-confirmation'), 5000, 'the prompt to close');
    }
    if (!app.plugins.plugins[id]) await app.plugins.enablePlugin(id);
    await until(() => app.plugins.plugins[id]?._loaded, 20000, 'the plugin');
    // Trusting may leave the settings open, in a window of their own on Obsidian 1.14, and Obsidian taking another
    // window as the active one; menus and dialogs open in the active window, so the vault's window becomes it again.
    app.setting.close();
    document.querySelector('.modal-container .modal-close-button')?.click();
    window.dispatchEvent(new FocusEvent('focus'));
    await until(() => activeDocument === document, 5000, 'the vault window to be active');
  };
  const view = () => app.workspace.getLeavesOfType('secondbrain-dashboard')[0]?.view;
  const page = () => view()?.contentEl.querySelector('.sb-page');
  // Menus, dialogs and Back go to the active window and tab, which a click would make the dashboard's.
  const activate = async () => {
    window.dispatchEvent(new FocusEvent('focus'));
    const leaf = view()?.leaf;
    if (leaf && app.workspace.activeLeaf !== leaf) app.workspace.setActiveLeaf(leaf, { focus: true });
    await until(() => activeDocument === document, 5000, 'the vault window to be active');
  };
  // Every redraw puts in a new page: waiting for one keeps a step from reading the page before, which may well have
  // the same selector, e.g. tasks on the home page.
  const show = async (pageId, state, selector) => {
    await activate();
    const before = page();
    view().show(pageId, state);
    await until(() => page() !== before && page()?.querySelector(selector), 10000, selector);
  };
  const taskRow = (text) =>
    [...page().querySelectorAll('.sb-task')].find(
      (row) => row.querySelector('.sb-task-text').textContent === text,
    );
  const read = (path) => app.vault.adapter.read(path);
  const closeMenus = async () => {
    for (const close of [
      () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
      () => document.querySelector('.workspace').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })),
    ]) {
      if (!document.querySelector('.menu')) return;
      close();
      await wait(200);
    }
    await until(() => !document.querySelector('.menu'), 3000, 'the menu to close');
  };
  // The plugin's settings tab, drawn: Obsidian 1.14 opens the settings in a window of their own by default (the
  // vault's settingsPopoutWindow), earlier versions in a dialog of the vault window.
  const settings = async () => {
    app.setting.open();
    app.setting.openTabById('neurapress-secondbrain');
    return until(() => {
      const tab = app.setting.activeTab?.containerEl;
      return tab?.isConnected && tab.querySelectorAll('.setting-item').length > 20 && tab;
    }, 5000, 'the settings');
  };
  const closeSettings = async () => {
    const tab = app.setting.activeTab?.containerEl;
    app.setting.close();
    await until(() => !tab?.isConnected && !document.querySelector('.modal-container'), 5000, 'the settings to close');
  };
  // The middle of the part of an element in sight, in the window's coordinates, as a drag starts or ends there: the
  // element's box cut by the window and by every scrolled box around it, e.g. a board wider than the pane.
  const center = (element, dx = 0) => {
    let { left, top, right, bottom } = element.getBoundingClientRect();
    [left, top, right, bottom] = [Math.max(left, 0), Math.max(top, 0), Math.min(right, innerWidth), Math.min(bottom, innerHeight)];
    for (let box = element.parentElement; box; box = box.parentElement) {
      if (getComputedStyle(box).overflow === 'visible') continue;
      const clip = box.getBoundingClientRect();
      [left, top, right, bottom] = [Math.max(left, clip.left), Math.max(top, clip.top), Math.min(right, clip.right), Math.min(bottom, clip.bottom)];
    }
    const point = [Math.round((left + right) / 2 + dx), Math.round((top + bottom) / 2)];
    if (right <= left || bottom <= top || !element.contains(document.elementFromPoint(point[0] - dx, point[1])))
      throw new Error('out of sight: ' + element.className);
    return point;
  };
  // Both ends of a drag in sight, the start brought there last.
  const points = (from, to) => {
    to.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    from.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return { from: center(from), to: center(to) };
  };
  window.sbt = {
    wait,
    until,
    trustPlugins,
    view,
    page,
    activate,
    show,
    taskRow,
    read,
    closeMenus,
    settings,
    closeSettings,
    center,
    points,
  };
}`;

/**
 * The steps, each run in Obsidian's window; a step that throws fails. A notice, menu or dialog stays open until the
 * next step, so the screenshot taken after its step shows it.
 */
export const steps = [
  {
    name: 'open-dashboard',
    run: `async () => {
      const start = performance.now();
      app.commands.executeCommandById('neurapress-secondbrain:open-dashboard');
      await sbt.until(() => sbt.page()?.querySelector('.sb-home'), 20000, 'the home page');
      return Math.round(performance.now() - start) + ' ms';
    }`,
  },
  {
    name: 'complete-task',
    run: `async () => {
      await sbt.show('tasks', 'all', '.sb-board');
      sbt.before = await sbt.read('第二大脑/任务.md');
      sbt.taskRow('交周报').querySelector('.sb-task-check').click();
      const undo = await sbt.until(() => document.querySelector('.notice .sb-undo'), 5000, 'the undo notice');
      if ((await sbt.read('第二大脑/任务.md')) === sbt.before) throw new Error('the task was not completed');
      return undo.closest('.notice').textContent;
    }`,
  },
  {
    name: 'undo',
    run: `async () => {
      document.querySelector('.notice .sb-undo').click();
      await sbt.until(async () => (await sbt.read('第二大脑/任务.md')) === sbt.before, 5000, 'the undo');
      return 'the task is open again';
    }`,
  },
  {
    name: 'right-click-menu',
    run: `async () => {
      await sbt.show('tasks', 'all', '.sb-board');
      const row = await sbt.until(() => sbt.taskRow('写提纲'), 5000, 'the task');
      const box = row.getBoundingClientRect();
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 20, clientY: box.top + 10 }));
      const menu = await sbt.until(() => document.querySelector('.menu'), 3000, 'the menu');
      const items = [...menu.querySelectorAll('.menu-item-title')].map((item) => item.textContent);
      if (!items.includes('明天到期')) throw new Error('unexpected menu: ' + items.join(', '));
      return items.length + ' items';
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
    name: 'date-label',
    run: `async () => {
      await sbt.show('tasks', 'all', '.sb-board');
      sbt.taskRow('写提纲').querySelector('.sb-chip.is-date').click();
      const title = await sbt.until(() => document.querySelector('.modal-container .modal-title')?.textContent, 3000, 'the date dialog');
      if (title !== '截止日期') throw new Error('unexpected dialog: ' + title);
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
    name: 'keyboard',
    run: `async () => {
      await sbt.show('tasks', 'all', '.sb-board');
      const boxes = () => [...sbt.page().querySelectorAll('.sb-board .sb-task-check')];
      boxes()[0].focus();
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      const index = boxes().indexOf(document.activeElement);
      if (index !== 1) throw new Error('focus on row ' + index);
      return 'down to row 2';
    }`,
  },
  {
    name: 'back-and-forward',
    run: `async () => {
      await sbt.show('topics', '', '.sb-card');
      [...sbt.page().querySelectorAll('.sb-card .sb-button')].find((button) => button.textContent === '查看详情').click();
      await sbt.until(() => sbt.page()?.querySelector('[data-topic]'), 5000, 'the area');
      // Back with Obsidian's shortcut while the dashboard has the focus, forward with the arrow in the tab's header.
      await sbt.activate();
      sbt.page().focus?.();
      const mac = navigator.platform.startsWith('Mac');
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', altKey: true, metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true }));
      await sbt.until(() => sbt.page() && !sbt.page().querySelector('[data-topic]'), 5000, 'Back');
      sbt.view().containerEl.querySelectorAll('.view-header-nav-buttons > *')[1].click();
      await sbt.until(() => sbt.page()?.querySelector('[data-topic]'), 5000, 'Forward');
      // The mouse's back button.
      sbt.page().dispatchEvent(new MouseEvent('mouseup', { button: 3, bubbles: true, cancelable: true }));
      await sbt.until(() => sbt.page() && !sbt.page().querySelector('[data-topic]'), 5000, 'the back button');
      return JSON.stringify(sbt.view().getState());
    }`,
  },
  {
    name: 'daily-note',
    run: `async () => {
      // The core Daily notes plugin with a template: today's note takes its name and template, in the brain's folder.
      const daily = app.internalPlugins.getPluginById('daily-notes');
      if (!daily.enabled) await daily.enable(true);
      Object.assign(daily.instance.options, { format: 'YYYY-MM-DD', template: '模板/日记', folder: '' });
      await sbt.show('home', undefined, '[data-section="daily-note"]');
      [...sbt.page().querySelectorAll('[data-section="daily-note"] .sb-button')].find((button) => button.textContent === '创建今天的日记').click();
      const path = '第二大脑/日记/${today}.md';
      const file = await sbt.until(() => app.vault.getAbstractFileByPath(path), 5000, path);
      const text = await sbt.read(path);
      const tomorrow = window.moment().add(1, 'day').format('YYYY-MM-DD');
      const expected = '# ${today}\\n日期 ${today}，明天 ' + tomorrow;
      if (!text.startsWith(expected)) throw new Error('filled as ' + JSON.stringify(text));
      // The template's own task is no task of the lists; the one copied into today's note is.
      const tasks = (await app.plugins.plugins['neurapress-secondbrain'].brain.tasks.all()).filter((task) => task.description === '模板里的任务');
      if (tasks.length !== 1 || tasks[0].file !== file) throw new Error(tasks.length + ' template tasks in the lists');
      return path + '：' + text.split('\\n')[1];
    }`,
  },
  {
    name: 'restore-page',
    run: `async () => {
      await sbt.show('tasks', 'view:calendar', '.sb-calendar');
      const state = app.workspace.getLeavesOfType('secondbrain-dashboard')[0].getViewState();
      const leaf = app.workspace.getLeaf('tab');
      await leaf.setViewState(state);
      await sbt.until(() => leaf.view.contentEl?.querySelector('.sb-calendar'), 5000, 'the calendar in a new tab');
      leaf.detach();
      return JSON.stringify(state.state);
    }`,
  },
  {
    name: 'pointer-cursor',
    run: `async () => {
      await sbt.show('tasks', 'all', '.sb-tab');
      const cursors = ['.sb-tab', '.sb-segmented button', '.sb-task-check'].map(
        (selector) => getComputedStyle(document.querySelector(selector)).cursor,
      );
      if (cursors.some((cursor) => cursor !== 'pointer')) throw new Error(cursors.join(', '));
      return cursors.join(', ');
    }`,
  },
  {
    name: 'project-page',
    run: `async () => {
      await sbt.show('projects', 'board', '.sb-kanban');
      [...sbt.page().querySelectorAll('.sb-card-title')].find((link) => link.textContent === '发布').click();
      const page = await sbt.until(() => sbt.page()?.querySelector('[data-project]'), 5000, 'the project page');
      const tasks = [...page.querySelectorAll('.sb-project-group .sb-task-text')].map((text) => text.textContent);
      if (!tasks.includes('写提纲')) throw new Error('tasks: ' + tasks.join(', '));
      if (!page.querySelector('.sb-task-input input')) throw new Error('no line to add a task');
      return tasks.join('、') + '，' + page.querySelector('details summary').textContent;
    }`,
  },
  {
    name: 'file-menu',
    run: `async () => {
      // The note shown in the file explorer, then its menu as a right click opens it.
      const file = app.vault.getAbstractFileByPath('第二大脑/项目/发布.md');
      const explorer = app.workspace.getLeavesOfType('file-explorer')[0];
      if (!explorer) return 'no file explorer in this vault';
      explorer.view.revealInFolder(file);
      const title = await sbt.until(() => document.querySelector('.nav-file-title[data-path="第二大脑/项目/发布.md"]'), 5000, 'the note in the file explorer');
      const box = title.getBoundingClientRect();
      title.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 10, clientY: box.top + 5 }));
      const menu = await sbt.until(() => document.querySelector('.menu'), 3000, 'the menu');
      const items = [...menu.querySelectorAll('.menu-item-title')].map((item) => item.textContent);
      for (const expected of ['在第二大脑中查看', '归档'])
        if (!items.includes(expected)) throw new Error('unexpected menu: ' + items.join(', '));
      return items.length + ' items';
    }`,
  },
  {
    name: 'editor-menu',
    run: `async () => {
      await sbt.closeMenus();
      const file = app.vault.getAbstractFileByPath('第二大脑/项目/发布.md');
      const leaf = app.workspace.getLeaf('tab');
      await leaf.openFile(file, { active: true, state: { mode: 'source', source: true } });
      const editor = await sbt.until(() => leaf.view.editor, 5000, 'the editor');
      const line = editor.getValue().split('\\n').findIndex((text) => text.includes('写提纲'));
      editor.setCursor({ line, ch: 8 });
      const row = await sbt.until(
        () => [...leaf.view.contentEl.querySelectorAll('.cm-line')].find((element) => element.textContent.includes('写提纲')),
        5000,
        'the task line',
      );
      const box = row.getBoundingClientRect();
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 60, clientY: box.top + 5 }));
      const menu = await sbt.until(() => document.querySelector('.menu'), 3000, 'the menu');
      const items = [...menu.querySelectorAll('.menu-item-title')].map((item) => item.textContent);
      for (const expected of ['推迟到…', '重复…', '设置前置任务…'])
        if (!items.includes(expected)) throw new Error('unexpected menu: ' + items.join(', '));
      sbt.editorLeaf = leaf;
      return items.filter((item) => ['加入我的一天', '移出我的一天', '选择截止日期…', '推迟到…', '重复…', '留到某天', '移动到项目…', '设置前置任务…'].includes(item)).join('、');
    }`,
  },
  {
    name: 'sidebar',
    run: `async () => {
      await sbt.closeMenus();
      sbt.editorLeaf?.detach();
      app.commands.executeCommandById('neurapress-secondbrain:open-my-day-sidebar');
      const view = await sbt.until(() => app.workspace.getLeavesOfType('secondbrain-today')[0]?.view, 5000, 'My Day in the sidebar');
      await sbt.until(() => view.contentEl.querySelector('.sb-today-title'), 5000, 'its list');
      const tasks = [...view.contentEl.querySelectorAll('.sb-task-text')].map((text) => text.textContent);
      if (!tasks.includes('联系设计')) throw new Error('My Day: ' + tasks.join(', '));
      return tasks.join('、');
    }`,
  },
  {
    name: 'plugin-basics',
    run: `async () => {
      // Every command of the plugin is registered, and the status bar counts My Day.
      const commands = Object.keys(app.commands.commands).filter((id) => id.startsWith('neurapress-secondbrain:'));
      for (const id of ['open-dashboard', 'open-my-day-sidebar', 'set-recurrence', 'monthly-review', 'yearly-review', 'create-bases'])
        if (!commands.includes('neurapress-secondbrain:' + id)) throw new Error('no command ' + id);
      const status = [...document.querySelectorAll('.status-bar-item')].map((item) => item.textContent).find((text) => text.includes('今日'));
      if (!status) throw new Error('no status bar item');
      return commands.length + ' commands; status bar: ' + status;
    }`,
  },
  {
    name: 'settings',
    run: `async () => {
      const tab = await sbt.settings();
      const names = [...tab.querySelectorAll('.setting-item-name')].map((name) => name.textContent);
      for (const name of ['界面语言', '任务标签', '目标中的里程碑标题', '月度回顾笔记类型'])
        if (!names.includes(name)) throw new Error('no setting ' + name);
      const where = tab.ownerDocument === document ? 'in the vault window' : 'in a window of their own';
      return names.length + ' settings, ' + where;
    }`,
  },
  {
    name: 'close-settings',
    run: `async () => {
      await sbt.closeSettings();
      return 'closed';
    }`,
  },
  {
    name: 'process-into-project',
    run: `async () => {
      // An inbox note becomes a project in the dialog; the link to it follows, and Undo takes it back.
      await sbt.show('home', undefined, '[data-section="inbox"] .sb-note');
      const note = [...sbt.page().querySelectorAll('[data-section="inbox"] .sb-note')].find((row) => row.textContent.includes('想法'));
      [...note.querySelectorAll('.sb-button')].find((button) => button.getAttribute('aria-label') === '整理').click();
      const dialog = await sbt.until(() => document.querySelector('.modal-container .sb-modal'), 3000, 'the dialog');
      const row = (name) => [...dialog.querySelectorAll('.setting-item')].find((item) => item.querySelector('.setting-item-name')?.textContent === name);
      const choice = row('整理为').querySelector('select');
      choice.value = 'project';
      choice.dispatchEvent(new Event('change'));
      const name = await sbt.until(() => row('名称')?.querySelector('input'), 3000, 'the name');
      name.value = '想法变项目';
      name.dispatchEvent(new Event('input'));
      [...dialog.querySelectorAll('button')].find((button) => button.textContent === '转为项目').click();
      const moved = await sbt.until(() => app.vault.getAbstractFileByPath('第二大脑/项目/想法变项目.md'), 5000, 'the project');
      const resolves = (path) => {
        const target = app.metadataCache.getFileCache(app.vault.getAbstractFileByPath('第二大脑/笔记/提到想法.md'))?.links?.[0]?.link;
        return target && app.metadataCache.getFirstLinkpathDest(target, '第二大脑/笔记/提到想法.md')?.path === path;
      };
      await sbt.until(() => resolves(moved.path), 10000, 'the link to follow the note');
      document.querySelector('.notice .sb-undo').click();
      await sbt.until(() => app.vault.getAbstractFileByPath('第二大脑/收件箱/想法.md'), 5000, 'the undo');
      await sbt.until(() => resolves('第二大脑/收件箱/想法.md'), 10000, 'the link to follow it back');
      return 'project, link followed, and back';
    }`,
  },
  {
    name: 'batch-inbox-tasks',
    run: `async () => {
      // The board, after the calendar of an earlier step.
      await sbt.show('tasks', 'view:board', '.sb-board');
      await sbt.show('tasks', 'inbox', '.sb-board');
      [...sbt.page().querySelectorAll('.sb-page-bar .sb-button')].find((button) => button.textContent === '批量整理').click();
      await sbt.until(() => sbt.page()?.querySelector('.sb-batch-bar'), 3000, 'the selection');
      sbt.page().querySelector('.sb-batch-all input').click();
      await sbt.until(() => sbt.page().querySelector('.sb-batch-count')?.textContent === '已选 2 项', 3000, 'two selected');
      [...sbt.page().querySelectorAll('.sb-batch-actions .sb-button')].find((button) => button.textContent.startsWith('整理 2 个任务')).click();
      const dialog = await sbt.until(() => document.querySelector('.modal-container .sb-modal'), 3000, 'the dialog');
      [...dialog.querySelectorAll('button')].find((button) => button.textContent === '整理').click();
      await sbt.until(async () => (await sbt.read('第二大脑/任务.md')).includes('收件乙'), 5000, 'the tasks filed');
      const notice = await sbt.until(() => [...document.querySelectorAll('.notice')].find((item) => item.textContent.startsWith('已整理 2 项')), 3000, 'the notice');
      notice.querySelector('.sb-undo').click();
      await sbt.until(async () => (await sbt.read('第二大脑/收件箱/任务收件箱.md')).includes('收件乙'), 5000, 'the undo');
      return (await sbt.read('第二大脑/收件箱/任务收件箱.md')).trim().split('\\n').join(' / ');
    }`,
  },
  {
    name: 'bases',
    run: `async () => {
      // Bases is a core plugin of Obsidian 1.9 and later; the base made for the projects lists them.
      const bases = app.internalPlugins.getPluginById('bases');
      if (!bases) return 'no Bases in this Obsidian';
      if (!bases.enabled) await bases.enable(true);
      app.commands.executeCommandById('neurapress-secondbrain:create-bases');
      const file = await sbt.until(() => app.vault.getAbstractFileByPath('第二大脑/项目.base'), 5000, 'the base');
      const leaf = app.workspace.getLeaf('tab');
      await leaf.openFile(file, { active: true });
      await sbt.until(() => leaf.view?.getViewType() === 'bases' && leaf.view.containerEl.textContent.includes('发布'), 10000, 'the projects in the base');
      const text = leaf.view.containerEl.textContent;
      const shown = ['全部项目', '状态', '截止日期', '进行中'].filter((word) => text.includes(word));
      // Left open for the screenshot; the next step closes it.
      sbt.baseLeaf = leaf;
      return '发布 in the base, with ' + shown.join('、');
    }`,
  },
  {
    name: 'monthly-review',
    run: `async () => {
      sbt.baseLeaf?.detach();
      await sbt.show('review', 'month', '.sb-chart');
      // The chart in sight for the screenshot.
      sbt.page().querySelector('.sb-chart').scrollIntoView({ block: 'center' });
      const columns = sbt.page().querySelectorAll('.sb-chart-col').length;
      const bar = sbt.page().querySelector('.sb-chart-bar');
      if (!bar || bar.getBoundingClientRect().height < 10) throw new Error('no bar for the task done today');
      const accent = getComputedStyle(document.body).getPropertyValue('--interactive-accent').trim();
      return columns + ' columns, ' + getComputedStyle(bar).backgroundColor + ' (' + accent + ')';
    }`,
  },
  {
    name: 'change-projects-folder',
    run: `async () => {
      // A new projects folder typed in the settings: the plugin asks whether to move the notes, in the window the
      // settings are in, so the question is not hidden behind them. Left open for the screenshot.
      const tab = await sbt.settings();
      const row = [...tab.querySelectorAll('.setting-item')].find((item) =>
        item.querySelector('.setting-item-name')?.textContent === '项目' && item.querySelector('input[type="text"]'));
      const input = row.querySelector('input');
      input.value = '1-Projects';
      input.dispatchEvent(new Event('change'));
      const dialogIn = (doc) => [...doc.querySelectorAll('.modal-container')].find((item) => item.textContent.includes('移动已有的笔记'));
      const dialog = await sbt.until(() => dialogIn(tab.ownerDocument) || dialogIn(document), 5000, 'the question');
      if (dialog.ownerDocument !== tab.ownerDocument) throw new Error('the question is in the vault window, behind the settings');
      return dialog.querySelector('.modal-title')?.textContent;
    }`,
  },
  {
    name: 'move-projects-folder',
    run: `async () => {
      // The notes move after asking, Obsidian updates links to them, and the base of the projects moves beside the
      // folder with its path changed.
      const tab = app.setting.activeTab.containerEl;
      const dialog = [...tab.ownerDocument.querySelectorAll('.modal-container')].find((item) => item.textContent.includes('移动已有的笔记'));
      [...dialog.querySelectorAll('button')].find((button) => button.textContent === '移动').click();
      await sbt.until(() => app.vault.getAbstractFileByPath('1-Projects/发布.md'), 10000, 'the project to move');
      await sbt.closeSettings();
      // Obsidian writes the link anew in the vault's link format, e.g. the shortest one, pointing to the moved note.
      const link = await sbt.until(
        async () => {
          const text = await sbt.read('第二大脑/笔记/引用.md');
          const target = text.match(/\\[\\[([^\\]|#]+)/)?.[1];
          const resolved = target && app.metadataCache.getFirstLinkpathDest(target, '第二大脑/笔记/引用.md');
          return !text.includes('第二大脑/项目/') && resolved?.path === '1-Projects/发布.md' && text.trim();
        },
        10000,
        'the link to follow',
      );
      const base = await sbt.until(() => app.vault.getAbstractFileByPath('1-Projects.base'), 5000, 'the base to move');
      if (!(await sbt.read(base.path)).includes('1-Projects')) throw new Error('the base still looks in the old folder');
      return link;
    }`,
  },
  {
    name: 'moved-base',
    run: `async () => {
      const leaf = app.workspace.getLeaf('tab');
      await leaf.openFile(app.vault.getAbstractFileByPath('1-Projects.base'), { active: true });
      await sbt.until(() => leaf.view?.getViewType() === 'bases' && leaf.view.containerEl.textContent.includes('发布'), 10000, 'the project in the moved base');
      return 'the moved base lists 发布';
    }`,
  },
  {
    name: 'drag-to-tomorrow',
    run: `async () => {
      // Dragged with the mouse from the column without a date to tomorrow's: an undated task is planned for the day.
      await sbt.show('tasks', 'view:board', '.sb-board');
      await sbt.show('tasks', 'all', '.sb-board');
      return sbt.points(sbt.taskRow('订会议室'), sbt.page().querySelector('.sb-slot[data-date="${day(1)}"]'));
    }`,
    input: (devtools, { from, to }) => drag(devtools, from, to),
    check: `async () => {
      return sbt.until(
        async () => (await sbt.read('第二大脑/任务.md')).split('\\n').find((line) => line.includes('订会议室') && line.includes('${day(1)}')),
        5000,
        'the task planned for tomorrow',
      );
    }`,
  },
  {
    name: 'drag-in-calendar',
    run: `async () => {
      // In the calendar, from tomorrow to another day of its week: the due date moves.
      await sbt.show('tasks', 'view:calendar', '.sb-calendar');
      const cells = [...sbt.page().querySelectorAll('.sb-calendar-day')];
      const index = cells.findIndex((cell) => cell.dataset.date === '${day(1)}');
      // The day beside it, as the calendar may be wider than the pane.
      const target = cells[index % 7 ? index - 1 : index + 1];
      sbt.dropDate = target.dataset.date;
      const row = [...cells[index].querySelectorAll('.sb-task')].find((item) => item.textContent.includes('写提纲'));
      return sbt.points(row, target);
    }`,
    input: (devtools, { from, to }) => drag(devtools, from, to),
    check: `async () => {
      return sbt.until(
        async () => (await sbt.read('1-Projects/发布.md')).split('\\n').find((line) => line.includes('写提纲 📅 ' + sbt.dropDate)),
        5000,
        'the task due on ' + sbt.dropDate,
      );
    }`,
  },
  {
    name: 'drag-project-status',
    run: `async () => {
      // On the projects' board, from 进行中 to 计划中: the status changes, and the card stays in its new column.
      await sbt.show('projects', 'board', '.sb-kanban');
      const card = [...sbt.page().querySelectorAll('.sb-kanban-card')].find((item) => item.textContent.includes('发布'));
      return sbt.points(card, sbt.page().querySelector('.sb-kanban-column[data-column="计划中"]'));
    }`,
    input: (devtools, { from, to }) => drag(devtools, from, to),
    check: `async () => {
      const file = app.vault.getAbstractFileByPath('1-Projects/发布.md');
      await sbt.until(() => app.metadataCache.getFileCache(file)?.frontmatter?.status === '计划中', 5000, 'the status');
      // A redraw already due may draw the card where the note said it was, until the next one.
      await sbt.until(
        () =>
          [...sbt.page().querySelectorAll('.sb-kanban-card')]
            .find((item) => item.textContent.includes('发布'))
            ?.closest('.sb-kanban-column')?.dataset.column === '计划中',
        5000,
        'the card in 计划中',
      );
      return 'status 计划中, card in 计划中';
    }`,
  },
  {
    name: 'drag-past-the-edge',
    run: `async () => {
      // 已完成 is out of sight on a board wider than the pane: held at the pane's edge, the board scrolls, and the
      // card is dropped on the last column. A project done gets the day it was completed.
      await sbt.show('projects', 'board', '.sb-kanban');
      const board = sbt.page().querySelector('.sb-kanban');
      board.scrollLeft = 0;
      await sbt.wait(100);
      const done = sbt.page().querySelector('.sb-kanban-column[data-column="已完成"]');
      if (done.getBoundingClientRect().left < board.getBoundingClientRect().right) return 'the board fits the pane';
      const card = [...sbt.page().querySelectorAll('.sb-kanban-card')].find((item) => item.textContent.includes('发布'));
      const edge = board.getBoundingClientRect();
      return { from: sbt.center(card), to: [Math.round(edge.right - 8), sbt.center(card)[1]] };
    }`,
    // Held long enough for the board to scroll to its end on a busy machine too; past the end it stays put.
    input: (devtools, value) => value.from && drag(devtools, value.from, value.to, { hold: 4000 }),
    check: `async () => {
      const file = app.vault.getAbstractFileByPath('1-Projects/发布.md');
      const matter = await sbt
        .until(() => {
          const properties = app.metadataCache.getFileCache(file)?.frontmatter;
          return properties?.status === '已完成' && properties;
        }, 5000, 'the project done')
        .catch(() => {
          const board = sbt.page().querySelector('.sb-kanban');
          const card = [...sbt.page().querySelectorAll('.sb-kanban-card')].find((item) => item.textContent.includes('发布'));
          throw new Error(JSON.stringify({
            status: app.metadataCache.getFileCache(file)?.frontmatter?.status,
            column: card?.closest('.sb-kanban-column')?.dataset.column,
            scrolled: board && [board.scrollLeft, board.scrollWidth - board.clientWidth],
          }));
        });
      if (matter.completed !== '${today}') throw new Error('completed ' + matter.completed);
      return 'scrolled to 已完成, completed ' + matter.completed;
    }`,
  },
  {
    name: 'drag-timeline',
    run: `async () => {
      // On the timeline, the bar dragged to the right: start and deadline move by the same days, and the note does
      // not open as if the bar were clicked.
      await app.vault.create('1-Projects/排期.md', '---\\nstatus: 进行中\\ncreated: ${day(-3)}\\ndeadline: ${day(4)}\\n---\\n');
      await sbt.show('projects', 'timeline', '.sb-timeline-block');
      const block = await sbt.until(() => sbt.page().querySelector('.sb-timeline-block[aria-label*="排期："]'), 5000, 'the bar');
      block.scrollIntoView({ block: 'nearest' });
      sbt.openTabs = app.workspace.getLeavesOfType('markdown').length;
      return { from: sbt.center(block), to: sbt.center(block, 80) };
    }`,
    input: (devtools, { from, to }) => drag(devtools, from, to),
    check: `async () => {
      const file = app.vault.getAbstractFileByPath('1-Projects/排期.md');
      const dates = await sbt.until(() => {
        const matter = app.metadataCache.getFileCache(file)?.frontmatter;
        return matter?.created !== '${day(-3)}' && matter;
      }, 5000, 'the dates to move');
      const shift = (from, to) => Math.round((new Date(to) - new Date(from)) / 86400000);
      const days = [shift('${day(-3)}', dates.created), shift('${day(4)}', dates.deadline)];
      if (days[0] <= 0 || days[0] !== days[1]) throw new Error('moved by ' + days.join(' and ') + ' days');
      await sbt.wait(300);
      if (app.workspace.getLeavesOfType('markdown').length !== sbt.openTabs) throw new Error('the drag opened the note');
      sbt.period = dates;
      return dates.created + ' → ' + dates.deadline + ', ' + days[0] + ' days later';
    }`,
  },
  {
    name: 'resize-timeline',
    run: `async () => {
      // The bar's right edge dragged to the left: only the deadline moves.
      await sbt.show('projects', 'timeline', '.sb-timeline-block');
      const block = sbt.page().querySelector('.sb-timeline-block[aria-label*="排期："]');
      block.scrollIntoView({ block: 'nearest' });
      const edge = block.querySelector('[data-edge="end"]');
      return { from: sbt.center(edge), to: sbt.center(edge, -30) };
    }`,
    input: (devtools, { from, to }) => drag(devtools, from, to),
    check: `async () => {
      const file = app.vault.getAbstractFileByPath('1-Projects/排期.md');
      const dates = await sbt.until(() => {
        const matter = app.metadataCache.getFileCache(file)?.frontmatter;
        return matter?.deadline < sbt.period.deadline && matter;
      }, 5000, 'the deadline to move');
      if (dates.created !== sbt.period.created) throw new Error('the start moved to ' + dates.created);
      return dates.created + ' → ' + dates.deadline;
    }`,
  },
  {
    name: 'obsidian-uri',
    run: `async () => {
      // Links reach Obsidian's main process on macOS as open-url, sent here from inside this copy of Obsidian; sent
      // through the system, they would reach the one in use. Windows hands them over as the arguments of another start,
      // which only Obsidian for Windows listens to.
      const main = window.electron.remote.app;
      const link = (query) => 'obsidian://secondbrain?vault=' + encodeURIComponent(app.vault.getName()) + '&' + query;
      main.emit('open-url', { preventDefault() {} }, link('text=' + encodeURIComponent('链接里的任务 & 符号') + '&due=' + encodeURIComponent('明天')));
      const task = await sbt.until(
        async () => (await sbt.read('第二大脑/收件箱/任务收件箱.md')).split('\\n').find((line) => line.includes('链接里的任务 & 符号')),
        5000,
        'the task from open-url',
      );
      if (!task.includes('${day(1)}')) throw new Error('without tomorrow: ' + task);
      const address = 'https://example.com/a?b=1&c=中文#x';
      main.emit('open-url', { preventDefault() {} }, link('url=' + encodeURIComponent(address) + '&title=' + encodeURIComponent('分享的网页')));
      const note = await sbt.until(() => app.vault.getAbstractFileByPath('第二大脑/收件箱/分享的网页.md'), 5000, 'the shared page');
      const source = await sbt.until(() => app.metadataCache.getFileCache(note)?.frontmatter?.source, 5000, 'its source');
      if (source !== address) throw new Error('source ' + source);
      main.emit('open-url', { preventDefault() {} }, link('page=tasks&state=today'));
      await sbt.until(() => JSON.stringify(sbt.view()?.getState()).includes('"today"'), 5000, 'My Day from a link');
      return task.trim() + '; 分享的网页 with its address; My Day opened';
    }`,
  },
  {
    name: 'web-clipper',
    run: `async () => {
      // The template copied for Web Clipper's Import, read back from the clipboard, which then holds again what it held.
      const { clipboard } = require('electron');
      const kept = { text: clipboard.readText(), html: clipboard.readHTML(), image: clipboard.readImage() };
      let template;
      try {
        clipboard.writeText('');
        app.commands.executeCommandById('neurapress-secondbrain:copy-web-clipper-template');
        template = JSON.parse(await sbt.until(() => clipboard.readText(), 5000, 'the template'));
      } finally {
        clipboard.write({ text: kept.text, html: kept.html, ...(kept.image.isEmpty() ? {} : { image: kept.image }) });
      }
      // A page clipped with it: Web Clipper fills the properties and writes the note where the template says.
      const values = { url: 'https://example.com/post?id=1', author: '某作者', description: '一篇文章' };
      const fill = (value) => value
        .replace('{{url}}', values.url).replace('{{author}}', values.author).replace('{{description}}', values.description)
        .replace(/\\{\\{published[^}]*\\}\\}/, '2026-10-01').replace(/\\{\\{date[^}]*\\}\\}/, '${today}');
      const matter = template.properties.map((property) => property.name + ': ' + JSON.stringify(fill(property.value))).join('\\n');
      const path = template.path + '/' + '剪藏的文章.md';
      await app.vault.create(path, '---\\n' + matter + '\\n---\\n正文\\n');
      // In the inbox like any captured idea, and filed as a note it keeps its type and address.
      await sbt.show('home', undefined, '[data-section="inbox"] .sb-note');
      const row = await sbt.until(
        () => [...sbt.page().querySelectorAll('[data-section="inbox"] .sb-note')].find((item) => item.textContent.includes('剪藏的文章')),
        5000,
        'the clipped page in the inbox',
      );
      [...row.querySelectorAll('.sb-button')].find((button) => button.getAttribute('aria-label') === '整理').click();
      const dialog = await sbt.until(() => document.querySelector('.modal-container .sb-modal'), 3000, 'the dialog');
      [...dialog.querySelectorAll('button')].find((button) => button.textContent === '整理到笔记库').click();
      const filed = await sbt.until(() => app.vault.getAbstractFileByPath('第二大脑/笔记/剪藏的文章.md'), 5000, 'the note filed');
      const properties = await sbt.until(() => app.metadataCache.getFileCache(filed)?.frontmatter, 5000, 'its properties');
      if (properties.type !== '网页剪藏' || properties.source !== values.url) throw new Error(JSON.stringify(properties));
      return template.name + ' → ' + template.path + '; filed as ' + properties.type + ' from ' + properties.source;
    }`,
  },
  {
    name: 'chart-contrast',
    run: `async () => {
      // The review chart's bars stay 3:1 or more on their surface with accent colors close to it: pale ones in the
      // light theme, dark ones in the dark theme, and the most saturated.
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      const rgb = (color) => {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const luminance = (color) => {
        const [r, g, b] = rgb(color).map((value) => (value /= 255) <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const ratio = (a, b) => {
        const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (high + 0.05) / (low + 0.05);
      };
      const surface = (element) => {
        for (; element; element = element.parentElement) {
          const color = getComputedStyle(element).backgroundColor;
          if (rgb(color).some((value) => value) || !/rgba?\\(0, 0, 0, 0\\)|transparent/.test(color)) return color;
        }
      };
      const results = [];
      try {
        for (const [theme, accents] of [
          ['moonstone', ['', '#ffd400', '#00ffcc', '#88ff00', '#ffffff']],
          ['obsidian', ['', '#0000ff', '#8800ff', '#000000', '#2b2b2b']],
        ])
          for (const accent of accents) {
            app.changeTheme(theme);
            app.setAccentColor(accent);
            await sbt.show('review', 'month', '.sb-chart-bar');
            const bar = sbt.page().querySelector('.sb-chart-bar');
            const contrast = ratio(getComputedStyle(bar).backgroundColor, surface(bar.parentElement));
            results.push(theme + ' ' + (accent || 'default') + ' ' + contrast.toFixed(2));
            if (contrast < 3) throw new Error('bars at ' + results.at(-1));
          }
      } finally {
        app.changeTheme('obsidian');
        app.setAccentColor('');
      }
      return results.join(', ');
    }`,
  },
  {
    name: 'capture-repeat-priority-time',
    run: `async () => {
      // One line of quick capture with a rule, a priority and a time: the bar says what it read before saving.
      await sbt.show('home', undefined, '.sb-home');
      const input = sbt.view().contentEl.querySelector('.sb-capture-input');
      input.focus();
      input.value = '每周五 下午4点 写周报 !高';
      input.dispatchEvent(new Event('input'));
      const hint = sbt.view().contentEl.querySelector('.sb-capture-hint').textContent;
      if (!hint.includes('🔁') || !hint.includes('⏫')) throw new Error('hint: ' + hint);
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      const line = await sbt.until(
        async () => (await sbt.read('第二大脑/收件箱/任务收件箱.md')).split('\\n').find((text) => text.includes('写周报')),
        5000,
        'the captured task',
      );
      if (!/^- \\[ \\] 下午4点 写周报 \\(@\\d{4}-\\d{2}-\\d{2} 16:00\\) ⏫ 🔁 每周五 📅 \\d{4}-\\d{2}-\\d{2}$/.test(line))
        throw new Error('written as ' + line);
      return hint + ' → ' + line;
    }`,
  },
  {
    name: 'reminder-notice',
    run: `async () => {
      // A reminder whose time came a minute ago: a notice with Done, Snooze and Open.
      const pad = (value) => String(value).padStart(2, '0');
      const at = new Date(Date.now() - 60 * 1000);
      const stamp = at.getFullYear() + '-' + pad(at.getMonth() + 1) + '-' + pad(at.getDate()) + ' ' + pad(at.getHours()) + ':' + pad(at.getMinutes());
      const path = '第二大脑/任务.md';
      await app.vault.modify(app.vault.getAbstractFileByPath(path), (await sbt.read(path)) + '- [ ] 打电话给王老师 (@' + stamp + ')\\n- [ ] 寄快递 (@' + stamp + ')\\n');
      const notices = await sbt.until(
        () => {
          const found = [...document.querySelectorAll('.notice')].filter((item) => item.textContent.includes('⏰'));
          return found.length === 2 && found;
        },
        10000,
        'two reminders',
      );
      const buttons = [...notices[0].querySelectorAll('button')].map((button) => button.textContent);
      if (buttons.join('|') !== '完成|10 分钟后再提醒|打开') throw new Error('buttons ' + buttons.join('|'));
      // Notices slide in; the screenshot waits until they are in place, then checks they are on screen.
      await Promise.all(notices.flatMap((item) => item.getAnimations({ subtree: true }).map((animation) => animation.finished)));
      await sbt.wait(400);
      for (const item of notices) {
        const box = item.getBoundingClientRect();
        if (box.right > innerWidth + 1 || box.left < 0) throw new Error('a reminder is off screen: ' + JSON.stringify(box));
      }
      return notices.map((item) => item.querySelector('.sb-reminder-title').textContent).join('、') + '; ' + buttons.join(' / ');
    }`,
  },
  {
    name: 'reminder-snooze-and-done',
    run: `async () => {
      // Reminders only, not the notices that offer to undo what their buttons did.
      const notice = (text) =>
        [...document.querySelectorAll('.notice')].find((item) => item.querySelector('.sb-reminder-title')?.textContent.includes(text));
      const press = (text, label) => [...notice(text).querySelectorAll('button')].find((button) => button.textContent === label).click();
      const path = '第二大脑/任务.md';
      press('打电话给王老师', '10 分钟后再提醒');
      const snoozed = await sbt.until(
        async () => (await sbt.read(path)).split('\\n').find((line) => line.includes('打电话给王老师') && !line.includes(sbt.stamp ?? '@x')),
        5000,
        'the reminder moved on',
      );
      const [, time] = /\\(@\\S+ (\\d{2}:\\d{2})\\)/.exec(snoozed);
      const minutes = (text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));
      const now = new Date();
      const later = (minutes(time) - (now.getHours() * 60 + now.getMinutes()) + 1440) % 1440;
      if (later < 9 || later > 10) throw new Error('snoozed to ' + time);
      press('寄快递', '完成');
      await sbt.until(async () => (await sbt.read(path)).includes('- [x] 寄快递'), 5000, 'the task done');
      // Shown once: a check now brings neither back.
      await app.plugins.plugins['neurapress-secondbrain'].reminders.check();
      await sbt.wait(300);
      if (notice('寄快递') || notice('打电话给王老师')) throw new Error('a reminder came again');
      return 'snoozed to ' + time + ', 寄快递 done';
    }`,
  },
  {
    name: 'accessibility-in-obsidian',
    run: `async () => {
      // axe-core on the pages as Obsidian draws them, in its dark and light themes: WCAG 2.1 A and AA, colour
      // contrast too, which the browser checks leave to this run.
      if (!window.axe) window.eval(require('fs').readFileSync(${JSON.stringify(AXE)}, 'utf8'));
      const problems = [];
      const pages = [
        ['home', undefined, '.sb-home'],
        ['tasks', 'view:board', '.sb-board'],
        ['tasks', 'view:calendar', '.sb-calendar'],
        ['projects', 'board', '.sb-kanban'],
        ['projects', 'timeline', '.sb-timeline-block'],
        ['goals', undefined, '*'],
        ['people', undefined, '*'],
        ['review', 'month', '.sb-chart'],
      ];
      try {
        for (const theme of ['obsidian', 'moonstone']) {
          app.changeTheme(theme);
          for (const [page, state, selector] of pages) {
            await sbt.show(page, state, selector);
            await sbt.wait(200);
            const { violations } = await axe.run(sbt.view().contentEl, {
              runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
            });
            for (const violation of violations)
              problems.push(
                [theme, page, violation.id, violation.nodes.length].join(' ') +
                  ': ' +
                  violation.nodes
                    .slice(0, 3)
                    .map((node) => node.target.join(' ') + ' — ' + (node.any[0]?.message ?? node.failureSummary))
                    .join(' | '),
              );
          }
        }
      } finally {
        app.changeTheme('obsidian');
      }
      if (problems.length) throw new Error(problems.join('\\n'));
      return pages.length + ' pages in 2 themes, no problems';
    }`,
  },
  {
    name: 'keyboard-and-screen-reader',
    run: `async () => {
      // From the capture field at the top of the home page, Tab through the dashboard as a person does.
      await sbt.show('home', undefined, '.sb-home');
      await sbt.activate();
      sbt.view().contentEl.querySelector('.sb-capture-input').focus();
      return 'from the capture field';
    }`,
    input: async (devtools) => {
      const stops = await tabWalk(
        devtools,
        '.workspace-leaf-content[data-type="secondbrain-dashboard"]',
        80,
      );
      await devtools.evaluate(`() => { window.sbtStops = ${JSON.stringify(stops)}; }`);
    },
    check: `async () => {
      // At each stop a screen reader says a role and a name, the focus can be seen, and it moves down the page.
      const stops = window.sbtStops;
      const at = (stop, index) => index + ' ' + stop.tag + '.' + stop.className + ' "' + stop.name + '"';
      const problems = [];
      stops.forEach((stop, index) => {
        if (!stop.name.trim()) problems.push('no name: ' + at(stop, index));
        if (['', 'generic', 'none', 'GenericContainer'].includes(stop.role)) problems.push('no role: ' + at(stop, index));
        if (!stop.ring) problems.push('focus not seen: ' + at(stop, index));
        if (!stop.shown) problems.push('not on screen: ' + at(stop, index));
      });
      if (stops.length < 20) problems.push('only ' + stops.length + ' stops');
      if (problems.length) throw new Error(problems.join('\\n'));
      const roles = {};
      for (const stop of stops) roles[stop.role] = (roles[stop.role] ?? 0) + 1;
      return stops.length + ' stops (' + Object.entries(roles).map(([role, count]) => role + ' ' + count).join(', ') + '), from ' +
        stops.slice(0, 5).map((stop) => stop.role + ' "' + stop.name + '"').join(' → ');
    }`,
  },
  {
    name: 'dashboard-in-own-window',
    run: `async () => {
      // The dashboard dragged out into a window of its own: its menus, dialogs and redraws stay in that window.
      app.workspace.moveLeafToPopout(sbt.view().leaf);
      const doc = await sbt.until(() => sbt.view()?.contentEl.ownerDocument !== document && sbt.view().contentEl.ownerDocument, 5000, 'the window');
      const win = doc.defaultView;
      sbt.popout = doc;
      await sbt.until(() => sbt.page(), 5000, 'the page');
      sbt.view().show('tasks', 'all');
      await sbt.until(() => sbt.taskRow('写提纲'), 5000, 'the tasks');
      const where = (selector) => (doc.querySelector(selector) ? 'own window' : document.querySelector(selector) ? 'vault window' : 'nowhere');
      const results = [];
      // The menu key on a task, as in the main window.
      sbt.taskRow('写提纲').querySelector('.sb-task-check').focus();
      doc.activeElement.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }));
      await sbt.until(() => where('.menu') !== 'nowhere', 3000, 'the menu');
      results.push('menu: ' + where('.menu'));
      if (where('.menu') !== 'own window') throw new Error(results.join(', '));
      // Closed with Escape, as a person would, or else by a click elsewhere in that window.
      for (const close of [
        () => (doc.activeElement ?? doc.body).dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, view: win })),
        () => doc.body.dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true, view: win })),
      ]) {
        if (where('.menu') === 'nowhere') break;
        close();
        await sbt.wait(300);
      }
      if (where('.menu') !== 'nowhere') throw new Error('the menu stays open');
      // The date picker of a task's date.
      sbt.taskRow('写提纲').querySelector('.sb-chip.is-date').click();
      await sbt.until(() => where('.modal-container') !== 'nowhere', 3000, 'the dialog');
      results.push('dialog: ' + where('.modal-container'));
      if (where('.modal-container') !== 'own window') throw new Error(results.join(', '));
      (doc.activeElement ?? doc.body).dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, view: win }));
      await sbt.until(() => where('.modal-container') === 'nowhere', 3000, 'the dialog to close');
      // A task added in the vault shows in the window.
      const path = '第二大脑/任务.md';
      await app.vault.modify(app.vault.getAbstractFileByPath(path), (await sbt.read(path)) + '- [ ] 新窗口里看到的任务\\n');
      await sbt.until(() => sbt.taskRow('新窗口里看到的任务'), 5000, 'the redraw');
      results.push('redrawn');
      return results.join(', ');
    }`,
  },
];
