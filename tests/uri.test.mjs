import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSource } from './helpers/load.mjs';

const { parseUri, captureUri, URI_ACTION } = loadSource("export * from './src/core/uri';");
const today = '2026-10-27';
// Obsidian hands the handler the decoded parameters, with the action and vault among them.
const parse = (params) => parseUri({ action: URI_ACTION, vault: '笔记', ...params }, today);

test('a link captures a task with a due date written as a date or in words', () => {
  assert.deepEqual(parse({ text: '买牛奶', due: '明天' }), {
    type: 'capture',
    input: { kind: 'task', text: '买牛奶', myDay: false, due: '2026-10-28' },
  });
  assert.deepEqual(parse({ text: ' Ship ', due: '2026-11-01', myday: 'true' }), {
    type: 'capture',
    input: { kind: 'task', text: 'Ship', myDay: true, due: '2026-11-01' },
  });
  assert.deepEqual(parse({ kind: 'TASK', text: '读 https://example.com', url: 'https://a.b' }), {
    type: 'capture',
    input: { kind: 'task', text: '读 https://example.com', myDay: false },
  });
});

test('a link captures an idea with its title and source; a shared address alone becomes an idea', () => {
  assert.deepEqual(
    parse({
      kind: 'note',
      text: '第一行\r\n第二行',
      title: '标题',
      url: 'https://example.com/a?b=1',
    }),
    {
      type: 'capture',
      input: {
        kind: 'note',
        text: '第一行\r\n第二行',
        myDay: false,
        title: '标题',
        source: 'https://example.com/a?b=1',
      },
    },
  );
  assert.deepEqual(parse({ url: 'https://example.com' }).input, {
    kind: 'note',
    text: 'https://example.com',
    myDay: false,
    title: undefined,
    source: 'https://example.com',
  });
  assert.equal(parse({ kind: 'idea', text: 'x' }).input.kind, 'note');
  assert.deepEqual(parse({ kind: 'note', text: 'x', due: 'bad' }).input, {
    kind: 'note',
    text: 'x',
    myDay: false,
    title: undefined,
    source: undefined,
  });
});

test('a link without content or with an unreadable date opens the capture dialog with what it has', () => {
  assert.deepEqual(parse({}), {
    type: 'dialog',
    input: { kind: 'task', text: '', myDay: false },
  });
  assert.deepEqual(parse({ kind: 'note', text: '  ' }).type, 'dialog');
  for (const due of ['2026-02-30', 'someday soon'])
    assert.deepEqual(parse({ text: '报告', due }), {
      type: 'dialog',
      input: { kind: 'task', text: '报告', myDay: false },
    });
});

test('a link opens a dashboard page unless it carries content to capture', () => {
  assert.deepEqual(parse({ page: 'tasks', state: 'today' }), {
    type: 'open',
    page: 'tasks',
    state: 'today',
  });
  assert.deepEqual(parse({ page: 'home' }), { type: 'open', page: 'home', state: undefined });
  assert.equal(parse({ page: 'tasks', text: '买菜' }).type, 'capture');
});

test('capture links name the vault and encode spaces, CJK and reserved characters', () => {
  assert.equal(
    captureUri('My Vault 中文 #1&2', { kind: 'note', text: '' }),
    'obsidian://secondbrain?vault=My%20Vault%20%E4%B8%AD%E6%96%87%20%231%262&kind=note&text=',
  );
  const link = new URL(captureUri('D:\\笔记', { text: 'a+b c' }));
  assert.equal(link.protocol, 'obsidian:');
  assert.equal(decodeURIComponent(link.search), '?vault=D:\\笔记&text=a+b c');
});
