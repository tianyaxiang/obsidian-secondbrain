import { t } from '../i18n';

// Characters Windows forbids in file names, control characters, and # ^ [ ] | which break Obsidian links.
const UNSAFE_CHARACTERS = /[<>:"/\\|?*#^[\]]|\p{Cc}/gu;
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const MAX_NAME_LENGTH = 80;

/** A note title that is a valid file name on Windows, macOS, Linux and mobile, and safe inside [[links]]. */
export function safeFileName(title: string, fallback = t('file.untitled')): string {
  let name = title.replace(UNSAFE_CHARACTERS, ' ').replace(/\s+/g, ' ').trim();
  // Keep paths short for Windows MAX_PATH; Array.from never splits an emoji in half.
  name = Array.from(name).slice(0, MAX_NAME_LENGTH).join('');
  // Windows drops trailing dots and spaces; a leading dot would hide the file.
  name = name.replace(/^[.\s]+|[.\s]+$/g, '');
  if (!name) return fallback;
  return WINDOWS_RESERVED.test(name) ? `${name}_` : name;
}

/** Normalize a vault path typed by the user: forward slashes only, no leading, trailing or repeated slashes. */
export function normalizeVaultPath(path: string): string {
  return path
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/');
}

export function joinPath(...parts: string[]): string {
  return normalizeVaultPath(parts.join('/'));
}

export function parentFolder(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? '' : path.slice(0, index);
}

export function isInFolder(path: string, folder: string): boolean {
  // Called for every note of the vault on each redraw, so it builds no strings.
  return (
    !folder ||
    path === folder ||
    (path.length > folder.length && path[folder.length] === '/' && path.startsWith(folder))
  );
}

/**
 * The first free path for a note, adding " 2", " 3" … like Obsidian does; other files keep their extension.
 * `exists` should ignore case: Windows and macOS treat "Plan.md" and "plan.md" as the same file.
 */
export function uniquePath(
  folder: string,
  name: string,
  exists: (path: string) => boolean,
  extension = 'md',
): string {
  const suffix = extension ? `.${extension}` : '';
  let candidate = joinPath(folder, `${name}${suffix}`);
  for (let index = 2; exists(candidate); index++)
    candidate = joinPath(folder, `${name} ${index}${suffix}`);
  return candidate;
}
