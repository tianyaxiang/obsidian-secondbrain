import { projectPath } from '../lib/project.mjs';
import { buildStyles, watchStyles } from '../lib/styles.mjs';

// Loaded only by the build commands, so packaging and versioning run without dev dependencies.
const loadEsbuild = async () => (await import('esbuild')).default;

// Modules Obsidian provides at runtime; they must not be bundled.
const PROVIDED_BY_OBSIDIAN = [
  'obsidian',
  'electron',
  '@codemirror/autocomplete',
  '@codemirror/collab',
  '@codemirror/commands',
  '@codemirror/language',
  '@codemirror/lint',
  '@codemirror/search',
  '@codemirror/state',
  '@codemirror/view',
  '@lezer/common',
  '@lezer/highlight',
  '@lezer/lr',
];

function options(production) {
  return {
    entryPoints: [projectPath('src/main.ts')],
    outfile: projectPath('main.js'),
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    target: 'es2018',
    external: PROVIDED_BY_OBSIDIAN,
    sourcemap: production ? false : 'inline',
    minify: production,
    treeShaking: true,
    logLevel: 'info',
  };
}

export const build = {
  name: 'build',
  description: '生产构建，输出压缩后的 main.js 与合并后的 styles.css',
  async run() {
    buildStyles();
    await (await loadEsbuild()).build(options(true));
    return 0;
  },
};

export const dev = {
  name: 'dev',
  description: '开发模式，监听源码与样式变化并持续构建',
  async run() {
    watchStyles();
    const context = await (await loadEsbuild()).context(options(false));
    await context.watch();
  },
};
