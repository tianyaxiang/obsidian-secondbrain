import fs from 'node:fs';
import path from 'node:path';
import { projectPath } from './project.mjs';

const STYLES_DIR = projectPath('src/styles');
const OUT_FILE = projectPath('styles.css');

/**
 * Concatenate modular CSS files from `src/styles/` in lexicographical order into the root `styles.css`.
 * Using plain concatenation preserves modern CSS syntax (e.g. `oklch(from ...)`) verbatim.
 */
export function buildStyles() {
  if (!fs.existsSync(STYLES_DIR)) return;
  const files = fs
    .readdirSync(STYLES_DIR)
    .filter((name) => name.endsWith('.css'))
    .sort();
  const content = files
    .map((name) => fs.readFileSync(path.join(STYLES_DIR, name), 'utf8').trimEnd())
    .filter(Boolean)
    .join('\n\n')
    .concat('\n');
  fs.writeFileSync(OUT_FILE, content, 'utf8');
}

/** Watch `src/styles/` and rebuild `styles.css` whenever a module changes. */
export function watchStyles() {
  buildStyles();
  if (!fs.existsSync(STYLES_DIR)) return null;
  let timer = null;
  return fs.watch(STYLES_DIR, () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      buildStyles();
    }, 60);
  });
}
