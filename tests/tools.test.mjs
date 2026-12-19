import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { crc32, inflateRawSync } from 'node:zlib';
import { COMMANDS } from '../tools/commands/index.mjs';
import { generateDemoFiles } from '../tools/commands/seed.mjs';
import { PLUGIN_FILES } from '../tools/lib/project.mjs';
import { zip } from '../tools/lib/zip.mjs';
import { loadSource, projectDir } from './helpers/load.mjs';

/** Read an archive back from its central directory, the way unzip tools do. */
function unzip(archive) {
  const end = archive.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  assert.ok(end >= 0, 'end of central directory');
  const files = [];
  let entry = archive.readUInt32LE(end + 16);
  for (let index = 0; index < archive.readUInt16LE(end + 10); index++) {
    assert.equal(archive.readUInt32LE(entry), 0x02014b50);
    const nameLength = archive.readUInt16LE(entry + 28);
    const record = archive.readUInt32LE(entry + 42);
    assert.equal(archive.readUInt32LE(record), 0x04034b50);
    const start =
      record + 30 + archive.readUInt16LE(record + 26) + archive.readUInt16LE(record + 28);
    files.push({
      name: archive.toString('utf8', entry + 46, entry + 46 + nameLength),
      flags: archive.readUInt16LE(entry + 8),
      method: archive.readUInt16LE(entry + 10),
      crc: archive.readUInt32LE(entry + 16),
      data: inflateRawSync(archive.subarray(start, start + archive.readUInt32LE(entry + 20))),
    });
    entry += 46 + nameLength + archive.readUInt16LE(entry + 30) + archive.readUInt16LE(entry + 32);
  }
  return files;
}

/** The tools copied into a scratch plugin, so they run for real without touching releases/. */
function scratchPlugin({
  packageVersion = '1.2.3',
  manifestVersion = packageVersion,
  versions,
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'secondbrain-tools-'));
  cpSync(join(projectDir, 'tools'), join(dir, 'tools'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: packageVersion }));
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify({
      id: 'neurapress-secondbrain',
      version: manifestVersion,
      minAppVersion: '1.4.0',
    }),
  );
  if (versions) writeFileSync(join(dir, 'versions.json'), JSON.stringify(versions));
  writeFileSync(join(dir, 'main.js'), 'module.exports = "第二大脑";\n');
  writeFileSync(join(dir, 'styles.css'), '.sb-view {}\n');
  return {
    dir,
    // Run from another folder: the tools find the plugin from their own location.
    cli: (...args) =>
      spawnSync(process.execPath, [join(dir, 'tools', 'cli.mjs'), ...args], {
        cwd: tmpdir(),
        encoding: 'utf8',
      }),
    read: (file) => readFileSync(join(dir, file)),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

test('zips UTF-8 names and deflated data that read back byte for byte', () => {
  const entries = [
    {
      name: 'main.js',
      data: Buffer.from('console.log("第二大脑");\n'.repeat(100)),
      modified: new Date(2026, 9, 27, 10, 30, 8),
    },
    { name: '中文/空文件.css', data: Buffer.alloc(0) },
  ];
  const files = unzip(zip(entries));
  assert.deepEqual(
    files.map((file) => file.name),
    entries.map((entry) => entry.name),
  );
  files.forEach((file, index) => {
    assert.equal(file.flags & 0x0800, 0x0800, 'UTF-8 file names');
    assert.equal(file.method, 8, 'deflate');
    assert.equal(file.crc, crc32(entries[index].data));
    assert.deepEqual(file.data, entries[index].data);
  });
});

test('packages the plugin files into releases/<id>-v<version> from any working directory', () => {
  const plugin = scratchPlugin();
  try {
    const result = plugin.cli('package');
    assert.equal(result.status, 0, result.stderr);
    const name = 'neurapress-secondbrain-v1.2.3';
    const files = unzip(plugin.read(join('releases', `${name}.zip`)));
    assert.deepEqual(
      files.map((file) => file.name),
      PLUGIN_FILES,
    );
    for (const file of files) {
      assert.deepEqual(file.data, plugin.read(file.name));
      assert.deepEqual(plugin.read(join('releases', name, file.name)), file.data);
    }
  } finally {
    plugin.cleanup();
  }
});

test('refuses to package when package.json and manifest.json disagree, writing nothing', () => {
  const plugin = scratchPlugin({ manifestVersion: '1.2.2' });
  try {
    const result = plugin.cli('package');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /1\.2\.3.*1\.2\.2/);
    assert.equal(existsSync(join(plugin.dir, 'releases')), false);
  } finally {
    plugin.cleanup();
  }
});

test('syncs manifest.json and versions.json with package.json, keeping earlier releases', () => {
  const plugin = scratchPlugin({ manifestVersion: '1.2.2', versions: { '1.2.2': '1.4.0' } });
  try {
    const result = plugin.cli('version');
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(plugin.read('manifest.json')).version, '1.2.3');
    assert.deepEqual(JSON.parse(plugin.read('versions.json')), {
      '1.2.2': '1.4.0',
      '1.2.3': '1.4.0',
    });
  } finally {
    plugin.cleanup();
  }
});

test('checks a release for the community directory: versions, tag, manifest fields and files', () => {
  const plugin = scratchPlugin({ versions: { '1.2.3': '1.7.2' } });
  const manifest = (fields) =>
    writeFileSync(
      join(plugin.dir, 'manifest.json'),
      JSON.stringify({
        id: 'neurapress-secondbrain',
        name: 'SecondBrain',
        version: '1.2.3',
        minAppVersion: '1.7.2',
        description: '第二大脑',
        author: 'NeuraPress',
        isDesktopOnly: false,
        ...fields,
      }),
    );
  try {
    manifest({});
    for (const file of ['README.md', 'LICENSE']) writeFileSync(join(plugin.dir, file), file);
    const ready = plugin.cli('check', '1.2.3');
    assert.equal(ready.status, 0, ready.stderr);
    const tagged = plugin.cli('check', 'v1.2.3');
    assert.equal(tagged.status, 1);
    assert.match(tagged.stderr, /发布标签「v1\.2\.3」必须与版本「1\.2\.3」完全一致/);

    manifest({ id: 'obsidian-brain', author: ' ', isDesktopOnly: 'no', minAppVersion: '1.8.0' });
    rmSync(join(plugin.dir, 'LICENSE'));
    const broken = plugin.cli('check');
    assert.equal(broken.status, 1);
    for (const problem of [
      /不能包含 obsidian/,
      /缺少 author/,
      /isDesktopOnly/,
      /versions\.json 中 1\.2\.3 应对应 minAppVersion 1\.8\.0/,
      /缺少 LICENSE/,
    ]) {
      assert.match(broken.stderr, problem);
    }
  } finally {
    plugin.cleanup();
  }
});

test('lists the commands and fails for an unknown or missing command', () => {
  const plugin = scratchPlugin();
  try {
    for (const args of [['publish'], []]) {
      const result = plugin.cli(...args);
      assert.equal(result.status, 1);
      for (const command of COMMANDS)
        assert.match(result.stderr, new RegExp(`\\b${command.name}\\b`));
    }
    assert.match(plugin.cli('publish').stderr, /未知命令：publish/);
  } finally {
    plugin.cleanup();
  }
});

test('package scripts only run Node with registered commands, so they work in Windows cmd and PowerShell', () => {
  const { scripts } = JSON.parse(readFileSync(join(projectDir, 'package.json'), 'utf8'));
  const names = new Set(COMMANDS.map((command) => command.name));
  for (const [script, line] of Object.entries(scripts)) {
    // cmd.exe has no mkdir -p/cp/rm/zip, expands %VAR% instead of $VAR, and does not treat ' as a quote.
    assert.doesNotMatch(
      line,
      /\b(?:mkdir\s+-p|cp|mv|rm|zip|cat|ln|cd|export)\s|\$\w|'|;\s/,
      `${script}: ${line}`,
    );
    for (const [, command] of line.matchAll(/\bnode tools\/cli\.mjs (\S+)/g)) {
      assert.ok(names.has(command), `${script} runs an unknown command: ${command}`);
    }
  }
});

test('deploys the built files into a vault and enables the plugin only once', () => {
  const plugin = scratchPlugin();
  const vault = mkdtempSync(join(tmpdir(), 'secondbrain-vault 知识 #1-'));
  try {
    mkdirSync(join(vault, '.obsidian'));
    writeFileSync(
      join(vault, '.obsidian', 'community-plugins.json'),
      JSON.stringify(['obsidian-press']),
    );
    for (let run = 0; run < 2; run++) {
      const result = plugin.cli('deploy', vault, '--enable');
      assert.equal(result.status, 0, result.stderr);
    }
    for (const file of PLUGIN_FILES) {
      assert.deepEqual(
        readFileSync(join(vault, '.obsidian', 'plugins', 'neurapress-secondbrain', file)),
        plugin.read(file),
      );
    }
    assert.deepEqual(
      JSON.parse(readFileSync(join(vault, '.obsidian', 'community-plugins.json'), 'utf8')),
      ['obsidian-press', 'neurapress-secondbrain'],
    );

    const notVault = plugin.cli('deploy', plugin.dir);
    assert.equal(notVault.status, 1);
    assert.match(notVault.stderr, /不是 Obsidian 库/);
    const fromEnvironment = spawnSync(
      process.execPath,
      [join(plugin.dir, 'tools', 'cli.mjs'), 'deploy'],
      { encoding: 'utf8', env: { ...process.env, OBSIDIAN_VAULT: vault } },
    );
    assert.equal(fromEnvironment.status, 0, fromEnvironment.stderr);
  } finally {
    plugin.cleanup();
    rmSync(vault, { recursive: true, force: true });
  }
});

test('the demo data links only to its own notes, and its guide holds no tasks', () => {
  const { scanTasks, parseRecurrence } = loadSource(`
    export { scanTasks } from './src/core/tasks/taskScan';
    export { parseRecurrence } from './src/core/tasks/recurrence';
  `);
  const files = generateDemoFiles(new Date(2026, 9, 29));
  const names = new Set(Object.keys(files).map((path) => path.replace(/^.*\/|\.md$/g, '')));
  for (const [path, content] of Object.entries(files)) {
    // Links written as code, e.g. in an idea about links, are not links.
    for (const [, link] of content.replace(/`[^`\n]*`/g, '').matchAll(/\[\[([^\]|#]+)/g))
      assert.ok(names.has(link), `${path} links to a missing note: ${link}`);
    for (const { task } of scanTasks(content.split('\n')))
      if (task.recurrence)
        assert.ok(parseRecurrence(task.recurrence), `${path}: 🔁 ${task.recurrence}`);
  }
  // The guide shows the task syntax in a code block, so its examples are not tasks; its title is its name, which
  // Obsidian shows above the note, so no heading repeats it.
  const guide = files['SecondBrain 使用指南.md'];
  assert.deepEqual(scanTasks(guide.split('\n')), []);
  assert.doesNotMatch(guide, /^# /m);
  // The timeline draws a project from its created date to its deadline.
  for (const [path, content] of Object.entries(files).filter(([path]) => path.includes('/项目/'))) {
    const created = /^created: (.+)$/m.exec(content)?.[1];
    const deadline = /^deadline: (.+)$/m.exec(content)?.[1];
    assert.ok(created && deadline && created <= deadline, `${path}: ${created} → ${deadline}`);
  }
});

test('seeds a test vault without overwriting its notes, and never picks a vault by itself', () => {
  const plugin = scratchPlugin();
  const home = mkdtempSync(join(tmpdir(), 'secondbrain-home-'));
  const vault = join(home, 'Documents', '测试 库 #1');
  const ownNote = join(vault, '第二大脑', '任务.md');
  try {
    mkdirSync(join(vault, '.obsidian'), { recursive: true });
    mkdirSync(join(vault, '第二大脑'));
    writeFileSync(ownNote, '- [ ] 自己的任务\n');
    const seeded = plugin.cli('seed', vault);
    assert.equal(seeded.status, 0, seeded.stderr);
    assert.equal(readFileSync(ownNote, 'utf8'), '- [ ] 自己的任务\n');
    assert.match(readFileSync(join(vault, 'SecondBrain 使用指南.md'), 'utf8'), /^这个库里/);
    assert.match(seeded.stdout, /1 个已存在，未覆盖/);
    for (const file of PLUGIN_FILES)
      assert.ok(existsSync(join(vault, '.obsidian', 'plugins', 'neurapress-secondbrain', file)));
    assert.deepEqual(
      JSON.parse(readFileSync(join(vault, '.obsidian', 'community-plugins.json'), 'utf8')),
      ['neurapress-secondbrain'],
    );

    assert.equal(plugin.cli('seed', vault, '--force').status, 0);
    assert.match(readFileSync(ownNote, 'utf8'), /^# 核心任务清单/);

    // Without a path, a vault in daily use is never chosen, whatever it is called.
    const everyday = join(home, 'Documents', 'Obsidian Vault');
    mkdirSync(join(everyday, '.obsidian'), { recursive: true });
    const unnamed = spawnSync(process.execPath, [join(plugin.dir, 'tools', 'cli.mjs'), 'seed'], {
      cwd: tmpdir(),
      encoding: 'utf8',
      env: { ...process.env, HOME: home, USERPROFILE: home, OBSIDIAN_VAULT: '' },
    });
    assert.equal(unnamed.status, 1);
    assert.match(unnamed.stderr, /未找到有效的 Obsidian 库/);
    assert.deepEqual(readdirSync(everyday), ['.obsidian']);
  } finally {
    plugin.cleanup();
    rmSync(home, { recursive: true, force: true });
  }
});
