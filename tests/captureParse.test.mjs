import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSource } from './helpers/load.mjs';

const { parseCapture } = loadSource("export { parseCapture } from './src/core/captureParse';");
// A Tuesday.
const today = '2026-10-27';

test('a repeating phrase moves into the rule, and the first time it comes is the due date', () => {
  for (const [text, description, recurrence, due] of [
    ['写周报 每周五', '写周报', '每周五', '2026-10-30'],
    ['每周一、三 健身', '健身', '每周一、三', '2026-10-28'],
    ['每两周的周五开会', '开会', '每两周的周五', '2026-10-30'],
    ['每天 喝水', '喝水', '每天', today],
    ['每个工作日站会', '站会', '每个工作日', today],
    ['交房租 每月15号', '交房租', '每月15号', '2026-11-15'],
    ['每月最后一天 对账', '对账', '每月最后一天', '2026-10-31'],
    ['Water plants every 3 days', 'Water plants', 'every 3 days', today],
    ['Standup every weekday', 'Standup', 'every weekday', today],
    ['Gym every Monday, Thursday', 'Gym', 'every Monday, Thursday', '2026-10-29'],
    ['Pay rent every month on the 1st', 'Pay rent', 'every month on the 1st', '2026-11-01'],
    ['Review every week when done', 'Review', 'every week when done', today],
  ]) {
    const parsed = parseCapture(text, today);
    assert.deepEqual(
      [parsed.text, parsed.recurrence, parsed.due],
      [description, recurrence, due],
      text,
    );
  }
});

test('a date in the text comes before the first time of the rule, and stays in the text', () => {
  const parsed = parseCapture('下周一开始 每周一 写周报', today);
  assert.equal(parsed.recurrence, '每周一');
  assert.equal(parsed.due, '2026-11-02');
  assert.equal(parsed.text, '下周一开始 写周报');
  assert.deepEqual(
    [parseCapture('明天提交', today).due, parseCapture('明天提交', today).text],
    ['2026-10-28', '明天提交'],
  );
});

test('priority marks become the Tasks priority and leave the text', () => {
  for (const [text, description, priority] of [
    ['修复登录 !高', '修复登录', 'high'],
    ['！最高 线上故障', '线上故障', 'highest'],
    ['整理照片 !低', '整理照片', 'low'],
    ['!中 回邮件', '回邮件', 'medium'],
    ['看看 !最低', '看看', 'lowest'],
    ['Fix login !high', 'Fix login', 'high'],
    ['Outage !highest', 'Outage', 'highest'],
    ['Tidy !low', 'Tidy', 'low'],
  ]) {
    const parsed = parseCapture(text, today);
    assert.deepEqual([parsed.text, parsed.priority], [description, priority], text);
  }
});

test('everything at once, in any order', () => {
  assert.deepEqual(parseCapture('!高 每周五 写周报 #工作', today), {
    text: '写周报 #工作',
    due: '2026-10-30',
    recurrence: '每周五',
    priority: 'high',
  });
});

test('words that only look like rules or marks stay as they are', () => {
  for (const text of [
    '每次都忘记带伞',
    '每个人写一句',
    'Every time it rains',
    'Wow!high hopes',
    '提醒!高铁票',
    '看 `每周五` 的文档',
    '读 [[每周五复盘]]',
    'https://example.com/every-week !',
  ]) {
    const parsed = parseCapture(text, today);
    assert.equal(parsed.recurrence, undefined, text);
    assert.equal(parsed.priority, undefined, text);
  }
});

test('with reading dates off, the text is taken as written', () => {
  assert.deepEqual(parseCapture('写周报 每周五 !高 明天', today, { natural: false }), {
    text: '写周报 每周五 !高 明天',
  });
});

test('a date written with the Tasks signifier stays the only date', () => {
  const parsed = parseCapture('写周报 每周五 📅 2026-11-06', today);
  assert.equal(parsed.recurrence, '每周五');
  assert.equal(parsed.due, undefined);
  assert.equal(parsed.text, '写周报 📅 2026-11-06');
});
