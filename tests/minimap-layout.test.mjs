import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearTop } from '../public/minimap.js';

const map = { left: 18, top: 16, right: 186, height: 252 };
const panel = (left, top, right, bottom) => ({ left, top, right, bottom });

test('The road map stays put while the top panel clears it', () => {
  assert.equal(clearTop(map, [panel(324, 14, 956, 72), panel(462, 84, 818, 114)]), 16);
  assert.equal(clearTop(map, [null, null]), 16);
});

test('On a narrow screen the road map moves under the top panel and the hint', () => {
  // The top panel crosses it: under it.
  assert.equal(clearTop(map, [panel(184, 14, 816, 72), panel(322, 84, 678, 114)]), 82);
  // The hint under the panel crosses it too: under both.
  assert.equal(clearTop(map, [panel(101, 14, 601, 64), panel(173, 84, 528, 114)]), 124);
  // (Whichever comes first in the list.)
  assert.equal(clearTop(map, [panel(173, 84, 528, 114), panel(101, 14, 601, 64)]), 124);
  // Panels far below it are no reason to move.
  assert.equal(clearTop(map, [panel(100, 600, 400, 700)]), 16);
});
