import { bench } from './bench.mjs';
import { build, dev } from './build.mjs';
import { checkRelease } from './check.mjs';
import { deploy } from './deploy.mjs';
import { obsidian } from './obsidian.mjs';
import { packageRelease } from './package.mjs';
import { seed } from './seed.mjs';
import { test } from './test.mjs';
import { syncVersion } from './version.mjs';
import { video } from './video.mjs';

/**
 * Every command of tools/cli.mjs: { name, description, run(args) → exit code }.
 * To add a command, write a module and list it here; the CLI needs no change.
 */
export const COMMANDS = [
  dev,
  build,
  test,
  bench,
  obsidian,
  packageRelease,
  syncVersion,
  checkRelease,
  deploy,
  seed,
  video,
];
