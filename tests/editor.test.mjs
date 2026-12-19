import assert from 'node:assert/strict';
import test from 'node:test';
import { createFakeApp, TAbstractFile, TFile, TFolder } from './helpers/fakeObsidian.mjs';
import { loadSource } from './helpers/load.mjs';

// Dialogs and notices are recorded instead of shown; a view saves the note it shows.
const opened = [];
const notices = [];
class Modal {
  constructor(app) {
    this.app = app;
  }
  open() {
    opened.push(this);
  }
  close() {}
}
class MarkdownView {
  constructor(file) {
    this.file = file;
    this.saves = 0;
  }
  async save() {
    this.saves++;
  }
}
const obsidian = {
  TFile,
  TFolder,
  TAbstractFile,
  Modal,
  Setting: class {},
  FuzzySuggestModal: Modal,
  MarkdownView,
  Notice: class {
    constructor(message) {
      notices.push(message);
    }
  },
};
const source = loadSource(
  `
  export { COMMANDS, TASK_LINE_ACTIONS } from './src/commands';
  export { FILE_MENU_ACTIONS, registerMenus } from './src/menus';
  export { EditorWorkflows } from './src/workflows/editor';
  export { createSecondBrain } from './src/brain';
  export { defaultSettings } from './src/settings';
  export { setLanguage } from './src/i18n';
`,
  obsidian,
);

/** An editor holding these lines, with the cursor on one of them. */
function fakeEditor(lines, cursor = 0) {
  return {
    lines,
    getCursor: () => ({ line: cursor, ch: 0 }),
    getLine: (index) => lines[index],
    setLine: (index, text) => {
      lines[index] = text;
    },
    lineCount: () => lines.length,
    transaction({ changes }) {
      for (const change of changes) lines[change.from.line] = change.text;
    },
  };
}

async function setup(files = {}) {
  const fake = createFakeApp(files);
  await fake.seed();
  const settings = source.defaultSettings('zh');
  const brain = source.createSecondBrain(fake.app, () => settings, {
    clock: () => new Date(2026, 9, 27, 9),
  });
  const handed = [];
  const editor = new source.EditorWorkflows(
    { app: fake.app, brain },
    {
      moveTask: (task) => handed.push(['move', task.description]),
      pickDependency: async (task) => void handed.push(['wait', task.description]),
    },
  );
  const host = { app: fake.app, brain, workflows: { editor } };
  return { fake, brain, settings, host, handed };
}

const command = (id) => source.COMMANDS.find((spec) => spec.id === id);

test('the editor command resumes a parked task when adding it to My Day', async () => {
  const { host } = await setup();
  const editor = fakeEditor(['> - [ ] 搁置 #某天 ⏳ 2026-10-27']);
  assert.equal(command('toggle-my-day').editor(host, editor, false), true);
  assert.equal(editor.lines[0], '> - [ ] 搁置 ⏳ 2026-10-27');
  assert.equal(command('toggle-my-day').editor(host, editor, false), true);
  assert.equal(editor.lines[0], '> - [ ] 搁置', 'taken out of My Day again');
});

test('commands on the task under the cursor are offered on task lines only', async () => {
  const { host } = await setup();
  const plain = fakeEditor(['普通文字', '- 列表项']);
  for (const action of source.TASK_LINE_ACTIONS)
    assert.equal(command(action.id).editor(host, plain, true), false, action.id);
  const task = fakeEditor(['- [ ] 写稿']);
  for (const action of source.TASK_LINE_ACTIONS)
    assert.equal(command(action.id).editor(host, task, true), true, action.id);
  assert.equal(task.lines[0], '- [ ] 写稿', 'checking changes nothing');
});

test('the due date and the start of the task under the cursor are picked in a dialog, or typed', async () => {
  const { host } = await setup();
  const editor = fakeEditor(['# 计划', '- [ ] 写稿 #某天 ^w1'], 1);
  opened.length = 0;
  command('set-due-date').editor(host, editor, false);
  const [due] = opened;
  assert.equal(due.title, '截止日期');
  assert.equal(await due.onPick('2026-11-05'), true);
  assert.equal(editor.lines[1], '- [ ] 写稿 📅 2026-11-05 ^w1', 'a parked task is resumed');

  command('defer-task').editor(host, editor, false);
  const start = opened[1];
  assert.equal(start.title, '推迟到');
  editor.lines[1] += ' 改过';
  notices.length = 0;
  assert.equal(await start.onPick('2026-11-02'), false, 'the line changed meanwhile');
  assert.deepEqual(notices, ['任务已在笔记中被修改，请刷新后重试']);
  editor.lines[1] = '- [ ] 写稿 📅 2026-11-05 ^w1';
  command('defer-task').editor(host, editor, false);
  assert.equal(await opened[2].onPick('2026-11-02'), true);
  assert.equal(editor.lines[1], '- [ ] 写稿 📅 2026-11-05 🛫 2026-11-02 ^w1');
  assert.equal(await opened[2].onPick(null), false, 'the line has changed since the dialog opened');
});

test('a task tree under the cursor is parked for someday and resumed in one step', async () => {
  const { host } = await setup();
  const editor = fakeEditor([
    '- [ ] 搬家 📅 2026-11-20',
    '    - [ ] 找房',
    '    - 备注',
    '        - [x] 看房',
    '- [ ] 无关',
  ]);
  command('toggle-someday').editor(host, editor, false);
  assert.deepEqual(editor.lines, [
    '- [ ] 搬家 #某天 📅 2026-11-20',
    '    - [ ] 找房 #某天',
    '    - 备注',
    '        - [x] 看房 #某天',
    '- [ ] 无关',
  ]);
  command('toggle-someday').editor(host, editor, false);
  assert.equal(editor.lines[0], '- [ ] 搬家 📅 2026-11-20');
  assert.equal(editor.lines[3], '        - [x] 看房');
});

test('moving the task under the cursor or making it wait saves the note and hands over the task', async () => {
  const path = '第二大脑/项目/发布.md';
  const { fake, host, handed } = await setup({
    [path]: '---\nstatus: 进行中\n---\n## 任务\n\n- [ ] 写提纲\n- [ ] 联系设计\n',
  });
  const view = new MarkdownView(fake.file(path));
  const lines = fake.file(path).content.split('\n');
  // An editor that has not saved its line yet, e.g. one embedded in another note, moves nothing.
  const unsaved = [...lines];
  unsaved[6] = '- [ ] 联系设计 改过';
  notices.length = 0;
  source.TASK_LINE_ACTIONS.find((action) => action.id === 'move-task-to-project').run(
    host,
    fakeEditor(unsaved, 6),
    6,
    view,
  );
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(notices, ['笔记还没有保存这一行，请稍后再试。']);
  assert.deepEqual(handed, []);
  source.TASK_LINE_ACTIONS.find((action) => action.id === 'move-task-to-project').run(
    host,
    fakeEditor(lines, 6),
    6,
    view,
  );
  await new Promise((resolve) => setTimeout(resolve, 10));
  source.TASK_LINE_ACTIONS.find((action) => action.id === 'add-task-dependency').run(
    host,
    fakeEditor(lines, 5),
    5,
    view,
  );
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(handed, [
    ['move', '联系设计'],
    ['wait', '写提纲'],
  ]);
  assert.equal(view.saves, 3);
  notices.length = 0;
  source.TASK_LINE_ACTIONS.find((action) => action.id === 'move-task-to-project').run(
    host,
    fakeEditor(lines, 3),
    3,
    view,
  );
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(notices, ['光标所在行不是第二大脑中的任务。']);
});

test('the menus of notes and task lines offer the brain’s actions', async () => {
  const { fake, brain } = await setup({
    '第二大脑/项目/发布.md': '---\nstatus: 进行中\n---\n',
    '第二大脑/收件箱/想法.md': '想法',
    '第二大脑/归档/领域/旧领域.md': '---\narchived: 2026-10-01\n---\n',
    '其他/随笔.md': '随笔',
  });
  const handlers = {};
  const calls = [];
  const host = {
    app: { ...fake.app, workspace: { on: (name, handler) => (handlers[name] = handler) } },
    brain,
    workflows: {
      openDashboard: async (...args) => void calls.push(['open', ...args]),
      archive: async (file) => void calls.push(['archive', file.path]),
      editor: { toggleMyDay: (_editor, line) => calls.push(['my-day', line]) },
    },
    registerEvent: () => {},
  };
  source.registerMenus(host);
  const menuOf = (open) => {
    const items = [];
    const menu = {
      addItem(build) {
        const item = {
          setTitle(title) {
            this.title = title;
            return this;
          },
          setIcon() {
            return this;
          },
          setSection(section) {
            this.section = section;
            return this;
          },
          onClick(callback) {
            this.click = callback;
            return this;
          },
        };
        build(item);
        items.push(item);
        return menu;
      },
    };
    open(menu);
    return items;
  };
  const fileMenu = (path) => menuOf((menu) => handlers['file-menu'](menu, fake.file(path)));
  const titles = (items) => items.map((item) => item.title);
  assert.deepEqual(titles(fileMenu('第二大脑/项目/发布.md')), ['在第二大脑中查看', '归档']);
  assert.deepEqual(titles(fileMenu('第二大脑/收件箱/想法.md')), ['整理…']);
  assert.deepEqual(titles(fileMenu('第二大脑/归档/领域/旧领域.md')), ['从归档恢复']);
  assert.deepEqual(titles(fileMenu('其他/随笔.md')), []);
  assert.deepEqual(
    titles(menuOf((menu) => handlers['file-menu'](menu, new TFolder('第二大脑')))),
    [],
  );
  const [show, archive] = fileMenu('第二大脑/项目/发布.md');
  show.click();
  archive.click();
  assert.deepEqual(calls, [
    ['open', 'projects', '第二大脑/项目/发布.md'],
    ['archive', '第二大脑/项目/发布.md'],
  ]);

  const editorMenu = (lines, cursor) =>
    menuOf((menu) => handlers['editor-menu'](menu, fakeEditor(lines, cursor), {}));
  assert.deepEqual(editorMenu(['普通文字'], 0), []);
  const items = editorMenu(['标题', '- [ ] 写稿 ⏳ 2026-10-27'], 1);
  assert.deepEqual(titles(items), [
    '移出我的一天',
    '选择截止日期…',
    '推迟到…',
    '重复…',
    '留到某天',
    '移动到项目…',
    '设置前置任务…',
  ]);
  assert.ok(items.every((item) => item.section === 'secondbrain'));
  items[0].click();
  assert.deepEqual(calls.at(-1), ['my-day', 1]);
});
