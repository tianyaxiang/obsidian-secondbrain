import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSource } from './helpers/load.mjs';

const { naturalDate } = loadSource("export { naturalDate } from './src/core/naturalDates';");
const today = '2026-10-27';

test('recognizes Chinese and English relative dates on the local calendar', () => {
  for (const [text, date] of [
    ['明天交报告', '2026-10-28'],
    ['今天', today],
    ['后天买牛奶', '2026-10-29'],
    ['下周五复盘', '2026-11-06'],
    ['本周五复盘', '2026-10-30'],
    ['周一见', '2026-11-02'],
    ['下下周三', '2026-11-11'],
    ['下周整理', '2026-11-02'],
    ['Ship tomorrow', '2026-10-28'],
    ['day after tomorrow', '2026-10-29'],
    ['next Friday', '2026-11-06'],
    ['this Friday', '2026-10-30'],
    ['Monday', '2026-11-02'],
    ['next week', '2026-11-02'],
    ['today', today],
  ])
    assert.equal(naturalDate(text, today), date, text);
  assert.equal(naturalDate('明天\r\n提交', '2026-12-31'), '2027-01-01');
});

test('validates calendar dates and chooses the next year for a date that already passed', () => {
  assert.equal(naturalDate('10月30日交付', today), '2026-10-30');
  assert.equal(naturalDate('1月5日', today), '2027-01-05');
  assert.equal(naturalDate('2026年1月5日', today), '2026-01-05');
  assert.equal(naturalDate('Ship 2026-11-02', today), '2026-11-02');
  assert.equal(naturalDate('2月30日', today), null);
  assert.equal(naturalDate('2026-02-30', today), null);
  assert.equal(naturalDate('2月29日', '2024-01-01'), '2024-02-29');
});

test('leaves links, code, recurring weekdays and unsupported phrases alone', () => {
  for (const text of [
    'https://example.com/tomorrow',
    '`tomorrow`',
    '[[明天]]',
    '[明天](https://example.com)',
    '🔁 每周五',
    '🔁 every Friday',
    'at some point',
    '下个月找个时间',
  ])
    assert.equal(naturalDate(text, today), null, text);
});
