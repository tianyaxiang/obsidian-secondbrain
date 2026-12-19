// What every browser scenario needs: the real dashboard on a sample vault, DOM helpers, and a report of the result.
import { createFakeApp } from '../helpers/fakeObsidian.mjs';
import { createSecondBrain } from '../../src/brain';
import { defaultSettings } from '../../src/settings';
import { Workflows } from '../../src/workflows';
import { DashboardView } from '../../src/views/DashboardView';
import { createPages } from '../../src/views/pages';

const errors = [];
window.addEventListener('error', (event) => errors.push(event.message));
window.addEventListener('unhandledrejection', (event) => errors.push(String(event.reason)));
console.error = (...messages) => errors.push(messages.map(String).join(' '));

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Save a screenshot of the page, or of one element of it, when the run keeps screenshots: the second one of the
 * tasks scenario named `calendar` is `tasks-02-calendar.png`.
 */
export const screenshot = (name, element) => window.screenshot(name, element);

export const project = (status, tasks = '', properties = '') =>
  `---\nstatus: ${status}\n${properties}---\n## 任务\n\n${tasks}`;

/** The dashboard on a vault of these files, on Tuesday 2026-10-27 at 9:00. */
export async function openDashboard(files = {}) {
  const fake = createFakeApp(files);
  await fake.seed();
  const opened = [];
  // The line each note was opened at, if any.
  const openedLines = [];
  fake.app.workspace = {
    on: () => ({}),
    getLeavesOfType: () => [],
    getLeaf: () => ({
      openFile: async (file, state) => {
        opened.push(file.path);
        openedLines.push(state?.eState?.line);
      },
    }),
    openLinkText: async (link) => opened.push(`link:${link}`),
    revealLeaf: () => {},
    requestSaveLayout: () => {},
  };
  const settings = defaultSettings('zh');
  const brain = createSecondBrain(fake.app, () => settings, {
    clock: () => new Date(2026, 9, 27, 9),
  });
  let view;
  const workflows = new Workflows(fake.app, brain, {
    open: async (page, state) => view.show(page, state),
  });
  // Like a tab of Obsidian: the view gets each state, and a move it reports goes into the tab's history.
  const history = [];
  const leaf = {
    app: fake.app,
    async setViewState(viewState) {
      const before = view.getState();
      const result = { history: false };
      await view.setState(viewState.state, result);
      if (result.history) history.push(before);
    },
  };
  view = new DashboardView(leaf, brain, workflows, createPages());
  document.body.appendChild(view.containerEl);
  await view.onOpen();
  await wait(100);
  /** Show a page and let it render. */
  const show = async (page, state) => {
    view.show(page, state);
    await wait(100);
  };
  /** Obsidian's Back: the tab gives the view the state before the last move. */
  const back = async () => {
    await view.setState(history.pop(), { history: false });
    await wait(100);
  };
  return { fake, settings, brain, workflows, view, opened, openedLines, show, history, back };
}

/** The first text of each element, e.g. section titles without their counts. */
export const texts = (selector, root = document) =>
  [...root.querySelectorAll(selector)].map((element) => element.firstChild.textContent.trim());
export const contents = (selector, root = document) =>
  [...root.querySelectorAll(selector)].map((element) => element.textContent);
export const namedButton = (root, name) =>
  [...root.querySelectorAll('button')].find(
    (button) => button.getAttribute('aria-label') === name || button.textContent === name,
  );
export const taskRow = (description, root = document) =>
  [...root.querySelectorAll('.sb-task')].find(
    (row) => row.querySelector('.sb-task-text').textContent === description,
  );
export const input = (element, value) => {
  element.value = value;
  element.dispatchEvent(new Event('input'));
};
/** The input or dropdown of a dialog row, by its name. */
export const field = (name) =>
  [...document.querySelectorAll('.test-modal .setting-item')]
    .find((row) => row.querySelector('.setting-item-name').textContent === name)
    .querySelector('input,select');
export const choose = (name, value) => {
  const select = field(name);
  select.value = value;
  select.dispatchEvent(new Event('change'));
};
export const dialog = () => document.querySelector('.test-modal');
/** Drag events sharing one data transfer, as one drag does. */
export function dragger() {
  const transfer = new DataTransfer();
  return {
    transfer,
    fire: (target, type) =>
      target.dispatchEvent(
        new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }),
      ),
  };
}

/**
 * Run the scenario, which records what it finds in `result`, and report it with the notices shown and the errors
 * the page logged. When a step fails, what was found before it is reported too, to see where it stopped.
 */
export async function scenario(body) {
  const result = {};
  try {
    await body(result);
    report({ ...result, notices: window.notices ?? [], errors });
  } catch (error) {
    report({ ...result, error: [String((error && error.stack) || error), ...errors].join('\n') });
  }
}
