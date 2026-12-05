import assert from 'node:assert/strict';
import { test } from 'node:test';

// On a road drawn as a visit draws one (?road=N: its bumps 600 m apart, not
// the original layout's 120), as a player meets it.
globalThis.location = { search: '?road=7' };
const { Traffic } = await import('../public/traffic.js');
const { roadLanes } = await import('../public/road-profile.js');
const { bumpSpeed } = await import('../public/lane-keeping.js');

test('Now and then a car in a hurry comes up from behind and goes past the car', () => {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const traffic = new Traffic({ random });
  // The car driven by hand at 120 km/h in the middle lane, easing over the
  // speed bumps.
  let x = 0,
    speed = 33;
  traffic.reset(x, roadLanes[1]);
  const dt = 1 / 30;
  const behind = new Set(),
    passed = new Set(),
    seen = new Set();
  let speeders = 0;
  for (let t = 0; t < 400; t += dt) {
    speed += Math.max(-3 * dt, Math.min(2 * dt, Math.min(33, bumpSpeed(x)) - speed));
    x += speed * dt;
    traffic.step(dt, { x, lat: roadLanes[1], speed });
    for (const v of traffic.vehicles) {
      if (v.parked) continue;
      if (!seen.has(v.id)) {
        seen.add(v.id);
        if (v.speeder) speeders++;
      }
      if (!v.speeder) continue;
      if (v.x < x - 15) behind.add(v.id);
      else if (behind.has(v.id) && v.x > x + 15) passed.add(v.id);
    }
  }
  const share = speeders / seen.size;
  assert.ok(share > 0.03 && share < 0.3, `${(share * 100).toFixed(0)}% in a hurry`);
  assert.ok(passed.size >= 1, `${passed.size} came from behind and went past`);
});
