import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildSync } from 'esbuild';
import { loadSource, projectDir } from './helpers/load.mjs';

const core = loadSource(`
  export * from './src/core/dates';
  export * from './src/core/files';
  export * from './src/core/frontmatter';
  export { BrainLayout } from './src/core/layout';
  export * from './src/core/vocabulary';
  export { displayText, titleFromText } from './src/core/text';
  export { createItemTypes } from './src/core/itemTypes';
  export { fillTemplate, inboxNote, reviewNote } from './src/core/templates';
  export { defaultSettings, normalizeSettings } from './src/settings';
`);
const DEFAULT_SETTINGS = core.defaultSettings('zh');
const ZH = core.DEFAULT_VOCABULARY.zh;

test('formats local calendar dates, so UTC+8 mornings are not yesterday', () => {
  assert.equal(core.formatDate(new Date(2026, 9, 27, 0, 30)), '2026-10-27');
  // Run in a real UTC+8 process: 23:30 UTC on the 26th is already the 27th in Beijing.
  const dir = mkdtempSync(join(tmpdir(), 'secondbrain-tz-'));
  try {
    const { outputFiles } = buildSync({
      stdin: {
        contents: "export { formatDate } from './src/core/dates';",
        resolveDir: projectDir,
        loader: 'ts',
      },
      bundle: true,
      platform: 'node',
      format: 'cjs',
      write: false,
    });
    writeFileSync(join(dir, 'dates.cjs'), outputFiles[0].text);
    const script = `console.log(require(${JSON.stringify(join(dir, 'dates.cjs'))}).formatDate(new Date('2026-10-26T23:30:00Z')))`;
    const result = spawnSync(process.execPath, ['-e', script], {
      encoding: 'utf8',
      env: { ...process.env, TZ: 'Asia/Shanghai' },
    });
    assert.equal(result.stdout.trim(), '2026-10-27', result.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('adds days and months on the calendar, clamping to the end of shorter months', () => {
  assert.equal(core.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(core.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(core.addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(core.addMonths('2024-01-31', 1), '2024-02-29');
  assert.equal(core.addMonths('2024-02-29', 12), '2025-02-28');
  assert.equal(
    core.daysBetween('2026-03-07', '2026-03-09'),
    2,
    'daylight saving never changes a day count',
  );
  assert.equal(core.daysBetween('2026-10-27', '2026-10-20'), -7);
  assert.equal(core.isValidDate('2026-02-30'), false);
  assert.equal(core.weekdayLabel('2026-10-27'), '周二');
});

test('names ISO weeks, including weeks that belong to the neighbouring year', () => {
  assert.equal(core.isoWeek('2026-10-27'), '2026-W44');
  assert.equal(core.isoWeek('2026-01-01'), '2026-W01');
  assert.equal(core.isoWeek('2021-01-01'), '2020-W53');
  assert.equal(core.isoWeek('2024-12-30'), '2025-W01');
});

test('describes dates relative to today in Chinese', () => {
  const today = '2026-10-27';
  assert.equal(core.relativeLabel('2026-10-27', today), '今天');
  assert.equal(core.relativeLabel('2026-10-28', today), '明天');
  assert.equal(core.relativeLabel('2026-10-26', today), '昨天');
  assert.equal(core.relativeLabel('2026-10-30', today), '3 天后');
  assert.equal(core.relativeLabel('2026-10-22', today), '5 天前');
  assert.equal(core.relativeLabel('2026-11-30', today), '11月30日');
  assert.equal(core.relativeLabel('2027-01-05', today), '2027-01-05');
});

test('makes note titles valid file names on Windows and safe inside links', () => {
  assert.equal(core.safeFileName('会议: Q3/Q4 计划?'), '会议 Q3 Q4 计划');
  assert.equal(core.safeFileName('[[链接]] #标签 ^块 |竖线'), '链接 标签 块 竖线');
  assert.equal(core.safeFileName('CON'), 'CON_');
  assert.equal(core.safeFileName('lpt1'), 'lpt1_');
  assert.equal(core.safeFileName('结尾的点. . '), '结尾的点');
  assert.equal(core.safeFileName('...隐藏'), '隐藏');
  assert.equal(core.safeFileName('  \t '), '未命名');
  const long = core.safeFileName('🧠'.repeat(100));
  assert.equal(Array.from(long).length, 80);
  assert.ok(
    Array.from(long).every((character) => character === '🧠'),
    'never splits an emoji',
  );
});

test('normalizes vault paths typed with Windows separators and finds free names ignoring case', () => {
  assert.equal(core.normalizeVaultPath('\\第二大脑\\\\项目/ '), '第二大脑/项目');
  assert.equal(core.joinPath('第二大脑/', '/笔记', 'a.md'), '第二大脑/笔记/a.md');
  assert.equal(core.parentFolder('a/b/c.md'), 'a/b');
  assert.equal(core.isInFolder('a/b.md', 'a'), true);
  assert.equal(core.isInFolder('ab/c.md', 'a'), false);
  assert.equal(core.isInFolder('第二大脑/项目', '第二大脑/项目'), true, 'the folder itself');
  assert.equal(core.isInFolder('第二大脑/项目集/a.md', '第二大脑/项目'), false);
  assert.equal(core.isInFolder('第二大脑', '第二大脑/项目'), false);
  assert.equal(core.isInFolder('任意/笔记.md', ''), true, 'the vault root holds every note');
  const taken = new Set(['笔记/plan.md', '笔记/plan 2.md']);
  const exists = (path) => taken.has(path.toLowerCase());
  assert.equal(core.uniquePath('笔记', 'Plan', exists), '笔记/Plan 3.md');
});

test('writes frontmatter like the properties editor and reads links from properties', () => {
  const yaml = core.buildFrontmatter({
    status: '进行中',
    deadline: '2026-11-30',
    area: ['[[工作]]'],
    source: 'https://example.com/a?b=1#c',
    flag: 'true',
    empty: [],
    missing: undefined,
    blank: '',
  });
  assert.equal(
    yaml,
    [
      '---',
      'status: 进行中',
      'deadline: 2026-11-30',
      'area:',
      '  - "[[工作]]"',
      'source: "https://example.com/a?b=1#c"',
      'flag: "true"',
      '---',
      '',
    ].join('\n'),
  );
  assert.deepEqual(core.linkTargets('[[领域/工作|工作]]'), ['领域/工作']);
  assert.deepEqual(core.linkTargets(['[[A#标题]]', '[[B]] 和 [[C]]', 42]), ['A', 'B', 'C']);
  assert.deepEqual(core.linkTargets(undefined), []);
});

test('places notes by folder: the most specific folder wins and archived items keep their kind', () => {
  const settings = { ...DEFAULT_SETTINGS, inboxFolder: '第二大脑/笔记/收件箱' };
  const layout = new core.BrainLayout(() => settings);
  assert.deepEqual(layout.placementOf('第二大脑/笔记/收件箱/想法.md'), {
    area: 'inbox',
    archived: false,
  });
  assert.deepEqual(layout.placementOf('第二大脑/笔记/读书.md'), { area: 'note', archived: false });
  assert.deepEqual(layout.placementOf('第二大脑/项目/发布.md'), {
    area: 'project',
    archived: false,
  });
  assert.deepEqual(layout.placementOf('第二大脑/归档/项目/旧项目.md'), {
    area: 'project',
    archived: true,
  });
  assert.equal(layout.placementOf('第二大脑/归档/未知/文件.md'), null);
  assert.equal(layout.placementOf('日记/2026-10-27.md'), null);
  assert.equal(layout.archiveFolderFor('area'), '第二大脑/归档/领域');
});

test('accepts English Ultimate Brain statuses and hand-typed Chinese ones, in either vocabulary', () => {
  assert.equal(core.normalizeStatus('Doing', ZH), '进行中');
  assert.equal(core.normalizeStatus('on hold', ZH), '暂停');
  assert.equal(core.normalizeStatus(' 完成 ', ZH), '已完成');
  assert.equal(core.normalizeStatus('planned', ZH), '计划中');
  assert.equal(core.normalizeStatus(undefined, ZH), '进行中');
  assert.equal(core.normalizeStatus('随便', ZH), '进行中');
  const EN = core.DEFAULT_VOCABULARY.en;
  assert.equal(core.normalizeStatus('进行中', EN), 'Doing');
  assert.equal(core.normalizeStatus('暂停', EN), 'On Hold');
  assert.equal(core.normalizeStatus('done', EN), 'Done');
  const custom = {
    ...ZH,
    projectStatuses: ['想法', '推进', '完成了'],
    activeStatus: '推进',
    doneStatus: '完成了',
  };
  assert.equal(
    core.normalizeStatus('想法', custom),
    '想法',
    "a status of the user's own list is kept",
  );
  assert.equal(core.normalizeStatus('已完成', custom), '完成了');
  assert.equal(core.statusRole('完成了', custom), 'done');
  assert.equal(core.statusRole('想法', custom), 'planned');
});

test('restores the vocabulary from settings text without blanks, duplicates or unknown choices', () => {
  const vocabulary = core.normalizeVocabulary(
    {
      projectStatuses: '想法\r\n推进\n\n推进\n完成了',
      activeStatus: '不存在',
      doneStatus: '完成了',
      noteTypes: [],
      tasksHeading: '## 行动 ',
      somedayTag: '以后再说',
    },
    ZH,
  );
  assert.deepEqual(vocabulary.projectStatuses, ['想法', '推进', '完成了']);
  assert.equal(vocabulary.activeStatus, '想法', 'an unknown choice falls back to a listed status');
  assert.equal(vocabulary.doneStatus, '完成了');
  assert.deepEqual(vocabulary.noteTypes, ZH.noteTypes);
  assert.equal(vocabulary.tasksHeading, '行动');
  assert.equal(vocabulary.somedayTag, '#以后再说');
  assert.equal(vocabulary.reviewNoteType, '每周回顾');
  assert.equal(vocabulary.clipNoteType, '网页剪藏');
});

test('reduces Markdown links to visible text and derives titles from captured text', () => {
  assert.equal(
    core.displayText('读 [[书单/原则|原则]] 和 [[笔记#第二章]] 见 [文章](https://a.b)'),
    '读 原则 和 笔记 › 第二章 见 文章',
  );
  assert.equal(core.titleFromText('## 新的想法\n第二行'), '新的想法');
  assert.equal(core.titleFromText('长'.repeat(45)), `${'长'.repeat(40)}…`);
});

test('builds item notes from their type definitions', () => {
  const types = core.createItemTypes(ZH);
  const project = types.project;
  const content =
    core.buildFrontmatter({
      ...project.properties({ status: '计划中', deadline: '2026-12-01', area: '[[工作]]' }),
      created: '2026-10-27',
    }) + project.body('2026-10-27');
  assert.match(
    content,
    /^---\nstatus: 计划中\ndeadline: 2026-12-01\narea:\n {2}- "\[\[工作\]\]"\ncreated: 2026-10-27\n---\n/,
  );
  assert.match(content, /## 任务/);
  assert.doesNotMatch(content, /^- \[ \]/m, 'templates must not add an empty open task');
  const note = types.note.properties({
    type: '读书笔记',
    project: undefined,
    resource: '[[写作]]',
    source: '',
  });
  assert.deepEqual(note, {
    type: '读书笔记',
    project: undefined,
    area: undefined,
    resource: ['[[写作]]'],
    person: undefined,
    source: '',
  });
  assert.equal(types.note.fields.find((field) => field.key === 'type').initial, '笔记');
  assert.match(
    core.createItemTypes({ ...ZH, tasksHeading: '行动' }).project.body('2026-10-27'),
    /## 行动/,
  );
  assert.deepEqual(Object.keys(types), ['project', 'goal', 'area', 'resource', 'person', 'note']);
});

test('fills the placeholders of a user template', () => {
  assert.equal(
    core.fillTemplate('# {{title}}\n{{ date }} {{TIME}} {{other}}', {
      title: '发布',
      date: '2026-10-27',
      time: '09:05',
    }),
    '# 发布\n2026-10-27 09:05 {{other}}',
  );
  // Dates relative to the day, at month and year ends too; other words stay as they are.
  const dated = (text, date = '2026-01-31') =>
    core.fillTemplate(text, { title: '', date, time: '' });
  assert.equal(
    dated('{{date+3d}} {{date-1w}} {{ date + 2 d }}'),
    '2026-02-03 2026-01-24 2026-02-02',
  );
  assert.equal(dated('{{date+1m}}'), '2026-02-28', 'February has no 31st');
  assert.equal(dated('{{date+1M}} {{date-2m}}', '2028-01-31'), '2028-02-29 2027-11-30');
  assert.equal(dated('{{date+1y}}', '2028-02-29'), '2029-02-28');
  assert.equal(dated('{{date+3h}} {{date+d}}'), '{{date+3h}} {{date+d}}');
});

test('review notes of a month and a year say so, and count what was finished and written', () => {
  const numbers = {
    period: 'month',
    key: '2026-10',
    created: '2026-10-27',
    inbox: 1,
    overdue: 2,
    activeProjects: 3,
    stalledProjects: [],
    completedTasks: 9,
    upcoming: 4,
    upcomingDays: 7,
    completedProjects: 5,
    milestones: 6,
    newNotes: 7,
  };
  const month = core.reviewNote(numbers, '月度回顾');
  assert.match(month, /^---\ntype: 月度回顾\ncreated: 2026-10-27\n---\n+# 月度回顾 2026-10\n/);
  assert.match(
    month,
    /## 本月数据\n- 本月完成任务：9 个\n- 完成项目：5 个\n- 达成里程碑：6 个\n- 新写笔记：7 篇\n/,
  );
  assert.doesNotMatch(month, /未来 7 天/, 'looking ahead belongs to the weekly review');
  assert.match(month, /## 本月收获\n\n## 下月重点\n$/);
  assert.doesNotMatch(month, /\[ \]/);
  const year = core.reviewNote({ ...numbers, period: 'year', key: '2026' }, '年度回顾');
  assert.match(year, /# 年度回顾 2026\n\n## 今年数据\n- 今年完成任务：9 个/);
  assert.match(year, /## 今年收获\n\n## 明年重点\n$/);
});

test('review progress and templates of earlier versions are understood', () => {
  const settings = (saved) => core.normalizeSettings({ language: 'zh', ...saved }, 'zh');
  assert.deepEqual(
    settings({ reviewProgress: { week: '2026-W44', done: ['inbox', 'plan'] } }).reviewProgress,
    { '2026-W44': ['inbox', 'plan'] },
  );
  assert.deepEqual(settings({ reviewProgress: { week: '', done: [] } }).reviewProgress, {});
  assert.deepEqual(
    settings({
      reviewProgress: {
        '2026-W44': ['inbox'],
        '2026-10': ['goals'],
        2026: ['areas'],
        '../etc': ['x'],
        '2026-11': 'not a list',
      },
    }).reviewProgress,
    { 2026: ['areas'], '2026-W44': ['inbox'], '2026-10': ['goals'] },
  );
  assert.deepEqual(settings({ reviewProgress: 'broken' }).reviewProgress, {});
  assert.deepEqual(settings({ templates: { project: '模板/项目.md' } }).templates, {
    project: ['模板/项目.md'],
  });
  assert.deepEqual(settings({ templates: { project: [] } }).templates, {});
});

test('keeps the weekly review note free of checkboxes, so it never adds open tasks', () => {
  const note = core.reviewNote(
    {
      period: 'week',
      key: '2026-W44',
      completedProjects: 1,
      milestones: 2,
      newNotes: 3,
      created: '2026-10-27',
      inbox: 3,
      overdue: 1,
      activeProjects: 2,
      stalledProjects: ['[[发布]]'],
      completedTasks: 9,
      upcoming: 4,
      upcomingDays: 10,
    },
    '每周回顾',
  );
  assert.doesNotMatch(note, /\[ \]/);
  assert.match(note, /type: 每周回顾\ncreated: 2026-10-27\n---\n+# 每周回顾 2026-W44\n/);
  assert.match(note, /未来 10 天的任务：4 个/);
  assert.match(note, /- \[\[发布\]\]/);
  assert.equal(core.inboxNote('2026-10-27', '  想法  '), '---\ncreated: 2026-10-27\n---\n\n想法\n');
});

test('restores settings from old or hand-edited data without sharing the defaults', () => {
  assert.deepEqual(core.normalizeSettings(null, 'zh'), DEFAULT_SETTINGS);
  const settings = core.normalizeSettings(
    {
      projectsFolder: '我的库\\1-项目\\',
      areasFolder: '   ',
      inboxTaskFile: '收件箱\\任务',
      taskScope: 'everything',
      upcomingDays: 99,
      openOnStartup: 'yes',
      excludedFolders: '模板\\日记\n\n  模板/项目 ',
      taskTag: 'task',
      templates: { project: '模板\\项目', note: '  ', bogus: 3 },
      // Saved by earlier versions; the AI settings were removed, so the key is dropped on the next save.
      ai: { enabled: true, apiKey: 'sk-old' },
    },
    'en',
  );
  assert.equal('ai' in settings, false);
  assert.equal(settings.projectsFolder, '我的库/1-项目');
  assert.equal(
    settings.areasFolder,
    DEFAULT_SETTINGS.areasFolder,
    'the vault root would make every note an area',
  );
  assert.equal(settings.inboxTaskFile, '收件箱/任务.md');
  assert.equal(settings.taskScope, 'vault');
  assert.equal(settings.upcomingDays, 30);
  assert.equal(settings.openOnStartup, false);
  assert.deepEqual(settings.excludedFolders, ['模板/日记', '模板/项目']);
  assert.equal(settings.taskTag, '#task');
  // A path without .md may be a note or a folder of templates; which one is found when an item is created.
  assert.deepEqual(settings.templates, { project: ['模板/项目'] });
  settings.notesFolder = 'changed';
  settings.vocabulary.projectStatuses.push('changed');
  assert.equal(core.defaultSettings('zh').notesFolder, '第二大脑/笔记');
  assert.equal(core.defaultSettings('zh').vocabulary.projectStatuses.length, 4);
});

test('keeps the words of the first run: Chinese for older settings, the interface language for a new vault', () => {
  const legacy = core.normalizeSettings({ projectsFolder: '第二大脑/项目' }, 'en');
  assert.equal(legacy.contentLanguage, 'zh', 'settings saved before English existed are Chinese');
  assert.equal(legacy.goalsFolder, '第二大脑/目标', 'new folders join the existing Chinese ones');
  assert.equal(legacy.vocabulary.activeStatus, '进行中');
  const fresh = core.normalizeSettings(null, 'en');
  assert.equal(fresh.contentLanguage, 'en');
  assert.equal(fresh.inboxFolder, 'Second Brain/Inbox');
  assert.equal(fresh.vocabulary.tasksHeading, 'Tasks');
  const saved = core.normalizeSettings(JSON.parse(JSON.stringify(fresh)), 'zh');
  assert.equal(
    saved.contentLanguage,
    'en',
    'a later interface language never changes the words of the notes',
  );
  assert.equal(saved.vocabulary.activeStatus, 'Doing');
});

test("keeps each vault's defaults independent and ignores template keys from unknown item kinds", () => {
  const first = core.defaultSettings('en');
  first.vocabulary.projectStatuses.push('Custom');
  first.vocabulary.noteTypes.push('Custom');
  const second = core.defaultSettings('en');
  assert.equal(second.vocabulary.projectStatuses.includes('Custom'), false);
  assert.equal(second.vocabulary.noteTypes.includes('Custom'), false);
  assert.deepEqual(
    core.normalizeSettings(
      { templates: { project: 'Templates\\Project', unexpected: 'Wrong' } },
      'zh',
    ).templates,
    { project: ['Templates/Project'] },
  );
  assert.deepEqual(
    core.normalizeSettings({ templates: { project: ['A.md', ' ', 'A.md', 'B\\'] } }, 'zh')
      .templates,
    { project: ['A.md', 'B'] },
    'several templates, each once',
  );
});
