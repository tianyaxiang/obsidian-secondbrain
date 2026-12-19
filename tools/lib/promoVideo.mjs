// The promotional video of `pnpm video`: scenes on the demo vault, each with its narration, played in a copy of
// Obsidian with real input, a visible pointer and subtitles, then encoded there with the narration as an MP4.

/** The voice of Edge's read-aloud that narrates, and how fast. */
export const VOICE = 'zh-CN-XiaoxiaoNeural';
export const RATE = '+6%';
/** The window's size in CSS pixels: 16:9, recorded at 1920×1080. */
export const WINDOW = [1440, 810];
export const FRAME = [1920, 1080];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);

/**
 * The video's time from the recording's: stretches where nothing is said, e.g. Obsidian busy drawing a page on a
 * loaded machine, are squeezed to at most `keep` seconds each. Returns the pieces, each a stretch of the recording
 * and where it goes in the video, the video's length, and `at(time)`, the video's time of a moment recorded.
 */
export function timeline(start, end, squeezes) {
  const cuts = squeezes
    .map(({ from, to, keep }) => ({ from: Math.max(from, start), to: Math.min(to, end), keep }))
    .filter(({ from, to, keep }) => to - from > keep)
    .sort((a, b) => a.from - b.from);
  const pieces = [];
  let source = start;
  let video = 0;
  for (const cut of cuts) {
    if (cut.from < source) continue;
    pieces.push({ from: source, to: cut.from, at: video, length: cut.from - source });
    video += cut.from - source;
    pieces.push({ from: cut.from, to: cut.to, at: video, length: cut.keep });
    video += cut.keep;
    source = cut.to;
  }
  pieces.push({ from: source, to: end, at: video, length: end - source });
  video += end - source;
  const at = (time) => {
    const piece = pieces.find((item) => time < item.to) ?? pieces.at(-1);
    const share =
      piece.to > piece.from ? (Math.min(time, piece.to) - piece.from) / (piece.to - piece.from) : 0;
    return piece.at + Math.max(0, share) * piece.length;
  };
  return { pieces, length: video, at };
}

/** The pointer and keyboard of the video: real input of the browser, moved and typed at a person's pace. */
export function hands(devtools) {
  let at = [WINDOW[0] / 2, WINDOW[1] / 2];
  const mouse = (type, [x, y], buttons = 0) =>
    devtools.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: type === 'mouseMoved' ? 'none' : 'left',
      buttons,
      clickCount: 1,
    });
  const path = async (to, ms, each) => {
    const from = at;
    const steps = Math.max(1, Math.round(ms / 16));
    for (let index = 1; index <= steps; index++) {
      const k = ease(index / steps);
      at = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
      await each(at);
      await sleep(16);
    }
  };
  return {
    move: (to, ms = 700) => path(to, ms, (point) => mouse('mouseMoved', point)),
    async click(to, ms = 700) {
      await this.move(to, ms);
      await sleep(150);
      await mouse('mousePressed', at, 1);
      await sleep(90);
      await mouse('mouseReleased', at);
    },
    async type(text, delay = 110) {
      for (const character of text) {
        await devtools.send('Input.insertText', { text: character });
        await sleep(delay);
      }
    },
    async enter() {
      for (const type of ['rawKeyDown', 'char', 'keyUp'])
        await devtools.send('Input.dispatchKeyEvent', {
          type,
          key: 'Enter',
          code: 'Enter',
          windowsVirtualKeyCode: 13,
          ...(type === 'char' ? { text: '\r' } : {}),
        });
    },
    /** Drag from where the pointer is to a point: the page's drag and drop is caught and carried along the way. */
    async drag(from, to, ms = 1100) {
      await this.move(from);
      await devtools.send('Input.setInterceptDrags', { enabled: true });
      try {
        const started = devtools.next('Input.dragIntercepted', 700);
        await mouse('mousePressed', at, 1);
        await sleep(120);
        for (let step = 1; step <= 4; step++)
          await mouse('mouseMoved', [at[0] + step * 3, at[1] + step * 2], 1);
        at = [at[0] + 12, at[1] + 8];
        const dragged = await started;
        if (!dragged) {
          // A pointer drag, e.g. of a timeline bar: carried by the mouse itself.
          await path(to, ms, (point) => mouse('mouseMoved', point, 1));
          await mouse('mouseReleased', at);
          return;
        }
        const over = (type, point) =>
          devtools.send('Input.dispatchDragEvent', {
            type,
            x: point[0],
            y: point[1],
            data: dragged.data,
          });
        await over('dragEnter', at);
        await path(to, ms, (point) => over('dragOver', point));
        await sleep(200);
        await over('drop', at);
        await mouse('mouseReleased', at);
      } finally {
        await devtools.send('Input.setInterceptDrags', { enabled: false });
      }
    },
  };
}

/** Shown on top of Obsidian while recording: the pointer, a ripple where it clicks, subtitles and full-screen cards. */
export const OVERLAY = `() => {
  if (window.sbPromo) return;
  const style = document.head.createEl('style');
  style.textContent = \`
    .sbp-root { position: fixed; inset: 0; pointer-events: none; z-index: 2147483000; font-family: "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif; }
    .sbp-pointer { position: absolute; left: 0; top: 0; width: 26px; height: 26px; transform: translate(-3px, -2px); filter: drop-shadow(0 2px 4px rgba(0,0,0,.45)); transition: opacity .3s; }
    .sbp-ripple { position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%; border: 3px solid rgba(167, 139, 250, .95); animation: sbp-ripple .55s ease-out forwards; }
    @keyframes sbp-ripple { from { transform: scale(.3); opacity: 1; } to { transform: scale(1.4); opacity: 0; } }
    .sbp-caption { position: absolute; left: 50%; bottom: 40px; max-width: 88%; white-space: nowrap; transform: translate(-50%, 12px); padding: 12px 26px; border-radius: 14px; background: rgba(12, 10, 24, .82); color: #fff; font-size: 25px; line-height: 1.5; letter-spacing: .02em; text-align: center; box-shadow: 0 10px 30px rgba(0,0,0,.35); opacity: 0; transition: opacity .35s, transform .35s; }
    .sbp-caption.is-shown { opacity: 1; transform: translate(-50%, 0); }
    .sbp-card { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px; background: radial-gradient(circle at 30% 20%, #3b2a7a 0%, #17122e 45%, #0b0a14 100%); color: #fff; opacity: 0; transition: opacity .6s; }
    .sbp-card.is-shown { opacity: 1; }
    .sbp-logo svg { width: 92px; height: 92px; color: #c4b5fd; stroke-width: 1.6; }
    .sbp-title { font-size: 64px; font-weight: 700; letter-spacing: .02em; }
    .sbp-title small { margin-left: 18px; font-size: 40px; font-weight: 500; color: #c4b5fd; }
    .sbp-tagline { font-size: 28px; color: rgba(255,255,255,.82); }
    .sbp-chips { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; max-width: 900px; margin-top: 8px; }
    .sbp-chips span { padding: 8px 18px; border-radius: 999px; background: rgba(196, 181, 253, .14); border: 1px solid rgba(196, 181, 253, .35); color: #ede9fe; font-size: 21px; }
  \`;
  const root = document.body.createDiv('sbp-root');
  const pointer = root.createDiv('sbp-pointer');
  pointer.innerHTML = '<svg viewBox="0 0 26 26"><path d="M3 2 L3 21 L8.2 16.2 L11.6 24 L15 22.6 L11.7 14.9 L18.6 14.6 Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  const place = (event) => pointer.style.setProperty('transform', 'translate(' + (event.clientX - 3) + 'px,' + (event.clientY - 2) + 'px)');
  place({ clientX: innerWidth / 2, clientY: innerHeight / 2 });
  for (const type of ['mousemove', 'dragover', 'dragenter']) document.addEventListener(type, place, true);
  document.addEventListener('mousedown', (event) => {
    const ripple = root.createDiv('sbp-ripple');
    ripple.style.left = event.clientX + 'px';
    ripple.style.top = event.clientY + 'px';
    setTimeout(() => ripple.remove(), 700);
  }, true);
  const caption = root.createDiv('sbp-caption');
  const card = root.createDiv('sbp-card');
  const logo = () => document.querySelector('.side-dock-ribbon-action[aria-label="打开第二大脑"] svg')?.cloneNode(true);
  window.sbPromo = {
    caption(text) {
      caption.setText(text);
      caption.addClass('is-shown');
    },
    hideCaption() {
      caption.removeClass('is-shown');
    },
    card(title, subtitle, tagline, chips = []) {
      card.empty();
      const icon = logo();
      if (icon) card.createDiv('sbp-logo').appendChild(icon);
      const heading = card.createDiv({ cls: 'sbp-title', text: title });
      heading.createEl('small', { text: subtitle });
      card.createDiv({ cls: 'sbp-tagline', text: tagline });
      if (chips.length) {
        const row = card.createDiv('sbp-chips');
        for (const chip of chips) row.createSpan({ text: chip });
      }
      card.addClass('is-shown');
      pointer.style.opacity = '0';
    },
    hideCard() {
      card.removeClass('is-shown');
      pointer.style.opacity = '1';
    },
    /** The middle of a page's tab in the dashboard's navigation. */
    nav(text) {
      return this.find(text, '.sb-nav [role="tab"]');
    },
    /** The middle of the first element shown with this text, brought into sight. */
    find(text, selector = 'button, [role="tab"], a, .sb-tab, .sb-card-title, .sb-task-text') {
      const view = sbt.view().contentEl;
      // A tab's or button's own label, without its count or icon.
      const label = (item) => (item.querySelector(':scope > span:not(.sb-count):not(.sb-button-icon)') ?? item).textContent.trim();
      const element = [...view.querySelectorAll(selector)].find((item) => label(item) === text && item.getClientRects().length);
      if (!element) throw new Error('nothing shows ' + text);
      element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return sbt.center(element);
    },
  };
}`;

/**
 * The scenes, in order. Each says its narration, which is also its subtitle, while `act` shows what it tells with the
 * pointer and keyboard; a scene lasts as long as its narration, and longer if showing it takes longer.
 */
export const SCENES = [
  {
    id: 'intro',
    narration: '这是 SecondBrain，Obsidian 里的第二大脑。项目、任务和笔记，在一个地方全部搞定。',
    card: ['SecondBrain', '第二大脑', '在 Obsidian 里，用 PARA 管理项目、任务和笔记'],
    subtitle: false,
  },
  {
    id: 'home',
    narration: '打开首页，我的一天、今天的日记、收件箱和进行中的项目，一眼看全。',
    async act({ page, hands }) {
      await hands.move(await page(`() => sbPromo.nav('首页')`));
      await page(`async () => {
        const scroller = sbt.view().contentEl;
        scroller.scrollTo({ top: 520, behavior: 'smooth' });
        await sbt.wait(2600);
        scroller.scrollTo({ top: 0, behavior: 'smooth' });
      }`);
    },
  },
  {
    id: 'capture',
    narration: '记录只要一句话。日期、重复和优先级，它都能听懂。',
    async act({ page, hands }) {
      await hands.click(
        await page(`() => sbt.center(sbt.view().contentEl.querySelector('.sb-capture-input'))`),
      );
      await hands.type('每周五 下午4点 写周报 !高');
      await sleep(1400);
      await hands.enter();
    },
  },
  {
    id: 'complete',
    narration: '勾选就完成；手滑了，也能一键撤销。',
    async act({ page, hands }) {
      await hands.click(
        await page(`() => {
          const box = sbt.view().contentEl.querySelector('[data-section="my-day"] .sb-task .sb-task-check');
          box.scrollIntoView({ block: 'center' });
          return sbt.center(box);
        }`),
      );
      await sleep(1300);
      await hands.click(
        await page(`async () => {
          const button = await sbt.until(() => [...document.querySelectorAll('.notice .sb-undo')].at(-1), 3000, 'the undo');
          return sbt.center(button);
        }`),
      );
    },
  },
  {
    id: 'drag',
    narration: '想改期？把任务拖到明天就行。',
    // The board of all tasks first, so the short line is said over the drag itself.
    async prepare({ page, hands }) {
      await hands.click(await page(`() => sbPromo.nav('任务')`), 500);
      await sleep(400);
      await hands.click(await page(`() => sbPromo.find('全部待办')`), 500);
      await sleep(500);
    },
    async act({ page, hands }) {
      const { from, to } = await page(`async () => {
        await sbt.until(() => sbt.page()?.querySelector('.sb-board .sb-slot[data-date]'), 5000, 'the board');
        const board = sbt.page().querySelector('.sb-board');
        board.scrollLeft = 0;
        const slots = [...board.querySelectorAll('.sb-slot')];
        const day = (offset) => window.moment().add(offset, 'day').format('YYYY-MM-DD');
        const today = slots.find((slot) => slot.dataset.date === day(0));
        const tomorrow = slots.find((slot) => slot.dataset.date === day(1));
        const row = today.querySelector('.sb-task');
        return sbt.points(row, tomorrow.querySelector('.sb-section-title') ?? tomorrow);
      }`);
      await hands.drag(from, to);
    },
  },
  {
    id: 'calendar',
    narration: '切换到日历，整个月的安排清清楚楚。',
    async act({ page, hands }) {
      await hands.click(await page(`() => sbPromo.find('日历')`));
      await sleep(900);
      await hands.move(
        await page(`async () => {
          const day = sbt.page().querySelector('.sb-calendar-day.is-today');
          day.scrollIntoView({ block: 'center', behavior: 'smooth' });
          await sbt.wait(600);
          return sbt.center(day);
        }`),
        900,
      );
    },
  },
  {
    id: 'projects',
    narration: '项目看板按状态分列；在时间线上拖一拖，就能调整起止日期。',
    async prepare({ page, hands }) {
      await hands.click(await page(`() => sbPromo.nav('项目')`), 500);
      await page(
        `() => sbt.until(() => sbt.page()?.querySelector('.sb-kanban'), 10000, 'the board')`,
      );
    },
    async act({ page, hands }) {
      await sleep(1300);
      await hands.click(await page(`() => sbPromo.find('时间线')`), 500);
      await sleep(400);
      const bar = await page(`async () => {
        const block = await sbt.until(() => sbt.page()?.querySelector('.sb-timeline-block'), 5000, 'a bar');
        block.scrollIntoView({ block: 'nearest' });
        return sbt.center(block);
      }`);
      await hands.drag(bar, [bar[0] + 90, bar[1]], 1000);
    },
  },
  {
    id: 'project',
    narration: '每个项目都有自己的页面，任务按章节分组，相关笔记集中在一起。',
    // Back to the board first, so the voice starts as the project's page opens.
    async prepare({ page, hands }) {
      await hands.click(await page(`() => sbPromo.find('看板')`), 500);
      await sleep(500);
    },
    async act({ page, hands }) {
      await hands.click(
        await page(`() => sbt.center(sbt.page().querySelector('.sb-kanban-card .sb-card-title'))`),
        500,
      );
      await sleep(1200);
      await page(`async () => {
        sbt.view().contentEl.scrollTo({ top: 360, behavior: 'smooth' });
      }`);
    },
  },
  {
    id: 'goals',
    narration: '大目标拆成里程碑，离达成还有多远，随时看得到。',
    async prepare({ page, hands }) {
      await hands.click(await page(`() => sbPromo.nav('目标')`), 500);
      await page(
        `() => sbt.until(() => sbt.page()?.querySelector('.sb-progress'), 10000, 'the goals')`,
      );
    },
    async act({ page, hands }) {
      await sleep(600);
      await hands.move(
        await page(`() => sbt.center(sbt.page().querySelector('.sb-progress'))`),
        900,
      );
    },
  },
  {
    id: 'reminder',
    narration: '到了时间，它会提醒你：完成、稍后再提醒，或者直接打开笔记。',
    async act({ page, hands }) {
      await page(`async () => {
        const pad = (value) => String(value).padStart(2, '0');
        const at = new Date(Date.now() - 30 * 1000);
        const stamp = at.getFullYear() + '-' + pad(at.getMonth() + 1) + '-' + pad(at.getDate()) + ' ' + pad(at.getHours()) + ':' + pad(at.getMinutes());
        const path = '第二大脑/任务.md';
        await app.vault.modify(app.vault.getAbstractFileByPath(path), (await app.vault.adapter.read(path)) + '- [ ] 给王老师回电话 (@' + stamp + ')\\n');
      }`);
      const done = await page(`async () => {
        const notice = await sbt.until(() => [...document.querySelectorAll('.notice')].find((item) => item.querySelector('.sb-reminder-title')), 10000, 'the reminder');
        await sbt.wait(700);
        return sbt.center([...notice.querySelectorAll('button')][0]);
      }`);
      await sleep(1500);
      await hands.click(done);
    },
  },
  {
    id: 'review',
    narration: '每周、每月、每年回顾，这段时间完成了多少，一目了然。',
    async prepare({ page, hands }) {
      await hands.click(await page(`() => sbPromo.nav('回顾')`), 500);
      await page(
        `() => sbt.until(() => sbt.page()?.querySelector('.sb-chart'), 10000, 'the review')`,
      );
    },
    async act({ page, hands }) {
      await sleep(300);
      await hands.click(await page(`() => sbPromo.find('每月')`), 500);
      await page(
        `() => sbt.until(() => sbt.page()?.querySelector('.sb-chart'), 10000, 'the month')`,
      );
      await sleep(500);
      await page(`async () => {
        sbt.page().querySelector('.sb-chart')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }`);
      await sleep(800);
      await hands.move(
        await page(
          `() => sbt.center([...sbt.page().querySelectorAll('.sb-chart-col')].find((column) => column.querySelector('.sb-chart-bar')) ?? sbt.page().querySelector('.sb-chart'))`,
        ),
        600,
      );
    },
  },
  {
    id: 'outro',
    narration: '所有内容都是普通的 Markdown，随时带走。SecondBrain，让 Obsidian 成为你的第二大脑。',
    card: ['SecondBrain', '第二大脑', '让 Obsidian 成为你的第二大脑'],
    chips: [
      '纯 Markdown',
      '兼容 Tasks 插件',
      '一句话记录',
      '到点提醒',
      '看板 · 日历 · 时间线',
      '周 / 月 / 年回顾',
      '中文 / English',
    ],
    subtitle: false,
  },
];

/**
 * Encode the frames and the narration in Obsidian's window with WebCodecs, as an MP4 of H.264 and AAC at a steady
 * 30 frames a second: each frame shows the screen as it was at its time, and the narration of each scene starts
 * where the scene did. It runs as fast as the encoders go, whether or not the window is seen. `muxer` is the path of
 * mp4-muxer's script, which writes the file.
 */
export const encodeIn = (manifestPath, muxer) => `async () => {
  const fs = require('fs');
  // A strict script keeps its own variables in eval, so the library is the value it ends with.
  window.Mp4Muxer ??= window.eval(fs.readFileSync(${JSON.stringify(muxer)}, 'utf8') + '\\n;Mp4Muxer');
  const manifest = JSON.parse(fs.readFileSync(${JSON.stringify(manifestPath)}, 'utf8'));
  const [width, height] = manifest.frame;
  const fps = 30;
  const sampleRate = 48000;
  const frames = manifest.frames;
  const seconds = manifest.length;
  const total = Math.ceil(seconds * fps);
  // The moment of the recording shown at a time of the video, through the pieces of the time map.
  const recordedAt = (time) => {
    const piece = manifest.pieces.find((item) => time < item.at + item.length) ?? manifest.pieces.at(-1);
    const share = piece.length > 0 ? Math.min(1, (time - piece.at) / piece.length) : 1;
    return piece.from + Math.max(0, share) * (piece.to - piece.from);
  };

  // The narration of every scene, mixed into one track at the video's times the scenes began.
  const offline = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  for (const clip of manifest.audio) {
    const bytes = fs.readFileSync(clip.file);
    const source = offline.createBufferSource();
    source.buffer = await offline.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    source.connect(offline.destination);
    source.start(Math.max(0, clip.at));
  }
  const mixed = await offline.startRendering();
  const channels = [mixed.getChannelData(0), mixed.getChannelData(1)];

  const output = new Mp4Muxer.Muxer({
    target: new Mp4Muxer.ArrayBufferTarget(),
    video: { codec: 'avc', width, height, frameRate: fps },
    audio: { codec: 'aac', numberOfChannels: 2, sampleRate },
    fastStart: 'in-memory',
  });
  let failure = null;
  const video = new VideoEncoder({ output: (chunk, meta) => output.addVideoChunk(chunk, meta), error: (error) => (failure = error) });
  video.configure({ codec: 'avc1.640028', width, height, bitrate: 8000000, framerate: fps, avc: { format: 'avc' } });
  const audio = new AudioEncoder({ output: (chunk, meta) => output.addAudioChunk(chunk, meta), error: (error) => (failure = error) });
  audio.configure({ codec: 'mp4a.40.2', sampleRate, numberOfChannels: 2, bitrate: 192000 });

  // Audio in blocks up to a time, so the two tracks go into the file side by side.
  const BLOCK = 1024;
  let sample = 0;
  const audioUntil = (time) => {
    const last = Math.min(mixed.length, Math.ceil(time * sampleRate));
    while (sample < last) {
      const count = Math.min(BLOCK, mixed.length - sample);
      const data = new Float32Array(count * 2);
      data.set(channels[0].subarray(sample, sample + count), 0);
      data.set(channels[1].subarray(sample, sample + count), count);
      const block = new AudioData({ format: 'f32-planar', sampleRate, numberOfFrames: count, numberOfChannels: 2, timestamp: Math.round((sample * 1e6) / sampleRate), data });
      audio.encode(block);
      block.close();
      sample += count;
    }
  };
  const settle = async (encoder) => {
    while (encoder.encodeQueueSize > 6) await new Promise((resolve) => setTimeout(resolve, 2));
    if (failure) throw failure;
  };

  let shown = -1;
  let bitmap = null;
  for (let index = 0; index < total; index++) {
    const time = index / fps;
    // The screen as it last changed by the moment of the recording this time shows.
    const moment = recordedAt(time);
    let latest = shown;
    while (latest + 1 < frames.length && frames[latest + 1].at <= moment) latest++;
    if (latest !== shown || !bitmap) {
      bitmap?.close();
      shown = Math.max(latest, 0);
      bitmap = await createImageBitmap(new Blob([fs.readFileSync(frames[shown].file)], { type: 'image/jpeg' }));
    }
    const frame = new VideoFrame(bitmap, { timestamp: Math.round((index * 1e6) / fps), duration: Math.round(1e6 / fps) });
    video.encode(frame, { keyFrame: index % (fps * 2) === 0 });
    frame.close();
    audioUntil(time + 1 / fps);
    await settle(video);
    await settle(audio);
  }
  bitmap?.close();
  audioUntil(seconds);
  await video.flush();
  await audio.flush();
  if (failure) throw failure;
  output.finalize();
  const bytes = Buffer.from(output.target.buffer);
  fs.writeFileSync(manifest.out, bytes);
  return { type: 'video/mp4', codecs: 'H.264 + AAC', bytes: bytes.length, seconds: Math.round(seconds * 10) / 10, frames: total };
}`;
