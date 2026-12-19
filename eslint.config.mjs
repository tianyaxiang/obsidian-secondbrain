import { defineConfig } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';
import { DEFAULT_BRANDS } from 'eslint-plugin-obsidianmd/dist/lib/rules/ui/brands.js';

/** Sentence case for the English interface, with the names of features and other products kept as they are. */
const sentenceCase = {
  brands: [
    // "Cursor" is an editor there, and a plain word here.
    ...DEFAULT_BRANDS.filter((brand) => brand !== 'Cursor'),
    'Second Brain',
    'My Day',
    'Someday / Maybe',
    'Web Clipper',
    'Bases',
    'Periodic Notes',
    'Templater',
  ],
  ignoreRegex: [
    // Words and phrases used inside sentences: "New project", "📅 in 3 days".
    '^[a-z]+$',
    '^[a-z]+ \\{\\w+\\}',
    // The weekday and month name lists, placeholders such as "(empty task)" and example paths.
    '^(?:[A-Z][a-z]{2},)+[A-Z][a-z]{2}$',
    '^\\(.*\\)$',
    '\\.md$',
    // Markdown written into new notes, and names of buttons, lists and examples quoted as they appear.
    '^\\n|^# ',
    '"[A-Z][^"]*"',
    // Descriptions of link parameters such as kind=note.
    '\\b[a-z]+=[a-z]',
  ],
  // Names that are also ordinary words, and words that are code.
  ignoreWords: [
    'Tasks',
    'Templates',
    'Upcoming',
    'Daily',
    'Enter',
    'Ctrl',
    'Cmd',
    'Import',
    'Friday',
    'YYYY-MM-DD',
  ],
};

// The rules of Obsidian's community plugin review.
export default defineConfig([
  { ignores: ['main.js', 'dist/', 'releases/', 'node_modules/', 'tests/', 'tools/', '*.mjs'] },
  ...obsidianmd.configs.recommendedWithLocalesEn,
  {
    files: ['**/*.ts'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      'obsidianmd/ui/sentence-case-locale-module': ['warn', sentenceCase],
    },
  },
]);
