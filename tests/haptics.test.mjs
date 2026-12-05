import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Haptics, hapticFor, hapticSettings } from '../public/haptics.js';

test('Hits rumble harder and longer the harder they are; jolts briefly; scrapes buzz', () => {
  const soft = hapticFor({ contact: { traffic: true, impact: 2, scrape: 0 } }).pulse,
    hard = hapticFor({ contact: { traffic: true, impact: 14, scrape: 0 } }).pulse;
  assert.equal(soft.kind, 'crash');
  assert.ok(hard.strong > soft.strong && hard.duration > soft.duration);
  assert.equal(hapticFor({ contact: { impact: 3, scrape: 0 } }).pulse.kind, 'rail');
  // A touch too gentle to knock does not pulse, but sliding along buzzes.
  const slide = hapticFor({ contact: { impact: 0.1, scrape: 15 } });
  assert.equal(slide.pulse, null);
  assert.ok(slide.buzz > 0.5);
  const jolt = hapticFor({ jolt: 0.8 }).pulse;
  assert.equal(jolt.kind, 'jolt');
  assert.equal(jolt.duration, hapticSettings.jolt.duration);
  assert.deepEqual(hapticFor({}), { pulse: null, buzz: 0 });
});

test('The pad gets a pulse per hit, not one a frame, and nothing without a rumble motor', () => {
  const effects = [];
  const pad = {
    vibrationActuator: { playEffect: (type, e) => (effects.push(e), Promise.resolve()) },
  };
  const haptics = new Haptics();
  for (let i = 0; i < 30; i++)
    haptics.step(1 / 60, pad, { contact: { traffic: true, impact: 10, scrape: 0 } });
  // Half a second of pressing into a car: two pulses, 0.3 s apart.
  assert.equal(haptics.pulses, 2);
  assert.ok(effects.every((e) => e.strongMagnitude <= 1 && e.weakMagnitude <= 1));
  assert.doesNotThrow(() => new Haptics().step(1 / 60, {}, { jolt: 1 }));
  assert.doesNotThrow(() => new Haptics().step(1 / 60, null, { jolt: 1 }));
});
