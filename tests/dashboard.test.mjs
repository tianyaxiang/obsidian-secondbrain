import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { browser, runInBrowser } from './helpers/browser.mjs';
import { projectDir } from './helpers/load.mjs';

// Each scenario opens the real dashboard on its own sample vault, so one failing step cannot spoil the others.
const SCENARIOS = [
  'tasks',
  'projects',
  'library',
  'inbox',
  'integrations',
  'mobile',
  'scale',
  'refresh',
  'interaction',
  'features',
  'a11y',
];
// Screenshots of the scenarios' steps, to look at what they checked; the folder holds the last run's only.
const SCREENSHOTS = join(projectDir, 'test-results', 'screenshots');
if (browser) {
  rmSync(SCREENSHOTS, { recursive: true, force: true, maxRetries: 5 });
  mkdirSync(SCREENSHOTS, { recursive: true });
}
const results = browser
  ? Object.fromEntries(
      await Promise.all(
        SCENARIOS.map(async (name) => [
          name,
          await runInBrowser(join(projectDir, 'tests', 'browser', `${name}.scenario.mjs`), {
            screenshots: SCREENSHOTS,
          }),
        ]),
      ),
    )
  : {};
const options = {
  skip:
    !browser &&
    'Set SECONDBRAIN_BROWSER to a Chrome or Edge executable to run the dashboard checks',
};

const NOTICES = {
  features: [
    '已更新「普通任务」撤销',
    '已撤销',
    '「普通任务」将在「推迟的」完成后开始撤销',
    '已添加到「发布」',
    '已添加到「增长」',
    '已记下今天联系过「张三」撤销',
    '已整理到笔记库撤销',
    '已撤销',
    '已更新 2 个任务撤销',
    '已撤销',
    '已更新 2 个任务撤销',
    '已更新「推迟的」撤销',
    '已添加到「说"明"」',
    '已记录到任务收件箱',
  ],
  tasks: [
    // Moving the undated task on the board and the calendar, then a task moved by date.
    '已更新「无日期」撤销',
    '已更新「无日期」撤销',
    '已更新「无日期」撤销',
    '已更新「无日期」撤销',
    '已更新「改期测试」撤销',
    '已记录到任务收件箱',
    // Parked and resumed from the menu.
    '已更新「明天」撤销',
    '已更新「明天」撤销',
  ],
  projects: [
    '「学习」改为「进行中」撤销',
    // Dragging the timeline bar, its end, and the arrow keys.
    '已更新「发布」撤销',
    '已更新「发布」撤销',
    '已更新「发布」撤销',
  ],
  library: ['已恢复「旧领域」'],
  // Processing can be undone from its notice, one item or several at once.
  inbox: [
    '已转为项目「京都旅行」撤销',
    '已整理 2 项撤销',
    '已整理 3 项撤销',
    '已转为项目「买菜」撤销',
    '已整理 2 项撤销',
  ],
  integrations: [
    '已记录到任务收件箱',
    '已记录到收件箱',
    '已记录到任务收件箱',
    '已复制到剪贴板',
    '已复制剪藏模板。请在 Web Clipper 设置中点「导入」并粘贴。',
    'Language changed. Names in the command palette change after reloading the plugin.',
    '界面语言已切换。命令面板中的名称在重新加载插件后更新。',
    '已生成 项目.base、目标.base、人员.base、笔记.base',
    '收件箱位置已改变。如果用了网页剪藏模板，请在设置中重新复制并导入，否则剪藏仍会存到旧文件夹。',
    '已将 2 个文件移到「0-Inbox」',
  ],
  mobile: ['已更新「无日期」撤销', '「学习」改为「进行中」撤销'],
  scale: [],
  refresh: [],
  a11y: [],
  interaction: [
    '已完成「交周报」撤销',
    '已完成「订会议室」撤销',
    '已撤销',
    '已更新「写提纲」撤销',
    '已更新「联系设计」撤销',
    '已归档「健康」撤销',
    '已撤销',
    '已整理到笔记库撤销',
    '已整理到笔记库撤销',
    '收件箱已清空。',
  ],
};

for (const name of SCENARIOS) {
  test(`the ${name} scenario runs without errors and shows the expected notices`, options, () => {
    const result = results[name];
    assert.equal(result.error, undefined, result.error);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.notices, NOTICES[name]);
  });
}

test('every scenario saves screenshots of its steps, numbered in their order', options, () => {
  const saved = readdirSync(SCREENSHOTS);
  for (const name of SCENARIOS) {
    const shots = saved.filter((file) => file.startsWith(`${name}-`)).sort();
    assert.ok(shots.length >= 3, `${name}: ${shots.join(', ')}`);
    assert.match(shots[0], new RegExp(`^${name}-01-[\\w-]+\\.png$`));
  }
});

test('the task board splits open tasks into date columns and nests sub-tasks', options, () => {
  const { tasks } = results;
  assert.deepEqual(tasks.taskColumns, ['已逾期', '今天', '明天', '以后', '无日期']);
  assert.deepEqual(tasks.nested, ['子任务']);
  assert.equal(tasks.parentBadge, true);
});

test(
  'task board drops reschedule a task or clear its dates without sharing task text',
  options,
  () => {
    const { tasks } = results;
    assert.deepEqual(tasks.dragPayload, [['application/x-secondbrain-task-date'], '']);
    assert.equal(tasks.taskDropHighlight, true);
    assert.equal(tasks.boardScheduled, '2026-10-28');
    assert.equal(tasks.boardCleared, true);
  },
);

test('the calendar navigates months and captures a task for the selected date', options, () => {
  const { tasks } = results;
  assert.deepEqual(tasks.calendar, [
    42,
    '2026-09-28',
    ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
  ]);
  assert.equal(tasks.calendarKeptMonth, '2026 · 11月');
  assert.equal(tasks.calendarCaptureDate, '2026-10-31');
  assert.equal(tasks.calendarCaptured, true);
});

test(
  'calendar drops assign undated tasks and preserve date gaps for scheduled tasks',
  options,
  () => {
    const { tasks } = results;
    assert.equal(tasks.calendarUndatedDraggable, true);
    assert.equal(tasks.calendarScheduled, '2026-10-31');
    assert.equal(tasks.calendarDeadlineCell, '2026-10-30');
    assert.deepEqual(tasks.calendarShifted, ['2026-10-28', '2026-10-30', '2026-11-02', true]);
    assert.deepEqual(tasks.calendarCompleted, ['2026-10-27', false]);
  },
);

test('the task menu parks and resumes a task', options, () => {
  assert.deepEqual(results.tasks.someday, ['明天']);
  assert.equal(results.tasks.resumed, false);
});

test('dragging a project card to another column changes its status', options, () => {
  const { projects } = results;
  assert.deepEqual(projects.boardColumns, ['计划中', '进行中', '暂停', '已完成']);
  assert.equal(projects.highlighted, true, 'the target column is highlighted while dragging');
  assert.equal(projects.movedAtOnce, true, 'the card moves before the note is saved');
  assert.deepEqual(projects.countsAtOnce, ['0', '2'], 'and the columns count it where it is');
  assert.equal(projects.emptiedAtOnce, true, 'the column it left says it is empty');
  assert.equal(projects.savedStatus, '进行中');
  assert.deepEqual(projects.doingAfterRefresh, ['发布', '学习']);
});

test(
  'the project timeline preserves the view controls and its month, and opens project notes',
  options,
  () => {
    const { projects } = results;
    assert.deepEqual(projects.timelineViews, ['看板', '列表', '时间线']);
    assert.deepEqual(projects.timeline, [3, '2026-10-01 — 2026-11-30', true, '未设置截止日期']);
    assert.equal(projects.timelineOpened, '第二大脑/项目/发布.md');
    assert.equal(projects.timelineKeptMonth, '2026-11-01 — 2026-12-31');
  },
);

test(
  'dragging a timeline bar or its end changes the project dates, as do the arrow keys',
  options,
  () => {
    assert.deepEqual(results.projects.timelineDragged, [
      ['2026-10-04', '2026-11-18'],
      ['2026-10-04', '2026-11-13'],
      ['2026-10-03', '2026-11-12'],
      true,
    ]);
  },
);

test(
  'the goal page shows progress and tasks, and creates a project linked to the selected goal',
  options,
  () => {
    const { projects } = results;
    assert.equal(projects.goalProgress, '50');
    assert.deepEqual(projects.goalTasks, ['逾期', '今天']);
    assert.equal(projects.goalPreset, '第二大脑/目标/发布成功.md');
    assert.equal(projects.createdGoal, '发布成功');
  },
);

test('the people page searches contact fields and opens linked contact notes', options, () => {
  assert.deepEqual(results.projects.peopleSearch, [true, ['张三']]);
  assert.deepEqual(results.projects.contactNotes, ['联系记录']);
});

test(
  'the area detail page includes project tasks and notes linked through the project',
  options,
  () => {
    assert.deepEqual(results.projects.topic, [['发布'], ['逾期', '今天'], ['联系记录']]);
  },
);

test('home sections share rows, and wide sections take a whole row', options, () => {
  assert.deepEqual(results.library.home, [
    ['my-day', false],
    ['daily-note', false],
    ['inbox', false],
    ['active-projects', true],
    ['upcoming', false],
    ['recent-notes', false],
  ]);
});

test('ticked review steps survive leaving the page, in the settings', options, () => {
  assert.deepEqual(results.library.reviewColumns, [true, true]);
  assert.deepEqual(results.library.reviewKept, [true, { '2026-W44': ['inbox'] }]);
});

test('the notes page searches without redrawing the search box', options, () => {
  assert.equal(results.library.searchFocusKept, true);
  assert.deepEqual(results.library.searchResults, ['读书笔记']);
});

test('the archive page lists archived items by kind and restores them', options, () => {
  assert.deepEqual(results.library.archive, [['领域'], ['旧领域']]);
  assert.equal(results.library.restoredTo, 'areas');
});

test('the notes library paginates beyond 100 notes and searches all pages', options, () => {
  assert.deepEqual(results.library.pageSizes, [100, 108]);
  assert.deepEqual(results.library.searchBeyondPage, ['测试笔记0']);
});

test('canceling capture and failing a date save keep the draft available', options, () => {
  assert.equal(results.library.cancelKeptDraft, '尚未提交的草稿');
  assert.equal(results.library.failedDateKeptDialog, true);
});

test('the dashboard speaks English when the interface is English', options, () => {
  const [date, pages, columns] = results.library.english;
  assert.match(date, /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat), [A-Z][a-z]{2} \d{1,2}$/);
  assert.equal(pages, 9);
  assert.deepEqual(columns, ['Overdue', 'Today', 'Tomorrow', 'Later', 'No date']);
  assert.deepEqual(results.library.englishDraft, ['尚未提交的草稿', 'note']);
});

test(
  'an inbox note becomes a project, keeping its properties and taking a new name',
  options,
  () => {
    const { inbox } = results;
    assert.deepEqual(inbox.clipChip, ['网页剪藏']);
    assert.deepEqual(inbox.processChoices, [
      ['笔记', '项目', '目标', '领域', '资源', '人员'],
      '京都',
      'https://example.com',
    ]);
    assert.deepEqual(inbox.projectForm, [
      '整理为',
      '名称',
      '状态',
      '截止日期',
      '所属领域',
      '所属目标',
    ]);
    assert.deepEqual(inbox.convertedNote, [
      false,
      '---\ncreated: 2026-10-20\nsource: "https://example.com"\nstatus: 进行中\n---\n\n看红叶\n',
    ]);
  },
);

test(
  'selected inbox notes and tasks are processed together; empty fields keep their values',
  options,
  () => {
    const { inbox } = results;
    assert.deepEqual(inbox.selecting, [6, 0]);
    assert.equal(inbox.selected, '已选 5 项');
    assert.deepEqual(inbox.batchNoteForm, ['整理 2 篇收件箱笔记', '', '保持不变']);
    assert.deepEqual(inbox.batchNotes, [
      '---\ntype: 网页剪藏\nproject:\n  - "[[京都旅行]]"\n---\n',
      '---\nproject:\n  - "[[京都旅行]]"\n---\n想法\n',
    ]);
    assert.equal(inbox.stillSelected, '已选 3 项');
    assert.deepEqual(inbox.batchTasks, [
      '- [ ] 买菜 #生活\n',
      ['- [ ] 搬家 📅 2026-11-20', '    - [ ] 找房 📅 2026-11-20', '- [ ] 写信 📅 2026-11-20'],
    ]);
    assert.deepEqual(inbox.selectionEnded, [0, 1]);
  },
);

test('the inbox list of the task page processes several tasks at once', options, () => {
  assert.equal(results.inbox.taskPageSelected, '已选 2 项');
  assert.deepEqual(results.inbox.taskPageProcessed, [[], ['- [ ] 甲', '- [ ] 乙']]);
});

test('an inbox task becomes a project named after it, without its tags', options, () => {
  const { inbox } = results;
  assert.deepEqual(inbox.taskChoices, ['任务', '项目']);
  assert.equal(inbox.promotedName, '买菜');
  assert.deepEqual(inbox.promoted, [true, '']);
});

test(
  'obsidian://secondbrain links capture into the inbox, ask about unclear dates and open pages',
  options,
  () => {
    const { integrations } = results;
    assert.deepEqual(integrations.uriCaptured, [
      ['- [ ] 链接任务 📅 2026-10-28'],
      '---\ncreated: 2026-10-27\nsource: "https://example.com/post"\n---\n\n摘录\n第二行\n',
    ]);
    assert.deepEqual(integrations.uriDialog, ['日期待定', 'task', '']);
    assert.deepEqual(integrations.uriDialogSaved, [
      '- [ ] 链接任务 📅 2026-10-28',
      '- [ ] 日期待定',
    ]);
    assert.deepEqual(integrations.uriPage, ['任务', '看板', '某天 / 也许']);
  },
);

test(
  'settings copy capture links for this vault and the Web Clipper template, and create bases',
  options,
  () => {
    const { integrations } = results;
    assert.equal(
      integrations.settingsLink,
      'obsidian://secondbrain?vault=%E6%B5%8B%E8%AF%95%20Vault&kind=note&text=',
    );
    assert.deepEqual(integrations.settingsCopied, [
      'obsidian://secondbrain?vault=%E6%B5%8B%E8%AF%95%20Vault&text=',
      '第二大脑/收件箱',
      '网页剪藏',
    ]);
    assert.deepEqual(integrations.basesCreated, [true, true, true, true]);
    // The same settings as definitions, which Obsidian 1.13 shows and searches.
    assert.deepEqual(integrations.settingDefinitions, [
      ['', '首页', '文件夹', '任务', '从其他应用记录', '用语', '模板'],
      52,
      true,
      66,
      66,
    ]);
  },
);

test('the settings order and hide the sections of the home page', options, () => {
  assert.deepEqual(results.integrations.homeSettings, [
    {
      order: [
        'my-day',
        'daily-note',
        'inbox',
        'upcoming',
        'active-projects',
        'people',
        'recent-notes',
      ],
      hidden: ['recent-notes'],
    },
    ['my-day', 'daily-note', 'inbox', 'upcoming', 'active-projects'],
    true,
  ]);
});

test('a new interface language shows at once in the settings', options, () => {
  assert.deepEqual(results.integrations.liveLanguage, [true, true, ['en', 'auto']]);
});

test(
  'changing a folder in the settings moves its notes after asking, and paths inside it follow',
  options,
  () => {
    const { integrations } = results;
    assert.deepEqual(integrations.relocatePrompt, [
      '移动已有的笔记？',
      '「第二大脑/收件箱」中有 2 个文件。要把它们移到「0-Inbox」吗？Obsidian 会同时更新指向它们的链接；留在原处的笔记不再算作第二大脑的条目。',
    ]);
    assert.deepEqual(integrations.relocated, [
      '0-Inbox',
      '0-Inbox/任务收件箱.md',
      true,
      true,
      '0-Inbox/任务收件箱.md',
      false,
    ]);
  },
);

test(
  'the home page creates today’s note in the brain’s daily folder and shows it beside My Day',
  options,
  () => {
    const { integrations } = results;
    assert.deepEqual(integrations.dailyMissing, [
      ['my-day', 'daily-note', 'inbox'],
      '今天还没有日记。创建时放在「第二大脑/日记」中，文件名格式和模板沿用核心插件「日记」或 Periodic Notes 的设置。',
    ]);
    assert.deepEqual(integrations.dailyCreated, [
      '第二大脑/日记/2026-10-27.md',
      '2026-10-27',
      ['今天的计划，约 张三'],
      ['日记任务'],
    ]);
    assert.deepEqual(integrations.dailyLink, ['link:张三', 2, true, true]);
  },
);

test('the people page and quick capture fit a 360-pixel mobile pane', options, () => {
  assert.equal(results.mobile.mobileFits, true);
  assert.equal(results.mobile.mobileScroll, true);
});

test(
  'calendar and timeline scrolling stay inside a mobile pane, with task dragging disabled',
  options,
  () => {
    assert.deepEqual(results.mobile.mobileCalendar, [true, true, true]);
    assert.deepEqual(results.mobile.mobileTimeline, [true, true]);
  },
);

test('on a phone, tasks and project cards move by tapping where they should go', options, () => {
  assert.deepEqual(results.mobile.tapPicked, [0, true, true]);
  assert.equal(results.mobile.tapMovedTask, '2026-10-31');
  assert.deepEqual(results.mobile.tapMovedCard, [true, '进行中']);
});

test('on a phone the pages are one row that scrolls round to the page shown', options, () => {
  assert.deepEqual(results.mobile.mobileNav, [1, true, true]);
  assert.equal(results.mobile.mobileHeader, true, 'the refresh button beside quick capture');
});

test('completing a task offers to undo it, one notice at a time', options, () => {
  assert.deepEqual(results.interaction.undoCompleted, [
    1,
    '已完成「订会议室」撤销',
    0,
    '- [x] 交周报 ✅ 2026-10-27\n- [ ] 订会议室\n',
  ]);
});

test('archiving from the right-click menu can be undone', options, () => {
  assert.deepEqual(results.interaction.archive, [
    ['归档', '打开'],
    true,
    '已归档「健康」撤销',
    true,
    false,
  ]);
});

test('right-clicking tasks, project cards and notes opens their menus', options, () => {
  assert.deepEqual(results.interaction.menus, [true, true, true]);
});

test('the date under a task opens the picker of that date', options, () => {
  assert.deepEqual(results.interaction.dates, [
    '📅 明天',
    '截止日期',
    '计划日期',
    ['- [ ] 写提纲 📅 2026-11-03', '- [ ] 联系设计 ⏳ 2026-10-28'],
  ]);
});

test('the dashboard reopens on the page and filters it showed', options, () => {
  assert.deepEqual(results.interaction.restored, [
    { page: 'tasks', states: ['all', 'view:calendar'] },
    true,
    'tasks',
    '读书笔记',
  ]);
});

test('tabs, switches, calendar days and checkboxes show the pointing hand', options, () => {
  assert.deepEqual(results.interaction.cursors, Array(6).fill('pointer'));
});

test('a board column and a calendar day take new tasks due that day', options, () => {
  assert.deepEqual(results.interaction.addInPlace, ['2026-10-28', '2026-10-30']);
});

test('“process and next” goes through the inbox until it is empty', options, () => {
  assert.deepEqual(results.interaction.inboxFlow, [
    '整理「想法二」',
    '整理「想法一」',
    false,
    true,
  ]);
});

test('the arrow keys move between tasks, Enter opens one and Shift+F10 its menu', options, () => {
  assert.deepEqual(results.interaction.keys, [1, 0, '第二大脑/项目/发布.md', true]);
  // So the menu opens beside the task when the dashboard is in a window of its own.
  assert.equal(results.interaction.menuKeyWindow, true, 'the menu key names the window');
});

test(
  'moving to a page or an item goes into the tab’s history, and Back returns to it',
  options,
  () => {
    assert.deepEqual(results.interaction.history, [
      1,
      true,
      { page: 'topics', states: [''] },
      true,
      { page: 'topics', states: [''] },
      'tasks',
    ]);
  },
);

test('the task page searches tasks, keeping the cursor in the search box', options, () => {
  assert.deepEqual(results.interaction.taskSearch, [
    true,
    '提纲',
    ['写提纲'],
    '1',
    '没有找到匹配的任务。',
    true,
  ]);
});

test('quick capture shows the date it reads, and My Day takes tasks directly', options, () => {
  assert.deepEqual(results.interaction.captureHint, ['📅 明天', '', '', '']);
  assert.deepEqual(results.interaction.myDayCapture, ['快速记录', true]);
});

test(
  'long lists show a page at a time, and stay expanded while their page redraws',
  options,
  () => {
    const { scale } = results;
    assert.deepEqual(scale.home, [50, '再显示 45 项', 95, true, 95, 50]);
    assert.deepEqual(scale.undated, [50, '再显示 50 项', 100, 100, 50]);
    assert.deepEqual(scale.columns, [20, '再显示 6 项', 26, true]);
    assert.deepEqual(scale.calendar, [5, '再显示 3 项', 8, 50]);
    assert.deepEqual(scale.archive, [50, '再显示 10 项']);
    assert.deepEqual(scale.people, [50, 60]);
    assert.ok(scale.elements < 3000, `${scale.elements} elements for every open task`);
  },
);

test('the first page of a dashboard shows that it is loading', options, () => {
  assert.deepEqual(results.refresh.loading, ['正在加载…', 'true', false, false]);
});

test(
  'a redraw keeps the search being typed, waits for a drag and keeps boards scrolled',
  options,
  () => {
    const { refresh } = results;
    assert.deepEqual(refresh.search, [true, true, '读书笔', 3, ['读书笔记']]);
    assert.deepEqual(refresh.drag, [true, true, true]);
    assert.deepEqual(refresh.scroll, [true, 120]);
  },
);

test('the page buttons keep the focus, and the arrow keys move between them', options, () => {
  assert.deepEqual(results.refresh.nav, [true, true, 'true', 0, -1, 'projects', 'archive', '归档']);
});

test('a task opens at its line also after lines were added above it', options, () => {
  assert.deepEqual(results.refresh.opened, ['第二大脑/任务.md', 3]);
});

test(
  'a deferred task waits in its start’s column; dependencies show on both tasks',
  options,
  () => {
    const { features } = results;
    assert.deepEqual(features.badges, [
      ['⛔ 等待「写提纲」'],
      ['⏭ 1 项在等它'],
      ['🛫 6 天后'],
      true,
      '周一 · 11月2日',
    ]);
  },
);

test(
  'deferring takes a typed date and is undone; waiting for a task is chosen from the open ones',
  options,
  () => {
    const { features } = results;
    assert.deepEqual(features.deferMenu, [
      true,
      true,
      '推迟到',
      '11月6日 周五',
      '- [ ] 普通任务 🛫 2026-11-06',
      '- [ ] 普通任务',
    ]);
    assert.ok(features.dependency[0].includes('推迟的 · 任务'));
    assert.ok(
      !features.dependency[0].some((option) => option.startsWith('普通任务')),
      'not itself',
    );
    assert.match(
      features.dependency[1],
      /^- \[ \] 推迟的 🛫 2026-11-02 🆔 ([a-z0-9]{6})\n- \[ \] 普通任务 ⛔ \1\n/,
    );
    assert.deepEqual(features.dependency[2], ['⛔ 等待「推迟的」']);
  },
);

test('a project’s page groups its tasks by section and adds a task in place', options, () => {
  assert.deepEqual(results.features.project, [
    '第二大脑/项目/发布.md',
    ['任务', '上线'],
    [['写提纲', '审稿'], ['发公告']],
    '已完成 1 项',
    ['会议'],
    '📅 明天',
    '- [ ] 明天联系设计 📅 2026-10-28',
    true,
  ]);
});

test('a goal shows its milestones and takes a new one under their heading', options, () => {
  assert.deepEqual(results.features.goal, [
    '已达成 1/2 个里程碑',
    ['下一个里程碑：一千用户'],
    ['- [ ] 一千用户 📅 2026-12-31', '- [ ] 十万用户 2027年3月1日 📅 2027-03-01', ''],
  ]);
});

test(
  'people show their birthday and contact, which can be marked; the home page reminds',
  options,
  () => {
    assert.deepEqual(results.features.people, [
      ['🎂 3 天后 · 36 岁', '⏰ 已 7 天未联系'],
      '已记下今天联系过「张三」撤销',
      true,
      ['🎂 3 天后 · 36 岁'],
    ]);
  },
);

test('the monthly and yearly reviews show their checklist, numbers and chart', options, () => {
  assert.deepEqual(results.features.review, [
    '月度回顾 · 2026-10',
    ['回顾目标进展', '归档完成的项目', '清理某天 / 也许', '浏览各个领域', '规划下个月'],
    31,
    32,
    ['完成的任务', '完成的项目', '达成的里程碑', '新写的笔记'],
    '2026-09',
    '2026-10',
    12,
    '10月：完成 5 项',
    '第二大脑/笔记/年度回顾 2026.md',
  ]);
});

test(
  'several templates are offered when creating an item, and processing can be undone',
  options,
  () => {
    assert.deepEqual(results.features.templates, [
      ['出差', '发布', '内置模板'],
      '订机票 📅 2026-10-30',
    ]);
    assert.deepEqual(results.features.undoProcess, [true, true, false]);
  },
);

test('My Day in a sidebar adds tasks to today', options, () => {
  assert.deepEqual(results.features.sidebar, [
    ['逾期甲', '逾期乙'],
    '- [ ] 买咖啡豆 ⏳ 2026-10-27',
    true,
    true,
    '',
  ]);
});

test(
  'the project page, a goal, the reviews and the reminders fit a 360-pixel pane',
  options,
  () => {
    const { mobile } = results;
    for (const [page, [fits, outside]] of Object.entries(mobile.mobilePages))
      assert.deepEqual([page, fits, outside], [page, true, []]);
    assert.deepEqual(mobile.mobileChart, [31, true]);
    assert.equal(mobile.mobileReminder, true, 'big enough for a finger');
  },
);

test(
  'several tasks change at once from the board, and the change is undone at once',
  options,
  () => {
    assert.deepEqual(results.features.batch, [
      '已选 2 项',
      '- [ ] 普通任务 ⛔ ' + results.features.dependency[1].match(/🆔 (\w+)/)[1] + ' 📅 2026-10-28',
      '- [ ] 发公告 📅 2026-10-28',
      '已更新 2 个任务撤销',
      false,
      '- [ ] 普通任务 ⛔ ' + results.features.dependency[1].match(/🆔 (\w+)/)[1],
    ]);
  },
);

test('overdue tasks move to today in one go, and My Day shows what is done today', options, () => {
  assert.deepEqual(results.features.rollOver, [
    true,
    ['逾期甲 📅 2026-10-27', '逾期乙 📅 2026-10-27'],
    '今天已完成 2 项',
  ]);
});

test('how a task repeats is chosen from its menu', options, () => {
  assert.deepEqual(results.features.repeat, [
    ['每天', '工作日', '每周', '每两周', '每月', '每年'],
    '- [ ] 推迟的 🛫 2026-11-02 🆔 ' +
      results.features.dependency[1].match(/🆔 (\w+)/)[1] +
      ' 🔁 every week',
    ['🔁 每周'],
  ]);
});

test(
  'the views reviewer’s cases: chart height, quotes in names, menus in fields, folds, lists and typing',
  options,
  () => {
    assert.deepEqual(results.features.views, [
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
  },
);

test('every page passes the accessibility checks of axe-core (WCAG 2.1 A and AA)', options, () => {
  const failing = results.a11y.pages.filter((page) => page.violations.length);
  assert.deepEqual(failing, [], JSON.stringify(failing, null, 1));
  assert.equal(results.a11y.pages.length, 18);
});
