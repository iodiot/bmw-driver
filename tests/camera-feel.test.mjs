import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EyeAdaptation, speedFov } from '../public/camera-feel.js';

test('Into a tunnel by day the picture starts dark and brightens; out, it dazzles then settles', () => {
  const eye = new EyeAdaptation(0.9);
  assert.equal(eye.step(1 / 60, 0, 1), 0.9, 'The open road keeps the base exposure');
  const entering = eye.step(1 / 60, 1, 1);
  let inside = entering;
  for (let t = 0; t < 6; t += 1 / 60) inside = eye.step(1 / 60, 1, 1);
  assert.ok(entering < 0.95 && inside > 1.3, `${entering} → ${inside}`);
  const out = eye.step(1 / 60, 0, 1);
  assert.ok(out > 1.3, 'Out in the day: still brightened, so it dazzles');
  let settled = out;
  for (let t = 0; t < 4; t += 1 / 60) settled = eye.step(1 / 60, 0, 1);
  assert.ok(Math.abs(settled - 0.9) < 0.01);
  // Used to the light faster than to the dark.
  const a = new EyeAdaptation(),
    b = new EyeAdaptation();
  for (let t = 0; t < 8; t += 1 / 60) a.step(1 / 60, 1, 1);
  for (let t = 0; t < 0.5; t += 1 / 60) a.step(1 / 60, 0, 1);
  for (let t = 0; t < 0.5; t += 1 / 60) b.step(1 / 60, 1, 1);
  assert.ok(Math.abs(a.step(0, 0, 1) - 0.9) < Math.abs(b.step(0, 1, 1) - inside));
});

test('At night the lit tunnel is the bright place', () => {
  const eye = new EyeAdaptation(0.9);
  let x = 0.9;
  for (let t = 0; t < 8; t += 1 / 60) x = eye.step(1 / 60, 1, 0);
  assert.ok(x < 0.9);
});

test('The view widens with speed: none in town, some 6° flat out', () => {
  assert.equal(speedFov(13), 0);
  assert.ok(speedFov(36) > 1.5 && speedFov(36) < 3);
  assert.ok(Math.abs(speedFov(75) - 6) < 1e-9);
});
