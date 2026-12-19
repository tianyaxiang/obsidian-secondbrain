import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLUGIN_FILES, projectPath, readJson } from '../lib/project.mjs';
import { zip } from '../lib/zip.mjs';

export const packageRelease = {
  name: 'package',
  description: '把 main.js、manifest.json、styles.css 放进 releases/<插件 id>-v<版本>/ 并打成 zip',
  run() {
    const { version } = readJson('package.json');
    const manifest = readJson('manifest.json');
    if (manifest.version !== version) {
      throw new Error(
        `package.json（${version}）与 manifest.json（${manifest.version}）的版本不一致，请先运行 pnpm run version`,
      );
    }
    // Named after the plugin id, which is also the folder users create under .obsidian/plugins.
    const name = `${manifest.id}-v${version}`;
    const folder = projectPath('releases', name);
    mkdirSync(folder, { recursive: true });
    const entries = PLUGIN_FILES.map((file) => ({
      name: file,
      data: readFileSync(projectPath(file)),
      modified: statSync(projectPath(file)).mtime,
    }));
    for (const entry of entries) writeFileSync(join(folder, entry.name), entry.data);
    writeFileSync(projectPath('releases', `${name}.zip`), zip(entries));
    console.log(`已生成 releases/${name}.zip`);
    return 0;
  },
};
