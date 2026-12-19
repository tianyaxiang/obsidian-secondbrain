// Processing the inbox: a note becomes a project, notes and tasks are processed together, a task becomes a project.
import { t } from '../../src/i18n';
import {
  choose,
  contents,
  dialog,
  field,
  input,
  namedButton,
  openDashboard,
  scenario,
  screenshot,
  taskRow,
  wait,
} from './harness.mjs';

await scenario(async (result) => {
  const { fake, settings, show } = await openDashboard({
    '第二大脑/收件箱/京都.md':
      '---\ncreated: 2026-10-20\nsource: https://example.com\n---\n\n看红叶\n',
    '第二大脑/收件箱/读书摘录.md': '---\ntype: 网页剪藏\n---\n',
    '第二大脑/收件箱/会议想法.md': '想法\n',
    '第二大脑/收件箱/任务收件箱.md':
      '- [ ] 搬家 📅 2026-11-10\n    - [ ] 找房\n- [ ] 买菜 #生活\n- [ ] 写信\n',
  });
  const inbox = () => document.querySelector('[data-section="inbox"]');
  const inboxNote = (name) =>
    [...inbox().querySelectorAll('.sb-note')].find(
      (row) => row.querySelector('.sb-note-title').textContent === name,
    );
  const settingNames = () => contents('.test-modal .setting-item-name').filter(Boolean);

  // A clipped page shows its type in the inbox.
  result.clipChip = contents('.sb-chip', inboxNote('读书摘录'));
  await screenshot('inbox', inbox());
  namedButton(inboxNote('京都'), t('common.process')).click();
  result.processChoices = [
    [...field(t('process.as')).options].map((option) => option.textContent),
    field(t('common.name')).value,
    field(t('field.source')).value,
  ];
  choose(t('process.as'), 'project');
  result.projectForm = settingNames();
  await screenshot('process-dialog', dialog());
  input(field(t('common.name')), '京都旅行');
  namedButton(dialog(), t('process.convertTo', { label: t('kind.project') })).click();
  await wait(100);
  result.convertedNote = [
    !!fake.file('第二大脑/收件箱/京都.md'),
    fake.file('第二大脑/项目/京都旅行.md')?.content,
  ];

  await show('home');
  namedButton(inbox(), t('inbox.select')).click();
  await wait(100);
  result.selecting = [
    inbox().querySelectorAll('.sb-select-check').length,
    inbox().querySelectorAll('.sb-task-check').length,
  ];
  const pick = (row) => {
    const box = row.querySelector('.sb-select-check');
    box.checked = true;
    box.dispatchEvent(new Event('change'));
  };
  for (const name of ['搬家', '找房', '写信']) pick(taskRow(name));
  for (const name of ['读书摘录', '会议想法']) pick(inboxNote(name));
  result.selected = inbox().querySelector('.sb-batch-count').textContent;
  await screenshot('batch-selected', inbox());
  namedButton(inbox(), t('inbox.processNotes', { count: 2 })).click();
  result.batchNoteForm = [
    dialog().querySelector('h2').textContent,
    field(t('field.type')).value,
    field(t('field.type')).options[0].textContent,
  ];
  await screenshot('batch-notes-dialog', dialog());
  choose(t('field.project'), '第二大脑/项目/京都旅行.md');
  namedButton(dialog(), t('processNote.submit')).click();
  await wait(100);
  result.batchNotes = ['读书摘录', '会议想法'].map(
    (name) => fake.file(`第二大脑/笔记/${name}.md`)?.content,
  );
  result.stillSelected = inbox().querySelector('.sb-batch-count').textContent;
  namedButton(inbox(), t('inbox.processTasks', { count: 3 })).click();
  input(field(t('task.due')), '2026-11-20');
  namedButton(dialog(), t('common.process')).click();
  await wait(100);
  result.batchTasks = [
    fake.file(settings.inboxTaskFile).content,
    fake
      .file(settings.taskFile)
      .content.split('\n')
      .filter((line) => /搬家|找房|写信/.test(line)),
  ];
  namedButton(inbox(), t('inbox.stopSelecting')).click();
  await wait(100);
  result.selectionEnded = [
    inbox().querySelectorAll('.sb-select-check').length,
    inbox().querySelectorAll('.sb-task-check').length,
  ];

  namedButton(taskRow('买菜 #生活'), t('common.process')).click();
  result.taskChoices = [...field(t('process.as')).options].map((option) => option.textContent);
  choose(t('process.as'), 'project');
  result.promotedName = field(t('common.name')).value;
  namedButton(dialog(), t('process.convertTo', { label: t('kind.project') })).click();
  await wait(100);
  result.promoted = [
    !!fake.file('第二大脑/项目/买菜.md'),
    fake.file(settings.inboxTaskFile).content,
  ];

  // The inbox list of the task page processes several tasks at once as well.
  await fake.app.vault.process(
    fake.file(settings.inboxTaskFile),
    (text) => text + '- [ ] 甲\n- [ ] 乙\n',
  );
  await show('tasks', 'inbox');
  namedButton(document.querySelector('.sb-page-bar'), t('inbox.select')).click();
  await wait(100);
  const all = document.querySelector('.sb-batch-all input');
  all.checked = true;
  all.dispatchEvent(new Event('change'));
  await wait(100);
  result.taskPageSelected = document.querySelector('.sb-batch-count').textContent;
  await screenshot('task-page-batch');
  namedButton(
    document.querySelector('.sb-batch-bar'),
    t('inbox.processTasks', { count: 2 }),
  ).click();
  namedButton(dialog(), t('common.process')).click();
  await wait(100);
  const lines = (path) =>
    fake
      .file(path)
      .content.split('\n')
      .filter((line) => /^- \[ \] [甲乙]$/.test(line));
  result.taskPageProcessed = [lines(settings.inboxTaskFile), lines(settings.taskFile)];
});
