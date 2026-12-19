// Home layout, weekly review, notes, archive, capture drafts and the English interface.
import { setLanguage, t } from '../../src/i18n';
import { DatePickerModal } from '../../src/views/modals/DatePickerModal';
import {
  contents,
  dialog,
  input,
  namedButton,
  openDashboard,
  project,
  scenario,
  screenshot,
  texts,
  wait,
} from './harness.mjs';

await scenario(async (result) => {
  const { fake, settings, brain, show } = await openDashboard({
    '第二大脑/项目/发布.md': project(
      '进行中',
      '- [ ] 逾期 📅 2026-10-20\n- [ ] 今天 ⏳ 2026-10-27\n',
    ),
    '第二大脑/任务.md': '- [ ] 明天 📅 2026-10-28\n- [ ] 以后 📅 2026-11-20\n- [ ] 无日期\n',
    '第二大脑/笔记/读书笔记.md': '---\ntype: 读书笔记\n---\n',
    '第二大脑/笔记/会议.md': '---\ntype: 会议记录\n---\n',
    '第二大脑/笔记/联系记录.md': '---\ntype: 会议记录\n---\n',
    '第二大脑/归档/领域/旧领域.md': '---\narchived: 2026-10-01\n---\n',
  });
  result.home = [...document.querySelectorAll('.sb-home > .sb-slot')].map((slot) => [
    slot.dataset.section,
    slot.classList.contains('is-wide'),
  ]);
  await screenshot('home');

  await show('review');
  await screenshot('review');
  result.reviewColumns = [
    !!document.querySelector('.sb-columns > .sb-column-main .sb-steps'),
    !!document.querySelector('.sb-columns > .sb-column-side .sb-stats'),
  ];
  const step = document.querySelector('.sb-step input');
  step.checked = true;
  step.dispatchEvent(new Event('change'));
  await show('home');
  await show('review');
  result.reviewKept = [document.querySelector('.sb-step input').checked, settings.reviewProgress];

  // Searching keeps the search box, so typing continues.
  await show('notes');
  const search = document.querySelector('.sb-search');
  input(search, '读书');
  result.searchFocusKept = document.contains(search);
  result.searchResults = contents('.sb-note-title');
  await screenshot('notes-search');

  await show('archive');
  result.archive = [texts('.sb-section-title'), contents('.sb-note-title')];
  await screenshot('archive');
  namedButton(document.querySelector('.sb-note'), t('common.restoreShort')).click();
  await wait(100);
  result.restoredTo = fake.file('第二大脑/领域/旧领域.md') ? 'areas' : 'missing';

  for (let index = 0; index < 105; index++)
    await fake.add(`第二大脑/笔记/测试笔记${index}.md`, '---\ntype: 笔记\n---\n');
  await show('notes');
  const pageSearch = document.querySelector('.sb-search');
  input(pageSearch, '');
  result.pageSizes = [document.querySelectorAll('.sb-note-title').length];
  document.querySelector('.sb-more-button').click();
  result.pageSizes.push(document.querySelectorAll('.sb-note-title').length);
  input(pageSearch, '测试笔记0');
  result.searchBeyondPage = contents('.sb-note-title');

  // Closing the capture dialog keeps the draft; a date that cannot be saved keeps its dialog open.
  const draft = document.querySelector('.sb-capture-input');
  input(draft, '尚未提交的草稿');
  namedButton(document.querySelector('.sb-capture'), t('capture.more')).click();
  namedButton(dialog(), 'Close dialog').click();
  result.cancelKeptDraft = draft.value;
  new DatePickerModal(
    fake.app,
    '日期保存失败',
    brain.today(),
    '2026-10-28',
    async () => false,
  ).open();
  namedButton(dialog(), t('group.today')).click();
  await wait(50);
  result.failedDateKeptDialog = !!dialog();
  namedButton(dialog(), 'Close dialog').click();
  namedButton(document.querySelector('.sb-capture'), t('capture.idea')).click();

  setLanguage('en');
  await show('tasks', 'all');
  result.english = [
    document.querySelector('.sb-date').textContent,
    texts('.sb-nav button').length,
    texts('.sb-board .sb-section-title'),
  ];
  result.englishDraft = [
    document.querySelector('.sb-capture-input').value,
    document.querySelector('.sb-capture').dataset.kind,
  ];
  await screenshot('english');
  setLanguage('zh');
});
