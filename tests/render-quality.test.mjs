import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RenderQuality, FramePacer } from '../public/render-quality.js';

function run(quality, fps, seconds) {
  for (let i = 0; i < fps * seconds; i++) quality.update(1 / fps);
}

test('Retina framebuffers respect the pixel budget without upscaling low-DPI screens', () => {
  const quality = new RenderQuality(2);
  assert.equal(quality.resize(1200, 600), 2);
  const ratio = quality.resize(2560, 1440);
  assert.ok(2560 * 1440 * ratio ** 2 <= 3_000_001);
  assert.equal(new RenderQuality(1).resize(1280, 720), 1);
});

test('Sustained slow frames lower resolution, stable frames recover it gradually', () => {
  const quality = new RenderQuality(2);
  quality.resize(1200, 600);
  run(quality, 60, 10);
  assert.equal(quality.ratio, 2, 'A stable 60 fps must retain full resolution');
  run(quality, 30, 5);
  const reduced = quality.ratio;
  assert.ok(reduced < 2 && reduced >= 0.75);
  run(quality, 60, 2); // Let the last mixed slow/fast measurement window finish.
  const settled = quality.ratio;
  run(quality, 60, 3);
  assert.equal(quality.ratio, settled, 'Cooldown prevents resolution oscillation');
  run(quality, 60, 45);
  assert.ok(quality.ratio > reduced && quality.ratio <= 2);
  run(quality, 10, 60);
  assert.equal(quality.ratio, 0.75);
});

test('A single stall or hidden-tab gap does not reduce resolution', () => {
  const quality = new RenderQuality(2);
  quality.resize(1200, 600);
  run(quality, 60, 5);
  quality.update(0.12);
  run(quality, 60, 2);
  quality.update(10);
  quality.update(NaN);
  run(quality, 60, 5);
  assert.equal(quality.ratio, 2);
});

// Refresh times (ms) of a screen at `hz`, each up to `jitter` ms off.
function refreshes(hz, seconds, jitter = 0, seed = 7) {
  let s = seed;
  const random = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  return Array.from(
    { length: Math.round(hz * seconds) },
    (_, i) => 1000 + (i * 1000) / hz + jitter * random()
  );
}
const drawn = (pacer, times) => times.filter((t) => pacer.ready(t));
const gaps = (times) => times.slice(1).map((t, i) => t - times[i]);

test('Frames are capped at 60 a second on fast screens, evenly', () => {
  for (const [hz, jitter] of [
    [60, 0],
    [60, 1.5],
    [60.05, 1.5],
    [60.2, 0],
    [120, 0],
    [120, 1.5],
    [144, 0],
    [240, 1],
  ]) {
    const frames = drawn(new FramePacer(60), refreshes(hz, 10, jitter));
    const rate = frames.length / 10;
    assert.ok(Math.abs(rate - Math.min(hz, 60)) < 2.5, `${hz} Hz: ${rate} frames a second`);
    // On a 60 or 120 Hz screen every frame is a sixtieth of a second apart.
    if (hz <= 61 || hz === 120)
      assert.ok(
        Math.max(...gaps(frames)) < 1000 / 60 + 2 * jitter + 0.5,
        `${hz} Hz: even pace, none dropped`
      );
  }
  // Slower screens draw every refresh.
  assert.equal(drawn(new FramePacer(60), refreshes(50, 4, 1)).length, 200);
  // ?fps=0: every refresh; ?fps=30: every other on a 60 Hz screen.
  assert.equal(drawn(new FramePacer(0), refreshes(120, 2)).length, 240);
  assert.ok(Math.abs(drawn(new FramePacer(30), refreshes(60, 10)).length - 300) <= 2);
});

test('After a stall the frame cap carries on, not catching up in a burst', () => {
  const pacer = new FramePacer(60);
  const times = [...refreshes(120, 1), ...refreshes(120, 1).map((t) => t + 1500)];
  const frames = drawn(pacer, times);
  assert.ok(Math.min(...gaps(frames)) > 15, 'never two frames a refresh apart');
});
