import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { projectDir } from './load.mjs';

/** A Chromium browser for real-DOM checks: SECONDBRAIN_BROWSER, or Chrome/Edge in the usual places of each system. */
export const browser = [
  process.env.SECONDBRAIN_BROWSER,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge',
  // Edge ships with Windows 10/11.
  ...['PROGRAMFILES(X86)', 'PROGRAMFILES', 'LOCALAPPDATA'].flatMap((variable) =>
    process.env[variable]
      ? [
          join(process.env[variable], 'Microsoft/Edge/Application/msedge.exe'),
          join(process.env[variable], 'Google/Chrome/Application/chrome.exe'),
        ]
      : [],
  ),
].find((candidate) => candidate && existsSync(candidate));

// The DOM helpers Obsidian adds to every element.
export const OBSIDIAN_DOM = `
const proto = HTMLElement.prototype;
proto.createEl = function (tag, info = {}) {
  if (typeof info === 'string') info = { cls: info };
  const element = document.createElement(tag);
  if (info.cls) element.className = Array.isArray(info.cls) ? info.cls.join(' ') : info.cls;
  if (info.text !== undefined) element.textContent = info.text;
  if (info.type) element.setAttribute('type', info.type);
  if (info.href) element.setAttribute('href', info.href);
  for (const [key, value] of Object.entries(info.attr || {})) element.setAttribute(key, value);
  this.appendChild(element);
  return element;
};
proto.createDiv = function (info) { return this.createEl('div', info); };
proto.createSpan = function (info) { return this.createEl('span', info); };
proto.setText = function (text) { this.textContent = text; };
proto.setAttr = function (key, value) { this.setAttribute(key, value); };
proto.addClass = function (...classes) { this.classList.add(...classes); };
proto.removeClass = function (...classes) { this.classList.remove(...classes); };
proto.toggleClass = function (cls, value) { this.classList.toggle(cls, value); };
proto.empty = function () { this.replaceChildren(); };
proto.toggle = function (show) { this.style.display = show ? '' : 'none'; };
proto.isShown = function () { return true; };
for (const name of ['createEl', 'createDiv', 'createSpan']) DocumentFragment.prototype[name] = proto[name];
// The window and document of a node, and of an event: the one it was made for, or else the main window, as Obsidian
// does; a menu shown at an event opens in that window.
Object.defineProperty(Node.prototype, 'win', { get() { return this.ownerDocument?.defaultView ?? window; } });
Object.defineProperty(Node.prototype, 'doc', { get() { return this.ownerDocument ?? document; } });
Object.defineProperty(UIEvent.prototype, 'win', { get() { return this.view ?? window; } });
window.createDiv = info => document.createElement('div').createDiv(info);
window.createFragment = callback => {
  const fragment = document.createDocumentFragment();
  if (callback) callback(fragment);
  return fragment;
};`;

// How a scenario hands back its result and asks for screenshots: sbReport and sbScreenshot are bindings of the
// DevTools protocol, and a screenshot's promise settles once the runner has saved it.
const BRIDGE = `
window.report = value => sbReport(JSON.stringify(value));
window.screenshot = (name, element) => new Promise(resolve => {
  window.screenshotTaken = resolve;
  const box = element && element.getBoundingClientRect();
  const clip = box && { x: box.left + scrollX, y: box.top + scrollY, width: box.width, height: box.height };
  sbScreenshot(JSON.stringify({ name, clip }));
});`;

/** The page size the scenarios run at, and the smallest size of a screenshot of the whole page. */
const VIEWPORT = { width: 1200, height: 900 };
const TIMEOUT = 60000;

/**
 * Bundle a scenario module with the real plugin sources, run it in headless Chromium and return what it reported
 * through `report(value)`. With a `screenshots` folder, each `screenshot(name, element?)` of the scenario saves the
 * page, or that element of it, as `<scenario>-<number>-<name>.png` there. Each run has its own browser profile, so
 * scenarios can run side by side.
 */
export async function runInBrowser(entry, { screenshots } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'secondbrain-browser-'));
  try {
    const page = join(dir, 'index.html');
    writeFileSync(page, await testPage(entry));
    const chrome = spawn(
      browser,
      [
        '--headless',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--hide-scrollbars',
        '--remote-debugging-pipe',
        // Ubuntu 24.04 runners refuse Chrome's sandbox; the page is the test's own.
        ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
        `--user-data-dir=${join(dir, 'profile')}`,
        'about:blank',
      ],
      // The protocol runs over the pipes at descriptors 3 and 4.
      { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] },
    );
    const devtools = connect(chrome);
    try {
      const scenario = basename(entry).split('.')[0];
      let count = 0;
      return await run(devtools, pathToFileURL(page).href, async ({ name, clip }, send) => {
        if (!screenshots) return;
        const { cssContentSize } = await send('Page.getLayoutMetrics');
        const { data } = await send('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, ...cssContentSize, ...clip, scale: 1 },
        });
        count++;
        const file = `${scenario}-${String(count).padStart(2, '0')}-${name.replace(/[^\p{L}\p{N}_-]+/gu, '-')}.png`;
        writeFileSync(join(screenshots, file), Buffer.from(data, 'base64'));
      });
    } finally {
      await close(chrome, devtools);
    }
  } finally {
    // Windows can hold the profile a moment after the browser quits; a leftover temporary folder does no harm.
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    } catch {
      // Left for the system to clear.
    }
  }
}

/** The page of a scenario: the theme, Obsidian's DOM helpers, the plugin's styles and the bundled scenario. */
async function testPage(entry) {
  const shim = join(projectDir, 'tests', 'helpers', 'obsidianShim.mjs');
  const { outputFiles } = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    write: false,
    plugins: [
      {
        name: 'obsidian',
        setup: (bundler) => bundler.onResolve({ filter: /^obsidian$/ }, () => ({ path: shim })),
      },
    ],
  });
  const theme = readFileSync(join(projectDir, 'tests', 'helpers', 'obsidianTheme.css'), 'utf8');
  const styles = readFileSync(join(projectDir, 'styles.css'), 'utf8');
  return (
    `<!DOCTYPE html><meta charset="UTF-8"><style>${theme}${styles}</style>` +
    `<body><script>${OBSIDIAN_DOM}${BRIDGE}</script>` +
    `<script type="module">${outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script></body>`
  );
}

/**
 * The DevTools protocol over the browser's pipes: `send` runs a command, and `events` emits the protocol's events by
 * name. Messages end with a NUL byte; commands still waiting fail when the browser quits.
 */
function connect(chrome) {
  const events = new EventEmitter();
  const waiting = new Map();
  let lastId = 0;
  let received = Buffer.alloc(0);
  let log = '';
  chrome.stdio[2].on('data', (chunk) => (log = (log + chunk).slice(-2000)));
  chrome.stdio[3].on('error', () => {});
  chrome.stdio[4].on('data', (chunk) => {
    received = Buffer.concat([received, chunk]);
    for (let end = received.indexOf(0); end >= 0; end = received.indexOf(0)) {
      const message = JSON.parse(received.subarray(0, end).toString('utf8'));
      received = received.subarray(end + 1);
      const command = waiting.get(message.id);
      waiting.delete(message.id);
      if (!command) events.emit(message.method, message.params, message.sessionId);
      else if (message.error)
        command.reject(new Error(`${command.method}: ${message.error.message}`));
      else command.resolve(message.result);
    }
  });
  let quit = null;
  const fail = (error) => {
    quit = error;
    for (const command of waiting.values()) command.reject(error);
    waiting.clear();
    events.emit('quit', error);
  };
  chrome.once('error', fail);
  chrome.once('exit', (code) => fail(new Error(`The browser quit (${code}): ${log}`)));
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      if (quit) return reject(quit);
      const id = ++lastId;
      waiting.set(id, { method, resolve, reject });
      chrome.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });
  return { send, events };
}

/** Open the page in a new tab and wait for its report, saving the screenshots it asks for on the way. */
async function run({ send, events }, url, save) {
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error(`The page reported nothing within ${TIMEOUT / 1000} seconds`)),
        TIMEOUT,
      );
      events.once('quit', reject);
      let session;
      const page = (method, params) => send(method, params, session);
      events.on('Runtime.bindingCalled', ({ name, payload }, sessionId) => {
        if (sessionId !== session) return;
        if (name === 'sbReport') resolve(JSON.parse(payload));
        else
          save(JSON.parse(payload), page)
            .then(() => page('Runtime.evaluate', { expression: 'screenshotTaken()' }))
            .catch(reject);
      });
      (async () => {
        const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
        ({ sessionId: session } = await send('Target.attachToTarget', { targetId, flatten: true }));
        await page('Emulation.setDeviceMetricsOverride', {
          ...VIEWPORT,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await page('Runtime.enable');
        await page('Runtime.addBinding', { name: 'sbReport' });
        await page('Runtime.addBinding', { name: 'sbScreenshot' });
        await page('Page.navigate', { url });
      })().catch(reject);
    });
  } finally {
    clearTimeout(timer);
  }
}

/** Ask the browser to close and wait until it has; one that does not within five seconds is killed. */
async function close(chrome, { send }) {
  if (!chrome.pid || chrome.exitCode !== null || chrome.signalCode !== null) return;
  const exited = new Promise((resolve) => chrome.once('exit', resolve));
  send('Browser.close').catch(() => {});
  const timer = setTimeout(() => chrome.kill(), 5000);
  await exited;
  clearTimeout(timer);
}
