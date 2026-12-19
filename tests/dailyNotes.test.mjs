import assert from 'node:assert/strict';
import test from 'node:test';
import { createFakeApp, TAbstractFile, TFile, TFolder } from './helpers/fakeObsidian.mjs';
import { loadSource } from './helpers/load.mjs';

const { formatPattern, fillDailyTemplate, dailyNotePath, noteExcerpt } = loadSource(
  "export * from './src/core/dailyNotes';",
);
const { createSecondBrain, defaultSettings } = loadSource(
  `export { createSecondBrain } from './src/brain';
   export { defaultSettings } from './src/settings';`,
  { TFile, TFolder, TAbstractFile },
);

// Tuesday 2026-10-27, 09:05:07 local time.
const now = new Date(2026, 9, 27, 9, 5, 7);

test('daily note names follow moment patterns, with literal text and folders in the format', () => {
  assert.equal(formatPattern(now, 'YYYY-MM-DD'), '2026-10-27');
  assert.equal(formatPattern(now, 'YYYY/MM/[第]D[日] HH:mm:ss'), '2026/10/第27日 09:05:07');
  assert.equal(formatPattern(new Date(2027, 0, 5, 7), 'YY M D H'), '27 1 5 7');
  assert.equal(
    dailyNotePath('日记/', formatPattern(now, 'YYYY/MM/YYYY-MM-DD')),
    '日记/2026/10/2026-10-27.md',
  );
  assert.equal(dailyNotePath('', '2026-10-27'), '2026-10-27.md');
});

test('daily templates are filled like the Daily notes plugin, Periodic Notes and Calendar fill them', () => {
  const template =
    '# {{title}}\n{{ date }} {{time}} · {{date:YYYY年M月D日}}\n' +
    '[[{{yesterday}}]] ← → [[{{tomorrow}}]]\n{{date+1w:YYYY-MM-DD}} {{date-1d}} {{time+30m:HH:mm}} {{DATE+1M:MM-DD}}';
  assert.equal(
    fillDailyTemplate(template, now, 'YYYY-MM-DD', formatPattern),
    '# 2026-10-27\n2026-10-27 09:05 · 2026年10月27日\n' +
      '[[2026-10-26]] ← → [[2026-10-28]]\n2026-11-03 2026-10-26 09:35 11-27',
  );
  // Months and years end where moment ends them: on the last day of a shorter month.
  const monthEnd = new Date(2028, 0, 31, 12);
  assert.equal(
    fillDailyTemplate('{{date+1M}} {{date+1Q}} {{date-1y}}', monthEnd, 'YYYY-MM-DD', formatPattern),
    '2028-02-29 2028-04-30 2027-01-31',
  );
  assert.equal(
    fillDailyTemplate('{{date+1y}}', new Date(2028, 1, 29), 'YYYY-MM-DD', formatPattern),
    '2029-02-28',
  );
});

test('an excerpt keeps the Markdown of a note’s first lines, without properties, tasks, code or comments', () => {
  const note =
    '\uFEFF---\r\ntags: 日记\r\n---\r\n# 10月27日\r\n\r\n%% 模板说明 %%\r\n- [ ] 写周报\r\n' +
    '> [!quote] 今日一句\r\n> 读 [[原则|原则这本书]]\r\n```js\r\nconsole.log(1)\r\n```\r\n---\r\n1. 早起跑步\r\n- 见了 [老王](https://a.b)\r\n第六行\r\n';
  assert.equal(
    noteExcerpt(note),
    '# 10月27日\n\n> [!quote] 今日一句\n> 读 [[原则|原则这本书]]\n\n---\n1. 早起跑步',
  );
  // A first line repeating the title is left out and leaves room for another.
  assert.equal(
    noteExcerpt(note, { title: '10月27日' }),
    '> [!quote] 今日一句\n> 读 [[原则|原则这本书]]\n\n---\n1. 早起跑步\n- 见了 [老王](https://a.b)',
  );
  assert.equal(noteExcerpt('一\n二\n三', { maxLines: 2 }), '一\n二');
  assert.equal(noteExcerpt('---\nempty: true\n---\n'), '');
  // A fence left open is code to the end of the note.
  assert.equal(noteExcerpt('前言\n```dataview\nLIST FROM #日记\n'), '前言');
});

test('an excerpt leaves out what is indented under a task, and keeps the lines around a task apart', () => {
  const note =
    '今天的计划\n- [ ] 写周报\n\t- 参考上周的数据\n晚上看书\n- [ ] 交房租\n---\n' +
    '- 九点开会\n- [x] 买菜\n    补充说明\n- 下午复盘\n';
  assert.equal(noteExcerpt(note), '今天的计划\n\n晚上看书\n\n---\n- 九点开会\n- 下午复盘');
});

async function setup(app = {}, files = {}) {
  const fake = createFakeApp(files);
  await fake.seed();
  Object.assign(fake.app, app);
  const settings = defaultSettings('zh');
  const brain = createSecondBrain(fake.app, () => settings, { clock: () => now });
  return { fake, brain, settings };
}

const coreDailyNotes = (options, enabled = true) => ({
  internalPlugins: {
    getPluginById: (id) => (id === 'daily-notes' ? { enabled, instance: { options } } : null),
  },
});

test('today’s note is created beside the notes, named and filled as the daily notes plugin sets', async () => {
  const { fake, brain } = await setup(
    coreDailyNotes({ folder: '日记\\', format: 'YYYY/YYYY-MM-DD', template: '模板/日记' }),
    { '模板/日记.md': '# {{title}}\n\n- [ ] 写日记 📅 {{date:YYYY-MM-DD}}\n' },
  );
  assert.equal(brain.daily.today(), null);
  const file = await brain.daily.ensureToday();
  assert.equal(file.path, '第二大脑/日记/2026/2026-10-27.md');
  assert.equal(fake.file(file.path).content, '# 2026-10-27\n\n- [ ] 写日记 📅 2026-10-27\n');
  assert.equal(brain.daily.today(), file);
  assert.equal(await brain.daily.ensureToday(), file);
  // The template's own checkbox is not a task, the daily note's is.
  const tasks = await brain.tasks.all();
  assert.deepEqual(
    tasks.map((task) => task.file.path),
    ['第二大脑/日记/2026/2026-10-27.md'],
  );
});

test('a note the daily notes plugin made in its own folder counts as today’s, and none is made twice', async () => {
  const { fake, brain } = await setup(coreDailyNotes({ folder: '日记' }), {
    '日记/2026-10-27.md': '插件建的日记\n',
  });
  assert.equal(brain.daily.today().path, '日记/2026-10-27.md');
  assert.equal((await brain.daily.ensureToday()).path, '日记/2026-10-27.md');
  assert.equal(fake.file('第二大脑/日记/2026-10-27.md'), undefined);
});

test('Periodic Notes daily settings take over, a missing template is reported, and no plugin is needed', async () => {
  const periodic = {
    plugins: {
      plugins: {
        'periodic-notes': {
          settings: {
            daily: { enabled: true, folder: 'Journal', format: '', template: 'T/Day.md' },
          },
        },
      },
    },
  };
  const { brain, fake } = await setup({
    ...periodic,
    ...coreDailyNotes({ folder: '日记', format: 'YYYY-MM-DD' }),
  });
  await assert.rejects(brain.daily.ensureToday(), /找不到模板「T\/Day.md」/);
  assert.equal(fake.file('Journal/2026-10-27.md'), undefined);
  assert.equal(brain.store.templatePaths().includes('T/Day.md'), true);

  // Without a daily notes plugin, notes are named YYYY-MM-DD and start empty.
  const off = await setup(coreDailyNotes({ folder: '日记', template: '模板/日记' }, false));
  assert.equal(off.brain.daily.today(), null);
  const plain = await off.brain.daily.ensureToday();
  assert.deepEqual([plain.path, plain.content], ['第二大脑/日记/2026-10-27.md', '']);
});

test('the tasks of today’s note are read whatever the task scope, but not from excluded folders', async () => {
  const { brain, settings } = await setup(coreDailyNotes({ folder: '日记' }), {
    '日记/2026-10-27.md': '今天\n- [ ] 买菜\n- [x] 跑步\n',
  });
  settings.taskScope = 'brain';
  const file = brain.daily.today();
  assert.deepEqual(await brain.tasks.all(), []);
  assert.deepEqual(
    (await brain.tasks.inNote(file)).map((task) => task.description),
    ['买菜', '跑步'],
  );
  assert.equal(await brain.daily.excerpt(file), '今天');
  settings.excludedFolders = ['日记'];
  assert.deepEqual(await brain.tasks.inNote(file), []);
});

test('Templater commands in a daily template run, unless Templater runs them itself for new notes', async () => {
  const runs = [];
  const withTemplater = (triggerOnCreation) => ({
    ...coreDailyNotes({ folder: '日记', template: '模板/日记' }),
    plugins: {
      plugins: {
        'templater-obsidian': {
          settings: { trigger_on_file_creation: triggerOnCreation },
          templater: {
            overwrite_file_commands: async (file) => {
              runs.push(file.path);
              file.content = file.content.replace('<% tp.file.title %>', '标题');
            },
          },
        },
      },
    },
  });
  const commands = { '模板/日记.md': '# <% tp.file.title %>\n{{date}}\n' };
  const { fake, brain } = await setup(withTemplater(false), commands);
  const file = await brain.daily.ensureToday();
  assert.deepEqual(runs, ['第二大脑/日记/2026-10-27.md']);
  assert.equal(fake.file(file.path).content, '# 标题\n2026-10-27\n');

  await (await setup(withTemplater(true), commands)).brain.daily.ensureToday();
  await (
    await setup(withTemplater(false), { '模板/日记.md': '# {{title}}\n' })
  ).brain.daily.ensureToday();
  assert.equal(
    runs.length,
    1,
    'not when Templater runs itself, nor for a template without commands',
  );
});
