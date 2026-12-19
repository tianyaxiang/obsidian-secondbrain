import { existsSync } from 'node:fs';
import { projectPath, readJson, writeJson } from '../lib/project.mjs';

export const syncVersion = {
  name: 'version',
  description: '按 package.json 的版本更新 manifest.json 和 versions.json',
  run() {
    const { version } = readJson('package.json');
    const manifest = readJson('manifest.json');
    manifest.version = version;
    writeJson('manifest.json', manifest);
    // Obsidian reads versions.json to offer users of older app versions a release that still supports them.
    const versions = existsSync(projectPath('versions.json')) ? readJson('versions.json') : {};
    versions[version] = manifest.minAppVersion;
    writeJson('versions.json', versions);
    console.log(`manifest.json 与 versions.json 已更新到 ${version}`);
    return 0;
  },
};
