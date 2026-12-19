import assert from 'node:assert/strict';
import test from 'node:test';
import { createFakeApp, TAbstractFile, TFile, TFolder } from './helpers/fakeObsidian.mjs';
import { loadSource } from './helpers/load.mjs';

const {
  calendarDate,
  taskCalendar,
  moveTaskDates,
  timelineSpan,
  shiftPeriod,
  parseTaskLine,
  applyTaskPlan,
} = loadSource(`
    export * from './src/core/calendar';
    export { parseTaskLine } from './src/core/tasks/taskLine';
    export { applyTaskPlan } from './src/core/tasks/taskPlan';
  `);
const { createSecondBrain, defaultSettings } = loadSource(
  `export { createSecondBrain } from './src/brain';
   export { defaultSettings } from './src/settings';`,
  { TFile, TFolder, TAbstractFile },
);

const task = (line, extra = {}) => ({ ...parseTaskLine(line), sourceKind: 'list', ...extra });
const today = '2026-10-27';
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.000001);

test('the calendar always has six Monday-first weeks across year, month and leap-day edges', () => {
  for (const [month, first, last, days] of [
    ['2026-03-15', '2026-02-23', '2026-04-05', 31],
    ['2028-02-29', '2028-01-31', '2028-03-12', 29],
    ['2027-01-01', '2026-12-28', '2027-02-07', 31],
  ]) {
    const cells = taskCalendar([], month);
    assert.equal(cells.length, 42);
    assert.equal(cells[0].date, first);
    assert.equal(cells.at(-1).date, last);
    assert.equal(cells.filter((cell) => cell.inMonth).length, days);
    assert.equal(new Set(cells.map((cell) => cell.date)).size, 42);
  }
});

test('the calendar uses deadlines, schedules and completion dates while parked open tasks stay out', () => {
  const tasks = [
    task('- [ ] 截止优先 ⏳ 2026-10-27 📅 2026-10-30'),
    task('- [ ] 已安排 ⏳ 2026-10-27'),
    task('- [x] 已完成 📅 2026-11-01 ✅ 2026-10-27'),
    task('- [ ] 暂缓 📅 2026-10-27', { someday: true }),
    task('- [x] 暂缓后完成 ✅ 2026-10-27', { someday: true }),
    task('- [x] 未记录完成日期 📅 2026-10-27'),
    task('- [-] 已取消 📅 2026-10-27'),
  ];
  const cells = taskCalendar(tasks, today);
  assert.deepEqual(
    cells.find((cell) => cell.date === today).tasks.map((item) => item.description),
    ['已安排', '已完成', '暂缓后完成'],
  );
  assert.deepEqual(
    cells.find((cell) => cell.date === '2026-10-30').tasks.map((item) => item.description),
    ['截止优先'],
  );
  assert.equal(calendarDate(tasks[5]), undefined);
  assert.equal(calendarDate(tasks[6]), undefined);
});

test('moving a task shifts all planning dates together, keeping the calendar or board reference', () => {
  const item = task('- [ ] 报告 ➕ 2026-10-01 🛫 2026-10-25 ⏳ 2026-10-27 📅 2026-10-30');
  assert.deepEqual(moveTaskDates(item, '2026-11-01'), {
    start: '2026-10-30',
    scheduled: '2026-11-01',
    due: '2026-11-04',
  });
  assert.deepEqual(moveTaskDates(item, '2026-11-01', 'due'), {
    start: '2026-10-27',
    scheduled: '2026-10-29',
    due: '2026-11-01',
  });
  assert.equal(item.created, '2026-10-01');
  assert.equal(item.due, '2026-10-30');
});

test('undated tasks receive a schedule and dropping on No date clears all planning dates', () => {
  assert.deepEqual(moveTaskDates(task('- [ ] 随手记录'), '2026-10-28'), {
    scheduled: '2026-10-28',
  });
  assert.deepEqual(moveTaskDates(task('- [ ] 只有开始日期 🛫 2026-10-01'), '2026-10-28'), {
    scheduled: '2026-10-28',
    start: '2026-10-28',
  });
  assert.deepEqual(moveTaskDates(task('- [ ] 报告 📅 2026-10-30'), null), {
    due: null,
    scheduled: null,
    start: null,
  });
  assert.throws(() => moveTaskDates(task('- [ ] 报告'), '2026-02-30'), /Invalid date/);
});

test('removing My Day preserves a future schedule and unrelated deadline', () => {
  assert.equal(
    applyTaskPlan('- [ ] 未来 ⏳ 2026-10-30 📅 2026-11-01', { myDay: false }, today),
    '- [ ] 未来 ⏳ 2026-10-30 📅 2026-11-01',
  );
  assert.equal(
    applyTaskPlan('- [ ] 延后 ⏳ 2026-10-26 📅 2026-11-01', { myDay: false }, today),
    '- [ ] 延后 📅 2026-11-01',
  );
  assert.equal(applyTaskPlan('- [ ] 今天 ⏳ 2026-10-27', { myDay: false }, today), '- [ ] 今天');
});

test('project periods are clipped to the visible window, including one-day deadlines', () => {
  const span = timelineSpan('2026-10-20', '2026-11-10', '2026-10-01', '2026-11-30');
  close(span.start, (19 / 61) * 100);
  close(span.width, (22 / 61) * 100);
  assert.deepEqual([span.before, span.after], [false, false]);
  assert.deepEqual(timelineSpan('2026-09-01', '2026-12-31', '2026-10-01', '2026-11-30'), {
    start: 0,
    width: 100,
    before: true,
    after: true,
  });
  const milestone = timelineSpan('2026-11-30', '2026-11-30', '2026-10-01', '2026-11-30');
  close(milestone.start, (60 / 61) * 100);
  close(milestone.width, (1 / 61) * 100);
});

test('inverted, invalid and disjoint project periods do not create misleading timeline blocks', () => {
  const window = ['2026-10-01', '2026-11-30'];
  for (const dates of [
    ['2026-11-01', '2026-10-01'],
    ['2026-08-01', '2026-09-30'],
    ['2026-12-01', '2027-01-01'],
    ['2026-02-30', '2026-11-01'],
  ])
    assert.equal(timelineSpan(...dates, ...window), null);
  assert.equal(timelineSpan('2026-10-01', '2026-11-01', ...window.toReversed()), null);
});

test('rescheduling writes a BOM/CRLF note safely and refuses invalid or concurrently changed tasks', async () => {
  const settings = defaultSettings('zh');
  const original = '\uFEFF> - [ ] 报告 🛫 2026-10-25 ⏳ 2026-10-27 📅 2026-10-30 ^report\r\n';
  const fake = createFakeApp({ [settings.taskFile]: original });
  await fake.seed();
  const brain = createSecondBrain(fake.app, () => settings, {
    clock: () => new Date(2026, 9, 27, 9),
  });
  const [item] = await brain.tasks.all();
  for (const field of ['due', 'scheduled', 'start']) {
    await assert.rejects(
      brain.taskActions.plan(item, { [field]: '2026-02-30', priority: 'high' }),
      /日期/,
    );
    assert.equal(fake.file(settings.taskFile).content, original);
  }
  await brain.taskActions.plan(item, moveTaskDates(item, '2026-10-28'));
  assert.equal(
    fake.file(settings.taskFile).content,
    '\uFEFF> - [ ] 报告 🛫 2026-10-26 ⏳ 2026-10-28 📅 2026-10-31 ^report\r\n',
  );
  await assert.rejects(brain.taskActions.plan(item, { due: '2026-11-01' }), /任务已在笔记中/);
  assert.match(fake.file(settings.taskFile).content, /📅 2026-10-31/);
});

test('project creation dates are read by the catalog for the timeline', async () => {
  const settings = defaultSettings('en');
  const fake = createFakeApp({
    [settings.projectsFolder + '/Launch.md']:
      '---\r\ncreated: 2026-10-01\r\ndeadline: 2026-11-01\r\n---\r\n',
  });
  await fake.seed();
  const brain = createSecondBrain(fake.app, () => settings);
  const [project] = brain.catalog.projects();
  assert.equal(project.created, '2026-10-01');
  assert.equal(project.deadline, '2026-11-01');
});

test('dragging a project moves its whole period, or one end that stops at the other', () => {
  const period = { created: '2026-12-20', deadline: '2026-12-30' };
  assert.deepEqual(shiftPeriod(period, 'move', 3), {
    created: '2026-12-23',
    deadline: '2027-01-02',
  });
  assert.deepEqual(shiftPeriod(period, 'start', -5), {
    created: '2026-12-15',
    deadline: '2026-12-30',
  });
  assert.deepEqual(shiftPeriod(period, 'start', 20), {
    created: '2026-12-30',
    deadline: '2026-12-30',
  });
  assert.deepEqual(shiftPeriod(period, 'end', -20), {
    created: '2026-12-20',
    deadline: '2026-12-20',
  });
  assert.deepEqual(shiftPeriod(period, 'end', 0), period);
});

test('a task deferred to its start without other dates shows on that day, and is undated once started', () => {
  const deferred = task('- [ ] 推迟 🛫 2026-10-29');
  assert.equal(calendarDate(deferred, today), '2026-10-29');
  assert.equal(calendarDate(deferred, '2026-10-29'), undefined, 'started: among the undated');
  assert.equal(calendarDate(deferred), undefined, 'without today the start is not used');
  assert.equal(calendarDate(task('- [ ] 有截止 🛫 2026-10-29 📅 2026-11-02'), today), '2026-11-02');
  const cells = taskCalendar([deferred], today, today);
  assert.deepEqual(
    cells.find((cell) => cell.date === '2026-10-29').tasks.map((item) => item.description),
    ['推迟'],
  );
});

test('a deferred task dropped on a day comes up that day, and the calendar shows it where the lists do', () => {
  const overdueDeferred = task('- [ ] 推迟的逾期 📅 2026-10-25 🛫 2026-11-02');
  assert.deepEqual(moveTaskDates(overdueDeferred, today), {
    due: '2026-10-27',
    start: '2026-10-27',
  });
  assert.deepEqual(moveTaskDates(task('- [ ] 推迟 ⏳ 2026-10-27 🛫 2026-11-02'), '2026-10-27'), {
    scheduled: '2026-10-27',
    start: '2026-10-27',
  });
  assert.equal(calendarDate(overdueDeferred, today), '2026-11-02');
  assert.equal(
    calendarDate(task('- [ ] 晚于开始 📅 2026-11-20 🛫 2026-11-02'), today),
    '2026-11-20',
  );
});
