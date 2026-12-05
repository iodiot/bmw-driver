import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { modelParts, trafficModels } from '../public/traffic-models.js';
import { vehicleTypes } from '../public/traffic.js';

const parse = (file) => {
  const data = readFileSync(new URL(`../public/assets/cars/${file}`, import.meta.url));
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  return new Promise((resolve, reject) => new GLTFLoader().parse(buffer, '', resolve, reject));
};
const files = new Map();
const load = async (name) => {
  const { file } = trafficModels[name];
  if (!files.has(file)) files.set(file, parse(file));
  return modelParts((await files.get(file)).scene, trafficModels[name]);
};
const extent = (list, axis) => {
  let lo = Infinity,
    hi = -Infinity;
  for (const g of list) {
    const p = g.attributes.position.array;
    for (let i = axis; i < p.length; i += 3) {
      lo = Math.min(lo, p[i]);
      hi = Math.max(hi, p[i]);
    }
  }
  return [lo, hi];
};

for (const name of Object.keys(trafficModels))
  test(`the ${name}: sized, on its wheels, its lamps and plates in place`, async () => {
    const { parts, length, width, height, axles, radius } = await load(name);
    // A traffic type of its own, drawn as long as the car is.
    assert.ok(vehicleTypes[name], 'a traffic type');
    const body = Object.values(parts).flat();
    const [back, front] = extent(body, 0);
    assert.ok(Math.abs(front - back - length) < 0.08, `length ${front - back}`);
    assert.ok(Math.abs(front + back) < 0.05, 'centred');
    assert.ok(Math.abs(extent(body, 1)[0]) < 0.02, 'on the ground');
    assert.ok(width > 1.6 && width < 2.2, `width ${width}`);
    assert.ok(height > 1.3 && height < 2.6, `height ${height}`);
    // An axle at each end, wheels of a car's size, each turning about its
    // hub: four wheels' worth of parts, two each side of each axle.
    assert.ok(axles[0] > 0.8 && axles[1] < -0.6, `axles ${axles}`);
    assert.ok(radius > 0.27 && radius < 0.42, `radius ${radius}`);
    const wheels = [...parts.trim, ...parts.metal].filter((g) => g.userData.hub);
    assert.ok(wheels.length >= 2, 'wheels cut out');
    for (const axle of axles) {
      const hubbed = wheels.filter((g) => g.userData.hub[0] === axle);
      assert.ok(hubbed.length, `wheels on the axle at ${axle}`);
      const [lo, hi] = extent(hubbed, 2);
      assert.ok(lo < -width / 2 + 0.45 && hi > width / 2 - 0.45, 'both sides');
      const [x0, x1] = extent(hubbed, 0);
      assert.ok(x0 > axle - radius * 1.2 && x1 < axle + radius * 1.2, 'only the wheel');
    }
    // Tail lamps at the back, headlamps at the front, plates at both.
    assert.ok(parts.tail.length && extent(parts.tail, 0)[0] < back + 0.4, 'tail lamps');
    assert.ok(parts.head.length && extent(parts.head, 0)[1] > front - 0.4, 'headlamps');
    assert.equal(parts.plate.length, 2);
    const plates = parts.plate.map((g) => extent([g], 0)[0]);
    // (The rear one may sit in the boot lid, ahead of the bumper.)
    assert.ok(Math.min(...plates) < back + 0.3 && Math.max(...plates) > front - 0.1, 'plates');
    // No glass below the windows (the lamps' covers): the lamps show.
    if (parts.glass.length) assert.ok(extent(parts.glass, 1)[0] > 0.7, 'lamp covers left off');
  });

test('the patrol car: its livery and light bar, blue on the left', async () => {
  const { parts, height } = await load('police');
  const liveries = Object.keys(parts).filter((kind) => kind.startsWith('livery '));
  assert.ok(liveries.length >= 2, liveries.join());
  const [blue, red] = [parts.beaconBlue, parts.beaconRed];
  assert.ok(blue?.length && red?.length, 'a light bar');
  assert.ok(extent(blue, 2)[1] < 0 && extent(red, 2)[0] > 0, 'blue on the left (−z)');
  assert.ok(Math.abs(extent(blue, 1)[0] - height) < 0.15, 'on the roof');
  // The plain Octavia has neither.
  const plain = await load('octavia');
  assert.ok(!Object.keys(plain.parts).some((kind) => kind.startsWith('livery ')));
  assert.equal(plain.parts.beaconBlue, undefined);
});
