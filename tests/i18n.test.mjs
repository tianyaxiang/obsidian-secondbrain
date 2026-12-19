import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSource } from './helpers/load.mjs';

const i18n = loadSource(`
  export * from './src/i18n';
  export { zh } from './src/i18n/zh';
  export { en } from './src/i18n/en';
  export * from './src/core/dates';
  export { kindLabel, kindsLabel, BRAIN_AREAS } from './src/core/model';
  export { priorityLabel, PRIORITIES } from './src/core/tasks/taskLine';
  export { TASK_FILTERS, groupByDate } from './src/core/tasks/taskFilters';
  export { COMMANDS } from './src/commands';
  export { FOLDER_KEYS, FILE_KEYS } from './src/settings';
`);

test('both languages have the same messages with the same placeholders', () => {
  const keys = (language) => Object.keys(i18n[language]).sort();
  assert.deepEqual(keys('en'), keys('zh'));
  const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).sort();
  // Dates are written differently: "10月30日" needs the month number, "Oct 30" its name.
  for (const key of Object.keys(i18n.zh).filter((name) => !name.startsWith('date.'))) {
    // Templates mention {{title}} literally; only single-brace names are placeholders.
    const single = (text) => placeholders(text.replace(/\{\{\w+\}\}/g, ''));
    assert.deepEqual(single(i18n.en[key]), single(i18n.zh[key]), key);
  }
});

test('every message built from a name exists', () => {
  for (const language of ['zh', 'en']) {
    i18n.setLanguage(language);
    const messages = i18n[language];
    const required = [
      ...i18n.BRAIN_AREAS.flatMap((area) => [`kind.${area}`, `kinds.${area}`]),
      ...i18n.PRIORITIES.map((priority) => `priority.${priority}`),
      ...[...i18n.FOLDER_KEYS, ...i18n.FILE_KEYS].flatMap((key) => [
        `settings.path.${key}`,
        `settings.path.${key}.desc`,
      ]),
      ...['activeStatus', 'doneStatus'].flatMap((key) => [
        `settings.${key}`,
        `settings.${key}.desc`,
      ]),
      ...['inbox', 'overdue', 'projects', 'areas', 'plan'].flatMap((id) => [
        `review.${id}.title`,
        `review.${id}.description`,
      ]),
      'review.action.process',
      'review.action.view',
    ];
    for (const key of required) assert.equal(typeof messages[key], 'string', `${language}: ${key}`);
    assert.equal(i18n.t('date.weekdays').split(',').length, 7);
    assert.equal(i18n.t('date.months').split(',').length, 12);
  }
  i18n.setLanguage('zh');
});

test("follows Obsidian's language, then the system's, unless the user chose one", () => {
  assert.equal(i18n.resolveLanguage('auto', 'zh-cn', 'en-US'), 'zh');
  assert.equal(i18n.resolveLanguage('auto', 'en', 'zh-CN'), 'en');
  assert.equal(i18n.resolveLanguage('auto', '', 'zh-TW'), 'zh');
  assert.equal(
    i18n.resolveLanguage('auto', 'fr', ''),
    'en',
    'languages without a translation get English',
  );
  assert.equal(i18n.resolveLanguage('zh', 'en', 'en-US'), 'zh');
  assert.equal(i18n.t('notice.movedTo', { name: '发布' }), '已移到「发布」');
  assert.equal(i18n.t('notice.movedTo'), '已移到「{name}」', 'a missing parameter stays visible');
});

test('labels created when the plugin loads follow the language chosen later', () => {
  const today = '2026-10-27';
  const upcoming = i18n.TASK_FILTERS.find((filter) => filter.id === 'upcoming');
  const command = i18n.COMMANDS.find((spec) => spec.id === 'new-project');
  try {
    i18n.setLanguage('en');
    assert.equal(upcoming.label, 'Upcoming');
    assert.equal(command.name, 'New project');
    assert.equal(i18n.kindsLabel('person'), 'People');
    assert.equal(i18n.priorityLabel('high'), 'High');
    assert.equal(i18n.fullDateLabel(today), 'Tue, Oct 27');
    assert.equal(i18n.relativeLabel('2026-10-30', today), 'in 3 days');
    assert.equal(i18n.relativeLabel('2026-11-30', today), 'Nov 30');
    assert.equal(i18n.groupByDate({ due: '2026-10-30' }, { today }).label, 'Fri · Oct 30');

    i18n.setLanguage('zh');
    assert.equal(upcoming.label, '即将到来');
    assert.equal(command.name, '新建项目');
    assert.equal(i18n.fullDateLabel(today), '10月27日 周二');
  } finally {
    i18n.setLanguage('zh');
  }
});
