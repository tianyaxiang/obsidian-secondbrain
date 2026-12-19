import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSource } from './helpers/load.mjs';

const { webClipperTemplate, defaultSettings, normalizeSettings } = loadSource(`
  export { webClipperTemplate } from './src/core/webClipper';
  export { defaultSettings, normalizeSettings } from './src/settings';
`);

// The checks of Web Clipper's import (validateImportedTemplate in obsidianmd/obsidian-clipper, src/utils/import-export.ts).
function clipperAccepts(template) {
  const validTypes = ['text', 'multitext', 'number', 'checkbox', 'date', 'datetime'];
  const daily = template.behavior === 'append-daily' || template.behavior === 'prepend-daily';
  return (
    ['name', 'behavior', 'properties', 'noteContentFormat'].every((field) => field in template) &&
    template.properties.every(
      (property) =>
        'name' in property &&
        'value' in property &&
        (!('type' in property) || validTypes.includes(property.type)),
    ) &&
    (daily || ('noteNameFormat' in template && 'path' in template))
  );
}

test('the Web Clipper template is accepted by its import and files pages in the inbox', () => {
  const settings = defaultSettings('zh');
  const template = JSON.parse(
    JSON.stringify(
      webClipperTemplate('第二大脑收件箱', settings.inboxFolder, settings.vocabulary.clipNoteType),
    ),
  );
  assert.equal(clipperAccepts(template), true);
  assert.equal(template.schemaVersion, '0.1.0');
  assert.equal(template.behavior, 'create');
  assert.equal(template.path, '第二大脑/收件箱');
  const properties = Object.fromEntries(template.properties.map((item) => [item.name, item]));
  assert.deepEqual(properties.type, { name: 'type', value: '网页剪藏', type: 'text' });
  assert.equal(properties.source.value, '{{url}}');
  assert.deepEqual(properties.created, {
    name: 'created',
    value: '{{date|date:"YYYY-MM-DD"}}',
    type: 'date',
  });
});

test('the template follows the folder and the clip type of the settings, with vault paths on Windows', () => {
  const settings = normalizeSettings(
    {
      contentLanguage: 'en',
      inboxFolder: ' PARA\\0 Inbox\\ ',
      vocabulary: { clipNoteType: ' Article ' },
    },
    'en',
  );
  const template = webClipperTemplate(
    'Inbox',
    settings.inboxFolder,
    settings.vocabulary.clipNoteType,
  );
  assert.equal(template.path, 'PARA/0 Inbox');
  assert.equal(template.properties.find((item) => item.name === 'type').value, 'Article');
  assert.equal(defaultSettings('en').vocabulary.clipNoteType, 'Web Clip');
});
