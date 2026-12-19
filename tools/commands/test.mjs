import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { projectPath } from '../lib/project.mjs';

export const test = {
  name: 'test',
  description: '运行 tests/ 下的全部测试，可附加 node --test 参数',
  run(args) {
    const files = readdirSync(projectPath('tests'))
      .filter((name) => name.endsWith('.test.mjs'))
      .sort()
      .map((name) => projectPath('tests', name));
    // Files are passed as arguments: Windows shells do not expand glob patterns.
    const result = spawnSync(process.execPath, ['--test', ...args, ...files], { stdio: 'inherit' });
    if (result.error) throw result.error;
    return result.status ?? 1;
  },
};
