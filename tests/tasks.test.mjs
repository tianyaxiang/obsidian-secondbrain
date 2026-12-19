import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSource } from './helpers/load.mjs';

const t = loadSource(`
  export * from './src/core/tasks/taskLine';
  export * from './src/core/tasks/recurrence';
  export * from './src/core/tasks/completion';
  export * from './src/core/tasks/taskFilters';
  export * from './src/core/tasks/taskBlocks';
  export * from './src/core/tasks/taskPlan';
  export * from './src/core/tasks/taskScan';
`);
const today = '2026-10-27';

test('parses the Tasks plugin syntax, including emoji variants, Chinese text and block ids', () => {
  const task = t.parseTaskLine(
    '    - [ ] 写周报 [[工作]] #复盘 ⏫ 🔁 every week ➕ 2026-10-01 🛫 2026-10-20 ⏳ 2026-10-27 🗓️ 2026-10-30 ^w1',
  );
  assert.deepEqual(
    { ...task },
    {
      indent: '    ',
      quoted: false,
      status: ' ',
      description: '写周报 [[工作]] #复盘',
      priority: 'high',
      recurrence: 'every week',
      created: '2026-10-01',
      start: '2026-10-20',
      scheduled: '2026-10-27',
      due: '2026-10-30',
    },
  );
  assert.equal(t.parseTaskLine('1. [x] 完成 ✅ 2026-10-26').done, '2026-10-26');
  assert.equal(t.parseTaskLine('* [-] 取消').status, '-');
  assert.equal(t.parseTaskLine('- 普通列表'), null);
  assert.equal(
    t.parseTaskLine('- [ ] 日期无效 📅 2026-02-30').description,
    '日期无效 📅 2026-02-30',
  );
  const quoted = t.parseTaskLine('> > - [ ] 引用中的任务 📅 2026-10-30');
  assert.deepEqual(
    [quoted.indent, quoted.quoted, quoted.description, quoted.due],
    ['> > ', true, '引用中的任务', '2026-10-30'],
  );
  assert.equal(t.setStatus('> - [ ] 回调', 'x'), '> - [x] 回调');
});

test('adds and removes the global filter tag before the task signifiers', () => {
  assert.equal(
    t.addTag('- [ ] 写周报 ⏫ 📅 2026-10-30 ^a1', '#task'),
    '- [ ] 写周报 #task ⏫ 📅 2026-10-30 ^a1',
  );
  assert.equal(t.addTag('- [ ] 已有 #TASK', '#task'), '- [ ] 已有 #TASK', 'tags ignore case');
  assert.equal(t.hasTag('写 #task/子 标签', '#task'), false, 'a nested tag is another tag');
  assert.equal(t.removeTag('写周报 #task', '#task'), '写周报');
  assert.equal(
    t.buildTaskLine('买牛奶', { due: '2026-10-28', tags: ['#task'] }),
    '- [ ] 买牛奶 #task 📅 2026-10-28',
  );
});

test('finds tasks in quotes and callouts with their parents, skipping frontmatter and code', () => {
  const lines = [
    '---',
    'tags: [a]',
    '- [ ] 属性里的不是任务',
    '---',
    '- [ ] 父任务',
    '    - [ ] 子任务',
    '        - [x] 孙任务',
    '    - 普通列表',
    '        - [ ] 列表下的任务',
    '- [ ] 另一个',
    '```',
    '- [ ] 代码',
    '```',
    '> [!todo] 待办',
    '> - [ ] 引用父',
    '>     - [ ] 引用子',
    '> ```',
    '> - [ ] 引用中的代码',
    '> ```',
    '段落',
    '  - [ ] 段落后的缩进任务',
  ];
  const found = t
    .scanTasks(lines)
    .map((item) => [item.task.description, item.parent === undefined ? null : lines[item.parent]]);
  assert.deepEqual(found, [
    ['父任务', null],
    ['子任务', '- [ ] 父任务'],
    ['孙任务', '    - [ ] 子任务'],
    ['列表下的任务', '- [ ] 父任务'],
    ['另一个', null],
    ['引用父', null],
    ['引用子', '> - [ ] 引用父'],
    ['段落后的缩进任务', null],
  ]);
  assert.deepEqual(
    t.scanTasks(['> ```', '> - [ ] 代码', '- [ ] 正文任务']).map((item) => item.task.description),
    ['正文任务'],
  );
  assert.deepEqual(
    t
      .scanTasks(['```', '``` not a closing fence', '- [ ] 仍在代码中', '```', '- [ ] 正文任务'])
      .map((item) => item.task.description),
    ['正文任务'],
  );
});

test('repeats the whole checklist without duplicate block IDs or detaching its children', () => {
  const block = [
    '> - [ ] 周报 🔁 every week 📅 2026-10-27 ^report',
    '>',
    '>     - [x] 收集数据 📅 2026-10-26 ✅ 2026-10-26 ^data',
    '>     说明',
  ];
  assert.deepEqual(t.completeTaskBlock(block, today), [
    '> - [ ] 周报 🔁 every week 📅 2026-11-03',
    '>',
    '>     - [ ] 收集数据 📅 2026-11-02',
    '>     说明',
    '> - [x] 周报 🔁 every week 📅 2026-10-27 ✅ 2026-10-27 ^report',
    '>',
    '>     - [x] 收集数据 📅 2026-10-26 ✅ 2026-10-26 ^data',
    '>     说明',
  ]);
  assert.deepEqual(t.completeTaskBlock(['- [ ] 单次', '    - [ ] 子任务'], today), [
    '- [x] 单次 ✅ 2026-10-27',
    '    - [ ] 子任务',
  ]);
});

test('edits dates in place, appends before block ids and removes them cleanly', () => {
  const line = '- [ ] 📆 2026-10-28 写周报 #工作 ^w1';
  assert.equal(t.setDate(line, 'due', '2026-11-01'), '- [ ] 📅 2026-11-01 写周报 #工作 ^w1');
  assert.equal(
    t.setDate(line, 'scheduled', today),
    '- [ ] 📆 2026-10-28 写周报 #工作 ⏳ 2026-10-27 ^w1',
  );
  assert.equal(t.setDate(line, 'due', null), '- [ ] 写周报 #工作 ^w1');
  assert.equal(t.setStatus(line, 'x'), '- [x] 📆 2026-10-28 写周报 #工作 ^w1');
  assert.equal(t.setPriority('- [ ] a 🔽', 'high'), '- [ ] a ⏫');
  assert.equal(t.setPriority('- [ ] a ⏫ 📅 2026-10-28', 'none'), '- [ ] a 📅 2026-10-28');
  assert.equal(
    t.buildTaskLine('- [ ]  买   牛奶 ', { scheduled: today, due: '2026-10-28', priority: 'high' }),
    '- [ ] 买 牛奶 ⏫ ⏳ 2026-10-27 📅 2026-10-28',
  );
});

test('understands English and Chinese recurrence wording', () => {
  const rule = (text) => t.parseRecurrence(text) && { ...t.parseRecurrence(text) };
  assert.deepEqual(rule('every day'), { unit: 'day', interval: 1, whenDone: false });
  assert.deepEqual(rule('Every 2 weeks when done'), { unit: 'week', interval: 2, whenDone: true });
  assert.deepEqual(rule('every weekday'), { unit: 'weekday', interval: 1, whenDone: false });
  assert.deepEqual(rule('每天'), { unit: 'day', interval: 1, whenDone: false });
  assert.deepEqual(rule('每两个月'), { unit: 'month', interval: 2, whenDone: false });
  assert.deepEqual(rule('每 3 天'), { unit: 'day', interval: 3, whenDone: false });
  assert.deepEqual(rule('每十二个月'), { unit: 'month', interval: 12, whenDone: false });
  assert.deepEqual(rule('每周（完成后）'), { unit: 'week', interval: 1, whenDone: true });
  assert.deepEqual(rule('每个工作日'), { unit: 'weekday', interval: 1, whenDone: false });
  assert.equal(t.parseRecurrence('every full moon'), null);
  assert.equal(t.parseRecurrence('every 0 days'), null);
  assert.equal(t.nextOccurrence('2026-01-31', { unit: 'month', interval: 1 }), '2026-02-28');
  assert.equal(
    t.nextOccurrence('2026-10-30', { unit: 'weekday', interval: 1 }),
    '2026-11-02',
    'Friday to Monday',
  );
});

test('understands weekdays, days of the month and the last day of the month', () => {
  const rule = (text) => t.parseRecurrence(text) && { ...t.parseRecurrence(text) };
  assert.deepEqual(rule('every week on Monday'), {
    unit: 'weekdays',
    interval: 1,
    days: [1],
    whenDone: false,
  });
  assert.deepEqual(rule('every Monday, Friday'), {
    unit: 'weekdays',
    interval: 1,
    days: [1, 5],
    whenDone: false,
  });
  assert.deepEqual(rule('every 2 weeks on tue and thu'), {
    unit: 'weekdays',
    interval: 2,
    days: [2, 4],
    whenDone: false,
  });
  assert.deepEqual(rule('每周一、三、五'), {
    unit: 'weekdays',
    interval: 1,
    days: [1, 3, 5],
    whenDone: false,
  });
  assert.deepEqual(rule('每两周的周日'), {
    unit: 'weekdays',
    interval: 2,
    days: [0],
    whenDone: false,
  });
  assert.deepEqual(rule('every month on the 15th'), {
    unit: 'monthday',
    interval: 1,
    day: 15,
    whenDone: false,
  });
  assert.deepEqual(rule('每月15号'), { unit: 'monthday', interval: 1, day: 15, whenDone: false });
  assert.deepEqual(rule('每三个月的十五日'), {
    unit: 'monthday',
    interval: 3,
    day: 15,
    whenDone: false,
  });
  assert.deepEqual(rule('every month on the last'), {
    unit: 'monthlast',
    interval: 1,
    whenDone: false,
  });
  assert.deepEqual(rule('每月最后一天'), { unit: 'monthlast', interval: 1, whenDone: false });
  assert.equal(t.parseRecurrence('every month on the 32nd'), null);

  const next = (date, text) => t.nextOccurrence(date, t.parseRecurrence(text));
  assert.equal(
    next('2026-10-27', 'every Monday, Friday'),
    '2026-10-30',
    'Tuesday to Friday of the same week',
  );
  assert.equal(next('2026-10-30', 'every Monday, Friday'), '2026-11-02');
  assert.equal(
    next('2026-10-30', 'every 2 weeks on Monday, Friday'),
    '2026-11-09',
    'skips a week after the last day',
  );
  assert.equal(next('2026-10-10', '每月15号'), '2026-10-15');
  assert.equal(next('2026-10-15', '每月15号'), '2026-11-15');
  assert.equal(
    next('2026-01-31', 'every month on the 31st'),
    '2026-02-28',
    'a short month uses its last day',
  );
  assert.equal(next('2026-01-31', '每月最后一天'), '2026-02-28');
  assert.equal(next('2026-02-10', '每月最后一天'), '2026-02-28');
  assert.equal(next('2024-02-29', 'every month on the last'), '2024-03-31');
});

test('completes tasks, creating the next occurrence first and keeping the gap between dates', () => {
  assert.deepEqual(t.completeTask('- [ ] 写报告 📅 2026-10-28', today), [
    '- [x] 写报告 📅 2026-10-28 ✅ 2026-10-27',
  ]);
  assert.deepEqual(t.completeTask('- [ ] 周会 🔁 every week ⏳ 2026-10-26 📅 2026-10-28', today), [
    '- [ ] 周会 🔁 every week ⏳ 2026-11-02 📅 2026-11-04',
    '- [x] 周会 🔁 every week ⏳ 2026-10-26 📅 2026-10-28 ✅ 2026-10-27',
  ]);
  assert.deepEqual(
    t.completeTask('- [ ] 浇花 🔁 每 3 天（完成后） 📅 2026-10-20', today)[0],
    '- [ ] 浇花 🔁 每 3 天（完成后） 📅 2026-10-30',
  );
  assert.deepEqual(
    t.completeTask('- [ ] 复盘 🔁 每周', today)[0],
    '- [ ] 复盘 🔁 每周 📅 2026-11-03',
  );
  assert.equal(t.completeTask('- [ ] 健身 🔁 every full moon 📅 2026-10-26', today), null);
  assert.deepEqual(
    t.completeTask('- [ ] 交房租 🔁 每月最后一天 📅 2026-10-31', today)[0],
    '- [ ] 交房租 🔁 每月最后一天 📅 2026-11-30',
  );
  assert.equal(t.reopenTask('- [x] 写报告 ✅ 2026-10-27'), '- [ ] 写报告');
});

test('sorts tasks into My Day, upcoming, inbox, undated and recently completed lists', () => {
  const task = (line, sourceKind = 'project') => ({ ...t.parseTaskLine(line), sourceKind, line });
  const tasks = [
    task('- [ ] 逾期 📅 2026-10-20'),
    task('- [ ] 今天计划 ⏳ 2026-10-27'),
    task('- [ ] 下周 📅 2026-11-02'),
    task('- [ ] 太远 📅 2026-12-01'),
    task('- [ ] 收件箱', 'inbox'),
    task('- [ ] 无日期'),
    task('- [x] 昨天完成 ✅ 2026-10-26'),
    task('- [x] 早已完成 ✅ 2026-09-01'),
    task('- [-] 取消 📅 2026-10-20'),
  ];
  const context = { today, upcomingDays: 7 };
  const list = (id) =>
    t
      .applyFilter(
        t.TASK_FILTERS.find((filter) => filter.id === id),
        tasks,
        context,
      )
      .map((item) => item.description);
  assert.deepEqual(list('today'), ['逾期', '今天计划']);
  assert.deepEqual(list('upcoming'), ['下周']);
  assert.deepEqual(list('inbox'), ['收件箱']);
  assert.deepEqual(list('undated'), ['无日期']);
  assert.deepEqual(list('someday'), []);
  assert.deepEqual(list('done'), ['昨天完成']);
  assert.deepEqual(list('all'), ['逾期', '今天计划', '下周', '太远', '收件箱', '无日期']);
  assert.ok(t.isOverdue(tasks[0], today));
  const ordered = [
    task('- [ ] b 🔽 📅 2026-10-28'),
    task('- [ ] a ⏫ 📅 2026-10-28'),
    task('- [ ] c ⏳ 2026-10-27'),
  ]
    .sort(t.compareTasks)
    .map((item) => item.description);
  assert.deepEqual(ordered, ['c', 'a', 'b']);
});

test('keeps Windows line endings and finds tasks again after edits above them', () => {
  const text = '# 项目\r\n\r\n- [ ] 任务\r\n';
  const lines = t.splitLines(text);
  assert.equal(lines.eol, '\r\n');
  assert.equal(t.joinLines(lines), text);
  const bom = '\uFEFF- [ ] 第一行\r\n';
  const decoded = t.splitLines(bom);
  assert.equal(t.parseTaskLine(decoded.lines[0]).description, '第一行');
  assert.equal(t.joinLines(decoded), bom);
  assert.equal(t.locateLine(['x', 'a', 'y', 'a'], 3, 'a'), 3);
  assert.equal(t.locateLine(['new', 'x', 'a', 'y'], 1, 'a'), 2, 'the line moved down');
  assert.equal(t.locateLine(['x', 'b'], 1, 'a'), -1);
});

test('moves task blocks with their sub-items under the right heading', () => {
  const lines = ['- [ ] 主任务', '\t- [ ] 子任务', '    说明', '- [ ] 下一个'];
  assert.deepEqual(t.blockRange(lines, 0), [0, 3]);
  assert.deepEqual(t.dedent(['  - [ ] a', '      - [ ] b']), ['- [ ] a', '    - [ ] b']);
  const callout = ['> [!todo]', '> - [ ] 引用父', '>     - [ ] 引用子', '> - [ ] 下一个', '正文'];
  assert.deepEqual(t.blockRange(callout, 1), [1, 3]);
  assert.deepEqual(
    t.dedent(callout.slice(1, 3)),
    ['- [ ] 引用父', '    - [ ] 引用子'],
    'quote markers go with the block',
  );
  const spaced = [
    '> - [ ] 父',
    '>',
    '>     - [ ] 子',
    '>     > [!note]',
    '>     > 详情',
    '>',
    '> - [ ] 另一个',
  ];
  assert.deepEqual(
    t.blockRange(spaced, 0),
    [0, 5],
    'blank lines within an item do not leave sub-tasks behind',
  );
  assert.deepEqual(t.dedent(spaced.slice(0, 5)), [
    '- [ ] 父',
    '',
    '    - [ ] 子',
    '    > [!note]',
    '    > 详情',
  ]);

  const project = [
    '---',
    'status: 进行中',
    '---',
    '## 目标',
    '',
    '## 任务',
    '',
    '- [ ] 已有',
    '',
    '## 笔记',
    '',
  ];
  assert.deepEqual(t.insertUnderHeading(project, '任务', ['- [ ] 新任务']), [
    '---',
    'status: 进行中',
    '---',
    '## 目标',
    '',
    '## 任务',
    '',
    '- [ ] 已有',
    '- [ ] 新任务',
    '',
    '## 笔记',
    '',
  ]);
  assert.deepEqual(t.insertUnderHeading(['## 任务', '## 笔记'], '任务', ['- [ ] a']), [
    '## 任务',
    '',
    '- [ ] a',
    '',
    '## 笔记',
  ]);
  assert.deepEqual(t.insertUnderHeading(['# 任务', '### 细节', 'x'], '任务', ['- [ ] a']), [
    '# 任务',
    '### 细节',
    'x',
    '',
    '- [ ] a',
  ]);
  assert.deepEqual(
    t.appendBlock(['说明', ''], ['- [ ] a']),
    ['说明', '', '- [ ] a', ''],
    'a list after a paragraph starts after a blank line',
  );
  assert.deepEqual(
    t.appendBlock(['- [ ] a', '', ''], ['- [ ] b']),
    ['- [ ] a', '- [ ] b', ''],
    'a list item continues the list',
  );
  assert.deepEqual(t.appendBlock([''], ['- [ ] a']), ['- [ ] a', '']);
  assert.deepEqual(t.insertUnderHeading(['正文', '', ''], '任务', ['- [ ] a']), [
    '正文',
    '',
    '## 任务',
    '',
    '- [ ] a',
    '',
  ]);
});

test('applies schedule changes for My Day, due dates and priority', () => {
  const line = '- [ ] 写周报 📅 2026-10-30';
  assert.equal(
    t.applyTaskPlan(line, { myDay: true }, today),
    '- [ ] 写周报 📅 2026-10-30 ⏳ 2026-10-27',
  );
  assert.equal(t.applyTaskPlan('- [ ] a ⏳ 2026-10-27', { myDay: false }, today), '- [ ] a');
  assert.equal(t.applyTaskPlan(line, { due: null, priority: 'highest' }, today), '- [ ] 写周报 🔺');
  assert.equal(t.applyTaskPlan(line, {}, today), line);
  // A form's empty "keep as is" choice must never be written into the note.
  for (const priority of ['', 'urgent'])
    assert.throws(() => t.applyTaskPlan(line, { priority }, today), /Unknown priority/);
});

test('splits task lists into board columns by day, by note or by completion day', () => {
  const task = (line, sourcePath = '第二大脑/项目/发布.md', sourceKind = 'project') => ({
    ...t.parseTaskLine(line),
    sourceKind,
    sourcePath,
  });
  const context = { today, upcomingDays: 7 };
  const tasks = [
    task('- [ ] 逾期 📅 2026-10-20'),
    task('- [ ] 今天 ⏳ 2026-10-27', '日记/2026-10-27.md', 'note'),
    task('- [ ] 明天 📅 2026-10-28'),
    task('- [ ] 周五 📅 2026-10-30'),
    task('- [ ] 下月 📅 2026-11-20'),
    task('- [ ] 无日期', '第二大脑/任务.md', 'list'),
    task('- [ ] 收件箱', '第二大脑/收件箱/任务收件箱.md', 'inbox'),
    task('- [x] 昨天完成 ✅ 2026-10-26'),
  ];
  const filter = (id) => t.TASK_FILTERS.find((candidate) => candidate.id === id);
  const columns = (id) =>
    t
      .groupTasks(filter(id), tasks, context)
      .map((group) => [group.label, group.tasks.map((item) => item.description)]);
  assert.deepEqual(columns('all'), [
    ['已逾期', ['逾期']],
    ['今天', ['今天']],
    ['明天', ['明天']],
    ['周五 · 10月30日', ['周五']],
    ['以后', ['下月']],
    ['无日期', ['收件箱', '无日期']],
  ]);
  assert.deepEqual(columns('today'), [
    ['发布', ['逾期']],
    ['2026-10-27', ['今天']],
  ]);
  assert.ok(
    t.groupTasks(filter('today'), tasks, context).every((group) => group.bySource),
    'columns named after notes',
  );
  assert.deepEqual(
    columns('inbox'),
    [['收件箱', ['收件箱']]],
    'a list without grouping is one column',
  );
  assert.deepEqual(columns('done'), [['昨天', ['昨天完成']]]);
  assert.deepEqual(t.groupTasks(filter('upcoming'), [], context), []);
});

test('lists place a task by the earlier of its planned and due dates, and follow a new day', () => {
  const task = (line) => ({ ...t.parseTaskLine(line), sourceKind: 'note' });
  const plannedEarlier = task('- [ ] 先做 ⏳ 2026-10-26 📅 2026-11-30');
  const dueEarlier = task('- [ ] 先到期 ⏳ 2026-11-30 📅 2026-10-29');
  const later = task('- [ ] 还早 ⏳ 2026-11-20 📅 2026-12-01');
  assert.equal(t.isForToday(plannedEarlier, today), true);
  assert.equal(t.isUpcoming(dueEarlier, today, 7), true);
  assert.equal(t.isUpcoming(later, today, 7), false);
  // The week ahead is measured from the day asked about, also when the day changes between calls.
  assert.equal(t.isUpcoming(later, '2026-11-15', 7), true);
  assert.equal(t.isUpcoming(later, today, 30), true);
  assert.equal(t.isUpcoming(dueEarlier, today, 1), false);
  assert.equal(t.groupByDate(dueEarlier, { today }).label, '周四 · 10月29日');
  assert.equal(t.groupByDate(plannedEarlier, { today }).id, 'overdue');
  assert.deepEqual(
    [dueEarlier, later, plannedEarlier].sort(t.compareTasks).map((item) => item.description),
    ['先做', '先到期', '还早'],
  );
});

test('a note’s fingerprint changes with its properties and tasks, not with other text', () => {
  const note = (body, status = '进行中') =>
    `---\nstatus: ${status}\n---\n# 计划\n\n${body}\n\n> - [ ] 引用里的任务\n`;
  const base = t.dashboardFingerprint(note('一段文字\n\n- [ ] 写提纲\n    - [x] 查资料'));
  assert.equal(
    t.dashboardFingerprint(note('一段改过的文字，\n多了一行\n\n- [ ] 写提纲\n    - [x] 查资料')),
    base,
    'typing a paragraph, even adding lines above the tasks',
  );
  assert.notEqual(t.dashboardFingerprint(note('一段文字\n\n- [x] 写提纲\n    - [x] 查资料')), base);
  assert.notEqual(
    t.dashboardFingerprint(note('一段文字\n\n- [ ] 写提纲 📅 2026-10-30\n    - [x] 查资料')),
    base,
  );
  assert.notEqual(
    t.dashboardFingerprint(note('一段文字\n\n- [ ] 写提纲\n- [x] 查资料')),
    base,
    'a sub-task moved out of its parent',
  );
  assert.notEqual(
    t.dashboardFingerprint(note('一段文字\n\n- [ ] 写提纲\n## 资料\n    - [x] 查资料')),
    base,
    'a heading ends the list, so the sub-task has no parent any more',
  );
  assert.equal(
    t.dashboardFingerprint(
      note('一段文字\n\n- [ ] 写提纲\n    - [x] 查资料\n\n```\n- [ ] 示例代码\n```'),
    ),
    base,
    'a checkbox in a code block is no task',
  );
  assert.notEqual(
    t.dashboardFingerprint(note('一段文字\n\n- [ ] 写提纲\n    - [x] 查资料', '暂停')),
    base,
  );
  const windows =
    '\uFEFF' + note('一段文字\n\n- [ ] 写提纲\n    - [x] 查资料').replace(/\n/g, '\r\n');
  assert.equal(t.dashboardFingerprint(windows), base, 'Windows line endings and a byte order mark');
});

test('finds a run of lines where it was, or the nearest identical run after edits above it', () => {
  const lines = ['a', 'b', 'x', 'a', 'b', 'y', 'a', 'b'];
  assert.equal(t.locateBlock(lines, 3, ['a', 'b']), 3);
  assert.equal(t.locateBlock(lines, 5, ['a', 'b']), 6, 'the nearest one');
  assert.equal(t.locateBlock(['new', ...lines], 3, ['b', 'y']), 5);
  assert.equal(t.locateBlock(lines, 0, ['a', 'c']), -1);
  assert.equal(t.locateBlock(lines, 7, ['b', 'z']), -1, 'not past the end');
});

test('lists are worked out once per list of tasks and handed out as copies; searching keeps its order', () => {
  const task = (line, sourcePath = '第二大脑/项目/发布.md') => ({
    ...t.parseTaskLine(line),
    sourceKind: 'project',
    sourcePath,
  });
  const tasks = [
    task('- [ ] 写周报 📅 2026-10-28'),
    task('- [ ] 交报告 #工作 📅 2026-10-27'),
    task('- [ ] 买菜', '日记/2026-10-27.md'),
  ];
  const context = { today, upcomingDays: 7 };
  const all = t.TASK_FILTERS.find((filter) => filter.id === 'all');
  const first = t.applyFilter(all, tasks, context);
  first.length = 0;
  assert.deepEqual(
    t.applyFilter(all, tasks, context).map((item) => item.description),
    ['交报告 #工作', '写周报', '买菜'],
    'a caller emptying its copy changes nothing for the next one',
  );
  assert.equal(t.countMatches(all, tasks, context), 3);
  assert.deepEqual(
    t.groupTasks(all, tasks, context).map((group) => group.label),
    t.groupTasks(all, tasks, context).map((group) => group.label),
  );

  assert.equal(t.searchTasks(tasks, '  '), tasks, 'no words, no search');
  assert.deepEqual(
    t.searchTasks(tasks, '报').map((item) => item.description),
    ['写周报', '交报告 #工作'],
  );
  assert.deepEqual(
    t.searchTasks(tasks, '#工作 交').map((item) => item.description),
    ['交报告 #工作'],
  );
  assert.deepEqual(
    t.searchTasks(tasks, '2026-10-27').map((item) => item.description),
    ['买菜'],
    'the name of the note counts, not the dates',
  );
  assert.equal(t.searchTasks(tasks, '报'), t.searchTasks(tasks, '报'), 'the same list again');
});

test('a task with only a start date waits until then, and is undated once it has started', () => {
  const task = (line, sourceKind = 'list') => ({
    ...t.parseTaskLine(line),
    sourceKind,
    sourcePath: '第二大脑/任务.md',
  });
  const context = { today, upcomingDays: 7 };
  const tasks = [
    task('- [ ] 已开始 🛫 2026-10-20'),
    task('- [ ] 周五开始 🛫 2026-10-30'),
    task('- [ ] 下月开始 🛫 2026-11-20'),
    task('- [ ] 推迟的今天任务 🛫 2026-10-29 ⏳ 2026-10-27'),
    task('- [ ] 先开始后到期 🛫 2026-10-28 📅 2026-11-01'),
    task('- [ ] 推迟的收件箱 🛫 2026-10-29', 'inbox'),
    task('- [ ] 推迟的逾期 🛫 2026-10-29 📅 2026-10-20'),
  ];
  const list = (id) =>
    t
      .applyFilter(
        t.TASK_FILTERS.find((filter) => filter.id === id),
        tasks,
        context,
      )
      .map((item) => item.description);
  assert.deepEqual(list('undated'), ['已开始']);
  assert.deepEqual(list('today'), []);
  assert.deepEqual(list('inbox'), []);
  // Sorted by the day each comes up, as on the board.
  assert.deepEqual(list('upcoming'), [
    '推迟的今天任务',
    '推迟的收件箱',
    '推迟的逾期',
    '周五开始',
    '先开始后到期',
  ]);
  assert.equal(t.isOverdue(tasks[6], today), false, 'a deferred task is not overdue yet');
  assert.equal(t.listDate(tasks[3], today), '2026-10-29', 'it comes up at its start');
  assert.equal(t.listDate(tasks[4], today), '2026-11-01', 'or when it is due, if that is later');
  assert.equal(t.listDate(tasks[0], today), undefined);
  assert.deepEqual(
    t
      .groupTasks(
        t.TASK_FILTERS.find((filter) => filter.id === 'all'),
        tasks,
        context,
      )
      .map((group) => [group.label, group.tasks.map((item) => item.description)]),
    [
      ['周四 · 10月29日', ['推迟的今天任务', '推迟的收件箱', '推迟的逾期']],
      ['周五 · 10月30日', ['周五开始']],
      ['周日 · 11月1日', ['先开始后到期']],
      ['以后', ['下月开始']],
      ['无日期', ['已开始']],
    ],
  );
  // On its start date the task is back: in My Day when planned, undated otherwise.
  assert.equal(t.isForToday(tasks[3], '2026-10-29'), true);
  assert.equal(t.listDate(tasks[1], '2026-10-30'), undefined);
});

test("reads, writes and removes the Tasks plugin's dependency fields", () => {
  const task = t.parseTaskLine(
    '- [ ] 发布 🔁 every week ⛔ abc123, x-9_y 🆔 rel1 ⏫ 📅 2026-10-30 ^b1',
  );
  assert.deepEqual(
    [task.description, task.recurrence, task.id, task.dependsOn, task.priority, task.due],
    ['发布', 'every week', 'rel1', ['abc123', 'x-9_y'], 'high', '2026-10-30'],
  );
  assert.deepEqual(t.parseTaskLine('- [ ] 紧凑 ⛔abc,def,abc🆔z').dependsOn, ['abc', 'def']);
  assert.equal(t.parseTaskLine('- [ ] 紧凑 ⛔abc,def,abc🆔z').id, 'z');
  assert.equal(t.parseTaskLine('- [ ] ⛔ 禁止吸烟').description, '⛔ 禁止吸烟', 'not an id');

  assert.equal(
    t.setTaskId('- [ ] 写稿 📅 2026-10-30 ^a1', 'w1'),
    '- [ ] 写稿 📅 2026-10-30 🆔 w1 ^a1',
  );
  assert.equal(
    t.setTaskId('- [ ] 写稿 🆔 old 📅 2026-10-30', 'new'),
    '- [ ] 写稿 🆔 new 📅 2026-10-30',
  );
  assert.equal(
    t.setDependsOn('- [ ] 审稿 ⛔ a1 📅 2026-10-31', ['a1', 'b2', 'a1']),
    '- [ ] 审稿 ⛔ a1,b2 📅 2026-10-31',
  );
  assert.equal(t.setDependsOn('- [ ] 审稿 ⛔ a1,b2 📅 2026-10-31', []), '- [ ] 审稿 📅 2026-10-31');
  assert.equal(
    t.withoutDependencies('> - [ ] 审稿 ⛔ a1 🆔 r2 ⏳ 2026-10-27'),
    '> - [ ] 审稿 ⏳ 2026-10-27',
  );
  assert.equal(
    t.addTag('- [ ] 审稿 ⛔ a1', '#task'),
    '- [ ] 审稿 #task ⛔ a1',
    'tags go before the fields',
  );

  const randoms = [0.5, 0.123456789, 0.987654321];
  const id = t.newTaskId(new Set(['4fzzhk']), () => randoms.shift());
  assert.match(id, /^[a-z0-9]{6}$/);
  assert.equal(randoms.length, 1, 'too short an id is drawn again');
});

test('the next occurrence of a recurring task leaves its id and dependencies to the completed one', () => {
  const [next, completed] = t.completeTask(
    '- [ ] 周会 🔁 every week ⛔ prep 🆔 meet 📅 2026-10-27 ^m1',
    today,
  );
  assert.equal(next, '- [ ] 周会 🔁 every week 📅 2026-11-03');
  assert.equal(
    completed,
    '- [x] 周会 🔁 every week ⛔ prep 🆔 meet 📅 2026-10-27 ✅ 2026-10-27 ^m1',
  );
  const block = t.completeTaskBlock(
    ['- [ ] 清单 🔁 every week 📅 2026-10-27', '    - [ ] 第一步 🆔 s1', '    - [ ] 第二步 ⛔ s1'],
    today,
  );
  assert.deepEqual(block.slice(0, 3), [
    '- [ ] 清单 🔁 every week 📅 2026-11-03',
    '    - [ ] 第一步',
    '    - [ ] 第二步',
  ]);
  assert.deepEqual(block.slice(4), ['    - [ ] 第一步 🆔 s1', '    - [ ] 第二步 ⛔ s1']);
});

test('a task waits while a task it depends on is open, in any note', () => {
  const task = (line, sourcePath = '第二大脑/项目/发布.md') => ({
    ...t.parseTaskLine(line),
    sourceKind: 'project',
    sourcePath,
  });
  const tasks = [
    task('- [ ] 写初稿 🆔 draft'),
    task('- [ ] 用户测试 ⛔ draft,design', '第二大脑/项目/测试.md'),
    task('- [ ] 设计 🆔 design'),
    task('- [x] 调研 🆔 research'),
    task('- [ ] 定方案 ⛔ research'),
    task('- [-] 取消的 🆔 dropped'),
    task('- [ ] 不受影响 ⛔ dropped,missing'),
    task('- [ ] 发布 ⛔ test'),
    task('- [x] 已完成的等待 ⛔ draft'),
  ];
  tasks[1].id = 'test';
  t.linkDependencies(tasks);
  const blocked = (index) => tasks[index].blockedBy;
  assert.deepEqual(blocked(1), ['写初稿', '设计']);
  assert.equal(blocked(4), undefined, 'a done task blocks nothing');
  assert.equal(blocked(6), undefined, 'nor do cancelled or missing ones');
  assert.deepEqual(blocked(7), ['用户测试']);
  assert.equal(blocked(8), undefined, 'a done task does not wait');
  assert.deepEqual(
    tasks.map((item) => item.blocking ?? 0),
    [1, 1, 1, 0, 0, 0, 0, 0, 0],
  );
  // Worked out again from scratch: finishing the first draft frees the test of it.
  tasks[0].status = 'x';
  t.linkDependencies(tasks);
  assert.deepEqual(blocked(1), ['设计']);
  assert.equal(tasks[0].blocking, undefined);

  assert.deepEqual(
    [...t.waitingFor(tasks[2], tasks)].map((item) => item.description),
    ['用户测试', '发布'],
    'those waiting for it, also through another task',
  );
  const sameDay = [task('- [ ] 先做 📅 2026-10-28'), task('- [ ] 等着 📅 2026-10-28')];
  sameDay[0].blockedBy = ['别的'];
  assert.deepEqual(
    sameDay.sort(t.compareTasks).map((item) => item.description),
    ['等着', '先做'],
    'on the same day a task that can start comes first',
  );
});

test('each line of a note knows its heading, past frontmatter, code blocks and Windows line endings', () => {
  const { lines } = t.splitLines(
    [
      '---',
      'title: # 不是标题',
      '---',
      '- [ ] 标题之前',
      '## 任务 ##',
      '- [ ] 甲',
      '```',
      '## 代码里的标题',
      '```',
      '- [ ] 乙',
      '~~~~',
      '## 又一个',
      '~~~',
      '仍在代码块中',
      '~~~~',
      '### 下一节',
      '- [ ] 丙',
      '',
    ].join('\r\n'),
  );
  const headings = t.headingsOf(lines);
  const of = (text) => headings[lines.indexOf(text)];
  assert.equal(of('- [ ] 标题之前'), '');
  assert.equal(of('- [ ] 甲'), '任务');
  assert.equal(of('- [ ] 乙'), '任务', 'a heading in a code block does not count');
  assert.equal(of('- [ ] 丙'), '下一节');
  assert.equal(headings.length, lines.length);
});

test('the reviewer’s task cases: dependency signs in prose, My Day and dates for deferred tasks', () => {
  // Signs in the text are no fields, and editing the line leaves the text whole.
  for (const line of ["- [ ] ⛔ Don't merge until review", '- [ ] 补办 🆔 ID card']) {
    const task = t.parseTaskLine(line);
    assert.equal(task.dependsOn, undefined, line);
    assert.equal(task.id, undefined, line);
    assert.equal(t.setDependsOn(line, []), line);
    assert.equal(t.withoutDependencies(line), line);
  }
  assert.equal(
    t.completeTask('- [ ] ⛔ Do not deploy on Friday 🔁 every week 📅 2026-10-30', today)[0],
    '- [ ] ⛔ Do not deploy on Friday 🔁 every week 📅 2026-11-06',
  );
  assert.deepEqual(t.parseTaskLine('- [ ] 审稿 ⛔ a1 #工作').dependsOn, ['a1'], 'before a tag');
  assert.deepEqual(t.parseTaskLine('- [ ] 审稿 ⛔ a1 ^blk').dependsOn, ['a1'], 'before a block id');

  // Added to My Day, or due before its start, a deferred task is not out of sight any more.
  assert.equal(
    t.applyTaskPlan('- [ ] 写周报 🛫 2026-11-02', { myDay: true }, today),
    '- [ ] 写周报 ⏳ 2026-10-27',
  );
  assert.equal(
    t.applyTaskPlan('- [ ] 写周报 🛫 2026-11-02', { due: today }, today),
    '- [ ] 写周报 📅 2026-10-27',
  );
  assert.equal(
    t.applyTaskPlan('- [ ] 写周报 🛫 2026-11-02 📅 2026-12-01', { due: '2026-11-20' }, today),
    '- [ ] 写周报 🛫 2026-11-02 📅 2026-11-20',
    'a start before the new date stays',
  );
  assert.equal(
    t.applyTaskPlan('- [ ] 写周报 🛫 2026-11-02', { start: '2026-11-05' }, today),
    '- [ ] 写周报 🛫 2026-11-05',
  );
  assert.equal(
    t.applyTaskPlan('- [ ] 晨跑', { recurrence: 'every day' }, today),
    '- [ ] 晨跑 🔁 every day 📅 2026-10-27',
    'a rule needs a date to repeat from',
  );
  assert.equal(
    t.applyTaskPlan(
      '- [ ] 晨跑 🔁 every day 📅 2026-10-27 ^r1',
      { recurrence: 'every week' },
      today,
    ),
    '- [ ] 晨跑 🔁 every week 📅 2026-10-27 ^r1',
  );
  assert.equal(
    t.applyTaskPlan('- [ ] 晨跑 🔁 every day 📅 2026-10-27', { recurrence: null }, today),
    '- [ ] 晨跑 📅 2026-10-27',
  );
});
