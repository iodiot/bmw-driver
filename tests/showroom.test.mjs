import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lampSteps, showroomCars, viewDistance } from '../public/showroom.js';
import { vehicleTypes } from '../public/traffic.js';

test('the showroom has every vehicle, each named once', () => {
  assert.deepEqual(showroomCars.map((c) => c.type).sort(), Object.keys(vehicleTypes).sort());
  for (const { name } of showroomCars) assert.ok(name.length > 3);
});

test('its lamps go round every one, together too; the light bar for the police only', () => {
  const round = lampSteps('camry');
  assert.ok(round.some((s) => s.lit && !s.brake && !s.signal));
  assert.ok(round.some((s) => s.brake && !s.lit));
  assert.ok(round.some((s) => s.signal === -1) && round.some((s) => s.signal === 1));
  assert.ok(round.some((s) => s.hazard));
  assert.ok(round.some((s) => s.lit && s.brake && (s.signal || s.hazard)));
  assert.ok(!round.some((s) => s.beacons));
  assert.ok(lampSteps('police').some((s) => s.beacons && s.lit));
});

test('the camera stands further off the longer the vehicle', () => {
  assert.ok(viewDistance(16.5) > viewDistance(4.2));
  assert.ok(viewDistance(4.2) > 5 && viewDistance(16.5) < 40);
});
