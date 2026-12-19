import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { generateDemoFiles } from '../lib/demoVault.mjs';
import { PLUGIN_FILES, projectPath, readJson } from '../lib/project.mjs';

export { generateDemoFiles };

export const seed = {
  name: 'seed',
  description:
    '向 Obsidian 测试库写入 SecondBrain 演示数据和使用指南，并装好插件：seed [库路径] [--force]，已有的笔记不覆盖，--force 覆盖',
  async run(args) {
    // 只写入明确指定的库：命令行参数、环境变量 OBSIDIAN_VAULT，或本机的测试库。不会自动选用日常使用的库，
    // 以免演示数据混入真实笔记。
    const explicitVault = args.find((arg) => !arg.startsWith('--'));
    const defaultCandidates = [
      explicitVault,
      process.env.OBSIDIAN_VAULT,
      join(homedir(), 'Documents', 'test', 'test'),
    ].filter(Boolean);

    const vaultPath = defaultCandidates.find((candidate) =>
      existsSync(join(candidate, '.obsidian')),
    );

    if (!vaultPath) {
      throw new Error(
        '未找到有效的 Obsidian 库。请先在 Obsidian 中新建一个测试库，再指定它的路径，例如：\npnpm seed:vault "<库路径>"',
      );
    }

    const vault = resolve(vaultPath);
    console.log(`目标 Obsidian 库：${vault}`);

    // 生成当前真实日期锚点的测试数据；已有的笔记默认保留，--force 时用新数据覆盖（例如把日期更新到今天）。
    const force = args.includes('--force');
    const demoFiles = generateDemoFiles(new Date());
    let createdCount = 0;
    let keptCount = 0;

    for (const [relativePath, content] of Object.entries(demoFiles)) {
      const fullPath = join(vault, relativePath);
      if (!force && existsSync(fullPath)) {
        keptCount++;
        continue;
      }
      mkdirSync(dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, content, 'utf8');
      createdCount++;
    }

    console.log(`✓ 写入 ${createdCount} 个演示笔记/文件`);
    if (keptCount) console.log(`  ${keptCount} 个已存在，未覆盖（加 --force 覆盖）`);

    // 把最新构建的插件复制过去，并加入启用列表。
    const { id } = readJson('manifest.json');
    const pluginDir = join(vault, '.obsidian', 'plugins', id);
    mkdirSync(pluginDir, { recursive: true });
    for (const file of PLUGIN_FILES) {
      const src = projectPath(file);
      if (existsSync(src)) {
        copyFileSync(src, join(pluginDir, file));
      }
    }

    // 确保 community-plugins.json 中启用了该插件
    const pluginsListPath = join(vault, '.obsidian', 'community-plugins.json');
    let enabled = [];
    if (existsSync(pluginsListPath)) {
      try {
        enabled = JSON.parse(readFileSync(pluginsListPath, 'utf8'));
      } catch {
        enabled = [];
      }
    }
    if (!enabled.includes(id)) {
      enabled.push(id);
      writeFileSync(pluginsListPath, JSON.stringify(enabled, null, 2), 'utf8');
      console.log(`✓ 已将插件 ${id} 添加至启用列表 (community-plugins.json)`);
    }
    console.log(`✓ 已同步部署最新插件构建产物至：${pluginDir}`);

    console.log('\n SecondBrain 测试演示数据已就绪！');
    console.log(
      '在 Obsidian 中打开该库，先看库根目录的「SecondBrain 使用指南」，再运行「打开第二大脑」命令体验。',
    );
    return 0;
  },
};
