// Task board, calendar and someday list.
import { t } from '../../src/i18n';
import {
  contents,
  dialog,
  dragger,
  field,
  input,
  namedButton,
  openDashboard,
  project,
  scenario,
  screenshot,
  taskRow,
  texts,
  wait,
} from './harness.mjs';

await scenario(async (result) => {
  const { fake, settings, brain, show } = await openDashboard({
    '第二大脑/项目/发布.md': project(
      '进行中',
      '- [ ] 逾期 📅 2026-10-20\n- [ ] 今天 ⏳ 2026-10-27\n',
    ),
    '第二大脑/项目/学习.md': project('计划中'),
    '第二大脑/任务.md':
      '- [ ] 明天 📅 2026-10-28\n- [ ] 以后 📅 2026-11-20\n- [ ] 无日期\n    - [ ] 子任务\n',
  });
  const taskNamed = async (description) =>
    (await brain.tasks.all()).find((task) => task.description === description);

  await show('tasks', 'all');
  await screenshot('board');
  result.taskColumns = texts('.sb-board .sb-section-title');
  result.nested = contents('.sb-subtasks .sb-task-text');
  result.parentBadge = [...document.querySelectorAll('.sb-task')].some((row) =>
    row.textContent.includes('☑ 0/1'),
  );

  // Dragging a task between board columns changes its dates, without exposing its text to other apps.
  const { transfer, fire } = dragger();
  transfer.setData('text/plain', 'private task text');
  let row = taskRow('无日期');
  fire(row, 'dragstart');
  result.dragPayload = [transfer.types, transfer.getData('text/plain')];
  const tomorrow = document.querySelector('.sb-board [data-date="2026-10-28"]');
  fire(tomorrow, 'dragover');
  result.taskDropHighlight = tomorrow.classList.contains('is-drop-target');
  fire(tomorrow, 'drop');
  fire(row, 'dragend');
  await wait(100);
  result.boardScheduled = (await taskNamed('无日期')).scheduled;
  row = taskRow('无日期');
  fire(row, 'dragstart');
  fire(document.querySelector('.sb-board [data-date="none"]'), 'drop');
  fire(row, 'dragend');
  await wait(100);
  result.boardCleared = !(await taskNamed('无日期')).scheduled;

  await show('tasks', 'view:calendar');
  await screenshot('calendar');
  result.calendar = [
    document.querySelectorAll('.sb-calendar-day').length,
    document.querySelector('.sb-calendar-day').dataset.date,
    contents('.sb-calendar-weekday'),
  ];
  namedButton(document.querySelector('.sb-calendar-bar'), t('calendar.nextMonth')).click();
  await wait(100);
  await show('tasks');
  result.calendarKeptMonth = document.querySelector('.sb-calendar-heading').textContent;
  namedButton(document.querySelector('.sb-calendar-bar'), t('calendar.previousMonth')).click();
  await wait(100);
  row = taskRow('无日期');
  result.calendarUndatedDraggable = row.draggable;
  fire(row, 'dragstart');
  fire(document.querySelector('.sb-calendar-day[data-date="2026-10-31"]'), 'drop');
  fire(row, 'dragend');
  await wait(100);
  result.calendarScheduled = (await taskNamed('无日期')).scheduled;
  row = taskRow('无日期');
  fire(row, 'dragstart');
  fire(document.querySelector('.sb-calendar-undated'), 'drop');
  fire(row, 'dragend');
  await wait(100);

  const original = fake.file(settings.taskFile).content;
  await fake.app.vault.process(
    fake.file(settings.taskFile),
    (text) =>
      text +
      '- [ ] 改期测试 🛫 2026-10-25 ⏳ 2026-10-27 📅 2026-10-30 ^gap\n- [x] 完成测试 📅 2026-11-01 ✅ 2026-10-27\n',
  );
  await show('tasks');
  result.calendarDeadlineCell = taskRow('改期测试').closest('.sb-calendar-day').dataset.date;
  row = taskRow('改期测试');
  fire(row, 'dragstart');
  fire(document.querySelector('.sb-calendar-day[data-date="2026-11-02"]'), 'drop');
  fire(row, 'dragend');
  await wait(100);
  const shifted = await taskNamed('改期测试');
  result.calendarShifted = [
    shifted.start,
    shifted.scheduled,
    shifted.due,
    shifted.raw.includes('^gap'),
  ];
  await show('tasks', 'done');
  result.calendarCompleted = [
    taskRow('完成测试').closest('.sb-calendar-day').dataset.date,
    taskRow('完成测试').draggable,
  ];
  await fake.app.vault.process(fake.file(settings.taskFile), () => original);

  await show('tasks', 'all');
  namedButton(document, t('calendar.captureOn', { date: '2026-10-31' })).click();
  result.calendarCaptureDate = field(t('task.due')).value;
  await screenshot('capture-dialog', dialog());
  input(dialog().querySelector('textarea'), '日历捕获测试');
  namedButton(dialog(), t('capture.submit')).click();
  await wait(100);
  result.calendarCaptured = fake
    .file(settings.inboxTaskFile)
    .content.includes('日历捕获测试 📅 2026-10-31');

  // Parking a task for someday and resuming it from the task menu.
  await show('tasks', 'view:board');
  await show('tasks', 'all');
  namedButton(taskRow('明天'), t('common.more')).click();
  namedButton(document.querySelector('.test-menu'), t('menu.somedayTask')).click();
  await wait(50);
  await show('tasks', 'someday');
  result.someday = contents('.sb-task-text');
  await screenshot('someday');
  namedButton(taskRow('明天'), t('common.more')).click();
  namedButton(document.querySelector('.test-menu'), t('menu.resumeTask')).click();
  await wait(50);
  result.resumed = (await taskNamed('明天')).someday;
});
