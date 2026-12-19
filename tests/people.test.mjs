import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSource } from './helpers/load.mjs';

const people = loadSource("export * from './src/core/people';");
const today = '2026-10-27';

test('a birthday comes next this year or the next, also without the year and on February 29', () => {
  assert.deepEqual(people.nextBirthday('1990-11-02', today), {
    date: '2026-11-02',
    days: 6,
    age: 36,
  });
  assert.deepEqual(people.nextBirthday('1990-10-27', today), { date: today, days: 0, age: 36 });
  assert.deepEqual(people.nextBirthday('1990-03-01', today), {
    date: '2027-03-01',
    days: 125,
    age: 37,
  });
  assert.deepEqual(people.nextBirthday('05-12', today), { date: '2027-05-12', days: 197 });
  assert.deepEqual(people.nextBirthday('--12-24', today), { date: '2026-12-24', days: 58 });
  // YAML reads a bare date as a time at UTC midnight.
  assert.equal(people.nextBirthday(new Date(Date.UTC(1990, 10, 2)), today).date, '2026-11-02');
  assert.equal(people.nextBirthday('2000-02-29', today).date, '2027-02-28', 'no 29th in 2027');
  assert.equal(people.nextBirthday('2000-02-29', '2027-03-01').date, '2028-02-29');
  for (const invalid of ['', '13-01', '02-30', 'tomorrow', 42, null])
    assert.equal(people.nextBirthday(invalid, today), undefined, String(invalid));
});

test('how often to keep in touch is read in days, weeks, months or years, in either language', () => {
  const cases = [
    [30, 30],
    ['30', 30],
    ['2w', 14],
    ['3 months', 90],
    ['1y', 365],
    ['2周', 14],
    ['3个月', 90],
    ['1年', 365],
    ['10天', 10],
  ];
  for (const [value, days] of cases) assert.equal(people.contactInterval(value), days, value);
  for (const invalid of [0, -7, '', 'often', '3 fortnights', undefined])
    assert.equal(people.contactInterval(invalid), undefined, String(invalid));
});

test('a contact is due its interval after the last one, at once if there was none', () => {
  assert.equal(people.contactDue(undefined, '2026-10-01', today), undefined);
  assert.deepEqual(people.contactDue(30, '2026-09-20', today), {
    every: 30,
    last: '2026-09-20',
    due: '2026-10-20',
    days: -7,
  });
  assert.equal(people.contactDue(30, '2026-10-20', today).days, 23);
  assert.deepEqual(people.contactDue(7, undefined, today), {
    every: 7,
    last: undefined,
    due: today,
    days: 0,
  });
});

test('a reminder is kept for birthdays coming up and contacts due, the sooner first', () => {
  const remind = (person) => people.personReminder(person, today, 7);
  assert.equal(remind({ birthday: '1990-12-24', contactEvery: 30, lastContact: today }), null);
  assert.deepEqual(remind({ birthday: '1990-10-30' }).soonest, 3);
  const both = remind({ birthday: '1990-10-30', contactEvery: 14, lastContact: '2026-10-01' });
  assert.deepEqual([both.birthday.days, both.contact.days, both.soonest], [3, -12, -12]);
  assert.equal(remind({ contactEvery: 14 }).contact.due, today, 'never contacted: now');
});

test('a birthday soon is counted in days, one further off is a day of the year', () => {
  const labels = loadSource(
    "export { birthdayLabel, contactLabel } from './src/views/components/personDates';",
    { setIcon() {} },
  );
  assert.equal(
    labels.birthdayLabel({ date: '2026-10-30', days: 3, age: 36 }, today),
    '🎂 3 天后 · 36 岁',
  );
  assert.equal(labels.birthdayLabel({ date: today, days: 0 }, today), '🎂 今天');
  assert.equal(
    labels.birthdayLabel({ date: '2027-01-01', days: 66, age: 37 }, today),
    '🎂 1月1日 · 37 岁',
  );
  assert.equal(
    labels.contactLabel({ every: 7, last: '2026-10-01', due: '2026-10-08', days: -19 }, today),
    '⏰ 已 26 天未联系',
  );
  assert.equal(
    labels.contactLabel({ every: 30, last: '2026-10-20', due: '2026-11-19', days: 23 }, today),
    '⏰ 11月19日联系',
  );
  assert.equal(labels.contactLabel({ every: 7, due: today, days: 0 }, today), '⏰ 还没有联系记录');
});
