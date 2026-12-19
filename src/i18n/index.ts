import { en } from './en';
import { zh } from './zh';

export type Language = 'zh' | 'en';
export type LanguageSetting = Language | 'auto';
export type MessageKey = keyof typeof zh;
export type Messages = Record<MessageKey, string>;

const MESSAGES: Record<Language, Messages> = { zh, en };
let current: Language = 'zh';

export function setLanguage(language: Language): void {
  current = language;
}

export function getLanguage(): Language {
  return current;
}

/** "auto" follows Obsidian's interface language (its moment locale), then the system's. */
export function resolveLanguage(
  setting: LanguageSetting,
  obsidianLocale = '',
  systemLocale = '',
): Language {
  if (setting !== 'auto') return setting;
  return (obsidianLocale || systemLocale).toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

/** The message in the current language with {name} placeholders filled in. */
export function t(key: MessageKey, params: Record<string, string | number> = {}): string {
  return MESSAGES[current][key].replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );
}
