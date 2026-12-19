// Links from other apps, the settings page, moving notes after a folder change, and daily notes.
import { Setting } from 'obsidian';
import { setLanguage, t } from '../../src/i18n';
import { SecondBrainSettingTab } from '../../src/settingTab';
import {
  contents,
  dialog,
  field,
  namedButton,
  openDashboard,
  scenario,
  screenshot,
  texts,
  wait,
} from './harness.mjs';

await scenario(async (result) => {
  const { fake, settings, workflows, view, opened, show } = await openDashboard();

  // Links capture into the inbox, ask when a date is unclear, or open a page.
  await workflows.openUri({ action: 'secondbrain', text: '链接任务', due: '明天' });
  await workflows.openUri({
    action: 'secondbrain',
    kind: 'note',
    text: '摘录\n第二行',
    title: '分享: 文章?',
    url: 'https://example.com/post',
  });
  const taskLines = () =>
    fake
      .file(settings.inboxTaskFile)
      .content.split('\n')
      .filter((line) => line.startsWith('- [ ]'));
  result.uriCaptured = [taskLines(), fake.file('第二大脑/收件箱/分享 文章.md')?.content];
  await workflows.openUri({ action: 'secondbrain', text: '日期待定', due: '2026-02-30' });
  result.uriDialog = [
    dialog().querySelector('textarea').value,
    field(t('capture.as')).value,
    field(t('task.due')).value,
  ];
  namedButton(dialog(), t('capture.submit')).click();
  await wait(100);
  result.uriDialogSaved = taskLines();
  await workflows.openUri({ action: 'secondbrain', page: 'tasks', state: 'someday' });
  await wait(100);
  result.uriPage = [
    document.querySelector('.sb-nav .is-active').textContent,
    ...texts('.sb-page-bar .sb-tab.is-active'),
  ];

  // The settings page copies capture links and the Web Clipper template, and creates the bases.
  const copied = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text) => void copied.push(text) },
  });
  const languages = [];
  const tab = new SecondBrainSettingTab(fake.app, {
    app: fake.app,
    settings,
    workflows,
    saveSettings: async () => {},
    applyLanguage: () => {
      languages.push(settings.language);
      setLanguage(settings.language === 'en' ? 'en' : 'zh');
    },
  });
  tab.display();
  document.body.appendChild(tab.containerEl);
  await screenshot('settings', tab.containerEl);
  tab.containerEl.remove();
  const settingRow = (name) =>
    [...tab.containerEl.querySelectorAll('.setting-item')].find(
      (row) => row.querySelector('.setting-item-name').textContent === name,
    );
  result.settingsLink = settingRow(t('settings.uri.note')).querySelector(
    '.setting-item-description',
  ).textContent;
  settingRow(t('settings.uri.task')).querySelector('button').click();
  settingRow(t('settings.clipper')).querySelector('button').click();
  await wait(50);
  const template = JSON.parse(copied[1]);
  result.settingsCopied = [
    copied[0],
    template.path,
    template.properties.find((item) => item.name === 'type').value,
  ];
  // Obsidian 1.13 and later shows and searches the same settings from their definitions.
  const definitions = tab.getSettingDefinitions();
  const rendered = document.createElement('div');
  for (const group of definitions)
    for (const item of group.items) item.render?.(new Setting(rendered).setName(item.name), null);
  result.settingDefinitions = [
    definitions.map((group) => group.heading ?? ''),
    definitions.flatMap((group) => group.items).filter((item) => item.name).length,
    definitions.flatMap((group) => group.items).some((item) => item.name === t('settings.taskTag')),
    rendered.querySelectorAll('input, select, textarea, button').length,
    tab.containerEl.querySelectorAll(
      '.setting-item input, .setting-item select, .setting-item textarea, .setting-item button',
    ).length,
  ];
  // The home page shows its sections in the order and with the choice made in the settings.
  namedButton(settingRow(t('filter.upcoming')), t('settings.home.up')).click();
  await wait(50);
  const recent = settingRow(t('home.recentNotes')).querySelector('input[type="checkbox"]');
  recent.checked = false;
  recent.dispatchEvent(new Event('change'));
  await wait(50);
  await show('home');
  result.homeSettings = [
    settings.home,
    [...document.querySelectorAll('.sb-home > .sb-slot')].map((slot) => slot.dataset.section),
    namedButton(settingRow(t('filter.today')), t('settings.home.up')).disabled,
  ];
  settings.home = { order: [], hidden: [] };

  // Another interface language shows at once in the settings; switching back restores them.
  const language = () => settingRow(t('settings.language')).querySelector('select');
  language().value = 'en';
  language().dispatchEvent(new Event('change'));
  await wait(50);
  result.liveLanguage = [settingRow('Interface language') !== undefined];
  language().value = 'auto';
  language().dispatchEvent(new Event('change'));
  await wait(50);
  result.liveLanguage.push(settingRow('界面语言') !== undefined, languages);

  settingRow(t('settings.bases')).querySelector('button').click();
  await wait(50);
  result.basesCreated = ['项目', '目标', '人员', '笔记'].map((name) =>
    fake.file(`第二大脑/${name}.base`)?.content.startsWith('filters:'),
  );

  // Changing a folder offers to move its notes, and the inbox task list inside it follows.
  // The folder row of that name, not the home page's inbox section.
  const folderField = [...tab.containerEl.querySelectorAll('.setting-item')]
    .filter(
      (row) =>
        row.querySelector('.setting-item-name').textContent === t('settings.path.inboxFolder'),
    )
    .map((row) => row.querySelector('input:not([type="checkbox"])'))
    .find(Boolean);
  folderField.value = '0-Inbox\\';
  folderField.dispatchEvent(new Event('change'));
  await wait(50);
  result.relocatePrompt = [
    dialog().querySelector('h2').textContent,
    dialog().querySelector('p').textContent,
  ];
  await screenshot('relocate-dialog', dialog());
  namedButton(dialog(), t('relocate.confirm')).click();
  await wait(100);
  result.relocated = [
    settings.inboxFolder,
    settings.inboxTaskFile,
    !!fake.file('0-Inbox/任务收件箱.md'),
    !!fake.file('0-Inbox/分享 文章.md'),
    settingRow(t('settings.path.inboxTaskFile')).querySelector('input').value,
    !!dialog(),
  ];

  // With the Daily notes plugin on, the home page creates and shows today's note beside My Day.
  fake.app.internalPlugins = {
    getPluginById: (id) =>
      id === 'daily-notes'
        ? {
            enabled: true,
            instance: { options: { folder: '日记', format: 'YYYY-MM-DD', template: '模板/日记' } },
          }
        : null,
  };
  await fake.add('模板/日记.md', '# {{title}}\n\n今天的计划，约 [[张三]]\n- [ ] 日记任务\n');
  await show('home');
  const daily = () => document.querySelector('[data-section="daily-note"]');
  result.dailyMissing = [
    [...document.querySelectorAll('.sb-home > .sb-slot')]
      .map((slot) => slot.dataset.section)
      .slice(0, 3),
    daily().querySelector('.sb-empty').textContent,
  ];
  namedButton(daily(), t('home.dailyNote.create')).click();
  await wait(100);
  await show('home');
  result.dailyCreated = [
    opened.at(-1),
    daily().querySelector('.sb-note-title').textContent,
    contents('.sb-excerpt p', daily()),
    contents('.sb-task-text', daily()),
  ];
  await screenshot('daily-note', daily());
  // A link in the excerpt opens its note; each render's components are released when the page is replaced.
  const excerpt = daily().querySelector('.sb-excerpt');
  excerpt.querySelector('a.internal-link').click();
  await show('tasks');
  await show('home');
  // The page's component and the one keeping the rendered excerpt, which comes back unchanged.
  result.dailyLink = [
    opened.at(-1),
    view.children.length,
    view.children.every((child) => child.loaded),
    daily().querySelector('.sb-excerpt') === excerpt,
  ];
});
