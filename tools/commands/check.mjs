import { existsSync, readdirSync } from 'node:fs';
import { projectPath, readJson, root } from '../lib/project.mjs';
import { releaseProblems } from '../lib/release.mjs';

export const checkRelease = {
  name: 'check',
  description:
    '检查能否发布到 Obsidian 社区插件目录（版本、manifest、README 与 LICENSE），可传入发布标签',
  run([tag]) {
    const problems = releaseProblems({
      packageJson: readJson('package.json'),
      manifest: readJson('manifest.json'),
      versions: existsSync(projectPath('versions.json')) ? readJson('versions.json') : {},
      files: readdirSync(root),
      tag,
    });
    if (problems.length) {
      console.error(`不能发布：\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
      return 1;
    }
    console.log('可以发布');
    return 0;
  },
};
