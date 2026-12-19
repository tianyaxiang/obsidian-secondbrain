import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The plugin folder; the tools work the same from any working directory. */
export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function projectPath(...segments) {
  return join(root, ...segments);
}

export function readJson(file) {
  return JSON.parse(readFileSync(projectPath(file), 'utf8'));
}

export function writeJson(file, value) {
  writeFileSync(projectPath(file), `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

/** The files Obsidian loads from .obsidian/plugins/<id>/. */
export const PLUGIN_FILES = ['main.js', 'manifest.json', 'styles.css'];
