import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { makeRoute, routeDatum } from '../public/route.js';

const data = JSON.parse(readFileSync(new URL('../public/assets/route-n08.json', import.meta.url)));
const route = makeRoute(data);

test('signs name the places: entry and exit where the road runs through', async () => {
  const { routeSigns } = await import('../public/route-signs.js');
  const signs = routeSigns(route.places);
  const bratske = signs.filter((s) => s.name === 'Братське');
  assert.deepEqual(
    bratske.map((s) => s.kind),
    ['enter', 'leave']
  );
  assert.ok(bratske[0].at < bratske[1].at);
  const lyubov = signs.find((s) => s.name === 'Любов');
  assert.equal(lyubov.kind, 'turn');
  assert.equal(lyubov.side, 'right');
});

test('the route has its own link; the main page keeps the endless road', async () => {
  const { routeFor, routes } = await import('../public/route.js');
  assert.deepEqual(routes, ['endless', 'n08']);
  assert.equal(routeFor('/bmw-driver/', ''), 'endless');
  assert.equal(routeFor('/bmw-driver/', '?route=n08'), 'n08');
  assert.equal(routeFor('/bmw-driver/zp/', '?route=endless'), 'endless');
  assert.equal(routeFor('/bmw-driver/', '?zp'), 'n08');
  assert.equal(routeFor('/bmw-driver/zp/', ''), 'n08');
  assert.equal(routeFor('/bmw-driver/', '?zp&time=22'), 'n08');
  assert.equal(routeFor('/bmw-driver/', '?time=22&zp='), 'n08');
  // The brother's car drives it too.
  assert.equal(routeFor('/bmw-driver/', '?gbo'), 'n08');
  // The old drive's links lead to the endless road.
  assert.equal(routeFor('/bmw-driver/', '?kyiv'), 'endless');
  assert.equal(routeFor('/bmw-driver/', '?route=m06'), 'endless');
});

test('the N-08 from Dnipro to Zaporizhzhia: its length, heights, places and bends', () => {
  const zp = makeRoute(
    JSON.parse(readFileSync(new URL('../public/assets/route-n08.json', import.meta.url)))
  );
  assert.equal(zp.from, 'Дніпро');
  assert.equal(zp.to, 'Запоріжжя');
  assert.equal(zp.road, 'Н-08');
  assert.equal(zp.toGenitive, 'Запоріжжя');
  assert.equal(zp.toLocative, 'Запоріжжі');
  // From Dnipro's edge to Zaporizhzhia's, some 64 km of the N-08.
  assert.ok(zp.length > 60000 && zp.length < 68000);
  // The steppe above the Dnipro's valley: 50–160 m.
  for (let x = 0; x < zp.length; x += 100) {
    const h = zp.height(x) + routeDatum;
    assert.ok(h > 40 && h < 170, `height ${h} at ${x}`);
    assert.ok(Math.abs(zp.grade(x + 5)) < 0.04, `grade at ${x}`);
    assert.ok(Math.abs(zp.centreSlope(x + 5)) < Math.tan((15.5 * Math.PI) / 180), `slope at ${x}`);
  }
  const names = zp.places.map((p) => p.name);
  for (const name of ['Дослідне', 'Петропавлівка']) assert.ok(names.includes(name), name);
  // Its boards count down to Zaporizhzhia and on beyond it.
  assert.deepEqual(
    zp.boards.map((b) => b.name),
    ['Запоріжжя', 'Мелітополь', 'Маріуполь']
  );
});

test('on the N-08 the service areas stand at the real fuel stations, two lanes each way', async () => {
  const { serviceOriginsFrom } = await import('../public/road-profile.js');
  const data = JSON.parse(
    readFileSync(new URL('../public/assets/route-n08.json', import.meta.url))
  );
  assert.equal(data.lanes, 2);
  assert.ok(data.fuel.length > 10);
  const origins = serviceOriginsFrom(data.fuel);
  assert.ok(origins.length >= 4, `${origins.length} service areas`);
  // Each at a real station on the right of the road, apart from the next.
  for (const o of origins) assert.ok(data.fuel.some(([at, lat]) => at === o + 580 && lat > 12));
  for (let i = 1; i < origins.length; i++) assert.ok(origins[i] - origins[i - 1] >= 2500);
  // Clear of the overpasses 1.55–3.2 km into each 12 km.
  for (const o of origins)
    for (const u of [o + 200, o + 1300]) {
      const m = ((u % 12000) + 12000) % 12000;
      assert.ok(m < 1550 || m > 3200);
    }
});

test('a route bends smoothly between its samples rather than at each', async () => {
  const { refineSamples, routeRefine } = await import('../public/route.js');
  // A bend drawn as straight runs 10 m long: the curve keeps every sample
  // and its heading turns a little at each finer point instead of all at
  // once at the samples.
  const coarse = Array.from({ length: 30 }, (_, i) => (i < 10 ? 0 : 0.02 * (i - 10) ** 2 * 10));
  const fine = refineSamples(coarse, routeRefine);
  coarse.forEach((v, i) => assert.ok(Math.abs(fine[i * routeRefine] - v) < 1e-4));
  const turn = (a, i, h) => (a[i + 1] - a[i]) / h - (a[i] - a[i - 1]) / h;
  let coarseMax = 0,
    fineMax = 0;
  for (let i = 1; i < coarse.length - 1; i++)
    coarseMax = Math.max(coarseMax, Math.abs(turn(coarse, i, 10)));
  // (Away from the last sample, where the curve has nothing beyond it.)
  for (let i = 1; i < fine.length - 2 * routeRefine; i++)
    fineMax = Math.max(fineMax, Math.abs(turn(fine, i, 10 / routeRefine)));
  assert.ok(fineMax < coarseMax / 2.5, `${fineMax} vs ${coarseMax}`);
});

test('A place-name board is as long as its name needs', async () => {
  const { boardWidth } = await import('../public/route-signs.js');
  const short = boardWidth('enter', 'Надія'),
    long = boardWidth('enter', 'Червонокам’яне');
  assert.ok(long > short + 0.5, `${short.toFixed(2)} m and ${long.toFixed(2)} m`);
  assert.ok(short >= 1.3 && long <= 3.2);
  // The blue sign to a village off the road has room for its arrow too.
  assert.ok(boardWidth('turn', 'Надія') > short);
});
