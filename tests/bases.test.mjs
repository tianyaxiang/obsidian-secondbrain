import assert from 'node:assert/strict';
import test from 'node:test';
import { createFakeApp, TAbstractFile, TFile, TFolder } from './helpers/fakeObsidian.mjs';
import { loadSource } from './helpers/load.mjs';

const { createSecondBrain, defaultSettings, normalizeSettings, setLanguage, retargetBase } =
  loadSource(
    `export { createSecondBrain } from './src/brain';
   export { defaultSettings, normalizeSettings } from './src/settings';
   export { setLanguage } from './src/i18n';
   export { retargetBase } from './src/core/bases';`,
    { TFile, TFolder, TAbstractFile },
  );

async function setup(settings = defaultSettings('zh'), files = {}) {
  const fake = createFakeApp(files);
  await fake.seed();
  return { fake, brain: createSecondBrain(fake.app, () => settings), settings };
}

const order = (...columns) => ['    order:', ...columns.map((column) => `      - ${column}`)];

test('the project base filters the projects folder and offers all, active and by-status views', async () => {
  const { brain } = await setup();
  const columns = order('file.name', 'status', 'deadline', 'area', 'goal', 'created');
  const sort = ['    sort:', '      - property: deadline', '        direction: ASC'];
  assert.equal(
    (await brain.bases.create()).created[0].content,
    [
      'filters:',
      '  and:',
      `    - 'file.inFolder("第二大脑/项目")'`,
      `    - 'file.ext == "md"'`,
      'properties:',
      '  file.name:',
      '    displayName: 名称',
      '  note.status:',
      '    displayName: 状态',
      '  note.deadline:',
      '    displayName: 截止日期',
      '  note.area:',
      '    displayName: 所属领域',
      '  note.goal:',
      '    displayName: 所属目标',
      '  note.created:',
      '    displayName: 创建日期',
      'views:',
      '  - type: table',
      '    name: 全部项目',
      ...columns,
      ...sort,
      '  - type: table',
      '    name: 进行中',
      '    filters:',
      '      and:',
      `        - 'status == "进行中"'`,
      ...columns,
      ...sort,
      '  - type: table',
      '    name: 按状态',
      '    groupBy:',
      '      property: note.status',
      '      direction: ASC',
      ...columns,
      ...sort,
      '',
    ].join('\n'),
  );
});

test('the note base shows when notes changed, newest first, and groups them by type', async () => {
  const { brain } = await setup();
  const yaml = (await brain.bases.create()).created.find(
    (file) => file.path === '第二大脑/笔记.base',
  ).content;
  assert.match(yaml, /  file\.mtime:\n {4}displayName: 修改时间\n/);
  assert.match(
    yaml,
    /name: 全部笔记\n[\s\S]*?- file\.mtime\n {4}sort:\n {6}- property: file\.mtime\n {8}direction: DESC\n/,
  );
  assert.match(yaml, /name: 按类型\n {4}groupBy:\n {6}property: note\.type\n/);
  assert.doesNotMatch(yaml, /groupBy:\n {6}property: note\.status/);
});

test('bases sit beside their folders, are never overwritten and quote unusual folder names', async () => {
  const settings = normalizeSettings(
    { contentLanguage: 'en', projectsFolder: '1-Projects\\', notesFolder: `PARA/It's "notes"` },
    'en',
  );
  setLanguage('en');
  try {
    const { brain, fake } = await setup(settings, { 'Second Brain/Goals.base': 'views: []\n' });
    const first = await brain.bases.create();
    assert.deepEqual(
      first.created.map((file) => file.path),
      ['1-Projects.base', 'Second Brain/People.base', `PARA/It's "notes".base`],
    );
    assert.deepEqual(first.existing, ['Second Brain/Goals.base']);
    assert.equal(fake.file('Second Brain/Goals.base').content, 'views: []\n');
    assert.match(
      fake.file(`PARA/It's "notes".base`).content,
      /^filters:\n {2}and:\n {4}- 'file\.inFolder\("PARA\/It''s \\"notes\\""\)'\n/,
    );
    assert.match(
      fake.file('1-Projects.base').content,
      /name: All Projects\n[\s\S]*name: Doing\n[\s\S]*name: By status\n/,
    );

    fake.file('1-Projects.base').content = 'views: [] # my own\n';
    const second = await brain.bases.create();
    assert.deepEqual(second.created, []);
    assert.equal(second.existing.length, 4);
    assert.equal(fake.file('1-Projects.base').content, 'views: [] # my own\n');
  } finally {
    setLanguage('zh');
  }
});

test('folder filters follow a moved folder in every YAML quoting, leaving other folders alone', () => {
  const base = [
    `    - 'file.inFolder("第二大脑/项目")'`,
    '    - file.inFolder("第二大脑/项目/进行中")',
    '    - "file.inFolder(\\"第二大脑/项目\\") && status != \\"已完成\\""',
    '    - file.inFolder("第二大脑/项目档案")',
    '    - file.inFolder("其他")',
  ].join('\n');
  assert.equal(
    retargetBase(base, '第二大脑/项目', '1-Projects'),
    [
      `    - 'file.inFolder("1-Projects")'`,
      '    - file.inFolder("1-Projects/进行中")',
      '    - "file.inFolder(\\"1-Projects\\") && status != \\"已完成\\""',
      '    - file.inFolder("第二大脑/项目档案")',
      '    - file.inFolder("其他")',
    ].join('\n'),
  );
  // A new folder inside the old one is not rewritten twice, and quotes in names keep their escapes.
  assert.equal(
    retargetBase(`- 'file.inFolder("项目")'`, '项目', '项目/活跃'),
    `- 'file.inFolder("项目/活跃")'`,
  );
  assert.equal(
    retargetBase(`- 'file.inFolder("It''s \\"x\\"")'`, `It's "x"`, `Moved's`),
    `- 'file.inFolder("Moved''s")'`,
  );
});
