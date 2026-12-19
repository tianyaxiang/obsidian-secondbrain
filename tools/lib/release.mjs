const VERSION = /^\d+\.\d+\.\d+$/;

/**
 * What would keep Obsidian's community directory from accepting a release, one sentence per problem.
 * `files` are the names at the plugin root; `tag` is the release's git tag, when there is one.
 */
export function releaseProblems({ packageJson, manifest, versions, files, tag }) {
  const problems = [];
  const { id = '', version = '', minAppVersion = '' } = manifest;
  if (!/^[a-z0-9-]+$/.test(id))
    problems.push(`manifest.json 的 id「${id}」只能包含小写字母、数字和连字符`);
  if (id.includes('obsidian')) problems.push(`manifest.json 的 id「${id}」不能包含 obsidian`);
  for (const field of ['name', 'description', 'author']) {
    if (typeof manifest[field] !== 'string' || !manifest[field].trim())
      problems.push(`manifest.json 缺少 ${field}`);
  }
  if (typeof manifest.isDesktopOnly !== 'boolean')
    problems.push('manifest.json 的 isDesktopOnly 必须是 true 或 false');
  if (!VERSION.test(version)) problems.push(`版本「${version}」必须是 x.y.z 格式`);
  if (!VERSION.test(minAppVersion))
    problems.push(`minAppVersion「${minAppVersion}」必须是 x.y.z 格式`);
  if (packageJson.version !== version) {
    problems.push(
      `package.json（${packageJson.version}）与 manifest.json（${version}）的版本不一致，请运行 pnpm run version`,
    );
  }
  // Obsidian offers users of an older app the newest release that still supports it.
  if (versions[version] !== minAppVersion) {
    problems.push(
      `versions.json 中 ${version} 应对应 minAppVersion ${minAppVersion}，请运行 pnpm run version`,
    );
  }
  if (tag !== undefined && tag !== version)
    problems.push(`发布标签「${tag}」必须与版本「${version}」完全一致，不加 v`);
  for (const file of ['README.md', 'LICENSE', 'manifest.json', 'main.js']) {
    if (!files.includes(file)) problems.push(`缺少 ${file}`);
  }
  return problems;
}
