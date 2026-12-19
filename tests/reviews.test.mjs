import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSource } from './helpers/load.mjs';

const reviews = loadSource("export * from './src/core/reviews';");

test('a review covers the last seven days, or a calendar month or year, the one just ended early on', () => {
  const range = (period, today, offset) => {
    const { key, from, to } = reviews.reviewRange(period, today, offset);
    return [key, from, to];
  };
  assert.deepEqual(range('week', '2026-10-27'), ['2026-W44', '2026-10-21', '2026-10-27']);
  assert.deepEqual(range('week', '2026-10-27', -1), ['2026-W43', '2026-10-14', '2026-10-20']);
  assert.deepEqual(range('month', '2026-10-27'), ['2026-10', '2026-10-01', '2026-10-31']);
  // The first week of a month reviews the month before; so does January for the year.
  assert.deepEqual(range('month', '2026-11-03'), ['2026-10', '2026-10-01', '2026-10-31']);
  assert.deepEqual(range('month', '2026-11-08'), ['2026-11', '2026-11-01', '2026-11-30']);
  assert.deepEqual(range('month', '2027-01-02', 1), ['2027-01', '2027-01-01', '2027-01-31']);
  assert.deepEqual(range('month', '2028-03-01'), ['2028-02', '2028-02-01', '2028-02-29']);
  assert.deepEqual(range('year', '2026-10-27'), ['2026', '2026-01-01', '2026-12-31']);
  assert.deepEqual(range('year', '2027-01-20'), ['2026', '2026-01-01', '2026-12-31']);
  assert.deepEqual(range('year', '2026-10-27', -2), ['2024', '2024-01-01', '2024-12-31']);
});

test('the range before a review, and the bars of its chart', () => {
  const previous = (period, today) => {
    const { key, from, to } = reviews.previousRange(reviews.reviewRange(period, today));
    return [key, from, to];
  };
  assert.deepEqual(previous('week', '2026-10-27'), ['2026-W43', '2026-10-14', '2026-10-20']);
  assert.deepEqual(previous('month', '2026-03-15'), ['2026-02', '2026-02-01', '2026-02-28']);
  assert.deepEqual(previous('month', '2026-01-20'), ['2025-12', '2025-12-01', '2025-12-31']);
  assert.deepEqual(previous('year', '2026-10-27'), ['2025', '2025-01-01', '2025-12-31']);

  const bars = (period, today) => reviews.reviewBuckets(reviews.reviewRange(period, today));
  assert.deepEqual(
    bars('week', '2026-10-27').map((bar) => bar.label),
    ['周三', '周四', '周五', '周六', '周日', '周一', '周二'],
  );
  assert.equal(bars('month', '2026-02-20').length, 28);
  assert.deepEqual(bars('month', '2026-02-20').at(-1), {
    from: '2026-02-28',
    to: '2026-02-28',
    label: '28',
  });
  const year = bars('year', '2026-10-27');
  assert.equal(year.length, 12);
  assert.deepEqual(year[1], { from: '2026-02-01', to: '2026-02-28', label: '2月' });
  const next = (period, today) => {
    const { key, from, to } = reviews.nextRange(reviews.reviewRange(period, today));
    return [key, from, to];
  };
  assert.deepEqual(next('month', '2026-10-27'), ['2026-11', '2026-11-01', '2026-11-30']);
  assert.deepEqual(next('month', '2026-12-20'), ['2027-01', '2027-01-01', '2027-01-31']);
  assert.deepEqual(next('year', '2026-10-27'), ['2027', '2027-01-01', '2027-12-31']);
  assert.deepEqual(next('week', '2026-10-27'), ['2026-W45', '2026-10-28', '2026-11-03']);
  assert.equal(reviews.inRange('2026-10-31', { from: '2026-10-01', to: '2026-10-31' }), true);
  assert.equal(reviews.inRange(undefined, { from: '2026-10-01', to: '2026-10-31' }), false);
});
