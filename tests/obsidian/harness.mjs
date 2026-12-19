// Runs checks inside a real Obsidian: a separate copy with its own temporary profile opens a test vault with the built
// plugin, and the DevTools protocol drives it, as tests/helpers/browser.mjs drives Chrome. The Obsidian in use is
// not touched: the copy has its own settings folder and its own vault.
import { spawn } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { projectDir } from '../helpers/load.mjs';

const PLUGIN_ID = 'neurapress-secondbrain';

/** The Obsidian program: OBSIDIAN_APP, or where the installer puts it on each system. */
export const obsidianApp = [
  process.env.OBSIDIAN_APP,
  '/Applications/Obsidian.app/Contents/MacOS/Obsidian',
  ...['LOCALAPPDATA', 'PROGRAMFILES'].flatMap((variable) =>
    process.env[variable]
      ? [
          join(process.env[variable], 'Programs', 'Obsidian', 'Obsidian.exe'),
          join(process.env[variable], 'Obsidian', 'Obsidian.exe'),
        ]
      : [],
  ),
  '/usr/bin/obsidian',
  '/opt/Obsidian/obsidian',
].find((candidate) => candidate && existsSync(candidate));

/** Obsidian's own settings folder, where it keeps the app updates it downloaded. */
function obsidianConfig() {
  if (process.platform === 'darwin')
    return join(homedir(), 'Library', 'Application Support', 'obsidian');
  if (process.platform === 'win32') return join(process.env.APPDATA ?? '', 'obsidian');
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'obsidian');
}

/** The newest app update the user's Obsidian downloaded, so the copy runs the same version. */
function latestAppPackage() {
  const folder = obsidianConfig();
  if (!existsSync(folder)) return null;
  const version = (name) => name.match(/\d+/g).map(Number);
  const newer = (a, b) => {
    const [x, y] = [version(a), version(b)];
    for (let index = 0; index < Math.max(x.length, y.length); index++)
      if ((x[index] ?? 0) !== (y[index] ?? 0)) return (x[index] ?? 0) - (y[index] ?? 0);
    return 0;
  };
  const [latest] = readdirSync(folder)
    .filter((name) => /^obsidian-[\d.]+\.asar$/.test(name))
    .sort((a, b) => newer(b, a));
  return latest ? join(folder, latest) : null;
}

/** A test vault with the built plugin turned on, and an Obsidian profile that opens it. */
function prepare(files, pluginData) {
  const root = mkdtempSync(join(tmpdir(), 'secondbrain-obsidian-'));
  // The window's title shows the vault's name, which tells the copy from the Obsidian in use.
  const vault = join(root, 'SecondBrain-test');
  const profile = join(root, 'profile');
  const plugin = join(vault, '.obsidian', 'plugins', PLUGIN_ID);
  mkdirSync(plugin, { recursive: true });
  mkdirSync(profile, { recursive: true });
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(vault, path)), { recursive: true });
    writeFileSync(join(vault, path), content, 'utf8');
  }
  for (const file of ['main.js', 'manifest.json', 'styles.css'])
    copyFileSync(join(projectDir, file), join(plugin, file));
  writeFileSync(join(plugin, 'data.json'), JSON.stringify(pluginData), 'utf8');
  writeFileSync(
    join(vault, '.obsidian', 'community-plugins.json'),
    JSON.stringify([PLUGIN_ID]),
    'utf8',
  );
  const app = latestAppPackage();
  if (app) copyFileSync(app, join(profile, app.slice(dirname(app).length + 1)));
  writeFileSync(
    join(profile, 'obsidian.json'),
    JSON.stringify({ vaults: { '5ec0d0b1a1e2f3a4': { path: vault, ts: Date.now(), open: true } } }),
    'utf8',
  );
  return { root, vault, profile };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Wait until `check` gives something, at most `timeout` ms. */
async function until(check, timeout, what) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await sleep(250);
  }
}

/** The DevTools protocol over the window's WebSocket. */
async function connect(port) {
  const page = await until(
    async () => {
      try {
        const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        return targets.find((target) => target.type === 'page' && /index\.html/.test(target.url));
      } catch {
        return null;
      }
    },
    60000,
    "Obsidian's window",
  );
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let lastId = 0;
  const waiting = new Map();
  const listeners = new Set();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method) for (const listener of listeners) listener(message);
    const command = waiting.get(message.id);
    if (!command) return;
    waiting.delete(message.id);
    if (message.error) command.reject(new Error(`${command.method}: ${message.error.message}`));
    else command.resolve(message.result);
  });
  // Commands left without an answer when the window goes, e.g. when Obsidian quits or crashes, fail instead of waiting.
  socket.addEventListener('close', () => {
    for (const command of waiting.values())
      command.reject(new Error(`${command.method}: the window closed`));
    waiting.clear();
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      if (socket.readyState !== WebSocket.OPEN)
        return reject(new Error(`${method}: the window closed`));
      const id = ++lastId;
      waiting.set(id, { method, resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  /** Run a function of the page, given as source, and return its result. */
  const evaluate = async (source) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression: `(${source})()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails)
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  /** The next event of the method, or null when none comes in time. */
  const next = (method, timeout) =>
    new Promise((resolve) => {
      const listener = (message) => {
        if (message.method !== method) return;
        done(message.params);
      };
      const timer = setTimeout(() => done(null), timeout);
      const done = (params) => {
        clearTimeout(timer);
        listeners.delete(listener);
        resolve(params);
      };
      listeners.add(listener);
    });
  /** Every event of the method until the returned function is called, e.g. the frames of a screencast. */
  const on = (method, handle) => {
    const listener = (message) => {
      if (message.method === method) handle(message.params);
    };
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return { send, evaluate, next, on, close: () => socket.close() };
}

/**
 * Drag with the mouse from one point of the window to another, as input of the browser and not events made by a
 * script: pointer handlers see it as a person's drag. A drag the page starts (HTML drag and drop) is caught before it
 * becomes the system's, which would hold the mouse until a real one moves, and is dropped at the end; with `hold`, it
 * stays over the end up to that many milliseconds first, e.g. at the edge of a board that scrolls while something is
 * dragged there, or less once `until`, a function of the page given as source, returns true.
 */
export async function drag(devtools, [fromX, fromY], [toX, toY], { hold = 0, until: ready } = {}) {
  const mouse = (type, x, y, buttons) =>
    devtools.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: 'left',
      buttons,
      clickCount: 1,
    });
  await devtools.send('Input.setInterceptDrags', { enabled: true });
  try {
    const started = devtools.next('Input.dragIntercepted', 1000);
    await mouse('mouseMoved', fromX, fromY, 0);
    await mouse('mousePressed', fromX, fromY, 1);
    const moves = 10;
    for (let index = 1; index <= moves; index++)
      await mouse(
        'mouseMoved',
        fromX + ((toX - fromX) * index) / moves,
        fromY + ((toY - fromY) * index) / moves,
        1,
      );
    const dragged = await started;
    const over = (type) =>
      devtools.send('Input.dispatchDragEvent', { type, x: toX, y: toY, data: dragged.data });
    if (dragged) {
      await over('dragEnter');
      // Held at most `hold` ms, or until the page says the end is ready, e.g. a column scrolled under the pointer.
      for (const end = Date.now() + hold; Date.now() < end; await sleep(50)) {
        await over('dragOver');
        if (ready && (await devtools.evaluate(ready))) break;
      }
      await over('dragOver');
      await over('drop');
    }
    await mouse('mouseReleased', toX, toY, 0);
    return dragged ? 'dropped' : 'released';
  } finally {
    await devtools.send('Input.setInterceptDrags', { enabled: false });
  }
}

/**
 * Press Tab as a person does, up to `presses` times, and note at each stop what a screen reader is told about the
 * focused element: its role and name from the browser's accessibility tree, with where it is and whether its focus can
 * be seen. Stops early when the focus leaves the element `within` names (a CSS selector) or stays put.
 */
export async function tabWalk(devtools, within, presses) {
  await devtools.send('DOM.enable');
  await devtools.send('Accessibility.enable');
  const stops = [];
  for (let index = 0; index < presses; index++) {
    for (const type of ['rawKeyDown', 'keyUp'])
      await devtools.send('Input.dispatchKeyEvent', {
        type,
        key: 'Tab',
        code: 'Tab',
        windowsVirtualKeyCode: 9,
        nativeVirtualKeyCode: 9,
      });
    await sleep(60);
    const { result } = await devtools.send('Runtime.evaluate', {
      expression: `(() => {
        const element = document.activeElement;
        return element && element.closest(${JSON.stringify(within)}) ? element : null;
      })()`,
    });
    if (!result.objectId) break;
    const { node } = await devtools.send('DOM.describeNode', { objectId: result.objectId });
    const { nodes } = await devtools.send('Accessibility.getPartialAXTree', {
      backendNodeId: node.backendNodeId,
      fetchRelatives: false,
    });
    const ax = nodes.find((item) => item.backendDOMNodeId === node.backendNodeId) ?? nodes[0];
    const { result: seen } = await devtools.send('Runtime.callFunctionOn', {
      objectId: result.objectId,
      returnByValue: true,
      functionDeclaration: `function () {
        const style = getComputedStyle(this);
        const box = this.getBoundingClientRect();
        const ring = (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none';
        return {
          tag: this.tagName.toLowerCase(),
          className: String(this.className).slice(0, 60),
          ring,
          top: Math.round(box.top),
          left: Math.round(box.left),
          shown: box.width > 0 && box.height > 0,
        };
      }`,
    });
    await devtools.send('Runtime.releaseObject', { objectId: result.objectId });
    const stop = { role: ax?.role?.value ?? '', name: ax?.name?.value ?? '', ...seen.value };
    const last = stops.at(-1);
    if (
      last &&
      last.tag === stop.tag &&
      last.className === stop.className &&
      last.name === stop.name &&
      last.top === stop.top &&
      last.left === stop.left
    )
      break;
    stops.push(stop);
  }
  return stops;
}

/** Start the copy of Obsidian with the profile, and connect once its vault has loaded and the plugin runs. */
async function launch(profile, helpers) {
  rmSync(join(profile, 'DevToolsActivePort'), { force: true });
  const started = Date.now();
  const child = spawn(obsidianApp, [`--user-data-dir=${profile}`, '--remote-debugging-port=0'], {
    stdio: 'ignore',
  });
  try {
    // Chromium writes the port it chose into the profile.
    const port = await until(
      () => {
        const file = join(profile, 'DevToolsActivePort');
        return existsSync(file) ? Number(readFileSync(file, 'utf8').split('\n')[0]) : null;
      },
      60000,
      'the debugging port',
    );
    const devtools = await connect(port);
    // The window keeps the focus as far as the page can tell, without taking it from the apps in use: menus close
    // when their window loses the focus.
    await devtools.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await devtools.evaluate(helpers);
    await devtools.evaluate(`async () => {
      await sbt.until(() => window.app?.workspace?.layoutReady, 60000, 'the vault');
      // A vault with plugins opened for the first time asks whether to trust its author.
      await sbt.trustPlugins('${PLUGIN_ID}');
      return true;
    }`);
    return { child, devtools, startup: Date.now() - started };
  } catch (error) {
    child.kill();
    throw error;
  }
}

/**
 * Quit the copy as its Quit menu does, so it saves and closes cleanly: killed by a signal, it crashes on the way out,
 * and macOS reports the crash as Obsidian quitting unexpectedly. The signal is kept for a copy that does not quit.
 */
async function quit({ child, devtools }) {
  const exited =
    child.exitCode === null && child.signalCode === null
      ? new Promise((resolve) => child.once('exit', () => resolve(true)))
      : Promise.resolve(true);
  try {
    await devtools.evaluate(`() => {
      setTimeout(() => require('electron').remote.app.quit());
      return true;
    }`);
  } catch {
    // The window is gone already; the signal below ends the copy.
  }
  devtools.close();
  if (await Promise.race([exited, sleep(10000)])) return;
  child.kill();
  await Promise.race([exited, sleep(5000)]);
}

/**
 * After a step that reloads the window, e.g. to emulate a phone: wait for the new page, give it the helpers and wait
 * for the vault and the plugin again.
 */
async function afterReload(devtools, helpers) {
  await until(
    async () => {
      try {
        return await devtools.evaluate(
          `() => typeof window.sbt === 'undefined' && document.readyState === 'complete'`,
        );
      } catch {
        // The old page is going away.
        return false;
      }
    },
    60000,
    'the window to reload',
  );
  await devtools.evaluate(helpers);
  await devtools.evaluate(`async () => {
    await sbt.until(
      () => window.app?.workspace?.layoutReady && app.plugins.plugins['${PLUGIN_ID}']?._loaded,
      60000,
      'the vault',
    );
    return true;
  }`);
}

/**
 * Run steps in Obsidian's window, with `capture` after each one when screenshots are kept. A step with `reloads` is
 * followed by waiting for the window to load again; one with `input` is given the result of `run` to act on the
 * window from outside, and `check` then gives the step's result.
 */
async function runSteps(devtools, steps, results, capture, prefix = '', helpers = '') {
  for (const step of steps) {
    const name = prefix + step.name;
    try {
      let value = await devtools.evaluate(step.run);
      if (step.reloads) await afterReload(devtools, helpers);
      // Input from outside the page, e.g. a drag between the points the step found, and then the step's check.
      if (step.input) await step.input(devtools, value);
      if (step.check) value = await devtools.evaluate(step.check);
      results.push({ name, ok: true, value });
    } catch (error) {
      results.push({ name, ok: false, value: String(error.message ?? error) });
    }
    await capture?.(devtools, name);
  }
}

/**
 * Save a screenshot of Obsidian's window after each step, numbered in order, in a folder holding only this run's;
 * other windows on screen, e.g. the settings of Obsidian 1.14, follow as `-2`, `-3`.
 */
function screenshotsIn(folder) {
  if (!folder) return null;
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  let taken = 0;
  return async (devtools, name) => {
    const { data } = await devtools.send('Page.captureScreenshot', { format: 'png' });
    const file = `${String(++taken).padStart(2, '0')}-${name.replace(/[^\p{L}\p{N}_-]+/gu, '-')}`;
    writeFileSync(join(folder, `${file}.png`), Buffer.from(data, 'base64'));
    const others = await devtools
      .evaluate(
        `async () => {
          const remote = window.electron?.remote;
          if (!remote) return [];
          const current = remote.getCurrentWindow().id;
          const windows = remote.BrowserWindow.getAllWindows().filter((other) => other.id !== current && other.isVisible());
          return Promise.all(windows.map(async (other) => (await other.webContents.capturePage()).toDataURL()));
        }`,
      )
      .catch(() => []);
    others.forEach((url, index) =>
      writeFileSync(
        join(folder, `${file}-${index + 2}.png`),
        Buffer.from(url.split(',')[1], 'base64'),
      ),
    );
  };
}

/**
 * Open a test vault in a separate Obsidian and run the steps of a scenario in it: each step is a function run in
 * Obsidian's window, given as source, with the helpers of `helpers` as `window.sbt`. With `afterRestart`, Obsidian
 * then quits and starts again with the same profile and vault, e.g. to see what the plugin kept, and runs those
 * steps too. Returns each step's result.
 */
export async function runInObsidian({
  files,
  pluginData,
  helpers,
  steps,
  afterRestart,
  screenshots,
}) {
  if (!obsidianApp) throw new Error('Obsidian not found; set OBSIDIAN_APP to its program');
  const { root, profile } = prepare(files, pluginData);
  const capture = screenshotsIn(screenshots);
  const results = [];
  let running = null;
  try {
    running = await launch(profile, helpers);
    results.push({ name: 'startup', ok: true, value: `${running.startup} ms` });
    await runSteps(running.devtools, steps, results, capture, '', helpers);
    if (afterRestart) {
      await quit(running);
      running = await launch(profile, helpers);
      results.push({ name: 'restart:startup', ok: true, value: `${running.startup} ms` });
      await runSteps(running.devtools, afterRestart, results, capture, 'restart:', helpers);
    }
    return results;
  } finally {
    if (running) await quit(running);
    await sleep(500);
    try {
      rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    } catch {
      // Windows may hold the profile a moment longer; a temporary folder left behind does no harm.
    }
  }
}
