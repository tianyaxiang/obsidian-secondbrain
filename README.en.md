# SecondBrain for Obsidian

A PARA-based Second Brain system for Obsidian inspired by Thomas Frank's **Ultimate Brain** and Tiago Forte's **Building a Second Brain**.

Everything is stored as plain Markdown notes, YAML properties, and standard [Obsidian Tasks](https://github.com/obsidian-tasks-group/obsidian-tasks) syntax. No proprietary database or vendor lock-in—your vault remains completely readable even if you disable the plugin.

[中文文档](README.md)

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

## License

MIT
