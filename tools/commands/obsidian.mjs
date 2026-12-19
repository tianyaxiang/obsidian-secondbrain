import { projectPath } from '../lib/project.mjs';

export const obsidian = {
  name: 'obsidian',
  description:
    '在另行启动的 Obsidian 中打开测试库检查插件（不影响正在使用的 Obsidian，需先 build）：obsidian [--large | --demo | --mobile]',
  async run(args) {
    // Loaded here, so the other commands also run where the tests are not, e.g. in a copy of the tools.
    const { obsidianApp, runInObsidian } = await import('../../tests/obsidian/harness.mjs');
    if (!obsidianApp) {
      console.error('没有找到 Obsidian，可用 OBSIDIAN_APP 指定程序路径');
      return 1;
    }
    // The large vault for timing, the demo vault of `seed` walked through as its guide says, the dashboard in
    // Obsidian's phone emulation, or the checks.
    const name =
      ['large', 'demo', 'mobile'].find((flag) => args.includes(`--${flag}`)) ?? 'dashboard';
    const scenario = await import(`../../tests/obsidian/${name}.e2e.mjs`);
    const screenshots = projectPath('test-results', 'obsidian', name);
    console.log('另行打开一个 Obsidian（测试库 SecondBrain-test），测试结束后自动退出');
    const results = await runInObsidian({ ...scenario, screenshots });
    const width = Math.max(...results.map(({ name }) => name.length));
    for (const { name, ok, value } of results)
      console.log(`${ok ? '✓' : '✗'} ${name.padEnd(width)}  ${value}`);
    console.log(`截图：${screenshots}`);
    return results.every((result) => result.ok) ? 0 : 1;
  },
};
