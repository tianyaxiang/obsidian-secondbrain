// Timing in a real Obsidian with the large made-up vault of `pnpm bench`: reading every task, cold and warm, opening
// the dashboard and drawing the board of all tasks.
import { largeVault } from '../helpers/largeVault.mjs';

export { helpers, pluginData } from './dashboard.e2e.mjs';

export const files = largeVault(new Date());

const timed = (body) => `async () => {
  const plugin = app.plugins.plugins['neurapress-secondbrain'];
  const start = performance.now();
  const detail = await (async () => { ${body} })();
  return Math.round(performance.now() - start) + ' ms' + (detail ? ', ' + detail : '');
}`;

export const steps = [
  // A new vault is indexed first; until that ends, Obsidian's work and its events are part of every number below.
  {
    name: 'indexing',
    run: timed(`
      let last = Date.now();
      let changes = 0;
      const ref = app.metadataCache.on('changed', () => {
        last = Date.now();
        changes++;
      });
      await sbt.until(() => Date.now() - last > 3000, 240000, 'indexing to finish');
      app.metadataCache.offref(ref);
      return changes + ' notes after startup';`),
  },
  {
    name: 'tasks-cold',
    run: timed(
      `plugin.brain.tasks.invalidate(); return (await plugin.brain.tasks.all()).length + ' tasks';`,
    ),
  },
  { name: 'tasks-warm', run: timed(`await plugin.brain.tasks.all();`) },
  {
    name: 'open-dashboard',
    run: timed(`
      app.commands.executeCommandById('neurapress-secondbrain:open-dashboard');
      await sbt.until(() => sbt.page()?.querySelector('.sb-home'), 60000, 'the home page');`),
  },
  {
    name: 'all-tasks-page',
    run: timed(`
      sbt.view().show('tasks', 'all');
      await sbt.until(() => sbt.page()?.querySelector('.sb-board'), 60000, 'the board');
      return sbt.page().querySelectorAll('*').length + ' elements';`),
  },
  // The first review reads the archive as well, for the tasks done in projects archived since; later ones reuse it.
  {
    name: 'archive-first',
    run: timed(
      `return (await plugin.brain.tasks.withArchive()).length + ' tasks with the archive';`,
    ),
  },
  {
    name: 'people-catalog',
    run: timed(`return plugin.brain.catalog.snapshot().people().length + ' people';`),
  },
  {
    name: 'goals-catalog',
    run: timed(`return plugin.brain.catalog.snapshot().goals().length + ' goals';`),
  },
  {
    name: 'review-snapshot',
    run: timed(`
      const { review, tasks, catalog } = plugin.brain;
      const snapshot = await review.snapshot(
        { tasks: await tasks.all(), catalog: catalog.snapshot() },
        review.range('year'),
      );
      return snapshot.completedTasks + ' tasks done';`),
  },
  {
    name: 'year-review-first',
    run: timed(`
      sbt.view().show('review', 'year');
      await sbt.until(() => sbt.page()?.querySelector('.sb-chart'), 60000, 'the year in review');
      return sbt.page().querySelector('.sb-tile-value').textContent + ' tasks done';`),
  },
  {
    name: 'month-review',
    run: timed(`
      sbt.view().show('review', 'month');
      await sbt.until(
        () => sbt.page()?.querySelectorAll('.sb-chart-col').length >= 28,
        60000,
        'the month in review',
      );`),
  },
  {
    name: 'goals-page',
    run: timed(`
      sbt.view().show('goals', '');
      await sbt.until(() => sbt.page()?.querySelector('[data-goal]'), 60000, 'the goals');`),
  },
  {
    name: 'tasks-after-goals',
    run: timed(`
      const repository = plugin.brain.tasks;
      const before = await repository.all();
      const [reads, paths] = [repository.reads, repository.last.paths];
      sbt.view().show('home');
      await sbt.until(() => sbt.page()?.querySelector('.sb-home'), 60000, 'the home page');
      const same = (await repository.all()) === before;
      if (!same) {
        const now = repository.last.paths;
        const added = now.filter((path) => !paths.includes(path)).slice(0, 3);
        const removed = paths.filter((path) => !now.includes(path)).slice(0, 3);
        throw new Error(
          'the list of tasks was built again: ' +
            JSON.stringify({ reads: repository.reads - reads, paths: [paths.length, now.length], added, removed }),
        );
      }
      return 'the same list';`),
  },
  {
    name: 'keep-tasks',
    run: timed(`await plugin.brain.tasks.save(plugin.taskCache);`),
  },
];

/** After Obsidian starts again: the tasks kept come back, and only notes changed since are read. */
export const afterRestart = [
  {
    name: 'tasks-first',
    run: timed(`
      await plugin.started;
      let reads = 0;
      const read = app.vault.cachedRead.bind(app.vault);
      app.vault.cachedRead = (file) => (reads++, read(file));
      const tasks = await plugin.brain.tasks.all();
      app.vault.cachedRead = read;
      return tasks.length + ' tasks, ' + reads + ' notes read';`),
  },
  {
    name: 'open-dashboard',
    run: timed(`
      app.commands.executeCommandById('neurapress-secondbrain:open-dashboard');
      await sbt.until(() => sbt.page()?.querySelector('.sb-home'), 60000, 'the home page');`),
  },
];
