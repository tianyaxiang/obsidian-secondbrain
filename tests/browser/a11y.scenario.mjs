// Accessibility of every page of the dashboard on the demo vault, as axe-core checks it against WCAG 2.1 A and AA and
// its best practices: names of controls, roles, landmarks, labels and the order of headings.
import axe from 'axe-core';
import { generateDemoFiles } from '../../tools/lib/demoVault.mjs';
import { openDashboard, scenario, screenshot } from './harness.mjs';

/** The pages and views to check, as the dashboard shows them: a page and its state. */
const PAGES = [
  ['home'],
  ['tasks', 'today'],
  ['tasks', 'upcoming'],
  ['tasks', 'inbox'],
  ['tasks', 'all'],
  ['tasks', 'view:calendar'],
  ['tasks', 'done'],
  ['projects', 'board'],
  ['projects', 'list'],
  ['projects', 'timeline'],
  ['goals'],
  ['notes'],
  ['topics'],
  ['people'],
  ['review', 'week'],
  ['review', 'month'],
  ['review', 'year'],
  ['archive'],
];

await scenario(async (result) => {
  const { show, view } = await openDashboard(generateDemoFiles(new Date(2026, 9, 27)));
  result.pages = [];
  for (const [page, state] of PAGES) {
    await show(page, state);
    await screenshot([page, state].filter(Boolean).join('-').replace(':', '-'));
    const { violations } = await axe.run(view.containerEl, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'],
      },
      // Colours come from the theme, which here is a stand-in for Obsidian's; contrast is checked in Obsidian itself.
      rules: { 'color-contrast': { enabled: false } },
    });
    result.pages.push({
      page: [page, state].filter(Boolean).join(':'),
      violations: violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        count: violation.nodes.length,
        help: violation.help,
        examples: violation.nodes.slice(0, 3).map((node) => node.html.slice(0, 160)),
      })),
    });
  }
});
