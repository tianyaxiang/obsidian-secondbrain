import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

export const projectDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Bundle TypeScript sources and evaluate them in this realm (so arrays and maps compare normally),
 * with `obsidian` replaced by a fake.
 */
export function loadSource(contents, obsidian = {}) {
  const { outputFiles } = buildSync({
    stdin: { contents, resolveDir: projectDir, loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'es2018',
    external: ['obsidian'],
    write: false,
  });
  const module = { exports: {} };
  const requireFake = (name) => {
    if (name === 'obsidian') return obsidian;
    throw new Error(`Unexpected dependency: ${name}`);
  };
  new Function('module', 'exports', 'require', outputFiles[0].text)(
    module,
    module.exports,
    requireFake,
  );
  return module.exports;
}
