import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Misfire, gboMode, gboPlate } from '../public/gbo.js';
import { missWave } from '../public/vehicle-audio.js';
import { ExhaustSimulation } from '../public/exhaust.js';
import * as THREE from 'three';

test('?gbo: the plate, and an engine missing once every two turns and stumbling', () => {
  assert.equal(gboMode, false, 'Off without the link');
  assert.equal(gboPlate, 'БРАТАКОНДА');
  let n = 0;
  const misfire = new Misfire(() => (n++ % 2 ? 0.2 : 0.8));
  let stumbles = 0,
    biggest = 0;
  for (let t = 0; t < 10; t += 1 / 60) {
    if (misfire.step(1 / 60, 900)) stumbles++;
    biggest = Math.max(biggest, Math.abs(misfire.shake(900).roll));
  }
  assert.ok(stumbles >= 3 && stumbles <= 20, `${stumbles} stumbles in 10 s`);
  assert.ok(biggest > 0.003 && biggest < 0.02, `shudder ${biggest}`);
});

test('The miss is a short dip once a cycle', () => {
  const { real, imag } = missWave(0.18, 64);
  // Summed back up: high within the first 18% of the cycle, low after.
  const at = (t) =>
    real.reduce(
      (s, a, k) => s + a * Math.cos(2 * Math.PI * k * t) + imag[k] * Math.sin(2 * Math.PI * k * t),
      0
    );
  assert.ok(at(0.09) > at(0.6) + 0.5);
});

test('Its exhaust smokes thick and long', () => {
  const run = (heavy) => {
    const sim = new ExhaustSimulation(Math.random, 512, { heavy });
    const outlets = [new THREE.Vector3()];
    for (let i = 0; i < 120; i++)
      sim.step(1 / 60, {
        outlets,
        direction: new THREE.Vector3(-1, 0, 0),
        vehicleVelocity: new THREE.Vector3(),
        throttle: 0.3,
      });
    const live = sim.particles.filter((p) => p.age < p.life);
    return Math.max(...live.map((p) => p.size * p.strength));
  };
  assert.ok(run(true) > 4 * run(false));
});
