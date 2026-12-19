// How long each page of the dashboard takes to draw on a large made-up vault, and how many elements it has; run with
// `pnpm bench`. 11,571 notes with 26,700 tasks: everyday notes, daily notes, projects, notes, clips and archive.
import { createFakeApp } from '../helpers/fakeObsidian.mjs';
import { largeVault } from '../helpers/largeVault.mjs';
import { createSecondBrain } from '../../src/brain';
import { defaultSettings } from '../../src/settings';
import { Workflows } from '../../src/workflows';
import { DashboardView } from '../../src/views/DashboardView';
import { createPages } from '../../src/views/pages';

const files = largeVault(new Date(2026, 9, 27));

const fake = createFakeApp(files);
await fake.seed();
// Obsidian keeps what it parsed and finds link targets by name; the fake would parse and search on every call.
const parse = fake.app.metadataCache.getFileCache;
const parsed = new WeakMap();
fake.app.metadataCache.getFileCache = (file) => {
  const cached = parsed.get(file);
  if (cached?.content === file.content) return cached.value;
  const value = parse(file);
  parsed.set(file, { content: file.content, value });
  return value;
};
const markdown = fake.app.vault.getMarkdownFiles();
const byName = new Map(markdown.map((file) => [file.basename, file]));
fake.app.metadataCache.getFirstLinkpathDest = (link) =>
  byName.get(link.replace(/\.md$/, '').split('/').pop()) ?? null;
fake.app.metadataCache.fileToLinktext = (file) => file.basename;
fake.app.vault.getMarkdownFiles = () => [...markdown];
for (const file of markdown) fake.app.metadataCache.getFileCache(file);
fake.app.workspace = {
  on: () => ({}),
  getLeavesOfType: () => [],
  getLeaf: () => ({ openFile: async () => {} }),
  revealLeaf: () => {},
  requestSaveLayout: () => {},
};

const settings = defaultSettings('zh');
const brain = createSecondBrain(fake.app, () => settings, {
  clock: () => new Date(2026, 9, 27, 9),
});
const workflows = new Workflows(fake.app, brain, { open: async () => {} });
const view = new DashboardView({ app: fake.app }, brain, workflows, createPages());
document.body.appendChild(view.containerEl);
const opened = performance.now();
await view.onOpen();
const firstOpen = performance.now() - opened;

const median = (samples) => [...samples].sort((a, b) => a - b)[Math.floor(samples.length / 2)];
const pages = {};
// Each page drawn five times, with styles and layout; the median is reported.
const measure = async (label, page, state) => {
  const samples = [];
  for (let run = 0; run < 5; run++) {
    view.pages.find((candidate) => candidate.id === page).setState?.(state ?? '');
    view.pageId = page;
    const start = performance.now();
    await view.render();
    void document.body.offsetHeight;
    samples.push(performance.now() - start);
  }
  pages[label] = {
    ms: Math.round(median(samples)),
    elements: document.querySelectorAll('.sb-page *').length,
  };
};
await measure('home', 'home');
for (const filter of ['today', 'upcoming', 'inbox', 'undated', 'someday', 'all', 'done'])
  await measure(`tasks:${filter}`, 'tasks', filter);
await measure('tasks:calendar', 'tasks', 'view:calendar');
view.pages.find((page) => page.id === 'tasks').setState('view:board');
for (const projectView of ['board', 'list', 'timeline'])
  await measure(`projects:${projectView}`, 'projects', projectView);
for (const page of ['goals', 'topics', 'people', 'archive']) await measure(page, page, '');
await measure('goals:detail', 'goals', '第二大脑/目标/目标0.md');
await measure('projects:detail', 'projects', '第二大脑/项目/项目0.md');
view.pages.find((page) => page.id === 'projects').setState('board');
for (const period of ['week', 'month', 'year']) await measure(`review:${period}`, 'review', period);

// Typing a search on the notes page filters and draws the results at every letter.
await measure('notes', 'notes', '');
const search = document.querySelector('.sb-search');
const keystrokes = [];
for (const query of ['笔', '笔记', '笔记1', '笔记12', '笔记1', '笔记', '']) {
  search.value = query;
  const start = performance.now();
  search.dispatchEvent(new Event('input'));
  void document.body.offsetHeight;
  keystrokes.push(performance.now() - start);
}

report({
  notes: markdown.length,
  tasks: (await brain.tasks.all()).length,
  firstOpen: Math.round(firstOpen),
  searchKeystroke: Math.round(median(keystrokes)),
  pages,
});
