import assert from 'node:assert/strict';
import test from 'node:test';
import { SCENES, timeline } from '../tools/lib/promoVideo.mjs';

test('the video squeezes silent stretches and keeps everything else as recorded', () => {
  // Recorded from 100 to 130 s; 110–116 s Obsidian was busy after a scene's voice ended, 120–121 s was short.
  const map = timeline(100, 130, [
    { from: 110, to: 116, keep: 0.5 },
    { from: 120, to: 121, keep: 1.2 },
  ]);
  assert.equal(map.length, 24.5);
  assert.equal(map.at(100), 0);
  assert.equal(map.at(110), 10);
  // Inside the squeezed stretch, time runs 12 times as fast.
  assert.equal(map.at(113), 10.25);
  assert.equal(map.at(116), 10.5);
  assert.equal(map.at(125), 19.5);
  assert.equal(map.at(130), 24.5);
  assert.deepEqual(
    map.pieces.map(({ from, to, at, length }) => [from, to, at, length]),
    [
      [100, 110, 0, 10],
      [110, 116, 10, 0.5],
      [116, 130, 10.5, 14],
    ],
  );
});

test('stretches outside the recording, or overlapping one another, are left as they are', () => {
  const map = timeline(0, 10, [
    { from: -5, to: 2, keep: 0.5 },
    { from: 1, to: 3, keep: 0.5 },
    { from: 9, to: 20, keep: 0.5 },
  ]);
  assert.equal(map.length, 0.5 + 7 + 0.5);
  assert.equal(map.at(5), 3.5);
});

test('every scene has its card or actions, and a subtitle short enough for one line', () => {
  const ids = new Set();
  for (const scene of SCENES) {
    assert.ok(!ids.has(scene.id), scene.id);
    ids.add(scene.id);
    // A subtitle stays on one line, about 48 characters across the 1440 px window at its size.
    if (scene.subtitle !== false) assert.ok(Array.from(scene.narration).length <= 48, scene.id);
    assert.ok(scene.card || scene.act, scene.id);
  }
  assert.equal(SCENES[0].card?.[0], 'SecondBrain');
});
