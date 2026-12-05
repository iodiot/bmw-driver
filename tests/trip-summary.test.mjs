import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tripClock, tripRows } from '../public/trip-summary.js';

test('The trip card reads the drive: time, speeds, fuel and fines', () => {
  assert.equal(tripClock(65), '1:05');
  assert.equal(tripClock(3725), '1:02:05');
  const { record, rows } = tripRows({
    metres: 63800,
    seconds: 1800,
    top: 60,
    litres: 8.93,
    refuels: 1,
    cost: 2100,
    fines: 680,
    best: 2000,
  });
  assert.equal(record, true);
  const row = (name) => rows.find((r) => r[0] === name);
  assert.deepEqual(row('Час'), ['Час', '30:00', 'рекорд']);
  assert.match(row('Середня')[1], /^128 км\/год$/);
  assert.match(row('Максимальна')[1], /^216 км\/год$/);
  assert.equal(row('Пальне')[1], '8,9 л');
  assert.match(row('Пальне')[2], /заправок 1/);
  assert.match(row('Штрафи')[1], /680/);
  // Slower than the best: the best shown; no fines: none.
  const slow = tripRows({ metres: 63800, seconds: 2400, top: 40, litres: 9, best: 1800 });
  assert.equal(slow.record, false);
  assert.equal(slow.rows[0][2], 'рекорд 30:00');
  assert.equal(slow.rows.find((r) => r[0] === 'Штрафи')[1], 'немає');
  // Begun part-way: no record either way.
  const part = tripRows({ metres: 500, seconds: 20, top: 30, litres: 0.1 });
  assert.equal(part.record, false);
  assert.equal(part.rows[0][2], '');
});
