import assert from 'node:assert/strict';
import test from 'node:test';
import { createFakeApp, TAbstractFile, TFile, TFolder } from './helpers/fakeObsidian.mjs';
import { loadSource } from './helpers/load.mjs';

const mod = loadSource(
  `
  export { TypedEventBus } from './src/core/events';
  export { UndoManager } from './src/services/undoManager';
  export { parseCapture } from './src/core/captureParse';
  export { setDescription } from './src/core/tasks/taskLine';
  export { taskWeekCalendar } from './src/core/calendar';
  export { generateTasksIcs } from './src/core/ics';
  export { FocusTimer, formatFocusClock } from './src/services/focusTimer';
  export { parseCodeBlock } from './src/views/codeBlock';
  export { detectExistingFolders } from './src/views/modals/SetupWizardModal';
  export { ViewStateStore } from './src/views/viewState';
  export { createSecondBrain } from './src/brain';
  export { defaultSettings } from './src/settings';
`,
  { TFile, TFolder, TAbstractFile },
);

test('TypedEventBus dispatches events and unsubscribes cleanly', () => {
  const bus = new mod.TypedEventBus();
  const received = [];
  const off = bus.on('refresh', (payload) => received.push(payload));
  bus.emit('refresh', { reason: 'vault' });
  off();
  bus.emit('refresh', { reason: 'manual' });
  assert.deepEqual(received, [{ reason: 'vault' }]);
});

test('UndoManager supports multi-step LIFO undo and targeted notice undo', async () => {
  const log = [];
  const depths = [];
  const manager = new mod.UndoManager(3, (d) => depths.push(d));
  const e1 = manager.push('first', async () => log.push(1));
  manager.push('second', async () => log.push(2));
  manager.push('third', async () => log.push(3));
  assert.equal(manager.depth(), 3);
  await manager.undo(e1);
  assert.deepEqual(log, [1]);
  assert.equal(manager.depth(), 2);
  await manager.undo();
  await manager.undo();
  assert.deepEqual(log, [1, 3, 2]);
  assert.equal(manager.canUndo(), false);
  assert.equal(depths.at(-1), 0);
});

test('parseCapture extracts #Project tokens and respects dismissed fields', () => {
  const today = '2026-10-27';
  const parsed = mod.parseCapture('发布前回归 明天 !高 #发布2.0 #keepTag', today, {
    projects: ['发布2.0', '个人知识库'],
  });
  assert.equal(parsed.project, '发布2.0');
  assert.equal(parsed.priority, 'high');
  assert.equal(parsed.due, '2026-10-28');
  assert.equal(parsed.text, '发布前回归 明天 #keepTag');

  const bracketed = mod.parseCapture('Write docs #[[Launch 2.0]] tomorrow', today, {
    projects: ['Launch 2.0'],
  });
  assert.equal(bracketed.project, 'Launch 2.0');
  assert.equal(bracketed.text, 'Write docs tomorrow');

  const ignored = mod.parseCapture('明天 写周报 !高 #发布2.0', today, {
    projects: ['发布2.0'],
    ignore: new Set(['due', 'priority', 'project']),
  });
  assert.equal(ignored.due, undefined);
  assert.equal(ignored.priority, undefined);
  assert.equal(ignored.project, undefined);
  assert.equal(ignored.text, '明天 写周报 !高 #发布2.0');
});

test('setDescription rewrites text while preserving signifiers, reminder, tags, and block ID', () => {
  const line = '  - [ ] 旧标题 (@2026-10-30 15:00) #task #某天 ⏫ 📅 2026-10-30 ^blk1';
  const updated = mod.setDescription(line, '新标题', ['#task', '#某天']);
  assert.ok(updated.startsWith('  - [ ] 新标题'));
  assert.ok(updated.includes('(@2026-10-30 15:00)'));
  assert.ok(updated.includes('#task'));
  assert.ok(updated.includes('#某天'));
  assert.ok(updated.includes('⏫'));
  assert.ok(updated.includes('📅 2026-10-30'));
  assert.ok(updated.includes('^blk1'));
});

test('TaskActions update, addSubtask, and reorderInNote preserve structure and undo cleanly', async () => {
  const fake = createFakeApp({
    '第二大脑/项目/发布.md': [
      '---',
      'status: 进行中',
      '---',
      '## 任务',
      '- [ ] 任务一 📅 2026-10-28',
      '  - [ ] 子任务 1a',
      '- [ ] 任务二',
    ].join('\n'),
  });
  await fake.seed();
  const settings = mod.defaultSettings('zh');
  const brain = mod.createSecondBrain(fake.app, () => settings, {
    clock: () => new Date('2026-10-27T10:00:00'),
  });
  const file = brain.store.file('第二大脑/项目/发布.md');
  let tasks = await brain.tasks.inNote(file);

  // Update description + priority
  const editChange = await brain.taskActions.update(tasks[0], {
    description: '任务一改名',
    plan: { priority: 'high' },
  });
  const afterEdit = await brain.store.read(file);
  assert.ok(afterEdit.includes('- [ ] 任务一改名'));
  assert.ok(afterEdit.includes('⏫'));
  assert.ok(afterEdit.includes('📅 2026-10-28'));

  // Revert edit
  await brain.taskActions.revert(editChange);
  assert.ok((await brain.store.read(file)).includes('- [ ] 任务一 📅 2026-10-28'));

  // Add subtask under 任务一
  tasks = await brain.tasks.inNote(file);
  const subChange = await brain.taskActions.addSubtask(tasks[0], '子任务 1b');
  const afterSub = await brain.store.read(file);
  assert.ok(afterSub.includes('  - [ ] 子任务 1a\n  - [ ] 子任务 1b'));
  await brain.taskActions.revert(subChange);

  // Reorder 任务二 before 任务一 (carrying 任务一's subtask intact)
  tasks = await brain.tasks.inNote(file);
  const reorderChanges = await brain.taskActions.reorderInNote(tasks[2], tasks[0], true);
  const afterReorder = await brain.store.read(file);
  const lines = afterReorder.split('\n');
  assert.equal(lines[4], '- [ ] 任务二');
  assert.equal(lines[5], '- [ ] 任务一 📅 2026-10-28');
  assert.equal(lines[6], '  - [ ] 子任务 1a');

  await brain.taskActions.restoreNotes(reorderChanges);
  assert.equal((await brain.store.read(file)).split('\n')[4], '- [ ] 任务一 📅 2026-10-28');
});

test('taskWeekCalendar returns 7 Monday-first days with matched tasks', () => {
  const days = mod.taskWeekCalendar(
    [
      {
        status: ' ',
        description: 'A',
        priority: 'none',
        due: '2026-10-27',
        someday: false,
        sourceKind: 'list',
        sourcePath: 't.md',
      },
      {
        status: ' ',
        description: 'B',
        priority: 'none',
        due: '2026-11-01',
        someday: false,
        sourceKind: 'list',
        sourcePath: 't.md',
      },
    ],
    '2026-10-28',
    '2026-10-27',
  );
  assert.equal(days.length, 7);
  assert.equal(days[0].date, '2026-10-26');
  assert.equal(days[6].date, '2026-11-01');
  assert.equal(days[1].tasks.length, 1);
  assert.equal(days[6].tasks.length, 1);
});

test('generateTasksIcs produces valid RFC 5545 all-day and timed VALARM events', () => {
  const ics = mod.generateTasksIcs(
    [
      {
        status: ' ',
        description: '项目评审, 准备材料',
        priority: 'high',
        due: '2026-10-30',
        sourcePath: '第二大脑/项目/发布.md',
      },
      {
        status: ' ',
        description: '站会 (@2026-10-28 09:30)',
        priority: 'none',
        due: '2026-10-28',
        sourcePath: '第二大脑/任务.md',
      },
      {
        status: 'x',
        description: '已完成任务',
        priority: 'none',
        due: '2026-10-27',
        sourcePath: '第二大脑/任务.md',
      },
    ],
    { calendarName: 'SecondBrain', stampDate: '2026-10-27' },
  );
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.includes('SUMMARY:项目评审\\, 准备材料'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20261030'));
  assert.ok(ics.includes('DTSTART:20261028T093000'));
  assert.ok(ics.includes('DTEND:20261028T100000'));
  assert.ok(ics.includes('BEGIN:VALARM'));
  assert.ok(!ics.includes('已完成任务'));
});

test('parseCodeBlock parses view shorthands, project targets, and limits', () => {
  assert.deepEqual(mod.parseCodeBlock('today'), {
    view: 'today',
    target: undefined,
    limit: undefined,
  });
  assert.deepEqual(mod.parseCodeBlock('project: Launch 2.0\nlimit: 5'), {
    view: 'project',
    target: 'Launch 2.0',
    limit: 5,
  });
  assert.equal(mod.parseCodeBlock('unknown-view'), null);
});

test('FocusTimer formats clock and manages start/pause/stop lifecycle', () => {
  assert.equal(mod.formatFocusClock(1500), '25:00');
  assert.equal(mod.formatFocusClock(65), '01:05');
  const states = [];
  const timer = new mod.FocusTimer(
    () => 25,
    (s) => states.push(s),
  );
  const fakeTask = { description: 'Write spec', file: { basename: 'Spec' } };
  // Provide minimal window timer hooks in Node
  globalThis.window ??= { setInterval, clearInterval };
  timer.start(fakeTask, 1);
  assert.equal(timer.state().remainingSeconds, 60);
  assert.equal(timer.state().paused, false);
  timer.toggle();
  assert.equal(timer.state().paused, true);
  timer.stop();
  assert.equal(timer.state(), null);
});

test('detectExistingFolders maps common PARA folder names and ViewStateStore isolates per view', async () => {
  const fake = createFakeApp({
    '1-Projects/A.md': '',
    '2-Areas/B.md': '',
    '3-Resources/C.md': '',
    '4-Archive/D.md': '',
    '0-Inbox/E.md': '',
  });
  await fake.seed();
  // Ensure TFolder entries exist in vault
  const detected = mod.detectExistingFolders(fake.app);
  assert.equal(detected.projectsFolder, '1-Projects');
  assert.equal(detected.areasFolder, '2-Areas');
  assert.equal(detected.resourcesFolder, '3-Resources');
  assert.equal(detected.archiveFolder, '4-Archive');
  assert.equal(detected.inboxFolder, '0-Inbox');

  const s1 = new mod.ViewStateStore();
  const s2 = new mod.ViewStateStore();
  s1.taskBatch.selecting = true;
  assert.equal(s2.taskBatch.selecting, false);
});
