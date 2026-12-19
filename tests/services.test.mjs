import assert from 'node:assert/strict';
import test from 'node:test';
import { createFakeApp, TAbstractFile, TFile, TFolder } from './helpers/fakeObsidian.mjs';
import { loadSource } from './helpers/load.mjs';

const { createSecondBrain, defaultSettings } = loadSource(
  `
  export { createSecondBrain } from './src/brain';
  export { defaultSettings } from './src/settings';
`,
  { TFile, TFolder, TAbstractFile },
);
const DEFAULT_SETTINGS = defaultSettings('zh');
const { TASK_FILTERS, applyFilter } = loadSource(
  "export { TASK_FILTERS, applyFilter } from './src/core/tasks/taskFilters';",
);

const PROJECT = (status, tasks = '') => `---\nstatus: ${status}\n---\n## 任务\n\n${tasks}`;

async function setup(files = {}, overrides = {}) {
  const fake = createFakeApp(files);
  await fake.seed();
  const settings = { ...defaultSettings('zh'), ...overrides };
  let saves = 0;
  // Tuesday 2026-10-27, 09:00 local time.
  const brain = createSecondBrain(fake.app, () => settings, {
    clock: () => new Date(2026, 9, 27, 9, 0),
    save: async () => {
      saves++;
    },
  });
  return { fake, brain, settings, saves: () => saves };
}

test('reads and edits first-line tasks in UTF-8 BOM notes without changing CRLF or losing the BOM', async () => {
  const path = DEFAULT_SETTINGS.taskFile;
  const { fake, brain } = await setup({ [path]: '\uFEFF- [ ] 第一行\r\n' });
  const [task] = await brain.tasks.all();
  assert.equal(task.description, '第一行');
  await brain.taskActions.plan(task, { myDay: true });
  await brain.capture.task('明天提交报告');
  assert.equal(fake.file(path).content, '\uFEFF- [ ] 第一行 ⏳ 2026-10-27\r\n');
  assert.match(fake.file(DEFAULT_SETTINGS.inboxTaskFile).content, /明天提交报告 📅 2026-10-28/);
});

test('captures natural dates with explicit dates taking precedence and a setting to disable inference', async () => {
  const { brain, fake, settings } = await setup();
  await brain.capture.task('下周五复盘');
  await brain.capture.task('Ship tomorrow', { due: '2026-11-01' });
  await brain.capture.task('明天汇报 📅 2026-11-02');
  settings.naturalDates = false;
  await brain.capture.task('明天不推断');
  const lines = fake
    .file(settings.inboxTaskFile)
    .content.split('\n')
    .filter((line) => line.startsWith('- [ ]'));
  assert.deepEqual(lines, [
    '- [ ] 下周五复盘 📅 2026-11-06',
    '- [ ] Ship tomorrow 📅 2026-11-01',
    '- [ ] 明天汇报 📅 2026-11-02',
    '- [ ] 明天不推断',
  ]);
});

test('parks and resumes a task tree without losing dates, and planning it makes it active again', async () => {
  const { brain, fake, settings } = await setup({
    [DEFAULT_SETTINGS.taskFile]: '- [ ] 父 📅 2026-10-27\r\n    - [ ] 子 ⏳ 2026-10-27\r\n',
  });
  const list = async (id) =>
    applyFilter(
      TASK_FILTERS.find((filter) => filter.id === id),
      await brain.tasks.all(),
      { today: brain.today(), upcomingDays: 7 },
    );
  await brain.taskActions.setSomeday((await brain.tasks.all())[0], true);
  assert.equal((await list('today')).length, 0);
  assert.equal((await list('someday')).length, 2);
  assert.match(fake.file(settings.taskFile).content, /父 #某天 📅 2026-10-27\r\n/);
  await brain.taskActions.setSomeday((await brain.tasks.all())[0], false);
  assert.equal((await list('today')).length, 2);
  await brain.taskActions.setSomeday((await brain.tasks.all())[0], true);
  await brain.taskActions.plan((await brain.tasks.all())[0], { myDay: true });
  assert.deepEqual(
    (await list('today')).map((task) => task.description),
    ['父'],
  );
  assert.equal((await list('someday')).length, 1);
});

test('uses the task filter in project progress and recomputes cached tasks when its tag changes', async () => {
  const path = '第二大脑/项目/过滤.md';
  const { brain, settings } = await setup(
    {
      [path]: PROJECT(
        '进行中',
        '- [ ] 父 #task\n    - 普通列表\n        - [ ] 中间未标记\n            - [x] 孙 #TASK\n- [ ] 随手复选框\n',
      ),
    },
    { taskTag: '#task' },
  );
  const tasks = await brain.tasks.all();
  assert.deepEqual(
    tasks.map((task) => task.description),
    ['父', '孙'],
  );
  assert.equal(tasks[1].parent.line, tasks[0].line);
  assert.equal(brain.catalog.projects()[0].openTasks, 1);
  assert.equal(brain.catalog.projects()[0].doneTasks, 0);
  settings.taskTag = '#other';
  assert.deepEqual(await brain.tasks.all(), []);
  assert.equal(brain.catalog.projects()[0].openTasks, 0);
});

test('moves children separated by blank lines and leaves concurrent source edits intact', async () => {
  const text = '> - [ ] 父\r\n>\r\n>     - [ ] 子\r\n> - [ ] 保留\r\n';
  const { brain, fake, settings } = await setup({ [DEFAULT_SETTINGS.inboxTaskFile]: text });
  await brain.taskActions.moveTo((await brain.tasks.all())[0], null);
  assert.match(fake.file(settings.taskFile).content, /- \[ \] 父\n\n    - \[ \] 子/);
  assert.equal(fake.file(settings.inboxTaskFile).content, '> - [ ] 保留\r\n');

  const changed = await setup({ [DEFAULT_SETTINGS.inboxTaskFile]: '- [ ] 父\n    - [ ] 旧子\n' });
  const source = changed.fake.file(changed.settings.inboxTaskFile);
  const originalProcess = changed.fake.app.vault.process;
  changed.fake.app.vault.process = async (file, update) => {
    const result = await originalProcess(file, update);
    if (file.path === changed.settings.taskFile) source.content = '- [ ] 父\n    - [ ] 新子\n';
    return result;
  };
  await assert.rejects(
    changed.brain.taskActions.moveTo((await changed.brain.tasks.all())[0], null),
    /任务已在笔记中/,
  );
  assert.match(source.content, /新子/);
  assert.match(changed.fake.file(changed.settings.taskFile).content, /旧子/);
});

test('repeats a callout checklist in a Windows note with children attached to each occurrence', async () => {
  const path = DEFAULT_SETTINGS.taskFile;
  const { brain, fake } = await setup({
    [path]:
      '> - [ ] 周报 🔁 every week 📅 2026-10-27 ^report\r\n>\r\n>     - [x] 资料 ✅ 2026-10-26 ^data\r\n',
  });
  await brain.taskActions.setDone((await brain.tasks.all())[0], true);
  const tasks = await brain.tasks.all();
  assert.deepEqual(
    tasks.map((task) => [task.description, task.status, task.parent?.line]),
    [
      ['周报', ' ', undefined],
      ['资料', ' ', 0],
      ['周报', 'x', undefined],
      ['资料', 'x', 3],
    ],
  );
  assert.equal((fake.file(path).content.match(/\^report/g) ?? []).length, 1);
  assert.equal(fake.file(path).content.replace(/\r\n/g, '').includes('\n'), false);
});

test('does not claim review progress was saved when persistence fails', async () => {
  const { fake, settings } = await setup();
  const brain = createSecondBrain(fake.app, () => settings, {
    clock: () => new Date(2026, 9, 27),
    save: async () => {
      throw new Error('Settings locked');
    },
  });
  await assert.rejects(brain.review.setStepDone('inbox', true), /Settings locked/);
  assert.deepEqual(brain.review.doneSteps(), []);
  assert.deepEqual(settings.reviewProgress, {});
});

test('finds the same weekly review note when its custom type contains Windows-invalid filename characters', async () => {
  const { brain, settings } = await setup();
  settings.vocabulary.reviewNoteType = '回顾: 每周/每周?';
  const first = await brain.review.note();
  assert.equal(await brain.review.note(), first);
  assert.equal(first.basename.includes('/'), false);
  assert.equal(first.basename.includes(':'), false);
});

test('keeps archived completed projects in goal progress and links people and inherited area notes', async () => {
  const { brain } = await setup();
  const types = brain.itemTypes();
  const area = await brain.creator.create(types.area, '工作', {});
  const goal = await brain.creator.create(types.goal, '发布成功', { deadline: '2026-11-30' });
  const person = await brain.creator.create(types.person, '张三', {
    organization: '公司',
    role: '研发',
    email: 'a@example.com',
  });
  const done = await brain.creator.create(types.project, '旧项目', {
    goal: goal.path,
    status: '已完成',
  });
  const active = await brain.creator.create(types.project, '当前项目', {
    goal: goal.path,
    area: area.path,
  });
  const record = await brain.creator.create(types.note, '会议记录', {
    person: person.path,
    project: active.path,
  });
  await brain.archiver.archive(done);
  const summary = brain.catalog.goals()[0];
  assert.equal(summary.completedProjects, 1);
  assert.equal(summary.projects.length, 2);
  assert.deepEqual(brain.catalog.people()[0].notes, [record]);
  assert.equal(brain.catalog.people()[0].organization, '公司');
  assert.deepEqual(brain.catalog.topics('area')[0].notes, [record]);
});

test('reports a missing custom template and refuses to silently create a different note', async () => {
  const { brain } = await setup({}, { templates: { project: 'Templates/Missing.md' } });
  await assert.rejects(brain.creator.create(brain.itemTypes().project, '项目', {}), /找不到模板/);
  assert.deepEqual(brain.catalog.projects(), []);
});

test('reports Windows file locking errors before modifying archive properties', async () => {
  for (const code of ['EBUSY', 'EPERM']) {
    const path = '第二大脑/项目/项目.md';
    const content = '\uFEFF---\r\nstatus: 进行中\r\n---\r\n内容\r\n';
    const { brain, fake } = await setup({ [path]: content });
    fake.app.fileManager.renameFile = async () => {
      throw Object.assign(new Error('Locked'), { code });
    };
    await assert.rejects(brain.archiver.archive(fake.file(path)), /占用/);
    assert.equal(fake.file(path).content, content);
    assert.equal(brain.catalog.projects().length, 1);
  }
});

test('captures tasks into the inbox list, creating folders and keeping Windows line endings', async () => {
  const { fake, brain } = await setup();
  await brain.capture.task('写周报', { myDay: true, due: '2026-10-30' });
  await brain.capture.task('- [ ] 买牛奶');
  const inbox = fake.file(DEFAULT_SETTINGS.inboxTaskFile);
  assert.match(
    inbox.content,
    /快速记录的任务会先放在这里.*\n\n- \[ \] 写周报 ⏳ 2026-10-27 📅 2026-10-30\n- \[ \] 买牛奶\n$/s,
  );

  const windows = await setup({
    [DEFAULT_SETTINGS.inboxTaskFile]: '# 收件箱\r\n\r\n- [ ] 旧任务\r\n',
  });
  await windows.brain.capture.task('新任务');
  assert.equal(
    windows.fake.file(DEFAULT_SETTINGS.inboxTaskFile).content,
    '# 收件箱\r\n\r\n- [ ] 旧任务\r\n- [ ] 新任务\r\n',
  );
});

test('captures ideas as inbox notes with safe, unique names that ignore case', async () => {
  const { fake, brain } = await setup({ '第二大脑/收件箱/Idea.md': 'x' });
  const first = await brain.capture.note('idea\n第二行');
  const second = await brain.capture.note('会议: Q3/Q4?');
  assert.equal(first.path, '第二大脑/收件箱/idea 2.md');
  assert.equal(second.path, '第二大脑/收件箱/会议 Q3 Q4.md');
  assert.equal(fake.file(first.path).content, '---\ncreated: 2026-10-27\n---\n\nidea\n第二行\n');
});

test('creates projects, areas and notes from their type definitions with links in properties', async () => {
  const { fake, brain } = await setup();
  const types = brain.itemTypes();
  const area = await brain.creator.create(types.area, '工作', {});
  const project = await brain.creator.create(types.project, '发布 2.0', {
    status: '计划中',
    deadline: '2026-11-30',
    area: area.path,
  });
  const note = await brain.creator.create(types.note, '会议纪要', {
    type: '会议记录',
    project: project.path,
  });
  assert.equal(area.path, '第二大脑/领域/工作.md');
  assert.match(
    fake.file(project.path).content,
    /^---\nstatus: 计划中\ndeadline: 2026-11-30\narea:\n {2}- "\[\[工作\]\]"\ncreated: 2026-10-27\n---\n/,
  );
  assert.match(fake.file(note.path).content, /type: 会议记录\nproject:\n {2}- "\[\[发布 2.0\]\]"/);
});

test('collects tasks by scope, skipping archived notes and code blocks, and rereads only changed notes', async () => {
  const { fake, brain, settings } = await setup({
    '日记/2026-10-27.md': '- [ ] 日记任务\n```\n- [ ] 代码示例\n```\n',
    '第二大脑/项目/发布.md': PROJECT('进行中', '- [ ] 项目任务\n'),
    '第二大脑/任务.md': '- [ ] 清单任务\n',
    '第二大脑/归档/项目/旧.md': PROJECT('已完成', '- [ ] 归档任务\n'),
  });
  const sources = async () =>
    (await brain.tasks.all()).map((task) => `${task.description}:${task.sourceKind}`).sort();
  assert.deepEqual(await sources(), ['日记任务:note', '清单任务:list', '项目任务:project']);

  let reads = 0;
  const read = fake.app.vault.cachedRead;
  fake.app.vault.cachedRead = async (file) => {
    reads++;
    return read(file);
  };
  await brain.tasks.all();
  assert.equal(reads, 0, 'unchanged notes come from the cache');
  await fake.app.vault.process(
    fake.file('第二大脑/项目/发布.md'),
    (text) => `${text}- [ ] 新任务\n`,
  );
  assert.equal((await brain.tasks.all()).length, 4);
  assert.equal(reads, 1);

  settings.taskScope = 'brain';
  brain.tasks.invalidate();
  assert.deepEqual((await sources()).length, 3);
  assert.ok(!(await sources()).includes('日记任务:note'));
});

test('completes a recurring task in a Windows note, with the next occurrence above it', async () => {
  const path = '第二大脑/项目/周会.md';
  const { fake, brain } = await setup({
    [path]: '## 任务\r\n\r\n- [ ] 周会 🔁 every week 📅 2026-10-27\r\n',
  });
  const [task] = await brain.tasks.all();
  await brain.taskActions.setDone(task, true);
  assert.equal(
    fake.file(path).content,
    '## 任务\r\n\r\n- [ ] 周会 🔁 every week 📅 2026-11-03\r\n- [x] 周会 🔁 every week 📅 2026-10-27 ✅ 2026-10-27\r\n',
  );

  const [, done] = await brain.tasks.all();
  await brain.taskActions.setDone(done, false);
  assert.match(fake.file(path).content, /- \[ \] 周会 🔁 every week 📅 2026-10-27\r\n$/);
});

test('completing a task is undone exactly, also for a recurring task and after edits above it', async () => {
  const list = DEFAULT_SETTINGS.taskFile;
  const weekly = '第二大脑/项目/周会.md';
  const original = '\uFEFF- [ ] 写提纲 📅 2026-10-28\r\n    - [ ] 查资料\r\n- [ ] 别的\r\n';
  const meeting = '## 任务\n\n- [ ] 周会 🔁 every week 📅 2026-10-27 ^m1\n';
  const { fake, brain } = await setup({ [list]: original, [weekly]: meeting });
  const task = async (description) =>
    (await brain.tasks.all()).find((item) => item.description === description);

  const outline = await brain.taskActions.setDone(await task('写提纲'), true);
  assert.match(fake.file(list).content, /- \[x\] 写提纲 📅 2026-10-28 ✅ 2026-10-27/);
  await brain.taskActions.revert(outline);
  assert.equal(
    fake.file(list).content,
    original,
    'byte order mark, CRLF and the sub-task as they were',
  );

  // The next occurrence written when the meeting was done goes again too, even after lines were added above.
  const repeat = await brain.taskActions.setDone(await task('周会'), true);
  await fake.app.vault.process(fake.file(weekly), (text) => `# 周会\n\n${text}`);
  await brain.taskActions.revert(repeat);
  assert.equal(fake.file(weekly).content, `# 周会\n\n${meeting}`);

  // A completed task edited since then is left alone.
  const other = await brain.taskActions.setDone(await task('别的'), true);
  await fake.app.vault.process(fake.file(list), (text) => text.replace('别的', '别的事'));
  const edited = fake.file(list).content;
  await assert.rejects(brain.taskActions.revert(other), /无法撤销/);
  assert.equal(fake.file(list).content, edited);
});

test('planning, parking and moving a task, and a project’s status and dates, can be undone', async () => {
  const inbox = DEFAULT_SETTINGS.inboxTaskFile;
  const projectPath = '第二大脑/项目/发布.md';
  const project = '---\nstatus: 进行中\ndeadline: 2026-11-30\n---\n## 任务\n\n- [ ] 写提纲\n';
  const tasks = '- [ ] 买菜 📅 2026-10-30\n    - [ ] 鸡蛋\n- [ ] 订票\n';
  const { fake, brain } = await setup({
    [inbox]: tasks,
    [projectPath]: project,
    '第二大脑/项目/学习.md': '## 任务\n',
  });
  const task = async (description) =>
    (await brain.tasks.all()).find((item) => item.description === description);
  const content = (path) => fake.file(path).content;

  const planned = await brain.taskActions.planChange(await task('买菜'), {
    due: '2026-11-02',
    priority: 'high',
  });
  assert.match(content(inbox), /买菜 ⏫ 📅 2026-11-02|买菜 📅 2026-11-02 ⏫/);
  await brain.taskActions.revert(planned);
  assert.equal(content(inbox), tasks);

  const parked = await brain.taskActions.setSomeday(await task('买菜'), true);
  assert.match(content(inbox), /买菜 #某天/);
  await brain.taskActions.revert(parked);
  assert.equal(content(inbox), tasks, 'the sub-task loses the tag too');

  const moved = await brain.taskActions.moveTo(await task('买菜'), fake.file(projectPath));
  assert.match(content(projectPath), /- \[ \] 买菜/);
  await brain.taskActions.restoreNotes(moved);
  assert.deepEqual([content(inbox), content(projectPath)], [tasks, project]);
  // A project note edited after the move is left alone, and the task stays where it went.
  const again = await brain.taskActions.moveTo(await task('订票'), fake.file(projectPath));
  await fake.app.vault.process(fake.file(projectPath), (text) => `${text}- [ ] 新写的\n`);
  await assert.rejects(brain.taskActions.restoreNotes(again), /无法撤销/);
  assert.match(content(projectPath), /订票/);

  const status = await brain.items.setStatus(fake.file(projectPath), '暂停');
  await brain.items.revert(status);
  assert.match(content(projectPath), /status: 进行中/);
  const learning = fake.file('第二大脑/项目/学习.md');
  await brain.items.revert(await brain.items.setStatus(learning, '进行中'));
  assert.doesNotMatch(
    content('第二大脑/项目/学习.md'),
    /status/,
    'a status it did not have is removed',
  );
  const dates = await brain.items.setDates(fake.file(projectPath), { deadline: '2026-12-15' });
  await brain.items.setStatus(fake.file(projectPath), '已完成');
  await brain.items.revert(dates);
  assert.match(content(projectPath), /deadline: 2026-11-30/);
  const changedSince = await brain.items.setStatus(fake.file(projectPath), '暂停');
  await fake.app.fileManager.processFrontMatter(fake.file(projectPath), (properties) => {
    properties.status = '计划中';
  });
  await assert.rejects(brain.items.revert(changedSince), /无法撤销/);
});

test('quick capture tells the date it will read from a task before saving', async () => {
  const { brain, settings } = await setup();
  assert.equal(brain.capture.parse('明天交报告').due, '2026-10-28');
  assert.equal(brain.capture.parse('交报告 📅 2026-11-01').due, undefined, 'a written date wins');
  assert.equal(brain.capture.parse('交报告').due, undefined);
  settings.naturalDates = false;
  assert.equal(brain.capture.parse('明天交报告').due, undefined);
});

test('quick capture writes a rule and a priority read from the text as the Tasks plugin has them', async () => {
  const project = '第二大脑/项目/发布.md';
  const { brain, fake, settings } = await setup({ [project]: '## 任务\n' });
  await brain.capture.task('写周报 每周五 !高');
  await brain.capture.task('Water plants every 3 days !low', { myDay: true });
  await brain.capture.taskIn(fake.file(project), '每月最后一天 对账', '任务');
  const lines = fake
    .file(settings.inboxTaskFile)
    .content.split('\n')
    .filter((line) => line.startsWith('- [ ]'));
  assert.deepEqual(lines, [
    '- [ ] 写周报 ⏫ 🔁 每周五 📅 2026-10-30',
    '- [ ] Water plants 🔽 🔁 every 3 days ⏳ 2026-10-27 📅 2026-10-27',
  ]);
  assert.equal(fake.file(project).content, '## 任务\n\n- [ ] 对账 🔁 每月最后一天 📅 2026-10-31\n');
  // Read back, they repeat and have their priority.
  const tasks = await brain.tasks.all();
  const report = tasks.find((task) => task.description === '写周报');
  assert.deepEqual(
    [report.priority, report.recurrence, report.due],
    ['high', '每周五', '2026-10-30'],
  );
});

test('quick capture writes a time said in the text as a reminder on the due date', async () => {
  const { brain, fake, settings } = await setup();
  await brain.capture.task('明天下午3点 开会');
  // 09:00 now: 8 o'clock has passed, so tomorrow.
  await brain.capture.task('8点 晨跑');
  await brain.capture.task('每周五 下午4点 周报 !高');
  const lines = fake
    .file(settings.inboxTaskFile)
    .content.split('\n')
    .filter((line) => line.startsWith('- [ ]'));
  assert.deepEqual(lines, [
    '- [ ] 明天下午3点 开会 (@2026-10-28 15:00) 📅 2026-10-28',
    '- [ ] 8点 晨跑 (@2026-10-28 08:00) 📅 2026-10-28',
    '- [ ] 下午4点 周报 (@2026-10-30 16:00) ⏫ 🔁 每周五 📅 2026-10-30',
  ]);
  const [meeting] = await brain.tasks.all();
  assert.equal(meeting.description, '明天下午3点 开会 (@2026-10-28 15:00)');
});

test('reminders of open tasks come at their time, once, and those missed long ago are let go', async () => {
  const path = '第二大脑/任务.md';
  const { brain } = await setup({
    [path]: [
      '- [ ] 开会 (@2026-10-27 08:30)',
      '- [ ] 交周报 (@2026-10-27)',
      '- [x] 已完成的 (@2026-10-27 08:00) ✅ 2026-10-27',
      '- [ ] 下午的 (@2026-10-27 15:00)',
      '- [ ] 上周的 (@2026-10-20 08:00)',
      '- [ ] 没有提醒 📅 2026-10-27',
    ].join('\n'),
  });
  const now = new Date(2026, 9, 27, 9, 0).getTime();
  const due = await brain.reminders.due(now, new Set());
  // The one without a time comes at nine, the default.
  assert.deepEqual(
    due.map((item) => [item.task.description, item.reminder.time]),
    [
      ['开会 (@2026-10-27 08:30)', '08:30'],
      ['交周报 (@2026-10-27)', '09:00'],
    ],
  );
  assert.deepEqual(await brain.reminders.due(now, new Set(due.map((item) => item.key))), []);
  assert.equal(await brain.reminders.next(now), new Date(2026, 9, 27, 15, 0).getTime());
  assert.equal(await brain.reminders.next(new Date(2026, 9, 27, 16, 0).getTime()), null);
});

test('refuses to guess: unknown recurrence and lines changed meanwhile are left alone', async () => {
  const path = '第二大脑/项目/健身.md';
  const { fake, brain } = await setup({ [path]: '- [ ] 健身 🔁 every full moon\n- [ ] 拉伸\n' });
  const [gym, stretch] = await brain.tasks.all();
  assert.equal(brain.taskActions.canComplete(gym), false);
  await assert.rejects(brain.taskActions.setDone(gym, true), /重复规则/);

  await fake.app.vault.process(
    fake.file(path),
    (text) => `# 新标题\n${text.replace('拉伸', '拉伸 10 分钟')}`,
  );
  await assert.rejects(brain.taskActions.plan(stretch, { myDay: true }), /已在笔记中被修改/);
  const moved = (await brain.tasks.all()).find((task) => task.recurrence === 'every full moon');
  assert.ok(moved, 'the recurring task is still there');
});

test('plans a task found again after lines were inserted above it', async () => {
  const path = '第二大脑/任务.md';
  const { fake, brain } = await setup({ [path]: '- [ ] 写周报\n' });
  const [task] = await brain.tasks.all();
  await fake.app.vault.process(fake.file(path), (text) => `# 任务\n\n${text}`);
  await brain.taskActions.plan(task, { myDay: true, priority: 'high' });
  assert.equal(fake.file(path).content, '# 任务\n\n- [ ] 写周报 ⏫ ⏳ 2026-10-27\n');
});

test('processes an inbox task with its sub-items into a project, or into the task list', async () => {
  const inboxPath = DEFAULT_SETTINGS.inboxTaskFile;
  const projectPath = '第二大脑/项目/发布.md';
  const { fake, brain } = await setup({
    [inboxPath]: '# 任务收件箱\n\n- [ ] 写发布说明\n    - [ ] 列出新功能\n- [ ] 订机票\n',
    [projectPath]: `${PROJECT('进行中', '- [ ] 已有任务\n')}\n## 笔记\n`,
  });
  const [notes, flight] = (await brain.tasks.all()).filter(
    (task) => task.sourceKind === 'inbox' && task.indent === '',
  );
  await brain.taskActions.process(
    notes,
    { due: '2026-10-30', priority: 'high', myDay: false },
    fake.file(projectPath),
  );
  assert.equal(
    fake.file(projectPath).content,
    '---\nstatus: 进行中\n---\n## 任务\n\n- [ ] 已有任务\n- [ ] 写发布说明 ⏫ 📅 2026-10-30\n    - [ ] 列出新功能\n\n## 笔记\n',
  );

  const [remaining] = (await brain.tasks.all()).filter((task) => task.sourceKind === 'inbox');
  assert.equal(remaining.description, flight.description);
  await brain.taskActions.process(remaining, { myDay: true }, null);
  assert.equal(fake.file(inboxPath).content, '# 任务收件箱\n\n');
  assert.match(
    fake.file(DEFAULT_SETTINGS.taskFile).content,
    /不属于任何项目的任务。\n\n- \[ \] 订机票 ⏳ 2026-10-27\n$/,
  );
});

test('files inbox notes into the notes library with type and links', async () => {
  const { fake, brain } = await setup({
    '第二大脑/资源/写作.md': '---\ncreated: 2026-10-01\n---\n',
    '第二大脑/收件箱/好句子.md': '---\ncreated: 2026-10-26\n---\n\n摘录\n',
  });
  const note = fake.file('第二大脑/收件箱/好句子.md');
  assert.equal(brain.inbox.isInbox(note), true);
  assert.equal(
    brain.inbox.isInbox(
      (await brain.capture.task('x')) && fake.file(DEFAULT_SETTINGS.inboxTaskFile),
    ),
    false,
  );
  await brain.inbox.process(note, brain.itemTypes().note, {
    type: '读书笔记',
    resource: '第二大脑/资源/写作.md',
    project: '',
  });
  assert.equal(note.path, '第二大脑/笔记/好句子.md');
  assert.match(
    note.content,
    /created: 2026-10-26\ntype: 读书笔记\nresource:\n {2}- "\[\[写作\]\]"\n---\n\n摘录/,
  );
  assert.equal(brain.inbox.isInbox(note), false);
});

test('turns an inbox note into a renamed project, rewriting only the properties the form changed', async () => {
  const { fake, brain } = await setup({
    '第二大脑/领域/生活.md': '',
    '第二大脑/项目/甲.md': PROJECT('进行中'),
    '第二大脑/项目/乙.md': PROJECT('进行中'),
    '第二大脑/收件箱/去京都.md':
      '\uFEFF---\r\ncreated: 2026-10-20\r\ntype: 网页剪藏\r\nsource: https://example.com/a?b=1\r\nproject:\r\n  - "[[甲]]"\r\n  - "[[乙]]"\r\n---\r\n\r\n看红叶\r\n',
  });
  const types = brain.itemTypes();
  const note = fake.file('第二大脑/收件箱/去京都.md');
  const current = brain.inbox.currentValues(note, types.note);
  assert.deepEqual(current, {
    type: '网页剪藏',
    project: '第二大脑/项目/甲.md',
    source: 'https://example.com/a?b=1',
  });

  // Converting: the project's own fields are set, and properties of the note stay.
  await brain.inbox.process(
    note,
    types.project,
    { status: '计划中', deadline: '2026-11-30', area: '第二大脑/领域/生活.md' },
    { name: '京都: 旅行?', current: brain.inbox.currentValues(note, types.project) },
  );
  assert.equal(note.path, '第二大脑/项目/京都 旅行.md');
  assert.equal(
    note.content,
    '\uFEFF---\r\ncreated: 2026-10-20\r\ntype: 网页剪藏\r\nsource: "https://example.com/a?b=1"\r\nproject:\r\n  - "[[甲]]"\r\n  - "[[乙]]"\r\nstatus: 计划中\r\ndeadline: 2026-11-30\r\narea:\r\n  - "[[生活]]"\r\n---\r\n\r\n看红叶\r\n',
  );
  const [project] = brain.catalog.projects().filter((item) => item.file === note);
  assert.deepEqual(
    [project.status, project.created, project.areas[0].basename],
    ['计划中', '2026-10-20', '生活'],
  );
});

test('processing a note keeps untouched links and removes a value cleared in the form', async () => {
  const { fake, brain } = await setup({
    '第二大脑/项目/甲.md': PROJECT('进行中'),
    '第二大脑/项目/乙.md': PROJECT('进行中'),
    '第二大脑/收件箱/记录.md':
      '---\ntype: 网页剪藏\nsource: https://example.com\nproject:\n  - "[[甲]]"\n  - "[[乙]]"\n---\n',
  });
  const type = brain.itemTypes().note;
  const note = fake.file('第二大脑/收件箱/记录.md');
  const current = brain.inbox.currentValues(note, type);
  await brain.inbox.process(note, type, { ...current, source: undefined }, { current });
  assert.equal(note.path, '第二大脑/笔记/记录.md');
  assert.equal(note.content, '---\ntype: 网页剪藏\nproject:\n  - "[[甲]]"\n  - "[[乙]]"\n---\n');
});

test('processing several notes alike keeps what each note has for fields left empty', async () => {
  const { fake, brain } = await setup({
    '第二大脑/资源/写作.md': '',
    '第二大脑/收件箱/剪藏.md': '---\ntype: 网页剪藏\n---\n',
    '第二大脑/收件箱/想法.md': '想法',
  });
  const type = brain.itemTypes().note;
  for (const path of ['第二大脑/收件箱/剪藏.md', '第二大脑/收件箱/想法.md'])
    await brain.inbox.process(fake.file(path), type, {
      type: '',
      resource: '第二大脑/资源/写作.md',
    });
  assert.equal(
    fake.file('第二大脑/笔记/剪藏.md').content,
    '---\ntype: 网页剪藏\nresource:\n  - "[[写作]]"\n---\n',
  );
  assert.equal(
    fake.file('第二大脑/笔记/想法.md').content,
    '---\nresource:\n  - "[[写作]]"\n---\n想法',
  );
});

test('turns an inbox task into a project whose tasks are its sub-items, keeping CRLF and callouts', async () => {
  const inbox = DEFAULT_SETTINGS.inboxTaskFile;
  const { fake, brain } = await setup({
    [inbox]:
      '\uFEFF# 任务收件箱\r\n\r\n- [ ] 搬家 #生活 📅 2026-11-20\r\n\r\n    - [ ] 找房\r\n        - [ ] 比价\r\n    - [ ] 打包\r\n- [ ] 保留\r\n> [!todo]\r\n> - [ ] 旅行\r\n>     - [ ] 订票\r\n',
  });
  const types = brain.itemTypes();
  const [move] = await brain.tasks.all();
  const project = await brain.creator.create(types.project, '搬家', { deadline: move.due });
  await brain.taskActions.promote(move, project);
  assert.match(
    fake.file(project.path).content,
    /deadline: 2026-11-20\n[\s\S]*## 任务\n\n%%.*%%\n\n- \[ \] 找房\n {4}- \[ \] 比价\n- \[ \] 打包\n\n## 笔记\n$/,
  );
  assert.equal(
    fake.file(inbox).content,
    '\uFEFF# 任务收件箱\r\n\r\n- [ ] 保留\r\n> [!todo]\r\n> - [ ] 旅行\r\n>     - [ ] 订票\r\n',
  );

  const trip = (await brain.tasks.all()).find((task) => task.description === '旅行');
  const quoted = await brain.creator.create(types.project, '旅行', {});
  await brain.taskActions.promote(trip, quoted);
  assert.match(fake.file(quoted.path).content, /## 任务\n\n%%.*%%\n\n- \[ \] 订票\n\n## 笔记/);
  const keep = (await brain.tasks.all()).find((task) => task.description === '保留');
  const single = await brain.creator.create(types.project, '保留', {});
  const created = fake.file(single.path).content;
  await brain.taskActions.promote(keep, single);
  assert.equal(fake.file(single.path).content, created, 'a task without sub-items adds no tasks');
  assert.equal(fake.file(inbox).content, '\uFEFF# 任务收件箱\r\n\r\n> [!todo]\r\n');
});

test('processes selected tasks alike in note order, moving sub-tasks with their selected parent', async () => {
  const inbox = DEFAULT_SETTINGS.inboxTaskFile;
  const { fake, brain, settings } = await setup({
    [inbox]:
      '- [ ] 写信\r\n- [ ] 搬家 📅 2026-11-20\r\n    - [ ] 找房\r\n    - [ ] 打包\r\n- [ ] 买菜\r\n- [ ] 买菜\r\n',
  });
  const tasks = await brain.tasks.all();
  const pick = (name, index = 0) => tasks.filter((task) => task.description === name)[index];
  const { errors } = await brain.taskActions.processEach(
    [pick('买菜', 1), pick('找房'), pick('搬家'), pick('写信')],
    { due: '2026-11-01', myDay: undefined, priority: undefined },
    null,
  );
  assert.deepEqual(errors, []);
  assert.equal(fake.file(inbox).content, '- [ ] 买菜\r\n');
  assert.match(
    fake.file(settings.taskFile).content,
    /\n\n- \[ \] 写信 📅 2026-11-01\n- \[ \] 搬家 📅 2026-11-01\n {4}- \[ \] 找房 📅 2026-11-01\n {4}- \[ \] 打包\n- \[ \] 买菜 📅 2026-11-01\n$/,
  );

  const changed = await setup({ [inbox]: '- [ ] 一\n- [ ] 二\n' });
  const [one, two] = await changed.brain.tasks.all();
  await changed.fake.app.vault.process(changed.fake.file(inbox), (text) =>
    text.replace('一', '改'),
  );
  const { errors: failures } = await changed.brain.taskActions.processEach([one, two], {}, null);
  assert.equal(failures.length, 1);
  assert.match(String(failures[0]), /任务已在笔记中/);
  assert.equal(changed.fake.file(inbox).content, '- [ ] 改\n');
});

test('archives and restores items into per-kind archive folders', async () => {
  const { fake, brain } = await setup({
    '第二大脑/项目/旧项目.md': PROJECT('已完成'),
    '第二大脑/领域/健康.md': '---\ncreated: 2026-01-01\n---\n',
    '第二大脑/收件箱/想法.md': '想法',
  });
  const project = fake.file('第二大脑/项目/旧项目.md');
  await brain.archiver.archive(project);
  assert.equal(project.path, '第二大脑/归档/项目/旧项目.md');
  assert.match(project.content, /archived: 2026-10-27/);
  assert.deepEqual(brain.catalog.projects().length, 0);
  assert.deepEqual(
    brain.catalog.projects(true).map((item) => item.file.basename),
    ['旧项目'],
  );
  assert.equal(brain.archiver.canArchive(project), false);
  assert.equal(brain.archiver.canArchive(fake.file('第二大脑/收件箱/想法.md')), false);

  await brain.archiver.restore(project);
  assert.equal(project.path, '第二大脑/项目/旧项目.md');
  assert.doesNotMatch(project.content, /archived/);
  await brain.archiver.archive(fake.file('第二大脑/领域/健康.md'));
  assert.ok(fake.file('第二大脑/归档/领域/健康.md'));
});

test('summarizes projects, areas, resources and notes for the dashboard', async () => {
  const { fake, brain } = await setup({
    '第二大脑/领域/工作.md': '',
    '第二大脑/资源/写作.md': '',
    '第二大脑/项目/B 暂停.md': PROJECT('on hold'),
    '第二大脑/项目/A 进行.md':
      '---\nstatus: Doing\ndeadline: 2026-11-30\narea:\n  - "[[工作]]"\n---\n- [x] 一\n- [ ] 二\n- [-] 取消\n',
    '第二大脑/项目/C 无状态.md': '- [ ] 下一步\n',
    '第二大脑/笔记/旧笔记.md':
      '---\ntype: 会议记录\narea: "[[工作]]"\nresource:\n  - "[[写作]]"\n---\n',
    '第二大脑/笔记/新笔记.md': '正文',
    [DEFAULT_SETTINGS.inboxTaskFile]: '- [ ] 收件箱任务\n',
    '第二大脑/收件箱/想法.md': '想法',
  });
  const projects = brain.catalog.projects();
  assert.deepEqual(
    projects.map((project) => [project.file.basename, project.status]),
    [
      ['A 进行', '进行中'],
      ['C 无状态', '进行中'],
      ['B 暂停', '暂停'],
    ],
  );
  assert.deepEqual(
    [projects[0].openTasks, projects[0].doneTasks, projects[0].deadline],
    [1, 1, '2026-11-30'],
  );
  assert.deepEqual(
    projects[0].areas.map((area) => area.basename),
    ['工作'],
  );

  const [work] = brain.catalog.topics('area');
  assert.deepEqual(
    [work.projects.map((file) => file.basename), work.notes.map((file) => file.basename)],
    [['A 进行'], ['旧笔记']],
  );
  assert.deepEqual(
    brain.catalog.topics('resource')[0].notes.map((file) => file.basename),
    ['旧笔记'],
  );

  fake.file('第二大脑/笔记/新笔记.md').stat.mtime = 9999;
  assert.deepEqual(
    brain.catalog.notes().map((note) => [note.file.basename, note.type]),
    [
      ['新笔记', '笔记'],
      ['旧笔记', '会议记录'],
    ],
  );
  assert.deepEqual(
    brain.catalog.inboxNotes().map((file) => file.basename),
    ['想法'],
  );
});

test('measures the weekly review and keeps one review note per week', async () => {
  const { fake, brain } = await setup({
    '第二大脑/项目/停滞.md': PROJECT('进行中'),
    '第二大脑/项目/推进.md': PROJECT(
      '进行中',
      '- [ ] 逾期 📅 2026-10-20\n- [ ] 下周 📅 2026-11-01\n- [x] 完成 ✅ 2026-10-25\n',
    ),
    '第二大脑/领域/工作.md': '',
    [DEFAULT_SETTINGS.inboxTaskFile]: '- [ ] 待整理\n',
    '第二大脑/收件箱/想法.md': '想法',
  });
  const snapshot = await brain.review.snapshot();
  assert.deepEqual(
    [
      snapshot.week,
      snapshot.inbox,
      snapshot.overdue,
      snapshot.activeProjects,
      snapshot.completedTasks,
      snapshot.upcoming,
      snapshot.areas,
    ],
    ['2026-W44', 2, 1, 2, 1, 1, 1],
  );
  assert.deepEqual(snapshot.stalledProjects, ['[[停滞]]']);

  const note = await brain.review.note();
  assert.equal(note.path, '第二大脑/笔记/每周回顾 2026-W44.md');
  assert.equal(
    (await brain.review.note()).path,
    note.path,
    'a second review this week reopens the same note',
  );
  assert.doesNotMatch(fake.file(note.path).content, /\[ \]/);
});

test('creates the folder structure once and explains a file that blocks a folder', async () => {
  const { fake, brain } = await setup();
  await brain.ensureFolders();
  await brain.ensureFolders();
  for (const folder of [
    '第二大脑/收件箱',
    '第二大脑/项目',
    '第二大脑/领域',
    '第二大脑/资源',
    '第二大脑/笔记',
    '第二大脑/归档',
  ]) {
    assert.ok(fake.entries.get(folder) instanceof TFolder, folder);
  }
  const blocked = await setup({ 第二大脑: 'a file named like the root folder' });
  await assert.rejects(blocked.brain.ensureFolders(), /是一个文件/);
});

test('leaves templates and excluded folders out of the task lists', async () => {
  const { fake, brain, settings } = await setup(
    {
      '模板/日记模板.md': '- [ ] 模板里的任务\n',
      'Templater/周报.md': '- [ ] Templater 的任务\n',
      '附件/日记.md': '- [ ] 日记模板的任务\n',
      '存档/旧.md': '- [ ] 排除的任务\n',
      '日记/2026-10-27.md': '- [ ] 真正的任务\n',
      '第二大脑/模板/项目模板.md': '- [ ] 设置中的模板\n',
    },
    { excludedFolders: ['存档'], templates: { project: '第二大脑/模板/项目模板.md' } },
  );
  fake.app.internalPlugins = {
    getPluginById: (id) =>
      ({
        templates: { instance: { options: { folder: '模板/' } } },
        'daily-notes': { instance: { options: { template: '附件/日记' } } },
      })[id] ?? null,
  };
  fake.app.plugins = {
    plugins: { 'templater-obsidian': { settings: { templates_folder: 'Templater' } } },
  };
  assert.deepEqual(
    (await brain.tasks.all()).map((task) => task.description),
    ['真正的任务'],
  );
  settings.excludedFolders = [];
  brain.tasks.invalidate();
  assert.ok((await brain.tasks.all()).some((task) => task.description === '排除的任务'));
});

test('counts only tagged checkboxes when a task tag is set, and tags captured tasks', async () => {
  const { fake, brain } = await setup(
    {
      '日记/2026-10-27.md': '- [ ] 购物清单里的牛奶\n- [ ] 写周报 #task 📅 2026-10-30\n',
    },
    { taskTag: '#task' },
  );
  const tasks = await brain.tasks.all();
  assert.deepEqual(
    tasks.map((task) => [task.description, task.due]),
    [['写周报', '2026-10-30']],
    'the tag is not shown',
  );
  await brain.capture.task('订机票');
  assert.match(fake.file(DEFAULT_SETTINGS.inboxTaskFile).content, /- \[ \] 订机票 #task\n$/);
});

test('reads, completes and files tasks inside callouts', async () => {
  const path = '日记/2026-10-27.md';
  const { fake, brain } = await setup({
    [path]: '# 今天\n\n> [!todo] 待办\n> - [ ] 回电话 📅 2026-10-27\n>     - [ ] 查号码\n',
  });
  const [call, lookUp] = await brain.tasks.all();
  assert.deepEqual(
    [call.description, call.quoted, lookUp.parent.description],
    ['回电话', true, '回电话'],
  );
  await brain.taskActions.setDone(lookUp, true);
  assert.match(fake.file(path).content, />     - \[x\] 查号码 ✅ 2026-10-27\n$/);

  const [open] = await brain.tasks.all();
  await brain.taskActions.moveTo(open, null);
  assert.equal(fake.file(path).content, '# 今天\n\n> [!todo] 待办\n');
  assert.match(
    fake.file(DEFAULT_SETTINGS.taskFile).content,
    /\n- \[ \] 回电话 📅 2026-10-27\n {4}- \[x\] 查号码 ✅ 2026-10-27\n$/,
  );
});

test('keeps sub-tasks under their parent: counted once in project progress, summarized on the parent', async () => {
  const { brain } = await setup({
    '第二大脑/项目/发布.md': PROJECT(
      '进行中',
      '- [ ] 写文档\n    - [x] 大纲\n    - [ ] 初稿\n- [x] 定日期\n',
    ),
  });
  const [project] = brain.catalog.projects();
  assert.deepEqual(
    [project.openTasks, project.doneTasks],
    [1, 1],
    'two top-level tasks, sub-tasks not counted again',
  );
  const docs = (await brain.tasks.all()).find((task) => task.description === '写文档');
  assert.deepEqual(docs.subtasks, { open: 1, done: 1 });
});

test("remembers this week's review steps in the settings, and starts the next week empty", async () => {
  const { brain, settings, saves } = await setup();
  await brain.review.setStepDone('inbox', true);
  await brain.review.setStepDone('plan', true);
  await brain.review.setStepDone('plan', false);
  assert.deepEqual(settings.reviewProgress, { '2026-W44': ['inbox'] });
  assert.equal(saves(), 3);
  assert.deepEqual(brain.review.doneSteps(), ['inbox']);
  settings.reviewProgress = { '2026-W43': ['inbox'] };
  assert.deepEqual(brain.review.doneSteps(), []);
});

test('names review notes after the review type of the vocabulary', async () => {
  const { brain, settings } = await setup();
  settings.vocabulary = { ...settings.vocabulary, reviewNoteType: '周复盘' };
  const note = await brain.review.note();
  assert.equal(note.path, '第二大脑/笔记/周复盘 2026-W44.md');
  assert.match(note.content, /^---\ntype: 周复盘\n/);
});

test("creates items from the user's template note, keeping the form values as properties", async () => {
  const { fake, brain } = await setup(
    {
      '模板/项目.md': '---\ntags: 项目\n---\n# {{title}}\n\n开始于 {{date}} {{time}}\n',
    },
    { templates: { project: '模板/项目.md' } },
  );
  const project = await brain.creator.create(brain.itemTypes().project, '发布: 2.0', {
    status: '计划中',
  });
  const content = fake.file(project.path).content;
  assert.match(content, /tags: 项目\nstatus: 计划中\ncreated: 2026-10-27\n---/);
  assert.match(content, /# 发布 2.0\n\n开始于 2026-10-27 09:00\n$/);
});

test('creates goals and people in their own folders, and projects link to their goal', async () => {
  const { fake, brain } = await setup();
  const types = brain.itemTypes();
  const goal = await brain.creator.create(types.goal, '跑完马拉松', { deadline: '2027-04-01' });
  const person = await brain.creator.create(types.person, '张三', {
    organization: 'NeuraPress',
    email: 'z@example.com',
  });
  const project = await brain.creator.create(types.project, '训练计划', {
    status: '进行中',
    goal: goal.path,
  });
  assert.equal(goal.path, '第二大脑/目标/跑完马拉松.md');
  assert.equal(person.path, '第二大脑/人员/张三.md');
  assert.match(fake.file(person.path).content, /organization: NeuraPress\nemail: "z@example.com"/);
  assert.deepEqual(
    brain.catalog.projects()[0].goals.map((file) => file.basename),
    ['跑完马拉松'],
  );
  assert.ok(brain.catalog.items('goal').includes(goal));
  await brain.archiver.archive(person);
  assert.equal(person.path, '第二大脑/归档/人员/张三.md');
});

test('a catalog snapshot reads the vault once and resolves a note’s links only when they are read', async () => {
  const { fake, brain } = await setup({
    '第二大脑/项目/发布.md': PROJECT('进行中'),
    '第二大脑/领域/工作.md': '',
    '第二大脑/笔记/甲.md': '---\narea: "[[工作]]"\n---\n',
    '第二大脑/笔记/乙.md': '---\nproject: "[[发布]]"\n---\n',
  });
  let scans = 0;
  let resolved = 0;
  const list = fake.app.vault.getMarkdownFiles;
  fake.app.vault.getMarkdownFiles = () => (scans++, list());
  const resolve = fake.app.metadataCache.getFirstLinkpathDest;
  fake.app.metadataCache.getFirstLinkpathDest = (...args) => (resolved++, resolve(...args));

  const snapshot = brain.catalog.snapshot();
  const notes = snapshot.notes();
  assert.equal(resolved, 0, 'listing notes resolves no links');
  assert.deepEqual(
    notes.find((note) => note.file.basename === '甲').links.map((file) => file.basename),
    ['工作'],
  );
  assert.equal(resolved, 1, 'only the note read');
  snapshot.projects();
  snapshot.topics('area');
  snapshot.inboxNotes();
  snapshot.items('note').sort().reverse();
  assert.equal(scans, 1, 'one pass over the vault for the whole render');
  assert.deepEqual(
    snapshot.items('note').map((file) => file.basename),
    notes.map((note) => note.file.basename).reverse(),
    'sorting a copy leaves the snapshot as it was',
  );

  await fake.add('第二大脑/笔记/丙.md', '');
  assert.equal(snapshot.notes().length, 2, 'a snapshot keeps its answers');
  assert.equal(brain.catalog.notes().length, 3, 'the catalog itself reads the vault again');
});

test('only changes the dashboard can show redraw it: brain notes, the daily note and tasks elsewhere', async () => {
  const { fake, brain, settings } = await setup({
    '第二大脑/笔记/笔记.md': '正文',
    '随笔/散文.md': '只有文字',
    '随笔/清单.md': '- [ ] 散落的任务\n',
    '日记/2026-10-27.md': '今天',
  });
  const affects = (path) => brain.affects(fake.file(path));
  assert.equal(affects('第二大脑/笔记/笔记.md'), true);
  assert.equal(affects('随笔/散文.md'), false, 'typing in an unrelated note');
  assert.equal(affects('随笔/清单.md'), true);
  assert.equal(affects('日记/2026-10-27.md'), false);

  // The last task removed: the note no longer has tasks, but the dashboard still shows the old one.
  await brain.tasks.all();
  fake.file('随笔/清单.md').content = '任务已删除';
  assert.equal(affects('随笔/清单.md'), true);

  fake.app.internalPlugins = {
    getPluginById: (id) =>
      id === 'daily-notes' ? { enabled: true, instance: { options: { folder: '日记' } } } : null,
  };
  assert.equal(affects('日记/2026-10-27.md'), true, "today's note is on the home page");
  settings.taskScope = 'brain';
  brain.tasks.invalidate();
  fake.file('随笔/清单.md').content = '- [ ] 散落的任务\n';
  assert.equal(affects('随笔/清单.md'), false, 'tasks outside the brain are not collected');
});

test('typing text the dashboard does not show redraws nothing, or later in notes of the brain', async () => {
  const { fake, brain } = await setup({
    '第二大脑/项目/发布.md': PROJECT('进行中', '- [ ] 写提纲\n'),
    '随笔/清单.md': '- [ ] 散落的任务\n',
    '随笔/散文.md': '只有文字',
    '日记/2026-10-27.md': '今天\n- [ ] 日记任务\n',
  });
  const edit = (path, text) => {
    fake.file(path).content = text;
    return brain.changeOf(fake.file(path), text);
  };
  const project = '第二大脑/项目/发布.md';
  assert.equal(edit(project, PROJECT('进行中', '- [ ] 写提纲\n')), 'content', 'first change');
  assert.equal(edit(project, PROJECT('进行中', '背景\n\n- [ ] 写提纲\n')), 'edited');
  assert.equal(edit(project, PROJECT('进行中', '背景\n\n- [x] 写提纲\n')), 'content');
  assert.equal(edit(project, PROJECT('暂停', '背景\n\n- [x] 写提纲\n')), 'content');
  const list = '随笔/清单.md';
  assert.equal(edit(list, '- [ ] 散落的任务\n'), 'content');
  assert.equal(edit(list, '先写一段\n\n- [ ] 散落的任务\n'), 'none', 'only its tasks show');
  assert.equal(edit(list, '先写一段\n\n- [ ] 散落的任务 📅 2026-10-30\n'), 'content');
  assert.equal(edit('随笔/散文.md', '只有文字，又多了一些'), 'none');

  fake.app.internalPlugins = {
    getPluginById: (id) =>
      id === 'daily-notes' ? { enabled: true, instance: { options: { folder: '日记' } } } : null,
  };
  const daily = '日记/2026-10-27.md';
  assert.equal(edit(daily, '今天\n- [ ] 日记任务\n'), 'content');
  assert.equal(edit(daily, '今天写了更多\n- [ ] 日记任务\n'), 'content', 'its beginning shows');
});

test('cached tasks follow changed settings without being read again needlessly', async () => {
  const { fake, brain, settings } = await setup({
    '第二大脑/项目/发布.md': PROJECT('进行中', '- [ ] 项目任务 #task\n'),
    '计划/旅行.md': '- [ ] 订机票\n',
  });
  let reads = 0;
  const read = fake.app.vault.cachedRead;
  fake.app.vault.cachedRead = async (file) => {
    reads++;
    return read(file);
  };
  const sources = async () =>
    (await brain.tasks.all()).map((task) => `${task.description}:${task.sourceKind}`).sort();
  assert.deepEqual(await sources(), ['订机票:note', '项目任务 #task:project']);
  settings.openOnStartup = true;
  settings.upcomingDays = 14;
  await brain.tasks.all();
  assert.equal(reads, 2, 'settings the tasks do not depend on keep the cache');

  // What a note is, and which checkboxes are tasks, are read again under the new settings.
  settings.projectsFolder = '计划';
  assert.deepEqual(await sources(), ['订机票:project', '项目任务 #task:note']);
  settings.taskTag = '#task';
  assert.deepEqual(await sources(), ['项目任务:note']);

  // A note saved again while it is read looks changed afterwards, so the newer text is read too.
  const file = fake.file('计划/旅行.md');
  file.content = '- [ ] 订机票 #task\n';
  file.stat.mtime++;
  fake.app.vault.cachedRead = async (target) => {
    const text = await read(target);
    if (target === file && !file.content.includes('订酒店')) {
      file.content += '- [ ] 订酒店 #task\n';
      file.stat.mtime++;
    }
    return text;
  };
  assert.deepEqual(await sources(), ['订机票:project', '项目任务:note']);
  fake.app.vault.cachedRead = read;
  assert.deepEqual(await sources(), ['订机票:project', '订酒店:project', '项目任务:note']);
});

test('the task list is the very same while no note changed, and new once one did', async () => {
  const { fake, brain } = await setup({
    '第二大脑/项目/发布.md': PROJECT('进行中', '- [ ] 写提纲\n'),
    '日记/2026-10-27.md': '- [ ] 买菜\n',
  });
  const first = await brain.tasks.all();
  assert.equal(await brain.tasks.all(), first);
  await fake.app.vault.process(fake.file('第二大脑/项目/发布.md'), (text) => `${text}- [ ] 定稿\n`);
  const changed = await brain.tasks.all();
  assert.notEqual(changed, first);
  assert.equal(changed.length, 3);
  assert.equal(await brain.tasks.all(), changed);
  // A note read for the home page meanwhile, e.g. today's daily note, makes a new list too.
  await fake.app.vault.process(fake.file('日记/2026-10-27.md'), (text) => `${text}- [ ] 跑步\n`);
  await brain.tasks.inNote(fake.file('日记/2026-10-27.md'));
  assert.equal((await brain.tasks.all()).length, 4);
});

test('tasks kept from the last session are used until their note changes', async () => {
  const files = {
    '第二大脑/项目/发布.md': PROJECT('进行中', '- [ ] 写提纲\n'),
    '日记/2026-10-27.md': '- [ ] 买菜\n',
    '日记/2026-10-26.md': '- [ ] 旧任务\n',
  };
  const kept = new Map();
  const store = {
    load: async () => [...kept.values()],
    save: async (changed, removed) => {
      for (const entry of changed) kept.set(entry.path, structuredClone(entry));
      for (const path of removed) kept.delete(path);
    },
  };
  const first = await setup(files);
  await first.brain.tasks.all();
  await first.brain.tasks.save(store);
  assert.deepEqual([...kept.keys()].sort(), Object.keys(files).sort());
  assert.equal('file' in kept.get('日记/2026-10-27.md').tasks[0], false, 'notes are kept by path');

  // The next session: the same notes, one of them edited while Obsidian was closed.
  const next = await setup(files);
  for (const [path, entry] of kept) next.fake.file(path).stat.mtime = entry.mtime;
  const edited = next.fake.file('日记/2026-10-27.md');
  edited.content = '- [ ] 买菜\n- [ ] 买水果\n';
  edited.stat.size = edited.content.length;
  const reads = [];
  const read = next.fake.app.vault.cachedRead;
  next.fake.app.vault.cachedRead = async (file) => {
    reads.push(file.path);
    return read(file);
  };
  next.brain.tasks.restore(await store.load());
  const tasks = await next.brain.tasks.all();
  assert.deepEqual(reads, ['日记/2026-10-27.md'], 'only the edited note is read');
  assert.deepEqual(
    tasks.map((task) => task.description).sort(),
    ['买水果', '买菜', '写提纲', '旧任务'].sort(),
  );
  assert.equal(
    tasks.find((task) => task.description === '写提纲').file,
    next.fake.file('第二大脑/项目/发布.md'),
  );

  // A note gone is dropped from what is kept; a failed save keeps everything for the next try.
  next.fake.entries.delete('日记/2026-10-26.md');
  await next.brain.tasks.all();
  await assert.rejects(
    next.brain.tasks.save({
      save: async () => {
        throw new Error('满了');
      },
    }),
    /满了/,
  );
  await next.brain.tasks.save(store);
  assert.deepEqual([...kept.keys()].sort(), ['日记/2026-10-27.md', '第二大脑/项目/发布.md']);
  assert.equal(kept.get('日记/2026-10-27.md').tasks.length, 2);
});

test('the weekly review counts the same from the tasks and catalog of a page as on its own', async () => {
  const { brain } = await setup({
    '第二大脑/项目/推进.md': PROJECT('进行中', '- [ ] 下一步\n'),
    '第二大脑/项目/停滞.md': PROJECT('进行中', '- [x] 做完了\n- [ ] 以后再说 #某天\n'),
    '第二大脑/项目/计划.md': PROJECT('计划中'),
    '第二大脑/收件箱/想法.md': '想法',
    '第二大脑/领域/健康.md': '',
  });
  const own = await brain.review.snapshot();
  const shared = await brain.review.snapshot({
    tasks: await brain.tasks.all(),
    catalog: brain.catalog.snapshot(),
  });
  assert.deepEqual(shared, own);
  assert.deepEqual(
    own.stalled.map((project) => project.file.basename),
    ['停滞'],
    'a parked task does not keep a project going',
  );
  assert.deepEqual([own.activeProjects, own.inbox, own.areas], [2, 1, 1]);
});

test('a project’s dates change only to valid dates with the deadline not before the start', async () => {
  const path = '第二大脑/项目/发布.md';
  const { fake, brain } = await setup({
    [path]: '---\nstatus: 进行中\ncreated: 2026-10-01\ndeadline: 2026-11-15\n---\n',
  });
  const file = fake.file(path);
  await brain.items.setDates(file, { created: '2026-10-04', deadline: '2026-11-18' });
  assert.match(file.content, /created: 2026-10-04\ndeadline: 2026-11-18/);
  const before = file.content;
  await assert.rejects(
    brain.items.setDates(file, { deadline: '2026-02-30' }),
    /日期「2026-02-30」无效/,
  );
  await assert.rejects(
    brain.items.setDates(file, { deadline: '2026-10-01' }),
    /截止日期早于创建日期/,
  );
  assert.equal(file.content, before);
});

test('a task waits for a task in another note, which gets an id; undo restores both lines', async () => {
  const projectPath = '第二大脑/项目/发布.md';
  const { brain, fake, settings } = await setup({
    [projectPath]: PROJECT('进行中', '- [ ] 写初稿\n- [ ] 用户测试 📅 2026-10-30\n').replace(
      /\n/g,
      '\r\n',
    ),
    [DEFAULT_SETTINGS.taskFile]: '- [ ] 订场地 🆔 venue\n',
  });
  const find = async (description) =>
    (await brain.tasks.all()).find((task) => task.description === description);
  const original = fake.file(projectPath).content;

  const changes = await brain.taskActions.addDependency(
    await find('用户测试'),
    await find('写初稿'),
    new Set(['venue']),
  );
  const draft = await find('写初稿');
  assert.match(draft.id, /^[a-z0-9]{6}$/);
  assert.deepEqual((await find('用户测试')).dependsOn, [draft.id]);
  assert.deepEqual((await find('用户测试')).blockedBy, ['写初稿']);
  assert.equal(draft.blocking, 1);
  assert.match(fake.file(projectPath).content, /\r\n- \[ \] 用户测试 📅 2026-10-30 ⛔ \w{6}\r\n/);
  for (const change of changes) await brain.taskActions.revert(change);
  assert.equal(fake.file(projectPath).content, original, 'both lines as they were, CRLF kept');

  // Waiting for two tasks in two notes; the one with an id keeps it.
  await brain.taskActions.addDependency(await find('用户测试'), await find('写初稿'), new Set());
  await brain.taskActions.addDependency(
    await find('用户测试'),
    await find('订场地'),
    new Set([(await find('写初稿')).id]),
  );
  const waiting = await find('用户测试');
  assert.deepEqual(waiting.dependsOn, [(await find('写初稿')).id, 'venue']);
  assert.deepEqual(waiting.blockedBy, ['写初稿', '订场地']);
  assert.equal(fake.file(settings.taskFile).content, '- [ ] 订场地 🆔 venue\n');

  // Done one by one, the waiting task is free once both are.
  await brain.taskActions.setDone(await find('写初稿'), true);
  assert.deepEqual((await find('用户测试')).blockedBy, ['订场地']);
  await brain.taskActions.setDone(await find('订场地'), true);
  assert.equal((await find('用户测试')).blockedBy, undefined);
  await brain.taskActions.removeDependencies(await find('用户测试'));
  assert.equal((await find('用户测试')).dependsOn, undefined);
  assert.match(fake.file(settings.taskFile).content, /订场地 🆔 venue ✅/, 'ids stay');

  // What other notes tell is worked out again in each session, not kept.
  const kept = [];
  await brain.tasks.save({ save: async (changed) => kept.push(...changed) });
  assert.ok(kept.length > 0);
  assert.ok(kept.every(({ tasks }) => tasks.every((task) => !('blockedBy' in task))));
});

test('processing an inbox note, a task or several at once is undone exactly', async () => {
  const notePath = '第二大脑/收件箱/京都.md';
  const noteText = '---\ncreated: 2026-10-20\nsource: "https://example.com"\n---\n\n看红叶\n';
  const inboxText = '- [ ] 买菜\n- [ ] 搬家\n    - [ ] 找房\n- [ ] 写信\n';
  const { fake, brain, settings } = await setup({
    [notePath]: noteText,
    [DEFAULT_SETTINGS.inboxTaskFile]: inboxText,
    '第二大脑/项目/发布.md': PROJECT('进行中'),
  });
  const types = brain.itemTypes();
  const note = fake.file(notePath);
  const processed = await brain.inbox.process(
    note,
    types.project,
    { status: '计划中' },
    { name: '京都旅行', current: brain.inbox.currentValues(note, types.project) },
  );
  assert.equal(processed.file.path, '第二大脑/项目/京都旅行.md');
  await brain.inbox.revert(processed);
  assert.equal(note.path, notePath, 'back in the inbox under its old name');
  assert.equal(note.content, noteText);

  // A note whose properties changed since is left alone.
  const again = await brain.inbox.process(note, types.note, { type: '读书笔记' });
  await brain.store.updateProperties(note, (properties) => {
    properties.type = '会议记录';
  });
  await assert.rejects(brain.inbox.revert(again), /无法撤销/);
  assert.equal(note.path, '第二大脑/笔记/京都.md');

  // A task filed into a project: both notes as they were.
  const find = async (name) => (await brain.tasks.all()).find((task) => task.description === name);
  const project = fake.file('第二大脑/项目/发布.md');
  const projectText = project.content;
  const changes = await brain.taskActions.process(
    await find('搬家'),
    { due: '2026-11-20' },
    project,
  );
  assert.match(project.content, /搬家 📅 2026-11-20\n {4}- \[ \] 找房/);
  await brain.taskActions.restoreNotes(changes);
  assert.equal(fake.file(settings.inboxTaskFile).content, inboxText);
  assert.equal(project.content, projectText);

  // Several tasks at once, into the task list created on the way.
  const batch = await brain.taskActions.processEach(
    [await find('买菜'), await find('写信')],
    { myDay: true },
    null,
  );
  assert.deepEqual(batch.errors, []);
  assert.deepEqual(
    batch.changes.map((change) => change.file.path),
    [settings.inboxTaskFile, settings.taskFile],
  );
  await brain.taskActions.restoreNotes(batch.changes);
  assert.equal(fake.file(settings.inboxTaskFile).content, inboxText);
  assert.doesNotMatch(fake.file(settings.taskFile).content, /买菜|写信/);

  // A task turned into a project: the task comes back and the new project goes to the trash.
  const created = await brain.creator.create(types.project, '搬家', {});
  const [source, target] = await brain.taskActions.promote(await find('搬家'), created);
  assert.match(created.content, /- \[ \] 找房/);
  await brain.taskActions.restoreNotes([source]);
  await brain.store.trash(target.file, target.after);
  assert.equal(fake.file(settings.inboxTaskFile).content, inboxText);
  assert.equal(fake.file('第二大脑/项目/搬家.md'), undefined);
});

test('several templates per kind, from notes and folders, with dates relative to the day', async () => {
  const { fake, brain, settings } = await setup(
    {
      '模板/项目/出差.md': '## 任务\n\n- [ ] 订机票 📅 {{date+3d}}\n- [ ] 报销 📅 {{date+1w}}\n',
      '模板/项目/发布.md': '## 任务\n\n- [ ] 写公告 📅 {{date+1m}}\n',
      '模板/简单项目.md': '# {{title}}\n',
    },
    { templates: { project: ['模板/简单项目', '模板/项目'] } },
  );
  const project = brain.itemTypes().project;
  assert.deepEqual(
    brain.creator.templatesOf('project').map((file) => file.basename),
    ['简单项目', '出差', '发布'],
    'a folder gives its notes by name, after the note named first',
  );
  const first = await brain.creator.create(project, '默认', {});
  assert.match(fake.file(first.path).content, /# 默认\n$/);
  const trip = await brain.creator.create(project, '上海出差', {}, '模板/项目/出差.md');
  assert.match(fake.file(trip.path).content, /订机票 📅 2026-10-30\n- \[ \] 报销 📅 2026-11-03\n/);
  const builtIn = await brain.creator.create(project, '内置', {}, ':built-in');
  assert.match(fake.file(builtIn.path).content, /## 任务/);
  // The tasks of templates never count, in a folder of templates too.
  assert.deepEqual((await brain.tasks.all()).map((task) => task.description).sort(), [
    '报销',
    '订机票',
  ]);
  settings.templates = { project: ['模板/没有'] };
  await assert.rejects(brain.creator.create(project, '找不到', {}), /找不到模板「模板\/没有」/);
});

test('people know their birthday, how often to keep in touch and their last contact', async () => {
  const { brain } = await setup({
    '第二大脑/人员/张三.md':
      '---\nbirthday: 1990-10-30\ncontact_every: 2w\nlast_contact: 2026-10-01\n---\n',
    '第二大脑/人员/李四.md': '---\nbirthday: "05-12"\n---\n',
    '第二大脑/笔记/会议.md': '---\ncreated: 2026-10-20\nperson:\n  - "[[张三]]"\n---\n',
  });
  const people = Object.fromEntries(
    brain.catalog.people().map((person) => [person.file.basename, person]),
  );
  assert.deepEqual(
    [people['张三'].birthday, people['张三'].contactEvery, people['张三'].lastContact],
    ['1990-10-30', 14, '2026-10-20'],
    'the meeting note is the last contact',
  );
  assert.deepEqual([people['李四'].birthday, people['李四'].contactEvery], ['05-12', undefined]);
  const lastContact = () =>
    brain.catalog.people().find((person) => person.file.basename === '张三').lastContact;
  const change = await brain.items.markContacted(people['张三'].file, '2026-10-27');
  assert.equal(lastContact(), '2026-10-27');
  await brain.items.revert(change);
  assert.equal(lastContact(), '2026-10-20');

  const type = brain.itemTypes().person;
  assert.deepEqual(
    type.fields.map((field) => field.key),
    ['organization', 'role', 'email', 'birthday', 'contact_every'],
  );
  assert.deepEqual(type.properties({ birthday: '1990-01-02', contact_every: '30' }), {
    organization: undefined,
    role: undefined,
    email: undefined,
    birthday: '1990-01-02',
    contact_every: 30,
  });
  assert.equal(type.properties({ contact_every: '0' }).contact_every, undefined);
});

test('a project finished from the dashboard gets the day as completed, and loses it when reopened', async () => {
  const path = '第二大脑/项目/发布.md';
  const { fake, brain } = await setup({ [path]: PROJECT('进行中') });
  const file = fake.file(path);
  const completion = { isDone: (status) => status === '已完成', today: '2026-10-27' };
  const done = await brain.items.setStatus(file, '已完成', completion);
  assert.match(file.content, /status: 已完成\ncompleted: 2026-10-27/);
  assert.equal(brain.catalog.projects()[0].completed, '2026-10-27');
  await brain.items.setStatus(file, '已完成', { ...completion, today: '2026-10-28' });
  assert.match(file.content, /completed: 2026-10-27/, 'finished once, on its first day');
  const reopened = await brain.items.setStatus(file, '进行中', completion);
  assert.doesNotMatch(file.content, /completed/);
  await brain.items.revert(reopened);
  assert.match(file.content, /completed: 2026-10-27/);
  await brain.items.setStatus(file, '进行中', completion);
  await assert.rejects(brain.items.revert(done), /无法撤销/);
});

test('monthly and yearly reviews count what was done, also in projects archived since', async () => {
  const { fake, brain, settings } = await setup({
    '第二大脑/项目/发布.md':
      PROJECT(
        '进行中',
        '- [x] 十月一 ✅ 2026-10-03\n- [x] 十月二 ✅ 2026-10-27\n- [x] 九月 ✅ 2026-09-15\n- [ ] 下月 📅 2026-11-10\n',
      ) + '',
    '第二大脑/归档/项目/旧项目.md':
      '---\nstatus: 已完成\narchived: 2026-10-10\n---\n- [x] 归档前 ✅ 2026-10-05\n',
    '第二大脑/目标/健康.md': '---\nstatus: 进行中\n---\n- [x] 体检 ✅ 2026-10-12\n',
    '第二大脑/笔记/读书.md': '---\ncreated: 2026-10-02\n---\n',
    '第二大脑/笔记/去年.md': '---\ncreated: 2025-06-01\n---\n',
  });
  const month = brain.review.range('month');
  assert.equal(month.key, '2026-10');
  const snapshot = await brain.review.snapshot({}, month);
  assert.deepEqual(
    [
      snapshot.completedTasks,
      snapshot.stats.previousCompleted,
      snapshot.milestones,
      snapshot.completedProjects,
      snapshot.newNotes,
      snapshot.goals,
      snapshot.nextTasks,
    ],
    [4, 1, 1, 1, 1, 1, 1],
  );
  assert.equal(snapshot.stats.chart.length, 31);
  assert.deepEqual(
    snapshot.stats.chart.filter((bar) => bar.count).map((bar) => [bar.from, bar.count]),
    [
      ['2026-10-03', 1],
      ['2026-10-05', 1],
      ['2026-10-12', 1],
      ['2026-10-27', 1],
    ],
  );
  assert.deepEqual(
    snapshot.stats.top.map(({ file, count }) => [file.basename, count]),
    [
      ['发布', 2],
      ['健康', 1],
      ['旧项目', 1],
    ],
  );
  const year = await brain.review.snapshot({}, brain.review.range('year'));
  assert.deepEqual([year.key, year.completedTasks, year.stats.chart.length], ['2026', 5, 12]);
  assert.equal(year.stats.chart[9].count, 4);

  // Each review keeps its own steps; reviews long past are dropped.
  settings.reviewProgress = { '2025-W01': ['inbox'] };
  await brain.review.setStepDone('goals', true, month);
  await brain.review.setStepDone('inbox', true);
  assert.deepEqual(settings.reviewProgress, { '2026-10': ['goals'], '2026-W44': ['inbox'] });
  assert.deepEqual(brain.review.doneSteps(month), ['goals']);

  const note = await brain.review.note(month);
  assert.equal(note.path, '第二大脑/笔记/月度回顾 2026-10.md');
  assert.match(fake.file(note.path).content, /## 本月数据\n- 本月完成任务：4 个\n- 完成项目：1 个/);
  assert.match(fake.file(note.path).content, /## 本月收获\n\n## 下月重点\n$/);
  assert.equal(
    (await brain.review.note(brain.review.range('year'))).path,
    '第二大脑/笔记/年度回顾 2026.md',
  );
});

test('looking at a note without tasks, or outside the scope, keeps the list of all tasks', async () => {
  const goal = '第二大脑/目标/无里程碑.md';
  const outside = '其他/随笔.md';
  const { fake, brain } = await setup(
    {
      [DEFAULT_SETTINGS.taskFile]: '- [ ] 甲\n',
      [goal]: '---\nstatus: 进行中\n---\n',
      [outside]: '- [ ] 库外任务\n',
    },
    { taskScope: 'brain' },
  );
  const reads = [];
  const read = fake.app.vault.cachedRead;
  fake.app.vault.cachedRead = async (file) => {
    reads.push(file.path);
    return read(file);
  };
  const list = await brain.tasks.all();
  reads.length = 0;
  for (let round = 0; round < 2; round++) {
    assert.deepEqual(await brain.tasks.inNote(fake.file(goal)), []);
    assert.deepEqual(
      (await brain.tasks.inNote(fake.file(outside))).map((task) => task.description),
      ['库外任务'],
    );
    assert.equal(await brain.tasks.all(), list, 'the very same list, so what was sorted is reused');
  }
  assert.deepEqual(reads, [outside, outside], 'a note without checkboxes is not read at all');
  // A note of the list read through inNote after a change still shows in the next list.
  const note = fake.file(DEFAULT_SETTINGS.taskFile);
  await fake.app.vault.process(note, (text) => `${text}- [ ] 乙\n`);
  await brain.tasks.inNote(note);
  assert.deepEqual(
    (await brain.tasks.all()).map((task) => task.description),
    ['甲', '乙'],
  );
});

test('reviewers’ cases: templates beside folders, form defaults, milestones, reopened projects and odd dates', async () => {
  const { fake, brain, settings } = await setup(
    {
      '模板/项目.md': '---\nstatus: 计划中\n---\n# {{title}}\n- [ ] 模板任务\n',
      '模板/项目/出差.md': '## 任务\n- [ ] 订机票\n',
      '第二大脑/项目/模板项目.md': '---\nstatus: 进行中\n---\n',
      '第二大脑/目标/增长.md':
        '---\nstatus: 进行中\n---\n- [x] 里程碑 ✅ 2026-10-20\n    - [x] 子一 ✅ 2026-10-20\n    - [x] 子二 ✅ 2026-10-20\n',
      '第二大脑/项目/旧.md': '---\nstatus: 进行中\ncompleted: false\n---\n',
      '第二大脑/人员/远.md': '---\ncontact_every: 9999y\nlast_contact: 2026-01-01\n---\n',
    },
    { templates: { project: ['模板/项目.md', '模板/项目/', '第二大脑/项目/模板项目'] } },
  );
  // The note and the folder of the same name are both templates, once each.
  assert.deepEqual(
    brain.creator.templatesOf('project').map((file) => file.path),
    ['模板/项目.md', '模板/项目/出差.md', '第二大脑/项目/模板项目.md'],
  );
  assert.deepEqual(
    brain.catalog.projects().map((project) => project.file.basename),
    ['旧'],
    'a template kept in the projects folder is no project',
  );
  assert.deepEqual(
    (await brain.tasks.all()).map((task) => task.description),
    ['里程碑', '子一', '子二'],
  );
  // A default left in the form gives way to the template's status; one chosen wins.
  const type = brain.itemTypes().project;
  const left = await brain.creator.create(type, '留默认', { status: '进行中' });
  assert.match(fake.file(left.path).content, /status: 计划中/);
  const chosen = await brain.creator.create(type, '选了暂停', { status: '暂停' });
  assert.match(fake.file(chosen.path).content, /status: 暂停/);
  // The first template gone: an error, not the next one.
  settings.templates = { project: ['模板/没有', '模板/项目.md'] };
  await assert.rejects(brain.creator.create(type, '找不到', {}), /找不到模板「模板\/没有」/);

  const year = await brain.review.snapshot({}, brain.review.range('year'));
  assert.equal(year.milestones, 1, 'sub-tasks of a milestone are not milestones');

  // A project never finished keeps a `completed` property of its own.
  const completion = { isDone: (status) => status === '已完成', today: '2026-10-27' };
  await brain.items.setStatus(fake.file('第二大脑/项目/旧.md'), '暂停', completion);
  assert.match(fake.file('第二大脑/项目/旧.md').content, /completed: false/);

  // A contact past any calendar gives no reminder instead of failing.
  assert.equal(
    brain.catalog.people().find((person) => person.file.basename === '远').contactEvery,
    9999 * 365,
  );
  const { contactDue } = loadSource("export { contactDue } from './src/core/people';");
  assert.equal(contactDue(9999 * 365, '2026-01-01', '2026-10-27'), undefined);

  // Progress of the running month stays while the month before is reviewed, and the other way round.
  const before = brain.review.range('month', -1);
  await brain.review.setStepDone('goals', true, brain.review.range('month', 1));
  await brain.review.setStepDone('goals', true, before);
  assert.deepEqual(Object.keys(settings.reviewProgress).sort(), ['2026-09', '2026-11']);
});

test('undoing processing is all or nothing, and gives back the exact name', async () => {
  const notePath = '第二大脑/收件箱/C# 入门：第 1 章.md';
  const { fake, brain, settings } = await setup({
    [notePath]: '---\ncreated: 2026-10-20\n---\n笔记\n',
    [DEFAULT_SETTINGS.inboxTaskFile]: '- [ ] 搬家\n    - [ ] 找房\n',
  });
  const note = fake.file(notePath);
  const processed = await brain.inbox.process(note, brain.itemTypes().note, { type: '读书笔记' });
  await brain.inbox.revert(processed);
  assert.equal(note.path, notePath, 'the name comes back as it was, characters and all');

  // The new project was edited since: the task stays where it went, and the project stays too.
  const inbox = fake.file(settings.inboxTaskFile);
  const original = inbox.content;
  const [task] = await brain.tasks.all();
  const project = await brain.creator.create(brain.itemTypes().project, '搬家', {});
  const [source, target] = await brain.taskActions.promote(task, project);
  await fake.app.vault.process(project, (text) => `${text}- [ ] 新加的\n`);
  await assert.rejects(brain.taskActions.revertPromotion(source, target), /无法撤销/);
  assert.notEqual(inbox.content, original, 'the inbox is left as it was after promoting');
  assert.ok(fake.file('第二大脑/项目/搬家.md'), 'the project is kept');
});

test('callers at the same moment get the same tasks, read once', async () => {
  const { fake, brain } = await setup({ [DEFAULT_SETTINGS.taskFile]: '- [ ] 甲\n' });
  await brain.tasks.all();
  await fake.app.vault.process(fake.file(DEFAULT_SETTINGS.taskFile), (text) => `${text}- [ ] 乙\n`);
  let reads = 0;
  const read = fake.app.vault.cachedRead;
  fake.app.vault.cachedRead = async (file) => {
    reads++;
    return read(file);
  };
  const [dashboard, statusBar] = await Promise.all([brain.tasks.all(), brain.tasks.all()]);
  assert.equal(dashboard, statusBar);
  assert.equal(reads, 1);
});
