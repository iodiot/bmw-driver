import * as THREE from 'three';
import {
  branchOffset,
  forecourtDepth,
  fuelStationPlace,
  roadBranch,
  roadCenterSlope,
  roadCenterZ,
  roadLateral,
  nearestService,
} from './road-profile.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Kit, canvasTexture } from './build-kit.js';
import { addSurfaceDetail } from './surface-detail.js';
import { groupShadow } from './sun-shadows.js';

// A roadside fuel station on the country road, on its far side where it
// runs beside the motorway, as along Ukrainian highways: a forecourt with a
// white canopy over three pump islands, its fascia in the brand's green, a
// shop with a glass front behind, and a tall price sign between the
// motorway and the track, read from the motorway: a WOG, as on Ukraine's
// highways (its name in white on its green, a WOG CAFE in the shop; the
// lettering is ours, not the chain's logo). Under the canopy at night the
// lights come on.
//
// Stop beside a pump and the tank fills (see FuelTank): the cluster's range
// climbs, and driving off (or a full tank) shows what went in and its cost.
export const fuelPrices = Object.freeze([
  { grade: 'А-95+', price: 58.99 },
  { grade: 'А-95', price: 55.49 },
  { grade: 'ДП', price: 53.99 },
  { grade: 'ГАЗ', price: 31.99 },
]);
// The M5 takes А-95+ (super plus).
export const fuelPrice = fuelPrices[0].price;
// Pump islands along the forecourt (x) and their row from the track (z), in
// the station's frame: x along the road, z away from the track's far edge.
// The price sign's place: along the road from the forecourt's middle, and
// out from the service lane's far edge.
export const priceSignPlace = Object.freeze({ along: -62, out: 2.6 });
// The islands run along the road, a lane either side of them `pumpLane` m
// from their middle: a car draws up beside a pump along the road.
export const pumpIslands = Object.freeze([-8, 0, 8]);
export const pumpRow = 12;
export const pumpLane = 2.4;
// The way through the station (m along from the forecourt's middle): over
// from the service lane onto the lane beside the pumps (on the road's side
// of the islands) between `turnIn`, back to the service lane between
// `turnOut`; paved `width` wide where it runs off the forecourt.
export const forecourtWay = Object.freeze({
  turnIn: Object.freeze([-56, -20]),
  turnOut: Object.freeze([16, 52]),
  width: 5.2,
});
// (Its bend eases in and out: the curvature too starts and ends at nought,
// so the wheel turns smoothly rather than with a jerk at each end.)
const ease = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * t * (t * (6 * t - 15) + 10);
};
// How far over from the service lane onto the way past the pumps (0–1).
export function wayShare(along) {
  const [a, b] = forecourtWay.turnIn,
    [c, d] = forecourtWay.turnOut;
  return ease(a, b, along) * (1 - ease(c, d, along));
}
// The way's middle, out from the service lane's far edge.
export const wayDepth = (along) =>
  -roadBranch.halfWidth + (pumpRow - pumpLane + roadBranch.halfWidth) * wayShare(along);
const brandGreen = 0x109b3c;

// The steel barrier along the outside of the way off, leading back to the
// motorway (m along), and how far out from the way's middle it stands.
export const wayBarriers = Object.freeze([
  Object.freeze([fuelStationPlace.length / 2 + 8, forecourtWay.turnOut[1] + 6]),
]);
export const wayBarrierOut = forecourtWay.width / 2 + 2.6;
// The station's concrete reaches this far either way along the road from
// its middle, and this deep from the service lane's edge.
export const stationApron = Object.freeze({ along: 46, depth: 38 });

// How much is in the tank at the start: half the time it is nearly empty
// (6–24 L, so the first fuel station is worth a stop), else there is
// plenty (36–76 L) and the car drives past. `?fuel=40` sets it.
export function startingLitres(random = Math.random, search = globalThis.location?.search) {
  const given = Number(new URLSearchParams(search ?? '').get('fuel'));
  if (given > 0) return Math.min(80, given);
  const low = random() < 0.5;
  return Math.round(low ? 6 + 18 * random() : 36 + 40 * random());
}

// The car's fuel: an 80 L tank, by default only 10 L in it, using about
// 14 L/100 km. It fills at a pump at `rate` litres a second (far
// faster than a real pump, for a game: a full tank in some 15 s).
export class FuelTank {
  constructor(litres = 10) {
    this.capacity = 80;
    this.litres = litres;
    this.perMetre = 0.14 / 1000;
    this.rate = 5;
    this.filling = null;
  }
  get rangeKm() {
    return (this.litres / 14) * 100;
  }
  // Uses fuel for the distance driven.
  burn(metres) {
    this.litres = Math.max(0, this.litres - Math.max(0, metres) * this.perMetre);
  }
  // Fills while `atPump`; returns {litres, cost} when a fill ends (the car
  // leaves or the tank is full), else null.
  step(dt, atPump) {
    if (atPump && this.litres < this.capacity - 0.01) {
      this.filling ??= { litres: 0 };
      const add = Math.min(this.rate * dt, this.capacity - this.litres);
      this.litres += add;
      this.filling.litres += add;
      if (this.litres < this.capacity - 0.01) return null;
    }
    if (!this.filling) return null;
    const { litres } = this.filling;
    this.filling = null;
    return litres > 0.05 ? { litres, cost: litres * fuelPrice } : null;
  }
}

// Cars parked at the station whose middle is at `u`: nosed in by the shop's
// sides and now and then one filling up in the far lane, as {x, lat, yaw,
// pick} (`pick`, 0–1, chooses the car). The same ones each time it comes by.
const parkingSpots = Object.freeze([
  [-14.4, 24, Math.PI / 2],
  [-17.5, 24, -Math.PI / 2],
  [-20.6, 24, Math.PI / 2],
  [12.4, 24, -Math.PI / 2],
  [15.5, 24, Math.PI / 2],
  [6.5, pumpRow + pumpLane, 0],
]);
export function stationParking(u) {
  let seed = (Math.round(u) * 2654435761) >>> 0;
  const random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // (Placed as the station is: turned to the road at its middle.)
  const edge = (branchOffset(u) ?? roadBranch.separation) + roadBranch.halfWidth,
    turn = -Math.atan(roadCenterSlope(u)),
    c = Math.cos(turn),
    s = Math.sin(turn),
    z0 = roadCenterZ(u) + edge;
  const spots = [];
  for (const [along, depth, yaw] of parkingSpots) {
    const taken = random(),
      pick = random();
    if (taken >= 0.6) continue;
    const x = u + along * c + depth * s,
      z = z0 - along * s + depth * c;
    spots.push({
      x,
      lat: z - roadCenterZ(x),
      yaw: yaw + turn + Math.atan(roadCenterSlope(x)),
      pick,
    });
  }
  return spots;
}

// Whether a car at x, z (moving at `speed`) stands at a pump: beside an
// island, under the canopy, all but stopped.
export function atPump(x, z, speed) {
  if (speed > 0.4) return false;
  const depth = forecourtDepth(x, roadLateral(x, z));
  if (depth === null) return false;
  const along = x - nearestService(x, fuelStationPlace.at);
  const beside = Math.abs(depth - pumpRow);
  return pumpIslands.some((p) => Math.abs(along - p) < 3.2) && beside > 0.9 && beside < 4;
}

const green = '#109b3c',
  lime = '#e9ee1c',
  wogFont = (size) => `900 ${size}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
// The brand's round badge: a lime disc ringed in dark green with a W.
function badge(g, x, y, r) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = lime;
  g.fill();
  g.lineWidth = r * 0.16;
  g.strokeStyle = '#0b6e2b';
  g.beginPath();
  g.arc(x, y, r * 0.86, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#0b6e2b';
  g.font = wogFont(r * 1.1);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('W', x, y + r * 0.06);
}
// The canopy's fascia: bright green, shading darker toward its foot, the
// name in lime by its badge (a lit lime strip runs along its foot).
function fasciaTexture() {
  return canvasTexture(1024, 96, (g, w, h) => {
    const shade = g.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, '#1db446');
    shade.addColorStop(1, '#0c8834');
    g.fillStyle = shade;
    g.fillRect(0, 0, w, h);
    badge(g, w / 2 - 105, h / 2 - 5, 34);
    g.fillStyle = lime;
    g.font = wogFont(56);
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText('WOG', w / 2 - 58, h / 2 - 3);
  });
}

// The price sign: a white head with the badge and the name in green, then
// the prices in red on black on the green.
function priceTexture() {
  return canvasTexture(256, 640, (g, w, h) => {
    g.fillStyle = green;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, 150);
    badge(g, w / 2, 52, 34);
    g.fillStyle = green;
    g.font = wogFont(46);
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillText('WOG', w / 2, 136);
    fuelPrices.forEach(({ grade, price }, i) => {
      const y = 168 + i * 112;
      g.fillStyle = '#0b0d0f';
      g.fillRect(16, y, w - 32, 96);
      g.fillStyle = '#ffffff';
      g.font = 'bold 30px "Helvetica Neue", Arial, sans-serif';
      g.textAlign = 'left';
      g.fillText(grade, 28, y + 36);
      g.fillStyle = '#ff3b2f';
      g.font = 'bold 50px "Courier New", monospace';
      g.textAlign = 'right';
      g.fillText(price.toFixed(2), w - 26, y + 84);
    });
  });
}

// The pumps' numbers, 1 to 6: a white plate edged in lime, the number in
// green, side by side.
function pumpNumberTexture() {
  return canvasTexture(384, 64, (g, w, h) => {
    for (let i = 0; i < 6; i++) {
      const x = i * 64;
      g.fillStyle = lime;
      g.fillRect(x, 0, 64, h);
      g.fillStyle = '#ffffff';
      g.fillRect(x + 5, 5, 54, h - 10);
      g.fillStyle = '#0b6e2b';
      g.font = wogFont(42);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(i + 1), x + 32, h / 2 + 2);
    }
  });
}

// What shows through the shop's glass: a lit ceiling, shelves of goods, the
// café's counter with its menu boards and the window's mullions.
function shopInteriorTexture() {
  return canvasTexture(1024, 192, (g, w, h) => {
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const back = g.createLinearGradient(0, 0, 0, h);
    back.addColorStop(0, '#f4efe2');
    back.addColorStop(0.55, '#d9d2c2');
    back.addColorStop(1, '#8d877c');
    g.fillStyle = back;
    g.fillRect(0, 0, w, h);
    // Light strips along the ceiling.
    g.fillStyle = '#ffffff';
    for (let x = 30; x < w; x += 120) g.fillRect(x, 8, 70, 6);
    // Shelves of goods along the left two thirds.
    const goods = ['#d23b2e', '#f2c230', '#2f7fd0', '#109b3c', '#f08a24', '#7b3fa0', '#ffffff'];
    for (let x = 20; x < 610; x += 150)
      for (let row = 0; row < 4; row++) {
        const y = 60 + row * 30;
        g.fillStyle = '#5b5f63';
        g.fillRect(x, y + 22, 128, 4);
        for (let px = x + 2; px < x + 124; px += 7 + random() * 6) {
          g.fillStyle = goods[Math.floor(random() * goods.length)];
          const ph = 10 + random() * 12;
          g.fillRect(px, y + 22 - ph, 5 + random() * 3, ph);
        }
      }
    // The café: menu boards over a green counter, a coffee machine.
    g.fillStyle = '#1c2024';
    g.fillRect(660, 40, 320, 54);
    g.fillStyle = lime;
    g.font = wogFont(22);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('WOG CAFE', 740, 67);
    g.fillStyle = '#e8e2d0';
    for (let i = 0; i < 4; i++) g.fillRect(830 + (i % 2) * 70, 52 + Math.floor(i / 2) * 20, 56, 8);
    g.fillStyle = green;
    g.fillRect(650, 132, 350, 60);
    g.fillStyle = lime;
    g.fillRect(650, 132, 350, 5);
    g.fillStyle = '#2a2d31';
    g.fillRect(700, 108, 40, 26);
    g.fillRect(880, 112, 60, 22);
    // People: one at the counter, one by the shelves.
    g.fillStyle = 'rgba(40, 44, 50, 0.85)';
    for (const [x, s] of [
      [790, 1],
      [330, 0.95],
    ]) {
      g.beginPath();
      g.arc(x, 110 - 22 * s, 9 * s, 0, Math.PI * 2);
      g.fill();
      g.fillRect(x - 12 * s, 110 - 12 * s, 24 * s, 90);
    }
    // The window's mullions.
    g.fillStyle = '#2e3236';
    for (let x = 0; x <= w; x += w / 9) g.fillRect(x - 3, 0, 6, h);
  });
}

function shopSignTexture() {
  return canvasTexture(512, 64, (g, w, h) => {
    g.fillStyle = green;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    g.font = wogFont(32);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('WOG CAFE · MARKET · 24', w / 2 + 24, h / 2 + 2);
    badge(g, 46, h / 2, 24);
  });
}

function station() {
  const group = new THREE.Group();
  group.name = 'Fuel station';
  const kit = new Kit(),
    // The slab and its paint, apart: they cast no shadow (a shadow of the
    // forecourt laid on the forecourt flickered).
    ground = new Kit(),
    // What glows: the lime strips and the canopy's downlights.
    glow = new Kit();
  const { length, from, depth } = fuelStationPlace;
  // The forecourt: a slab of concrete, thin so the car's wheels sit on it.
  // (Five millimetres: the car's wheels stand on the land beneath, and a
  // thicker slab hid the tyres' feet.)
  // (In strips two metres long: the land rises and falls along the road,
  // and one long slab drawn straight between its ends sank into it on a
  // crest.)
  for (let a = -length / 2; a < length / 2; a += 2)
    ground.box(2, 0.005, depth, a + 1, 0, from + depth / 2, 0x9a9ea2);
  // And all round it, concrete as far as the station's ground goes: behind
  // the shop and either side, down to the ways on and off (and the barrier
  // along the way off). In strips, so it lies on the land's rise and fall.
  const { along: apronAlong, depth: apronDepth } = stationApron,
    back = from + depth;
  for (let a = -apronAlong; a < apronAlong; a += 2)
    ground.box(2, 0.005, apronDepth - back, a + 1, 0, (back + apronDepth) / 2, 0x9a9ea2);
  const half = forecourtWay.width / 2;
  // Either side, down to the curving ways on and off: its edge follows the
  // way's curve metre by metre (laid in strips, each square-ended, its edge
  // went down in steps), out round the barrier along the way off.
  const clear = (u) => {
    let out = half + 0.35;
    for (const [p, q] of wayBarriers) {
      const t = Math.min(
        Math.max(0, Math.min(1, (u - (p - 3)) / 2)),
        Math.max(0, Math.min(1, (q + 3 - u) / 2))
      );
      out += (wayBarrierOut + 0.4 - half - 0.35) * t * t * (3 - 2 * t);
    }
    return Math.min(back, wayDepth(u) + out);
  };
  const apron = [];
  for (const side of [-1, 1])
    for (let a = length / 2; a < apronAlong; a += 1) {
      const [u0, u1] = side > 0 ? [a, a + 1] : [-a - 1, -a];
      const [n0, n1] = [clear(u0), clear(u1)];
      if (n0 > back - 0.3 && n1 > back - 0.3) continue;
      // (Two triangles facing up, as the way's asphalt is laid.)
      apron.push(u0, 0.005, n0, u0, 0.005, back, u1, 0.005, back);
      apron.push(u0, 0.005, n0, u1, 0.005, back, u1, 0.005, n1);
    }
  const apronEdges = new THREE.BufferGeometry();
  apronEdges.setAttribute('position', new THREE.Float32BufferAttribute(apron, 3));
  apronEdges.computeVertexNormals();
  ground.add(apronEdges, 0x9a9ea2);
  // The way on from the service lane and off again, where it runs off the
  // forecourt: asphalt along its curve from the lane's edge, a kerb along
  // each side, and a steel barrier along the outside of the way off, so the
  // way on and the way back to the motorway read at a glance.
  const stretches = [
    [forecourtWay.turnIn[0] - 4, -length / 2 + 0.5],
    [length / 2 - 0.5, forecourtWay.turnOut[1] + 4],
  ];
  const strip = [];
  for (const [a0, a1] of stretches)
    for (let a = a0; a < a1; a += 1) {
      const b = Math.min(a + 1, a1);
      // (Its inner edge reaches 0.45 m into the service lane, over the lane's
      // edge line and its gravelly edge: begun at the edge, a strip of
      // gravel showed between the lane and the way.)
      const edges = (u) => [Math.max(-0.45, wayDepth(u) - half), wayDepth(u) + half];
      const [p0, q0] = edges(a),
        [p1, q1] = edges(b);
      if (q0 < 0.4 && q1 < 0.4) continue;
      // (Two triangles a metre long, facing up.)
      strip.push(
        a,
        0.004,
        p0,
        a,
        0.004,
        q0,
        b,
        0.004,
        q1,
        a,
        0.004,
        p0,
        b,
        0.004,
        q1,
        b,
        0.004,
        p1
      );
      const turn = -Math.atan2(wayDepth(b) - wayDepth(a), b - a);
      const mid = (a + b) / 2;
      // Kerbs, where the way is clear of the service lane.
      if (wayDepth(mid) - half > 0.4)
        kit.box(1.04, 0.14, 0.18, mid, 0, wayDepth(mid) - half - 0.09, 0xd2d4d6, turn);
      kit.box(1.04, 0.14, 0.18, mid, 0, wayDepth(mid) + half + 0.09, 0xd2d4d6, turn);
    }
  const way = new THREE.BufferGeometry();
  way.setAttribute('position', new THREE.Float32BufferAttribute(strip, 3));
  way.computeVertexNormals();
  for (const [a, b] of wayBarriers)
    for (let u = a; u < b; u += 2) {
      const z = wayDepth(u + 1) + wayBarrierOut,
        turn = -Math.atan2(wayDepth(u + 2) - wayDepth(u), 2);
      kit.box(0.1, 0.75, 0.1, u, 0, wayDepth(u) + wayBarrierOut, 0x8c9297);
      kit.box(2.04, 0.32, 0.06, u + 1, 0.42, z, 0xc2c8cd, turn);
    }
  // Paint on it: a dashed line along each side under the canopy (through
  // its columns), arrows in the lanes either side of the islands showing
  // the way through (in from the left, out to the right) and a stop line
  // across each lane at each island's front end.
  const paint = 0xe8e8e2,
    y = 0.008;
  for (const z of [pumpRow - 4.4, pumpRow + 4.4])
    for (let x = -24; x < 24; x += 1.6) ground.box(0.8, 0.004, 0.12, x + 0.4, y, z, paint);
  const arrowAt = (x, z) => {
    ground.box(2.2, 0.004, 0.22, x - 0.6, y, z, paint);
    for (const side of [-1, 1])
      ground.box(1, 0.004, 0.22, x + 0.55, y, z + side * 0.3, paint, side * 0.75);
  };
  for (const x of [-20, 18])
    for (const z of [pumpRow - pumpLane, pumpRow + pumpLane]) arrowAt(x, z);
  for (const x of pumpIslands)
    for (const side of [-1, 1])
      ground.box(0.2, 0.004, 1.9, x + 2.75, y, pumpRow + side * pumpLane, paint);
  // Kerbs round the islands (along the road) and the dispensers on them:
  // on a dark plinth, a white body with the brand's green band on top, and
  // on each face (toward each lane) a dark display with its price strip,
  // the nozzles in their black holsters, each with its short hose.
  for (const x of pumpIslands) {
    kit.box(5.2, 0.205, 1.4, x, 0.015, pumpRow, 0xd9dcde);
    for (const px of [x - 1.3, x + 1.3]) {
      kit.box(0.6, 0.22, 0.96, px, 0.22, pumpRow, 0x3a3f44);
      kit.box(0.55, 1.68, 0.9, px, 0.44, pumpRow, brandGreen);
      kit.box(0.57, 0.32, 0.92, px, 1.72, pumpRow, 0x0b6e2b);
      kit.box(0.59, 0.04, 0.94, px, 2.04, pumpRow, 0xdfe3e6);
      for (const face of [-1, 1]) {
        const fz = pumpRow + face * 0.455;
        kit.box(0.42, 0.36, 0.02, px, 1.18, fz, 0x14181c);
        kit.box(0.36, 0.07, 0.025, px, 1.42, fz + face * 0.004, 0xd8f0a8);
        for (const dx of [-0.16, 0, 0.16]) {
          kit.box(0.07, 0.2, 0.08, px + dx, 0.82, fz + face * 0.04, 0x1b1d20);
          // The hose: a short loop from the body down into the nozzle,
          // close against the face (wide loops overlapped into a tangle).
          const hose = new THREE.TorusGeometry(0.075, 0.004, 5, 10, Math.PI);
          hose.rotateZ(Math.PI);
          kit.add(hose, 0x22252a, new THREE.Matrix4().setPosition(px + dx, 1.0, fz + face * 0.03));
        }
      }
      // Its number on a plate above it (see below), on a short stalk.
      kit.box(0.06, 0.3, 0.06, px, 2.08, pumpRow, 0x8c9297);
      kit.box(0.54, 0.54, 0.05, px, 2.36, pumpRow, 0xe9ee1c);
    }
    // Bollards at the islands' ends, and a bin.
    for (const bx of [x - 2.9, x + 2.9]) kit.cylinder(0.11, 0.9, bx, 0.015, pumpRow, 0xf2c230);
    kit.cylinder(0.2, 0.75, x, 0.22, pumpRow, 0x5b636b);
  }
  // The canopy's columns: white, clad in the brand's green for their lower
  // half, a bright ring at the top of the cladding.
  for (const x of [-12, -4, 4, 12])
    for (const z of [pumpRow - 4.4, pumpRow + 4.4]) {
      kit.box(0.45, 5.4, 0.45, x, 0, z, 0xeef0f2);
      kit.box(0.55, 2.8, 0.55, x, 0, z, brandGreen);
      glow.box(0.58, 0.08, 0.58, x, 2.8, z, 0xe9ee1c);
    }
  // The pumps' numbers: a plate each way on each dispenser.
  const plates = [];
  pumpIslands.forEach((x, i) =>
    [x - 1.3, x + 1.3].forEach((px, j) => {
      for (const face of [-1, 1]) {
        const plate = new THREE.PlaneGeometry(0.5, 0.5);
        const uv = plate.attributes.uv;
        for (let k = 0; k < uv.count; k++) uv.setX(k, (2 * i + j + uv.getX(k)) / 6);
        if (face < 0) plate.rotateY(Math.PI);
        plate.translate(px, 2.63, pumpRow + face * 0.03);
        plates.push(plate);
      }
    })
  );
  const numbers = new THREE.MeshStandardMaterial({
    map: pumpNumberTexture(),
    roughness: 0.5,
    emissive: 0xffffff,
    emissiveIntensity: 0,
  });
  numbers.emissiveMap = numbers.map;
  const numberPlates = new THREE.Mesh(mergeGeometries(plates), numbers);
  numberPlates.name = 'Fuel station pump numbers';
  group.add(numberPlates);
  // The canopy's lit lime strip along its foot all round, and its
  // downlights: over each lane and along each side.
  glow.box(30.08, 0.14, 0.06, 0, 5.4, pumpRow - 6.02, 0xe9ee1c);
  glow.box(30.08, 0.14, 0.06, 0, 5.4, pumpRow + 6.02, 0xe9ee1c);
  for (const end of [-1, 1]) glow.box(0.06, 0.14, 12.08, end * 15.02, 5.4, pumpRow, 0xe9ee1c);
  for (let x = -13.5; x <= 13.5; x += 4.5)
    for (const dz of [-5.1, -pumpLane, pumpLane, 5.1]) {
      const disc = new THREE.CircleGeometry(dz === -5.1 || dz === 5.1 ? 0.16 : 0.22, 14);
      disc.rotateX(Math.PI / 2);
      glow.add(disc, 0xffffff, new THREE.Matrix4().setPosition(x, 5.393, pumpRow + dz));
    }
  // The shop: walls, a flat roof with a parapet, a glass front (see below)
  // and a door frame.
  const shopZ = from + depth - 6.5;
  kit.box(18, 4.2, 9, 0, 0, shopZ + 2.5, 0xe8e6e0);
  kit.box(18.4, 0.6, 9.4, 0, 4.2, shopZ + 2.5, 0x2e3236);
  // (A lime strip lit along the parapet's foot.)
  glow.box(18.44, 0.1, 0.05, 0, 4.2, shopZ - 2.23, 0xe9ee1c);
  kit.box(0.3, 4.2, 0.3, -9.05, 0, shopZ - 2.05, 0x2e3236);
  kit.box(0.3, 4.2, 0.3, 9.05, 0, shopZ - 2.05, 0x2e3236);
  // The door in the glass front: its frame and handles.
  kit.box(1.9, 2.4, 0.08, 4, 0, shopZ - 2.12, 0x2e3236);
  for (const dx of [-0.12, 0.12]) kit.box(0.04, 0.9, 0.06, 4 + dx, 0.7, shopZ - 2.19, 0xc9ced3);
  // Air-conditioning units on the roof.
  for (const x of [-5, 0.5]) {
    kit.box(1.4, 0.8, 1, x, 4.8, shopZ + 4, 0xc8ccd0);
    kit.cylinder(0.32, 0.04, x, 5.6, shopZ + 4, 0x40464c, 16);
  }
  // An air and water post, a bin, a bench and an ice chest by the shop, and
  // a cage of gas cylinders at its corner.
  kit.box(0.4, 1.3, 0.4, 13, 0.015, shopZ - 3, 0x2a62a8);
  kit.cylinder(0.25, 0.8, -13, 0.015, shopZ - 3, 0x3a3f44);
  kit.box(1.8, 0.08, 0.45, -6.5, 0.45, shopZ - 2.6, 0x8a6a48);
  for (const dx of [-0.75, 0.75]) kit.box(0.08, 0.45, 0.4, -6.5 + dx, 0.015, shopZ - 2.6, 0x3a3f44);
  kit.box(1.3, 0.85, 0.7, 7.2, 0.015, shopZ - 2.6, 0xf2f4f6);
  kit.box(1.32, 0.12, 0.72, 7.2, 0.89, shopZ - 2.6, 0x2f7fd0);
  kit.box(1.6, 1.6, 0.8, -10.4, 0.015, shopZ - 1.4, 0x3c4247);
  for (let i = 0; i < 4; i++)
    kit.cylinder(0.15, 1.2, -11 + i * 0.38, 0.12, shopZ - 1.4, 0xd23b2e, 12);
  const solid = new THREE.Mesh(
    kit.geometry(),
    // Concrete panels' joints on the forecourt, plaster on the walls.
    addSurfaceDetail(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05 }),
      { joints: 4.5 }
    )
  );
  solid.name = 'Fuel station';
  solid.castShadow = solid.receiveShadow = true;
  group.add(solid);
  const lit = new THREE.MeshBasicMaterial({ vertexColors: true });
  const lights = new THREE.Mesh(glow.geometry(), lit);
  lights.name = 'Fuel station lights';
  group.add(lights);
  // (Drawn over the land beneath it, which at a glancing angle showed
  // through the thin slab as grass.)
  const forecourt = new THREE.Mesh(
    ground.geometry(),
    addSurfaceDetail(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.75,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -4,
      }),
      { joints: 4.5 }
    )
  );
  forecourt.name = 'Fuel station forecourt';
  forecourt.receiveShadow = true;
  forecourt.userData.noShadow = true;
  group.add(forecourt);
  // The ways on and off: asphalt the road's shade, without the concrete's
  // panel joints (it was lighter and bluer than the lane it leaves, and
  // jointed as if paved in slabs).
  const wayMesh = new THREE.Mesh(
    way,
    new THREE.MeshStandardMaterial({
      name: 'Fuel station way',
      color: 0x4a4b4d,
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    })
  );
  wayMesh.name = 'Fuel station way';
  wayMesh.receiveShadow = true;
  wayMesh.userData.noShadow = true;
  group.add(wayMesh);
  // The canopy: white, its fascia green with the brand on both long sides,
  // its underside lit at night.
  const fasciaMap = fasciaTexture();
  const fascia = new THREE.MeshStandardMaterial({
    map: fasciaMap,
    roughness: 0.6,
    // Backlit at night.
    emissive: 0xffffff,
    emissiveMap: fasciaMap,
    emissiveIntensity: 0,
  });
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f5f6, roughness: 0.7 });
  const underside = new THREE.MeshStandardMaterial({
    color: 0xe9ecef,
    roughness: 0.9,
    emissive: 0xfff4dc,
    emissiveIntensity: 0,
  });
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(30, 1.1, 12), [
    fascia,
    fascia,
    white,
    underside,
    fascia,
    fascia,
  ]);
  canopy.position.set(0, 5.95, pumpRow);
  canopy.name = 'Fuel station canopy';
  group.add(canopy);
  // The shop's glass front and its sign; the windows glow at night.
  // (The shop inside seen through it, lit by day too, brighter at night.)
  const glass = new THREE.MeshStandardMaterial({
    map: shopInteriorTexture(),
    color: 0x9aa6ae,
    roughness: 0.08,
    metalness: 0.25,
    emissive: 0xffffff,
    emissiveIntensity: 0.2,
  });
  glass.emissiveMap = glass.map;
  const front = new THREE.Mesh(new THREE.PlaneGeometry(17.4, 3.2), glass);
  front.rotation.y = Math.PI;
  // (Clear of the wall by a few centimetres, so the two never flicker.)
  front.position.set(0, 1.9, shopZ - 2.06);
  front.name = 'Fuel station shop window';
  const shopSign = new THREE.MeshStandardMaterial({
    map: shopSignTexture(),
    roughness: 0.5,
    emissive: 0xffffff,
    emissiveIntensity: 0,
  });
  shopSign.emissiveMap = shopSign.map;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.1), shopSign);
  sign.rotation.y = Math.PI;
  sign.position.set(0, 3.85, shopZ - 2.1);
  group.add(front, sign);
  // At night the canopy's lights fall on the forecourt: a soft pool of
  // light laid on it (cheaper than lights, which would cost every pixel).
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 20),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(256, 160, (g, w, h) => {
        const grd = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
        grd.addColorStop(0, 'rgba(255,244,220,1)');
        grd.addColorStop(0.55, 'rgba(255,240,210,0.55)');
        grd.addColorStop(1, 'rgba(255,240,210,0)');
        g.fillStyle = grd;
        g.save();
        g.scale(1, h / w);
        g.fillRect(0, 0, w, w);
        g.restore();
      }),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
  );
  pool.rotation.x = -Math.PI / 2;
  // (Just over the slab: higher, it lit the columns' feet through it.)
  pool.position.set(0, 0.01, pumpRow);
  pool.name = 'Fuel station light pool';
  pool.visible = false;
  group.add(pool);
  return { group, underside, glass, pool, fascia, lit, numbers, shopSign };
}

function priceSign() {
  const group = new THREE.Group();
  group.name = 'Fuel price sign';
  const kit = new Kit();
  // Thin along the road, its faces toward the traffic either way.
  kit.box(0.7, 9.4, 2.6, 0, 0, 0, 0xe9ebed);
  kit.box(1, 0.5, 2.9, 0, 0, 0, 0x5c6166);
  const pylon = new THREE.Mesh(
    kit.geometry(),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 })
  );
  pylon.castShadow = true;
  const face = new THREE.MeshStandardMaterial({
    map: priceTexture(),
    roughness: 0.5,
    emissive: 0xffffff,
    emissiveMap: null,
    emissiveIntensity: 0,
  });
  face.emissiveMap = face.map;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 5.75), face);
  // Facing the motorway's traffic coming along it (−x).
  panel.rotation.y = -Math.PI / 2;
  // (A few centimetres clear of the pylon, so they never flicker.)
  panel.position.set(-0.4, 6, 0);
  const back = panel.clone();
  back.rotation.y = Math.PI / 2;
  back.position.x = 0.4;
  group.add(pylon, panel, back);
  return { group, face };
}

export function setupFuelStation(scene) {
  const { group, underside, glass, pool, fascia, lit, numbers, shopSign } = station();
  scene.add(group);
  const sign = priceSign();
  scene.add(sign.group);
  const shadows = [
    // (Laid on the forecourt's top, not under it.)
    groupShadow(scene, group, 'Fuel station shadow', { height: 0.07 }),
    groupShadow(scene, sign.group, 'Fuel price sign shadow'),
  ];
  const lampAt = new THREE.Vector3();
  return {
    group,
    // Where the canopy's lamps hang (world x and z by turns, pushed onto
    // `out`), while lit: their light streaks a wet road.
    lamps(out = []) {
      if (!group.visible || !pool.visible) return out;
      group.updateMatrixWorld();
      for (const x of [-16, 0, 16])
        for (const z of [pumpRow - 3.5, pumpRow + 3.5]) {
          lampAt.set(x, 5.5, z).applyMatrix4(group.matrixWorld);
          out.push(lampAt.x, lampAt.z);
        }
      return out;
    },
    // Places it at its nearest occurrence to x; `night` (0–1) lights the
    // canopy, the shop and the sign; `sun` and `strength` lay its shadow.
    update(x, night = 0, sun = null, strength = 0) {
      const u = nearestService(x, fuelStationPlace.at);
      // Not drawn at all when far off.
      const near = Math.abs(u - x) < 900;
      group.visible = sign.group.visible = near;
      if (!near) {
        for (const s of shadows) s.mesh.visible = false;
        return;
      }
      const edge = (branchOffset(u) ?? roadBranch.separation) + roadBranch.halfWidth;
      const turn = -Math.atan(roadCenterSlope(u));
      group.position.set(u, 0, roadCenterZ(u) + edge);
      group.rotation.y = turn;
      // The price sign by the service lane, before the forecourt.
      const signAt = u + priceSignPlace.along;
      sign.group.position.set(signAt, 0, roadCenterZ(signAt) + edge + priceSignPlace.out);
      sign.group.rotation.y = -Math.atan(roadCenterSlope(signAt));
      underside.emissiveIntensity = 0.6 * night;
      fascia.emissiveIntensity = 0.75 * night;
      // The strips and downlights: bright paint by day, lamps at night.
      lit.color.setScalar(0.9 + 0.8 * night);
      numbers.emissiveIntensity = 0.55 * night;
      shopSign.emissiveIntensity = 0.6 * night;
      pool.visible = night > 0.02;
      pool.material.opacity = 0.55 * night;
      glass.emissiveIntensity = 0.2 + 0.6 * night;
      sign.face.emissiveIntensity = 0.5 * night;
      for (const s of shadows) s.update(sun, strength);
    },
  };
}
