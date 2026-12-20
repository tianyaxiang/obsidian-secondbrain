# SecondBrain for Obsidian

[![GitHub Release](https://img.shields.io/github/v/release/tianyaxiang/obsidian-secondbrain?style=flat-square)](https://github.com/tianyaxiang/obsidian-secondbrain/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/tianyaxiang/obsidian-secondbrain/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/tianyaxiang/obsidian-secondbrain/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](LICENSE)
[![Obsidian](https://img.shields.io/badge/Obsidian-%3E%3D1.7.2-7C3AED?style=flat-square)](https://obsidian.md)
[![Platform](https://img.shields.io/badge/Platform-Desktop%20%26%20Mobile-2ea44f?style=flat-square)](#highlights)

A PARA-based Second Brain system for Obsidian inspired by Thomas Frank's **Ultimate Brain** and Tiago Forte's **Building a Second Brain**.

Everything is stored as plain Markdown notes, YAML properties, and standard [Obsidian Tasks](https://github.com/obsidian-tasks-group/obsidian-tasks) syntax. No proprietary database or vendor lock-in—your vault remains completely readable even if you disable the plugin.

[简体中文文档](README.zh-CN.md)

## Screenshots

|                Goals & Milestones                |                   Area Overview                   |                      Mobile Support                       |
| :----------------------------------------------: | :-----------------------------------------------: | :-------------------------------------------------------: |
| ![Goals](docs/screenshots/secondbrain-goals.png) | ![Area](docs/screenshots/secondbrain-area-en.png) | ![Mobile](docs/screenshots/secondbrain-people-mobile.png) |

## Highlights

- **Home Dashboard**: Quick capture with live NLP chips, My Day with daily progress & gentle workload hint, today's daily note preview, Inbox (with batch processing), Active projects, Upcoming tasks, Contact reminders, and Recent notes. Configurable section visibility and order.
- **Tasks**: My Day, Upcoming, Inbox, Undated, Someday / Maybe, All open, and Recently completed. Switch between Board and Calendar (**Month & Week** views), drag to reschedule or manually reorder, multi-dimensional filters (priority, project, area, tag, blocked, reminder), sorting, and **saved custom views**.
- **In-Place Editing & Subtasks**: Double-click or press `E` on any task to rename it, edit dates/priority/recurrence/reminder/project, and manage or add subtasks without leaving the dashboard. Expand/collapse subtask trees inline.
- **Todoist-Style Quick Capture**: Type `Weekly report every Friday 4pm !high #Launch` in the top bar or modal to extract due dates, reminders, recurrence, priority, and `#Project` routing (with inline `#` autocomplete). Click any preview chip to dismiss false positives.
- **Projects, Goals, Areas, Resources, People**: Kanban, List, and interactive drag-to-resize Timeline views; Goals with milestones & project rollups; People CRM with birthdays and contact cadence reminders; full Archive and Restore.
- **Reviews (Weekly, Monthly, Yearly)**: Interactive checklists, period history navigation (including past weeks), completion bar charts, stalled project detection, and **inline quick-handling drawers** for Inbox and Overdue tasks.
- **Focus Timer (Pomodoro)**: Start a focus session on any task with a persistent dashboard banner and live status bar countdown.
- **Keyboard-First & Quick Jump**: Press `Q`/`N` to capture, `/` to search, `1–9` to switch pages, `G` for fuzzy Quick Jump, `E/T/D/P/M` on focused tasks, `Ctrl/Cmd+Z` for **multi-step undo**, and `?` for the shortcut guide.
- **Obsidian Native Integrations**:
  - Live `secondbrain` Markdown code blocks (`today`, `inbox`, `upcoming`, `projects`, `project: Name`, `stats`)
  - Optional contextual progress header at the top of project, goal, area, resource, and person notes
  - Guided Setup Wizard with existing PARA folder auto-detection & vault path autocomplete in Settings
  - Obsidian Bases `.base` view generator, Web Clipper template export, Daily Notes / Periodic Notes / Templater integration, `obsidian://secondbrain` URI capture, and standard `.ics` calendar export
- **Performance & Accessibility**: Cross-session IndexedDB task cache, paginated rendering for 10,000+ note vaults, WCAG 2.1 AA audited with `axe-core` in both light and dark themes.

## Installation

### Option 1: Install via BRAT (Recommended)

1. Install and enable **[BRAT](https://github.com/TfTHacker/obsidian42-brat)** from Obsidian Community Plugins.
2. Open BRAT settings and click **Add Beta plugin**.
3. Enter `tianyaxiang/obsidian-secondbrain` and click **Add Plugin**.
4. Go to **Settings → Community plugins** and enable **SecondBrain**.

### Option 2: Manual Installation (GitHub Releases)

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/tianyaxiang/obsidian-secondbrain/releases/latest).
2. Copy them into `<your-vault>/.obsidian/plugins/neurapress-secondbrain/`.
3. Reload Obsidian and enable **SecondBrain** in **Settings → Community plugins**.

### Option 3: Build from Source

```bash
git clone https://github.com/tianyaxiang/obsidian-secondbrain.git
cd obsidian-secondbrain
pnpm install
pnpm build
pnpm deploy:vault "<path-to-your-vault>" --enable
```

## Code Block Embeds

Embed live SecondBrain widgets in any daily note or MOC:

````markdown
```secondbrain
today
```

```secondbrain
project: Launch 2.0
limit: 10
```
````

Supported views: `today`, `inbox`, `upcoming`, `projects`, `project: <name>`, `stats`.

## Development

Requires Node.js 20.15+ and `pnpm`.

```bash
pnpm install
pnpm dev            # watch TypeScript and modular CSS in src/styles/
pnpm test           # unit, service, and headless browser tests
pnpm lint           # Obsidian community review rules (eslint-plugin-obsidianmd)
pnpm format:check   # Prettier formatting check
pnpm build          # type-check + bundle main.js and styles.css
pnpm check          # release readiness check
```

## Contributing

Bug reports, feature requests, and pull requests are welcome via [GitHub Issues](https://github.com/tianyaxiang/obsidian-secondbrain/issues):

1. Fork the repository and create a feature branch (`git checkout -b feat/your-feature`).
2. Ensure `pnpm test`, `pnpm lint`, `pnpm format:check`, and `pnpm build` pass before opening a PR.
3. Keep `src/i18n/en.ts` and `src/i18n/zh.ts` keys in sync when adding UI copy.

## License

Released under the [MIT License](LICENSE).
