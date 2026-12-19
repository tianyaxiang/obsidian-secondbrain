import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateDemoFiles } from '../lib/demoVault.mjs';
import { projectPath } from '../lib/project.mjs';
import {
  encodeIn,
  FRAME,
  hands,
  OVERLAY,
  RATE,
  SCENES,
  timeline,
  VOICE,
  WINDOW,
} from '../lib/promoVideo.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Time after a narration before the next scene, and the end card's last moments. */
const PAUSE = 0.6;
const LAST = 2;
/** The most a scene's way to its start, and its showing after the voice, take in the video, in seconds. */
const PREPARE = 1.2;
const OVERRUN = 0.6;

/** The length of a narration from the subtitles Edge TTS wrote with it: the end of its last line, in seconds. */
function lengthOf(subtitles) {
  const times = [...subtitles.matchAll(/(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/g)].map(
    ([, hours, minutes, seconds, millis]) =>
      Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds) + Number(millis) / 1000,
  );
  if (!times.length) throw new Error('Edge TTS 没有写出字幕，无法得知配音长度');
  return Math.max(...times);
}

/**
 * Speak each scene's narration with Edge TTS into the folder; its length comes from the subtitles written with it.
 * `tts` is the edge-tts program: --tts=<path>, else EDGE_TTS, else edge-tts on the PATH.
 */
function narrate(folder, tts) {
  return SCENES.map((scene) => {
    const media = join(folder, `${scene.id}.mp3`);
    const subtitles = join(folder, `${scene.id}.srt`);
    const result = spawnSync(
      tts,
      [
        '--voice',
        VOICE,
        `--rate=${RATE}`,
        '--text',
        scene.narration,
        '--write-media',
        media,
        '--write-subtitles',
        subtitles,
      ],
      { encoding: 'utf8' },
    );
    if (result.error || result.status !== 0)
      throw new Error(
        `Edge TTS 配音失败（${tts}）：${result.error?.message ?? result.stderr.trim()}。` +
          '请先安装 edge-tts（pip install edge-tts），或用 --tts=<路径> 或 EDGE_TTS 指定它',
      );
    return { media, seconds: lengthOf(readFileSync(subtitles, 'utf8')) };
  });
}

const clock = (seconds) => {
  const millis = Math.max(0, Math.round(seconds * 1000));
  const pad = (value, size = 2) => String(value).padStart(size, '0');
  return `${pad(Math.floor(millis / 3600000))}:${pad(Math.floor(millis / 60000) % 60)}:${pad(Math.floor(millis / 1000) % 60)},${pad(millis % 1000, 3)}`;
};

export const video = {
  name: 'video',
  description:
    '用演示数据在另行启动的 Obsidian 中录制推广视频，用 Edge TTS 配音，存到 test-results/video/（需先 build 并安装 edge-tts）：video [--silent] [--tts=<edge-tts 路径>] [--keep]，--silent 不配音、按字数估计每段时长',
  async run(args = []) {
    const silent = args.includes('--silent');
    const tts =
      args.find((arg) => arg.startsWith('--tts='))?.slice('--tts='.length) ||
      process.env.EDGE_TTS ||
      'edge-tts';
    // Loaded here, so the other commands also run where the tests are not.
    const { obsidianApp, runInObsidian } = await import('../../tests/obsidian/harness.mjs');
    const { helpers } = await import('../../tests/obsidian/dashboard.e2e.mjs');
    if (!obsidianApp) {
      console.error('没有找到 Obsidian，可用 OBSIDIAN_APP 指定程序路径');
      return 1;
    }
    const work = mkdtempSync(join(tmpdir(), 'secondbrain-video-'));
    const output = projectPath('test-results', 'video');
    mkdirSync(output, { recursive: true });
    try {
      // Without narration, e.g. to try the scenes, each lasts about as long as reading its text aloud.
      const voices = silent
        ? SCENES.map((scene) => ({
            media: null,
            seconds: Array.from(scene.narration).length / 4.5,
          }))
        : (console.log(`Edge TTS 配音（${VOICE}）…`), narrate(work, tts));
      const framesDir = join(work, 'frames');
      mkdirSync(framesDir);
      const frames = [];
      const audio = [];
      const cues = [];
      const timing = [];
      const squeezes = [];
      let pointer = null;
      let stopFrames = null;
      let end = 0;
      let map = null;
      const manifest = join(work, 'manifest.json');
      const out = join(output, 'secondbrain-demo.mp4');

      const setup = {
        name: 'setup',
        run: `async () => {
          // A 16:9 window in the dark theme, the dashboard on its own, and the overlay of the video on top.
          require('electron').remote.getCurrentWindow().setContentSize(${WINDOW[0]}, ${WINDOW[1]});
          app.changeTheme('obsidian');
          app.workspace.rightSplit.collapse();
          await sbt.activate();
          app.commands.executeCommandById('neurapress-secondbrain:open-dashboard');
          await sbt.until(() => sbt.page()?.querySelector('.sb-home'), 20000, 'the home page');
          document.querySelectorAll('.notice').forEach((notice) => notice.remove());
          (${OVERLAY})();
          const [title, subtitle, tagline] = ${JSON.stringify(SCENES[0].card)};
          sbPromo.card(title, subtitle, tagline);
          await sbt.wait(900);
          return 'ready';
        }`,
        input: async (devtools) => {
          const cover = await devtools.send('Page.captureScreenshot', { format: 'png' });
          writeFileSync(
            join(output, 'secondbrain-demo-cover.png'),
            Buffer.from(cover.data, 'base64'),
          );
          stopFrames = devtools.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
            const file = join(framesDir, `${String(frames.length).padStart(6, '0')}.jpg`);
            writeFileSync(file, Buffer.from(data, 'base64'));
            frames.push({ file, at: metadata.timestamp });
            void devtools.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
          });
          await devtools.send('Page.startScreencast', {
            format: 'jpeg',
            quality: 90,
            maxWidth: FRAME[0],
            maxHeight: FRAME[1],
          });
          await sleep(500);
        },
      };

      const scenes = SCENES.map((scene, index) => ({
        name: scene.id,
        run: `async () => {
          // Each scene starts on the dashboard: a note opened meanwhile, e.g. by a click on the window, is closed.
          for (const leaf of app.workspace.getLeavesOfType('markdown')) leaf.detach();
          await sbt.activate();
          ${scene.card ? `sbPromo.card(...${JSON.stringify(scene.card)}, ${JSON.stringify(scene.chips ?? [])});` : 'sbPromo.hideCard();'}
          ${scene.subtitle === false ? '' : `sbPromo.caption(${JSON.stringify(scene.narration)});`}
          return '${scene.id}';
        }`,
        input: async (devtools) => {
          pointer ??= hands(devtools);
          const page = (source) => devtools.evaluate(source);
          // Getting to where the scene starts, before its voice and subtitle; in the video it takes a second at most.
          if (scene.prepare) {
            const from = Date.now() / 1000;
            if (scene.subtitle !== false) await page(`() => sbPromo.hideCaption()`);
            await scene.prepare({ page, hands: pointer });
            if (scene.subtitle !== false)
              await page(`() => sbPromo.caption(${JSON.stringify(scene.narration)})`);
            squeezes.push({ from, to: Date.now() / 1000, keep: PREPARE });
          }
          const start = Date.now() / 1000;
          if (voices[index].media) audio.push({ file: voices[index].media, at: start });
          cues.push({ text: scene.narration, at: start, seconds: voices[index].seconds });
          if (scene.act) await scene.act({ page, hands: pointer });
          const shown = Date.now() / 1000;
          // How long the voice and the showing took, to keep the two in step when the scenes change.
          timing.push([scene.id, voices[index].seconds, shown - start]);
          const until = start + voices[index].seconds + PAUSE;
          // Showing that goes on after the voice, e.g. while a loaded machine draws a page, is squeezed in the video.
          if (shown > until) squeezes.push({ from: until, to: shown, keep: OVERRUN });
          await sleep((until - Date.now() / 1000) * 1000);
          if (scene.subtitle !== false) await page(`() => sbPromo.hideCaption()`);
          if (index === SCENES.length - 1) await sleep(LAST * 1000);
          end = Date.now() / 1000;
        },
      }));

      const finish = {
        name: 'stop-recording',
        run: `async () => 'stopped'`,
        input: async (devtools) => {
          await devtools.send('Page.stopScreencast');
          stopFrames?.();
          if (!frames.length) throw new Error('no frames were recorded');
          // The video's time: where each piece of the recording goes, the voice placed by the same map.
          map = timeline(frames[0].at, end, squeezes);
          writeFileSync(
            manifest,
            JSON.stringify({
              frames,
              pieces: map.pieces,
              length: map.length,
              audio: audio.map((clip) => ({ file: clip.file, at: map.at(clip.at) })),
              frame: FRAME,
              out,
            }),
            'utf8',
          );
        },
      };
      // mp4-muxer writes the MP4 in Obsidian's window, from the project's development dependencies.
      const muxer = createRequire(import.meta.url).resolve('mp4-muxer');
      const encode = { name: 'encode', run: encodeIn(manifest, muxer) };

      console.log(
        '另行打开一个 Obsidian 录制视频，结束后自动退出；录制和编码期间请不要遮挡或最小化它的窗口',
      );
      const results = await runInObsidian({
        files: {
          ...generateDemoFiles(new Date()),
          // Menus drawn by Obsidian, not by the system, so the recording shows them.
          '.obsidian/app.json': JSON.stringify({ nativeMenus: false }),
        },
        pluginData: { language: 'zh' },
        helpers,
        steps: [setup, ...scenes, finish, encode],
      });
      const width = Math.max(...results.map(({ name }) => name.length));
      for (const { name, ok, value } of results)
        console.log(
          `${ok ? '✓' : '✗'} ${name.padEnd(width)}  ${typeof value === 'object' ? JSON.stringify(value) : value}`,
        );
      if (!results.every((result) => result.ok)) return 1;
      const encoded = results.at(-1).value;
      const file = out;
      // Subtitles beside the video, at the video's time, for players and sites that show them.
      writeFileSync(
        join(output, 'secondbrain-demo.srt'),
        cues
          .map(
            (cue, index) =>
              `${index + 1}\n${clock(map.at(cue.at))} --> ${clock(map.at(cue.at) + cue.seconds)}\n${cue.text}\n`,
          )
          .join('\n'),
        'utf8',
      );
      const squeezed = squeezes.reduce(
        (sum, item) => sum + Math.max(0, item.to - item.from - item.keep),
        0,
      );
      console.log(
        `视频：${file}（${encoded.seconds} 秒，${(encoded.bytes / 1024 / 1024).toFixed(1)} MB；录制 ${frames.length} 帧，压缩了 ${squeezed.toFixed(1)} 秒无声的等待）`,
      );
      // A scene shown longer than its voice leaves silence: shorten its showing or say more.
      for (const [id, voice, shown] of timing)
        console.log(
          `  ${id.padEnd(9)} 配音 ${voice.toFixed(1).padStart(4)} 秒  展示 ${shown.toFixed(1).padStart(4)} 秒${shown > voice + 1 ? '  ← 无声' : ''}`,
        );
      console.log(`字幕：${join(output, 'secondbrain-demo.srt')}`);
      console.log(`封面：${join(output, 'secondbrain-demo-cover.png')}`);
      return 0;
    } finally {
      try {
        // --keep leaves the frames and narration, e.g. to look into a recording.
        if (args.includes('--keep')) console.log(`保留临时文件：${work}`);
        else rmSync(work, { recursive: true, force: true, maxRetries: 5 });
      } catch {
        // Windows may hold a file a moment longer; a temporary folder left behind does no harm.
      }
    }
  },
};
