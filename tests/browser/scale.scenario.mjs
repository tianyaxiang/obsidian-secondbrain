// A large vault: long lists show a page at a time and "Show more" adds the next page in place. A redraw of the page
// keeps a list as far as it was expanded; showing another page starts every list at its first page again.
import { t } from '../../src/i18n';
import {
  namedButton,
  openDashboard,
  project,
  scenario,
  screenshot,
  texts,
  wait,
} from './harness.mjs';

const tasks = (count, text, suffix = '') =>
  Array.from({ length: count }, (_, index) => `- [ ] ${text}${index}${suffix}`).join('\n');

const files = {
  '第二大脑/任务.md': tasks(130, '无日期任务'),
  '第二大脑/收件箱/任务收件箱.md': tasks(60, '收件箱任务'),
  '第二大脑/项目/大项目.md': project(
    '进行中',
    `${tasks(70, '今天任务', ' ⏳ 2026-10-27')}\n${tasks(8, '周五任务', ' 📅 2026-10-30')}\n`,
  ),
};
// A task due today in each of 25 daily notes: My Day has a column for each note.
for (let day = 1; day <= 25; day++)
  files[`日记/2026-09-${String(day).padStart(2, '0')}.md`] = `- [ ] 日记任务${day} 📅 2026-10-27\n`;
for (let index = 0; index < 60; index++) {
  files[`第二大脑/归档/领域/旧领域${index}.md`] = '';
  files[`第二大脑/人员/联系人${index}.md`] = '---\nrole: 同事\n---\n';
}

await scenario(async (result) => {
  const { view, show } = await openDashboard(files);
  const more = (root) => root.querySelector('.sb-more-button');
  const showMore = async (root) => {
    more(root).click();
    await wait(50);
  };

  // The home page: My Day shows its first 50 tasks, and keeps the rest it showed after a redraw.
  const myDay = () => document.querySelector('[data-section="my-day"]');
  const rows = (root) => root.querySelectorAll('.sb-task, .sb-note').length;
  result.home = [rows(myDay()), more(myDay()).textContent];
  await screenshot('home-paged');
  await showMore(myDay());
  result.home.push(rows(myDay()), !more(myDay()));
  view.requestRefresh();
  await wait(100);
  result.home.push(rows(myDay()), rows(document.querySelector('[data-section="inbox"]')));

  // The board of all tasks: each column a page at a time.
  await show('tasks', 'all');
  const column = (title) =>
    [...document.querySelectorAll('.sb-board > .sb-slot')].find(
      (slot) => texts('.sb-section-title', slot)[0] === title,
    );
  const undated = () => column(t('group.noDate'));
  result.undated = [rows(undated()), more(undated()).textContent];
  await showMore(undated());
  result.undated.push(rows(undated()));
  view.requestRefresh();
  await wait(100);
  result.undated.push(rows(undated()));
  await screenshot('tasks-all-paged');
  await show('home');
  await show('tasks', 'all');
  result.undated.push(rows(undated()));

  // My Day on the task page has a column per note: 20 columns at a time.
  await show('tasks', 'today');
  const columns = () => document.querySelectorAll('.sb-board > .sb-slot').length;
  const boardMore = () => document.querySelector('.sb-board + .sb-more-button');
  result.columns = [columns(), boardMore().textContent];
  boardMore().click();
  await wait(50);
  result.columns.push(columns(), !boardMore());
  await screenshot('tasks-today-columns');

  // A day of the calendar shows five tasks, then the others on request.
  await show('tasks', 'all');
  await show('tasks', 'view:calendar');
  const friday = () => document.querySelector('.sb-calendar-day[data-date="2026-10-30"]');
  result.calendar = [rows(friday()), more(friday()).textContent];
  await showMore(friday());
  result.calendar.push(rows(friday()), rows(document.querySelector('.sb-calendar-undated')));
  await screenshot('calendar-paged');
  await show('tasks', 'view:board');

  await show('archive');
  result.archive = [
    rows(document.querySelector('.sb-page')),
    more(document.querySelector('.sb-page')).textContent,
  ];

  await show('people', '');
  const people = () => document.querySelectorAll('[data-person]').length;
  result.people = [people()];
  namedButton(document.querySelector('.sb-people'), t('common.showMore', { count: 10 })).click();
  await wait(50);
  result.people.push(people());
  // The page stays small however many tasks the vault holds.
  await show('tasks', 'all');
  result.elements = document.querySelectorAll('.sb-page *').length;
});
