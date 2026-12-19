import assert from 'node:assert/strict';
import test from 'node:test';
import { createFakeApp, TAbstractFile, TFile, TFolder } from './helpers/fakeObsidian.mjs';
import { loadSource } from './helpers/load.mjs';

const { createSecondBrain, defaultSettings, folderSetting } = loadSource(
  `export { createSecondBrain } from './src/brain';
   export { defaultSettings, folderSetting } from './src/settings';`,
  { TFile, TFolder, TAbstractFile },
);

async function setup(files = {}) {
  const fake = createFakeApp(files);
  await fake.seed();
  const settings = defaultSettings('zh');
  let saves = 0;
  const brain = createSecondBrain(fake.app, () => settings, {
    save: async () => {
      saves++;
    },
  });
  /** What the settings tab does: change the setting, then move what the old place held. */
  const change = async (key, value) => {
    const from = settings[key];
    settings[key] = value;
    const count = brain.migration.filesToMove(key, from, value);
    return [count, await brain.migration.move(key, from, value)];
  };
  return { fake, brain, settings, change, saves: () => saves };
}

const paths = (fake, prefix) =>
  [...fake.entries.values()]
    .filter((entry) => entry instanceof TFile && entry.path.startsWith(prefix))
    .map((entry) => entry.path)
    .sort();

test('a renamed kind folder moves at once, and its archived items keep an archive subfolder named after it', async () => {
  const { fake, brain, change } = await setup({
    '第二大脑/项目/发布.md': '---\nstatus: 进行中\n---\n',
    '第二大脑/项目/附件/图.png': 'png',
    '第二大脑/归档/项目/旧项目.md': '---\nstatus: 已完成\narchived: 2026-10-01\n---\n',
    '第二大脑/归档/领域/旧领域.md': '',
  });
  assert.deepEqual(await change('projectsFolder', '1-Projects'), [3, 3]);
  assert.deepEqual(paths(fake, ''), [
    '1-Projects/发布.md',
    '1-Projects/附件/图.png',
    '第二大脑/归档/1-Projects/旧项目.md',
    '第二大脑/归档/领域/旧领域.md',
  ]);
  assert.deepEqual(
    brain.catalog.projects().map((project) => project.file.basename),
    ['发布'],
  );
  assert.deepEqual(
    brain.catalog.projects(true).map((project) => project.file.basename),
    ['旧项目'],
  );
  assert.equal(brain.archiver.canRestore(fake.file('第二大脑/归档/1-Projects/旧项目.md')), true);
});

test('moving into an existing folder keeps subfolders and gives clashing names a number, ignoring case', async () => {
  const { fake, change } = await setup({
    '第二大脑/笔记/Plan.md': '新',
    '第二大脑/笔记/读书/原则.md': '新',
    'Notes/plan.md': '已有',
    'Notes/读书/原则.md': '已有',
  });
  assert.deepEqual(await change('notesFolder', 'Notes'), [2, 2]);
  assert.deepEqual(paths(fake, 'Notes'), [
    'Notes/Plan 2.md',
    'Notes/plan.md',
    'Notes/读书/原则 2.md',
    'Notes/读书/原则.md',
  ]);
  assert.equal(fake.file('Notes/plan.md').content, '已有');
});

test('settings inside a moved folder follow it, so the inbox task list stays the inbox task list', async () => {
  const { fake, brain, settings, change, saves } = await setup({
    '第二大脑/收件箱/任务收件箱.md': '- [ ] 待整理\n',
    '第二大脑/收件箱/想法.md': '想法',
  });
  settings.templates = { note: '第二大脑/收件箱/模板/笔记.md' };
  settings.excludedFolders = ['第二大脑/收件箱/模板', '其他'];
  assert.deepEqual(await change('inboxFolder', folderSetting('0-Inbox\\', '')), [2, 2]);
  assert.deepEqual(
    [
      settings.inboxFolder,
      settings.inboxTaskFile,
      settings.templates.note,
      settings.excludedFolders,
    ],
    ['0-Inbox', '0-Inbox/任务收件箱.md', ['0-Inbox/模板/笔记.md'], ['0-Inbox/模板', '其他']],
  );
  assert.equal(saves(), 1);
  brain.tasks.invalidate();
  const [task] = await brain.tasks.all();
  assert.deepEqual([task.file.path, task.sourceKind], ['0-Inbox/任务收件箱.md', 'inbox']);
  assert.deepEqual(
    brain.catalog.inboxNotes().map((file) => file.path),
    ['0-Inbox/想法.md'],
  );
  assert.equal(fake.file('0-Inbox/想法.md').content, '想法');
});

test('a new folder inside the old one takes the other files, and settings already inside it stay', async () => {
  const { fake, settings, change } = await setup({
    '第二大脑/笔记/a.md': '',
    '第二大脑/笔记/已整理/b.md': '',
  });
  settings.goalsFolder = '第二大脑/笔记/已整理/目标';
  assert.deepEqual(await change('notesFolder', '第二大脑/笔记/已整理'), [1, 1]);
  assert.deepEqual(paths(fake, '第二大脑'), [
    '第二大脑/笔记/已整理/a.md',
    '第二大脑/笔记/已整理/b.md',
  ]);
  assert.equal(settings.goalsFolder, '第二大脑/笔记/已整理/目标');
});

test('a file setting moves its note to a free path only, and Windows file locks are reported', async () => {
  const { fake, brain, change } = await setup({
    '第二大脑/任务.md': '- [ ] 清单任务\n',
    'Tasks/Taken.md': '已有',
  });
  assert.equal(brain.migration.filesToMove('taskFile', '第二大脑/任务.md', 'Tasks/Taken.md'), 0);
  await assert.rejects(
    brain.migration.move('taskFile', '第二大脑/任务.md', 'Tasks/Taken.md'),
    /「Tasks\/Taken.md」已存在/,
  );
  assert.deepEqual(await change('taskFile', 'Tasks/清单.md'), [1, 1]);
  assert.equal(fake.file('Tasks/清单.md').content, '- [ ] 清单任务\n');
  assert.equal(
    brain.migration.filesToMove('taskFile', '第二大脑/任务.md', 'Tasks/别处.md'),
    0,
    'nothing is left at the old path',
  );

  const locked = await setup({ '第二大脑/项目/发布.md': '' });
  locked.fake.app.fileManager.renameFile = async () => {
    throw Object.assign(new Error('busy'), { code: 'EBUSY' });
  };
  await assert.rejects(locked.change('projectsFolder', '1-Projects'), /「项目」正被其他程序占用/);
  assert.ok(locked.fake.file('第二大脑/项目/发布.md'));
});

test('the base beside a moved folder moves along and filters where the notes went', async () => {
  const { fake, brain, change } = await setup({
    '第二大脑/项目/发布.md': '---\nstatus: 进行中\n---\n',
    '第二大脑/笔记/a.md': '',
  });
  await brain.bases.create();
  const notesBase = fake.file('第二大脑/笔记.base').content;
  assert.deepEqual(await change('projectsFolder', '1-Projects'), [1, 1]);
  assert.equal(fake.file('第二大脑/项目.base'), undefined);
  assert.match(fake.file('1-Projects.base').content, /^ {4}- 'file\.inFolder\("1-Projects"\)'$/m);
  assert.equal(fake.file('第二大脑/笔记.base').content, notesBase, 'other bases stay as they were');
});

test('moving many notes into an existing folder looks up free names without a pass per note', async () => {
  const notes = Object.fromEntries(
    Array.from({ length: 50 }, (_, index) => [`第二大脑/笔记/n${index}.md`, '']),
  );
  const { fake, change } = await setup({ ...notes, 'Notes/N0.md': '已有' });
  let passes = 0;
  const list = fake.app.vault.getAllLoadedFiles;
  fake.app.vault.getAllLoadedFiles = () => (passes++, list());
  assert.deepEqual(await change('notesFolder', 'Notes'), [50, 50]);
  assert.ok(passes < 10, `${passes} passes over the vault`);
  assert.equal(fake.file('Notes/N0.md').content, '已有');
  assert.ok(fake.file('Notes/n0 2.md'), 'a name differing only in case gets a number');
  assert.equal(paths(fake, 'Notes').length, 51);
});
