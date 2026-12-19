import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PLUGIN_FILES, projectPath, readJson } from '../lib/project.mjs';

/** Add the plugin to the vault's list of enabled community plugins; Obsidian loads it on the next start. */
function enable(configFolder, id) {
  const list = join(configFolder, 'community-plugins.json');
  const enabled = existsSync(list) ? JSON.parse(readFileSync(list, 'utf8')) : [];
  if (enabled.includes(id)) return false;
  writeFileSync(list, JSON.stringify([...enabled, id], null, 2), 'utf8');
  return true;
}

export const deploy = {
  name: 'deploy',
  description:
    '把构建好的插件复制到 Obsidian 库：deploy <库路径> [--enable]，库路径也可用 OBSIDIAN_VAULT 指定',
  run(args) {
    const vaultArgument = args.find((arg) => !arg.startsWith('--')) ?? process.env.OBSIDIAN_VAULT;
    if (!vaultArgument)
      throw new Error('请指定 Obsidian 库的路径，例如：pnpm deploy:vault "D:\\我的笔记"');
    const vault = resolve(vaultArgument);
    const configFolder = join(vault, '.obsidian');
    if (!existsSync(configFolder))
      throw new Error(`${vault} 不是 Obsidian 库：找不到 .obsidian 文件夹`);

    const { id } = readJson('manifest.json');
    const target = join(configFolder, 'plugins', id);
    mkdirSync(target, { recursive: true });
    for (const file of PLUGIN_FILES) copyFileSync(projectPath(file), join(target, file));
    console.log(`已复制到 ${target}`);
    if (args.includes('--enable')) {
      console.log(
        enable(configFolder, id)
          ? '已加入启用列表：重启 Obsidian，或在「设置 → 第三方插件」中打开它'
          : '插件已在启用列表中：重新加载 Obsidian 后使用新版本',
      );
    }
    return 0;
  },
};
