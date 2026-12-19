import { projectPath } from '../lib/project.mjs';

export const bench = {
  name: 'bench',
  description: '在无头 Chrome/Edge 中用 26,700 个任务的合成库测量各页面的渲染耗时和元素数',
  async run() {
    // Loaded here, so the other commands also run where the tests are not, e.g. in a copy of the tools.
    const { browser, runInBrowser } = await import('../../tests/helpers/browser.mjs');
    if (!browser) {
      console.error('没有找到 Chrome 或 Edge，可用 SECONDBRAIN_BROWSER 指定浏览器');
      return 1;
    }
    const result = await runInBrowser(projectPath('tests', 'browser', 'perf.bench.mjs'));
    if (result.error) {
      console.error(result.error);
      return 1;
    }
    console.log(
      `${result.notes} 篇笔记，${result.tasks} 个任务；首次打开 ${result.firstOpen} ms，` +
        `笔记搜索每输入一字 ${result.searchKeystroke} ms`,
    );
    console.table(result.pages);
    return 0;
  },
};
