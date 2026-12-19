import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSource } from './helpers/load.mjs';

const {
  reminderOf,
  withoutReminder,
  setReminder,
  reminderTime,
  reminderAfter,
  naturalTime,
  nextDayAt,
} = loadSource(
  "export { reminderOf, withoutReminder, setReminder, reminderTime, reminderAfter, naturalTime, nextDayAt } from './src/core/tasks/reminders';",
);

test('reads reminders as the Reminder plugin writes them', () => {
  assert.deepEqual(reminderOf('开会 (@2026-10-30 15:30)'), { date: '2026-10-30', time: '15:30' });
  assert.deepEqual(reminderOf('开会 (@2026-10-30 9:05)'), { date: '2026-10-30', time: '09:05' });
  // Without a time: the default time.
  assert.deepEqual(reminderOf('开会 (@2026-10-30)'), { date: '2026-10-30', time: '09:00' });
  assert.deepEqual(reminderOf('开会 (@2026-10-30)', '08:30'), {
    date: '2026-10-30',
    time: '08:30',
  });
  for (const text of [
    '开会',
    '开会 (@2026-02-30 09:00)',
    '开会 (@2026-10-30 24:00)',
    '邮件 (@someone)',
  ])
    assert.equal(reminderOf(text), null, text);
  assert.equal(withoutReminder('开会 (@2026-10-30 15:30) 带电脑'), '开会 带电脑');
});

test('writes a reminder before the task fields, replaces it, and removes it', () => {
  const at = { date: '2026-10-30', time: '15:30' };
  assert.equal(setReminder('- [ ] 开会', at), '- [ ] 开会 (@2026-10-30 15:30)');
  // Before 🔁, whose rule runs to the next field, and before dates and the block id.
  assert.equal(
    setReminder('- [ ] 周会 ⏫ 🔁 every week 📅 2026-10-30 ^abc', at),
    '- [ ] 周会 (@2026-10-30 15:30) ⏫ 🔁 every week 📅 2026-10-30 ^abc',
  );
  assert.equal(setReminder('- [ ] 开会 ^abc', at), '- [ ] 开会 (@2026-10-30 15:30) ^abc');
  assert.equal(
    setReminder('- [ ] 开会 (@2026-10-29 09:00) 📅 2026-10-30', at),
    '- [ ] 开会 (@2026-10-30 15:30) 📅 2026-10-30',
  );
  assert.equal(
    setReminder('- [ ] 开会 (@2026-10-29 09:00) 📅 2026-10-30', null),
    '- [ ] 开会 📅 2026-10-30',
  );
  assert.equal(setReminder('- [ ] 开会', null), '- [ ] 开会');
});

test('a reminder is a moment on the local clock, and snoozing moves it on', () => {
  const moment = reminderTime({ date: '2026-10-30', time: '23:55' });
  assert.equal(moment, new Date(2026, 9, 30, 23, 55).getTime());
  assert.deepEqual(reminderAfter(moment, 10), { date: '2026-10-31', time: '00:05' });
});

test('reads times of day said in words', () => {
  for (const [text, time] of [
    ['下午3点开会', '15:00'],
    // Said alone, an hour up to 6 is in the afternoon; with a morning word, it is not.
    ['3点半', '15:30'],
    ['凌晨3点半', '03:30'],
    ['早上6点', '06:00'],
    ['8点', '08:00'],
    ['晚上8点15 打电话', '20:15'],
    ['上午十点', '10:00'],
    ['中午12点吃饭', '12:00'],
    ['中午1点', '13:00'],
    ['傍晚六点一刻', '18:15'],
    ['今晚九点三刻', '21:45'],
    ['15:30 standup', '15:30'],
    ['call at 9am', '09:00'],
    ['call at 3:30 pm', '15:30'],
    ['12am', '00:00'],
    ['12pm lunch', '12:00'],
  ])
    assert.equal(naturalTime(text)?.time, time, text);
  for (const text of ['第3点意见', 'version 1.2', '25:00', '买 3 个苹果', '2026-10-30'])
    assert.equal(naturalTime(text), null, text);
  assert.equal(naturalTime('明天下午3点开会').phrase, '下午3点');
});

test('a time without a date comes today, or tomorrow once it has passed', () => {
  assert.equal(nextDayAt('15:00', new Date(2026, 9, 30, 9, 0)), '2026-10-30');
  assert.equal(nextDayAt('08:00', new Date(2026, 9, 30, 9, 0)), '2026-10-31');
});

const { completeTask, completeTaskBlock } = loadSource(
  "export { completeTask, completeTaskBlock } from './src/core/tasks/completion';",
);
const { applyTaskPlan } = loadSource("export { applyTaskPlan } from './src/core/tasks/taskPlan';");

test('the next time a task repeats, its reminder moves as far as its dates, at the same time', () => {
  assert.deepEqual(
    completeTask('- [ ] 周会 (@2026-10-30 09:30) 🔁 every week 📅 2026-10-30', '2026-10-30'),
    [
      '- [ ] 周会 (@2026-11-06 09:30) 🔁 every week 📅 2026-11-06',
      '- [x] 周会 (@2026-10-30 09:30) 🔁 every week 📅 2026-10-30 ✅ 2026-10-30',
    ],
  );
  // A reminder the day before the due date stays the day before.
  assert.equal(
    completeTask('- [ ] 交房租 (@2026-10-31 20:00) 🔁 每月 📅 2026-11-01', '2026-10-31')[0],
    '- [ ] 交房租 (@2026-11-30 20:00) 🔁 每月 📅 2026-12-01',
  );
  // Without a date of its own, the task is due on the next day it comes, and so is its reminder.
  assert.equal(
    completeTask('- [ ] 喝水 (@2026-10-30 10:00) 🔁 every day', '2026-10-30')[0],
    '- [ ] 喝水 (@2026-10-31 10:00) 🔁 every day 📅 2026-10-31',
  );
  assert.deepEqual(
    completeTaskBlock(
      ['- [ ] 周报 🔁 every week 📅 2026-10-30', '    - [ ] 提醒同事 (@2026-10-29 17:00)'],
      '2026-10-30',
    ).slice(0, 2),
    ['- [ ] 周报 🔁 every week 📅 2026-11-06', '    - [ ] 提醒同事 (@2026-11-05 17:00)'],
  );
});

test('a plan sets, replaces and clears a reminder, and refuses one that is no time', () => {
  const at = { date: '2026-10-30', time: '15:30' };
  assert.equal(
    applyTaskPlan('- [ ] 开会 📅 2026-10-30', { reminder: at }, '2026-10-27'),
    '- [ ] 开会 (@2026-10-30 15:30) 📅 2026-10-30',
  );
  assert.equal(
    applyTaskPlan('- [ ] 开会 (@2026-10-30 15:30)', { reminder: null }, '2026-10-27'),
    '- [ ] 开会',
  );
  for (const reminder of [
    { date: '2026-10-30', time: '25:00' },
    { date: '2026-02-30', time: '09:00' },
  ])
    assert.throws(() => applyTaskPlan('- [ ] 开会', { reminder }, '2026-10-27'));
});

const { readReminder } = loadSource("export { readReminder } from './src/core/tasks/reminders';");

test('a reminder typed in words: a day and a time, or a time alone today or tomorrow', () => {
  // Tuesday 2026-10-27, 09:00.
  const now = new Date(2026, 9, 27, 9, 0);
  for (const [text, reminder] of [
    ['明天下午3点', { date: '2026-10-28', time: '15:00' }],
    ['周五 9:30', { date: '2026-10-30', time: '09:30' }],
    ['今晚8点', { date: '2026-10-27', time: '20:00' }],
    ['8点', { date: '2026-10-28', time: '08:00' }],
    ['tomorrow 3pm', { date: '2026-10-28', time: '15:00' }],
    ['11月5日 上午10点', { date: '2026-11-05', time: '10:00' }],
  ])
    assert.deepEqual(readReminder(text, '2026-10-27', now), reminder, text);
  assert.equal(readReminder('明天', '2026-10-27', now), null);
});
