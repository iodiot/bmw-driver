import { roadGrade } from './terrain.js';
import {
  laneCount,
  oncomingLanes,
  roadLanes,
  roadCenterZ,
  roadCenterSlope,
} from './road-profile.js';
import { bumpSpeed } from './lane-keeping.js';
import { structureLayout, nearestOccurrence } from './road-structures.js';
import {
  checkpointAt,
  checkpointSpeed,
  checkpoints,
  parkedSpots,
  slalomLat,
} from './checkpoints.js';
import { stationParking } from './fuel-station.js';
import { fuelStationPlace, servicesBetween } from './road-profile.js';

// Traffic on the motorway: cars, vans and lorries in the three lanes, all
// going the car's way (the carriageway is one-way). Each keeps its own
// pace with the intelligent driver model (easing up to its speed, keeping a
// time gap to whatever is ahead, braking harder the faster it closes), keeps
// right, overtakes on the left with its indicator on, slows for the speed
// bumps and the tunnel's 100 km/h. The car itself is one of the road users:
// traffic brakes behind it and goes round it. Vehicles live in a window
// round the car and are taken from behind it to far ahead (or the other way
// round), out of sight beyond the haze.

// Lanes by index: 0 the left (fast) lane, 2 the right one.
const lanes = roadLanes;
// Lanes a vehicle keeps to, given for three (0 the fast one) and taken to
// the road's: on two, the left stays left and the others go to the right.
const fit = (list) =>
  Object.freeze([
    ...new Set(
      list.map((i) => (i === 0 ? 0 : Math.min(laneCount - 1, Math.max(1, i - (3 - laneCount)))))
    ),
  ]);
export const vehicleTypes = Object.freeze({
  hatch: {
    length: 4.25,
    width: 1.79,
    speed: [28, 36],
    lanes: fit([0, 1, 2]),
    weight: 1,
    lorry: false,
  },
  sedan: {
    length: 4.8,
    width: 1.83,
    speed: [30, 38],
    lanes: fit([0, 1, 2]),
    weight: 1,
    lorry: false,
  },
  suv: {
    length: 4.65,
    width: 1.88,
    speed: [28, 35],
    lanes: fit([0, 1, 2]),
    weight: 2.5,
    lorry: false,
  },
  // An estate, a people carrier and a double-cab pickup with its bed
  // covered, as common on Ukrainian roads as the rest.
  wagon: {
    length: 4.85,
    width: 1.84,
    speed: [29, 37],
    lanes: fit([0, 1, 2]),
    weight: 1,
    lorry: false,
  },
  minivan: {
    length: 4.7,
    width: 1.86,
    speed: [27, 33],
    lanes: fit([1, 2]),
    weight: 1,
    lorry: false,
  },
  pickup: {
    length: 5.3,
    width: 1.86,
    speed: [27, 34],
    lanes: fit([0, 1, 2]),
    weight: 1,
    lorry: false,
  },
  van: {
    length: 5.93,
    width: 2.0,
    speed: [25, 30],
    lanes: fit([1, 2]),
    weight: 0.5,
    lorry: false,
    van: true,
  },
  // Real cars, as common here as any (models in traffic-models.js; until
  // they load, and on phones, drawn as the made-up ones).
  lanos: {
    length: 4.24,
    width: 1.68,
    speed: [27, 34],
    lanes: fit([0, 1, 2]),
    weight: 2.5,
    lorry: false,
  },
  logan: {
    length: 4.25,
    width: 1.74,
    speed: [27, 34],
    lanes: fit([0, 1, 2]),
    weight: 2.5,
    lorry: false,
  },
  octavia: {
    length: 4.57,
    width: 1.77,
    speed: [30, 38],
    lanes: fit([0, 1, 2]),
    weight: 1.5,
    lorry: false,
  },
  camry: {
    length: 4.82,
    width: 1.82,
    speed: [30, 38],
    lanes: fit([0, 1, 2]),
    weight: 1.5,
    lorry: false,
  },
  passat: {
    length: 4.7,
    width: 1.74,
    speed: [29, 37],
    lanes: fit([0, 1, 2]),
    weight: 1.5,
    lorry: false,
  },
  sprinter: {
    length: 5.24,
    width: 1.99,
    speed: [25, 31],
    lanes: fit([1, 2]),
    weight: 1.5,
    lorry: false,
    van: true,
  },
  lorry: {
    length: 16.5,
    width: 2.55,
    speed: [21.5, 24.5],
    lanes: fit([1, 2]),
    // No longer drawn at random: off the road for now.
    weight: 0,
    lorry: true,
  },
  // Never drawn at random: called up to chase the car (see callPolice).
  police: {
    length: 4.8,
    width: 1.83,
    speed: [30, 34],
    lanes: fit([0, 1, 2]),
    weight: 0,
    lorry: false,
  },
});
// Roof heights (m), for the shadows they cast.
export const vehicleHeights = Object.freeze({
  hatch: 1.48,
  sedan: 1.47,
  suv: 1.72,
  wagon: 1.5,
  minivan: 1.71,
  pickup: 1.79,
  van: 2.45,
  lorry: 3.95,
  police: 1.62,
  lanos: 1.43,
  logan: 1.53,
  octavia: 1.46,
  camry: 1.47,
  passat: 1.46,
  sprinter: 2.43,
});

// How much of a set of points (x, y, z) lies in the traffic's sun shadow,
// 0 to 1: a point is shaded when, following the way to the sun from it (its
// horizontal part over its height is `shift`, x and z), the line passes
// through a vehicle's body. Bodies are boxes on the road at their place,
// along the road's direction there.
export function trafficShade(vehicles, points, shift) {
  if (!points.length) return 0;
  let shaded = 0;
  for (const [px, py, pz] of points) {
    let hit = false;
    for (const v of vehicles) {
      if (hit) break;
      const top = vehicleHeights[v.type] ?? 1.5;
      if (top <= py || Math.abs(v.x - px) > v.length / 2 + (top - py) * Math.abs(shift.x) + 1)
        continue;
      const heading = -Math.atan(roadCenterSlope(v.x)) + (v.yaw ?? 0),
        c = Math.cos(heading),
        s = Math.sin(heading),
        cz = roadCenterZ(v.x) + v.lat;
      // Up the way to the sun, from the point's height to the roof.
      for (let i = 0; i <= 6 && !hit; i++) {
        const t = ((top - py) * i) / 6;
        const dx = px + shift.x * t - v.x,
          dz = pz + shift.y * t - cz;
        const along = dx * c - dz * s,
          across = dx * s + dz * c;
        hit = Math.abs(along) <= v.length / 2 && Math.abs(across) <= v.width / 2;
      }
    }
    if (hit) shaded++;
  }
  return shaded / points.length;
}

// Intelligent driver model: comfortable acceleration and braking (m/s²),
// time gap (s) and standstill gap (m).
const drivers = {
  car: { a: 1.6, b: 2.6, T: 1.3, s0: 2.5 },
  lorry: { a: 0.55, b: 2, T: 1.8, s0: 3.5 },
  // A patrol car on a chase: hard on the throttle, close behind.
  police: { a: 3.5, b: 4.5, T: 0.6, s0: 2 },
  // A car in a hurry: brisk off the bumps, close behind whoever is ahead.
  hurry: { a: 2.8, b: 3.4, T: 0.8, s0: 2 },
};
export const trafficLayout = Object.freeze({
  count: 16,
  behind: 300,
  ahead: 650,
  // Where vehicles taken from one end appear at the other.
  spawnAhead: [470, 620],
  spawnBehind: [250, 290],
  // A lane change: indicator first, then across the lane.
  signalLead: 1.3,
  // Flashed at: the indicator only this long before it moves over.
  yieldLead: 0.8,
  // Having moved over for the car, it keeps right this long (s) rather
  // than pulling out in front of it again.
  gaveWay: 12,
  // The share of cars in the left lane that sit there (see place).
  campers: 0.45,
  // And the share of cars in a hurry, at 165–200 km/h (m/s), that come up
  // from behind and go past even the car on its brisk autopilot.
  speeders: 0.05,
  speederPace: [46, 56],
  // The chance that a vehicle made to keep the traffic topped up is one
  // in a hurry coming from behind.
  hurryBehind: 0.15,
  changeTime: { car: 3.4, lorry: 5.5 },
  tunnelSpeed: 100 / 3.6,
});
const paints = [
  ['#e9eaeb', 5],
  ['#b9bdc1', 4],
  ['#6b7075', 3],
  ['#1a1c1f', 4],
  ['#22355e', 2],
  ['#8c1d1d', 2],
  ['#2f4a39', 1],
  ['#c9b99a', 1],
  ['#3b5f8c', 1],
  ['#5a3d2b', 1],
  ['#8fa9c2', 1],
  ['#6e1f2b', 1],
];
const vanPaints = [
  ['#eeeeee', 6],
  ['#b9bdc1', 2],
  ['#22355e', 1],
];
const cabPaints = [
  ['#e9eaeb', 3],
  ['#a51f1f', 2],
  ['#1f3e7a', 2],
  ['#d7d9da', 1],
];
const trailerPaints = [
  ['#f1f1ef', 4],
  ['#9ea4a8', 2],
  ['#2c4f87', 1],
  ['#2f6b45', 1],
  ['#b02a2a', 1],
];
function pick(list, random) {
  const total = list.reduce((n, [, w]) => n + w, 0);
  let r = random() * total;
  for (const [value, w] of list) if (w > 0 && (r -= w) <= 0) return value;
  return list[0][0];
}
const smoothstep = (t) => t * t * (3 - 2 * t);

// The police: now and then, on any road, a patrol car comes up from behind with its light bar flashing and chases it, closing in at
// up to 260 km/h; the traffic gives way to it. After a while, or once left
// far behind, it switches its lights off and drops back. Times in seconds.
export const policeLayout = Object.freeze({
  firstAfter: [40, 80],
  every: [90, 180],
  // Called only while the car is moving at least this fast (m/s).
  speeding: 12,
  behind: 160,
  chase: [55, 90],
  giveUp: 600,
  // How much faster than the car it closes in, and its top speed (m/s).
  closing: 12,
  top: 72,
  // Traffic ahead of it in its lane, within this, moves over.
  clearAhead: 140,
  // Close on the car's tail (within this many seconds of it, or 15 m) for
  // this long, it pulls the car over.
  catchGap: 0.9,
  catchTime: 5,
});

export class Traffic {
  constructor({ count = trafficLayout.count, random = Math.random } = {}) {
    this.count = count;
    this.random = random;
    this.vehicles = [];
    this.serial = 0;
    const [a, b] = policeLayout.firstAfter;
    this.policeIn = a + (b - a) * random();
  }

  // The patrol car chasing the car, if any (its lights on; not one parked
  // at a checkpoint).
  get chaser() {
    return this.vehicles.find((v) => v.police?.lights && !v.parked) ?? null;
  }

  // The checkpoints' patrol cars and the cars parked at the fuel stations,
  // there while the car is near (inside the window the traffic is kept in,
  // so they are not dropped and made again).
  parkAtCheckpoints(x) {
    const near = (at) => at - x > -trafficLayout.behind + 40 && at - x < trafficLayout.ahead - 40;
    for (const at of checkpoints)
      this.keepParked(`${at}`, near(at), parkedSpots(at), () => ({
        type: 'police',
        colour: '#f3f4f5',
        police: { lights: true, chase: Infinity },
      }));
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (v.parked?.startsWith?.('fuel ') && !near(v.x)) this.vehicles.splice(i, 1);
    }
    const { at } = fuelStationPlace;
    for (const o of servicesBetween(
      x - trafficLayout.behind + 70,
      x + trafficLayout.ahead - 70,
      at
    ))
      this.keepParked(`fuel ${o}`, true, stationParking(o + at), ({ pick: choice }) => {
        const kinds = ['lanos', 'logan', 'suv', 'octavia', 'camry', 'passat', 'pickup', 'sprinter'];
        const type = kinds[Math.floor(choice * kinds.length)];
        return {
          type,
          colour: pick(vehicleTypes[type].van ? vanPaints : paints, () => (choice * 997) % 1),
          police: null,
        };
      });
  }
  // Keeps the vehicles parked at `spots` under the key `name` while `near`.
  keepParked(name, near, spots, make) {
    if (!near) {
      for (let i = this.vehicles.length - 1; i >= 0; i--)
        if (this.vehicles[i].parked?.startsWith?.(`${name}:`)) this.vehicles.splice(i, 1);
      return;
    }
    spots.forEach((spot, i) => {
      const key = `${name}:${i}`;
      if (this.vehicles.some((v) => v.parked === key)) return;
      const { type, colour, police } = make(spot);
      const spec = vehicleTypes[type];
      this.vehicles.push({
        id: this.serial++,
        type,
        lorry: false,
        length: spec.length,
        width: spec.width,
        x: spot.x,
        lat: spot.lat,
        lane: -1,
        from: -1,
        speed: 0,
        desired: 0,
        accel: 0,
        latSpeed: 0,
        yaw: spot.yaw,
        crash: null,
        change: null,
        signal: 0,
        clock: i * 0.37,
        decide: 0,
        sinceChange: 10,
        hurried: 0,
        camper: false,
        colour,
        trailer: null,
        parked: key,
        police,
      });
    });
  }

  // A patrol car behind the car (`player` {x, lat, speed}), lights on, in
  // the lane it is in. Returns it, or null when there is no room.
  callPolice(player) {
    const spec = vehicleTypes.police;
    let lane = 0;
    for (let i = 1; i < lanes.length; i++)
      if (Math.abs(lanes[i] - player.lat) < Math.abs(lanes[lane] - player.lat)) lane = i;
    const at = player.x - policeLayout.behind;
    const lat = lanes[lane];
    if (this.vehicles.some((o) => Math.abs(o.x - at) < 30 && Math.abs(o.lat - lat) < 2.5))
      return null;
    const [c0, c1] = policeLayout.chase;
    const speed = Math.min(policeLayout.top, player.speed + policeLayout.closing);
    const v = {
      id: this.serial++,
      type: 'police',
      lorry: false,
      length: spec.length,
      width: spec.width,
      x: at,
      lat,
      lane,
      from: lane,
      speed,
      desired: speed,
      accel: 0,
      latSpeed: 0,
      yaw: 0,
      crash: null,
      change: null,
      signal: 0,
      clock: 0,
      decide: 0,
      sinceChange: 10,
      hurried: 0,
      camper: false,
      colour: '#f3f4f5',
      trailer: null,
      police: { lights: true, chase: c0 + (c1 - c0) * this.random() },
    };
    this.vehicles.push(v);
    return v;
  }

  // The patrol car's part of a step: the chase, then lights off. Kept on
  // the car's tail long enough, it pulls it over: `caught` is set (the
  // caller fines the car and clears it) and the chase is over.
  pursue(v, dt, player) {
    const p = v.police;
    if (p.lights) {
      p.chase -= dt;
      const behind = player ? player.x - v.x : Infinity;
      const gap = behind - (v.length + 4.9) / 2;
      const close =
        player &&
        gap > -2 &&
        gap < Math.max(15, policeLayout.catchGap * player.speed) &&
        Math.abs(player.lat - v.lat) < 4;
      p.close = close ? (p.close ?? 0) + dt : Math.max(0, (p.close ?? 0) - dt);
      if (p.close >= policeLayout.catchTime) {
        this.caught = v;
        p.lights = false;
        p.close = 0;
      } else if (!player || p.chase <= 0 || behind > policeLayout.giveUp) p.lights = false;
      else {
        // Closing in, then sitting on the car's tail.
        const gap = behind - (v.length + 4.9) / 2;
        const over = gap > 60 ? policeLayout.closing : gap > 20 ? 3 : 0.5;
        v.desired = Math.max(30, Math.min(policeLayout.top, player.speed + over));
      }
    }
    if (!p.lights) v.desired = 31;
  }
  // Ahead of a chasing patrol car in its lane: move over for it.
  makeWay(v, chaser, users) {
    if (!chaser || v === chaser || v.change || v.crash) return;
    const ahead = v.x - chaser.x;
    if (ahead <= 0 || ahead > policeLayout.clearAhead || v.lane !== chaser.lane) return;
    const spec = vehicleTypes[v.type];
    for (const to of [v.lane + 1, v.lane - 1])
      if (
        to >= 0 &&
        to < lanes.length &&
        spec.lanes.includes(to) &&
        this.laneOpen(v, to, users, 10)
      ) {
        this.begin(v, to, -0.6);
        v.sinceChange = 0;
        v.gaveWay = trafficLayout.gaveWay;
        return;
      }
    v.hurried = 6;
  }

  // Vehicles spread over the window round x, clear of the car (at `lateral`).
  reset(x = 0, lateral = 0) {
    this.vehicles = [];
    const player = { x, lat: lateral, length: 4.9, width: 1.9, speed: 0 };
    for (let tries = 0; this.vehicles.length < this.count && tries < 400; tries++) {
      const at = x - 180 + this.random() * 760;
      this.place(at, player, true);
    }
    this.parkAtCheckpoints(x);
  }

  // A new vehicle at x in a lane with room, or none.
  // `hurry`: a car in a hurry if this one can be (see speeders), in the
  // left lane.
  place(at, player, anyType = false, { hurry = false } = {}) {
    const type = pick(
      Object.entries(vehicleTypes).map(([name, t]) => [name, t.weight]),
      this.random
    );
    const spec = vehicleTypes[type];
    const canHurry = !spec.lorry && !spec.van && type !== 'minivan';
    const lane = spec.lanes[Math.floor(this.random() * spec.lanes.length)];
    // Lorries keep to the right lane, mostly; one in a hurry to the left.
    const index =
      hurry && canHurry ? 0 : spec.lorry && this.random() < 0.8 ? lanes.length - 1 : lane;
    const lat = lanes[index];
    const others = [...this.vehicles, player];
    const clear = others.every(
      (o) =>
        Math.abs(o.lat - lat) > (o.width + spec.width) / 2 + 0.4 ||
        Math.abs(o.x - at) > (o.length + spec.length) / 2 + 25
    );
    if (!clear && !anyType) return null;
    if (!clear) return null;
    const [low, high] = spec.speed;
    let desired = low + (high - low) * this.random();
    // Some cars sit in the left lane below the pace of it, until someone
    // flashes them over.
    const camper = !hurry && index === 0 && this.random() < trafficLayout.campers;
    if (camper) desired = Math.min(desired, 24 + 5 * this.random());
    // In a hurry: only cars (not the vans, the people carriers or lorries),
    // and never one camping in the left lane.
    const speeder = canHurry && !camper && (hurry || this.random() < trafficLayout.speeders);
    if (speeder) {
      const [a, b] = trafficLayout.speederPace;
      desired = a + (b - a) * this.random();
    }
    const vehicle = {
      id: this.serial++,
      type,
      lorry: spec.lorry,
      length: spec.length,
      width: spec.width,
      x: at,
      lat,
      lane: index,
      from: index,
      speed: desired * (0.9 + 0.1 * this.random()),
      desired,
      accel: 0,
      latSpeed: 0,
      yaw: 0,
      crash: null,
      change: null,
      signal: 0,
      clock: this.random() * 0.7,
      decide: this.random() * 1.5,
      sinceChange: 10,
      hurried: 0,
      camper,
      speeder,
      colour: spec.lorry
        ? pick(cabPaints, this.random)
        : pick(spec.van ? vanPaints : paints, this.random),
      trailer: spec.lorry ? pick(trailerPaints, this.random) : null,
    };
    this.vehicles.push(vehicle);
    return vehicle;
  }

  // The nearest road user ahead of `v` (or behind, `dir` −1) whose lateral
  // extent meets the band round `lat`, as {gap, speed, who}.
  neighbour(v, lat, users, dir = 1) {
    let best = null;
    for (const o of users) {
      if (o === v) continue;
      // Where it is, or the lane it is signalling into.
      const band = (o.width + v.width) / 2 + 0.3;
      const into = o.change ? Math.abs(lanes[o.change.to] - lat) <= band : false;
      if (Math.abs(o.lat - lat) > band && !into) continue;
      const gap = dir * (o.x - v.x) - (o.length + v.length) / 2;
      if (dir * (o.x - v.x) <= 0) continue;
      if (!best || gap < best.gap) best = { gap, speed: o.speed, who: o };
    }
    return best;
  }

  // Intelligent driver model acceleration toward `desired` behind `leader`.
  static acceleration(v, desired, leader, lorry, driver = null) {
    const p = driver ?? (lorry ? drivers.lorry : drivers.car);
    let a = p.a * (1 - Math.pow(Math.max(0, v) / desired, 4));
    if (leader) {
      const dv = v - leader.speed;
      const sStar = p.s0 + Math.max(0, v * p.T + (v * dv) / (2 * Math.sqrt(p.a * p.b)));
      a -= p.a * Math.pow(sStar / Math.max(leader.gap, 0.1), 2);
    }
    return Math.max(-9, a);
  }

  // Speed a vehicle at x wants: its own, less for the bumps and the tunnel.
  limitAt(v) {
    // Hurried by a horn: a little faster for a while.
    // (`speedScale`: slower on winter roads.)
    let desired = v.desired * (this.speedScale ?? 1) + (v.hurried > 0 ? 3 : 0);
    const front = v.x + v.length / 2;
    desired = Math.min(desired, bumpSpeed(front), checkpointSpeed(front));
    const { from, to } = structureLayout.tunnel;
    const start = nearestOccurrence(front, from);
    if (front > start - 250 && front < start + (to - from) + 20)
      desired = Math.min(desired, trafficLayout.tunnelSpeed * (v.lorry ? 0.85 : 1.03));
    return Math.max(desired, 1);
  }

  // Is moving `v` into lane `index` safe and worth it?
  laneOpen(v, index, users, minAhead) {
    const lat = lanes[index];
    const ahead = this.neighbour(v, lat, users, 1),
      behind = this.neighbour(v, lat, users, -1);
    if (ahead && ahead.gap < minAhead) return false;
    if (behind && behind.gap < 8 + Math.max(0, behind.speed - v.speed) * 3.5) return false;
    return true;
  }

  // Advances everyone by dt; `player` is the car: {x, lat, speed} (or null
  // when it is off the carriageway).
  step(dt, player) {
    if (dt <= 0) return;
    const users = [...this.vehicles];
    if (player) users.push({ ...player, length: 4.9, width: 1.9, isPlayer: true });
    // Now and then a patrol car, while the car goes fast.
    if (player && !this.vehicles.some((v) => v.police)) {
      this.policeIn -= dt;
      if (this.policeIn <= 0 && player.speed > policeLayout.speeding && this.callPolice(player)) {
        const [a, b] = policeLayout.every;
        this.policeIn = a + (b - a) * this.random();
      }
    }
    if (player) this.parkAtCheckpoints(player.x);
    const chaser = this.chaser;
    for (const v of this.vehicles) {
      // Parked at a checkpoint: lights flashing, going nowhere.
      if (v.parked) {
        v.clock += dt;
        v.speed = v.accel = 0;
        continue;
      }
      v.clock += dt;
      v.sinceChange += dt;
      if (v.hurried > 0) v.hurried -= dt;
      if (v.gaveWay > 0) v.gaveWay -= dt;
      // Who is ahead in the lane, or in either lane while crossing.
      let leader = this.neighbour(v, v.lat, users, 1);
      if (v.change) {
        const other = this.neighbour(v, lanes[v.change.to], users, 1);
        if (other && (!leader || other.gap < leader.gap)) leader = other;
      }
      if (v.police) this.pursue(v, dt, player);
      else this.makeWay(v, chaser, users);
      // One in a hurry held up by a slower car flashes it over, as the car
      // can (left on its tail, it never got past anyone to reach the car).
      if (v.flashIn > 0) v.flashIn -= dt;
      if (
        v.speeder &&
        !v.change &&
        !(v.flashIn > 0) &&
        leader &&
        !leader.who?.isPlayer &&
        leader.gap < 60 &&
        leader.speed < v.desired - 3
      ) {
        this.askToYield(v.x, v.lat, 60, trafficLayout.yieldLead - trafficLayout.signalLead);
        v.flashIn = 2.5;
      }
      const desired = this.limitAt(v);
      // Hills: a laden lorry slows on a climb and runs on downhill; cars
      // mostly make up for them.
      v.accel =
        Traffic.acceleration(
          v.speed,
          desired,
          leader,
          v.lorry,
          v.police?.lights ? drivers.police : v.speeder ? drivers.hurry : null
        ) -
        9.81 * roadGrade(v.x) * (v.lorry ? 0.75 : 0.2);
      // Hit by the car: thrown off line, it brakes to a stop with its
      // hazard lights on, waits, then drives on.
      if (v.crash) {
        const c = v.crash;
        c.time += dt;
        v.yaw += c.spin * dt;
        c.spin *= Math.exp(-2.5 * dt);
        v.lat = Math.max(-6.4, Math.min(6.4, v.lat + c.drift * dt));
        c.drift *= Math.exp(-3 * dt);
        if (c.time < c.wait) v.accel = v.speed > 0 ? -Math.min(7, 2 + v.speed) : 0;
        else {
          // Straightening up as it moves off.
          v.yaw *= Math.exp(-1.5 * dt);
          v.accel = Math.min(v.accel, 1);
          if (Math.abs(v.yaw) < 0.01 && c.time > c.wait + 2) v.crash = null;
        }
      }
      v.speed = Math.max(0, v.speed + v.accel * dt);
      v.x += v.speed * dt;
      v.leader = leader;
      if (!v.crash) this.decide(v, leader, users, dt, desired);
      this.move(v, dt, users);
      // Through a checkpoint: weave through its gaps (no lane changes there).
      const through = !v.crash && slalomLat(v.x, lanes[v.lane] ?? v.lat);
      if (through !== null && through !== false) {
        v.change = null;
        v.latSpeed = dt > 0 ? (through - v.lat) / dt : 0;
        v.lat = through;
      }
    }
    this.recycle(player);
  }

  decide(v, leader, users, dt, desired) {
    if (v.change) return;
    // (Not on the way into a checkpoint or through it.)
    if (checkpointAt(v.x, 250) !== null) return;
    // Chasing: into the car's lane, or round whatever holds it up.
    if (v.police?.lights) return this.chase(v, leader, users, dt);
    v.decide -= dt;
    if (v.decide > 0) return;
    v.decide = 0.8 + this.random() * 0.8;
    if (v.sinceChange < 4) return;
    const spec = vehicleTypes[v.type];
    const can = (index) => index >= 0 && index < lanes.length && spec.lanes.includes(index);
    const stuck = leader && leader.speed < 3 && leader.gap < 35;
    // Overtake on the left when held up by something slower.
    const heldUp =
      leader && leader.gap < 40 + v.speed * 1.6 && leader.speed < desired - (v.lorry ? 1.2 : 2);
    if (heldUp && can(v.lane - 1) && !(v.gaveWay > 0) && (!v.lorry || this.random() < 0.35)) {
      const there = this.neighbour(v, lanes[v.lane - 1], users, 1);
      const better = !there || there.speed > leader.speed + 1 || there.gap > leader.gap + 30;
      if (better && this.laneOpen(v, v.lane - 1, users, 12 + 0.5 * v.speed))
        return this.begin(v, v.lane - 1);
    }
    // Round a car stopped in the lane, by either side.
    if (stuck && can(v.lane + 1) && this.laneOpen(v, v.lane + 1, users, 15))
      return this.begin(v, v.lane + 1);
    // Keep right when the right lane is free well ahead (a camper does not).
    if (can(v.lane + 1) && !heldUp && !v.camper) {
      const there = this.neighbour(v, lanes[v.lane + 1], users, 1);
      const roomy = !there || there.gap > 70 + v.speed * 1.5 || there.speed > desired - 1;
      if (roomy && this.laneOpen(v, v.lane + 1, users, 40)) return this.begin(v, v.lane + 1);
    }
  }

  chase(v, leader, users, dt) {
    v.decide -= dt;
    if (v.decide > 0) return;
    v.decide = 0.5;
    const player = users.find((u) => u.isPlayer);
    if (!player) return;
    let target = 0;
    for (let i = 1; i < lanes.length; i++)
      if (Math.abs(lanes[i] - player.lat) < Math.abs(lanes[target] - player.lat)) target = i;
    const held = leader && !leader.who?.isPlayer && leader.gap < 40;
    const to =
      target !== v.lane
        ? v.lane + Math.sign(target - v.lane)
        : held
          ? v.lane > 0
            ? v.lane - 1
            : 1
          : null;
    if (to !== null && this.laneOpen(v, to, users, 12)) this.begin(v, to);
  }

  begin(v, to, reaction = 0) {
    v.change = { from: v.lane, to, t: -trafficLayout.signalLead - reaction };
    v.signal = to < v.lane ? -1 : 1;
    v.clock = 0;
  }

  move(v, dt, users = []) {
    if (!v.change) {
      v.latSpeed = 0;
      // The indicator stays on a moment after the move.
      if (v.signal && v.sinceChange > 0.6) v.signal = 0;
      return;
    }
    const c = v.change;
    const duration = v.lorry ? trafficLayout.changeTime.lorry : trafficLayout.changeTime.car;
    c.t += dt;
    let k = Math.max(0, Math.min(1, c.t / duration));
    // Someone alongside in the lane it is moving into: back out while it
    // still can.
    if (k > 0 && k < 0.5) {
      const ahead = this.neighbour(v, lanes[c.to], users, 1),
        behind = this.neighbour(v, lanes[c.to], users, -1);
      if ((ahead && ahead.gap < 2) || (behind && behind.gap < 2)) {
        v.change = { from: c.to, to: c.from, t: (1 - k) * duration };
        v.signal = -v.signal;
        k = 1 - k;
        return;
      }
    }
    const lat = lanes[c.from] + (lanes[c.to] - lanes[c.from]) * smoothstep(k);
    v.latSpeed = (lat - v.lat) / dt;
    v.lat = lat;
    if (k > 0.5) v.lane = c.to;
    if (k >= 1) {
      v.lane = c.to;
      v.change = null;
      v.sinceChange = 0;
    }
  }

  // Vehicles left far behind reappear far ahead, and the other way round,
  // each in a lane with room.
  recycle(player) {
    if (!player) return;
    const px = player.x;
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (v.x > px - trafficLayout.behind && v.x < px + trafficLayout.ahead) continue;
      // A patrol car still chasing stays till it gives up; one in a hurry
      // coming up from behind, a while longer (held back in the tunnel or
      // over the bumps, it was gone before it caught up).
      if (v.police?.lights && v.x < px) continue;
      if (v.speeder && v.x < px && v.x > px - 2 * trafficLayout.behind) continue;
      this.vehicles.splice(i, 1);
    }
    let tries = 0;
    while (this.vehicles.filter((v) => !v.parked).length < this.count && tries++ < 20) {
      // Mostly ahead; behind when the car is slower than the traffic, and
      // now and then one in a hurry, coming up from behind to go past (made
      // ahead, it only drew away out of sight).
      const hurry = player.speed > 25 && this.random() < trafficLayout.hurryBehind;
      const fromBehind = hurry || this.random() < (player.speed < 22 ? 0.5 : 0.15);
      const [a, b] = fromBehind ? trafficLayout.spawnBehind : trafficLayout.spawnAhead;
      const at = px + (fromBehind ? -1 : 1) * (a + (b - a) * this.random());
      const v = this.place(at, { ...player, length: 4.9, width: 1.9 }, false, { hurry });
      // Ones arriving from behind come at their own pace, a little faster.
      if (v && fromBehind) v.speed = v.desired;
    }
  }

  // Is `v`'s indicator lit now (on for 0.4 s of every 0.7 s)?
  static blink(v) {
    if (v.crash) return v.crash.time % 0.7 < 0.4;
    return v.signal !== 0 && v.clock % 0.7 < 0.4;
  }

  // The nearest vehicle ahead of x within `range` m whose lane is within
  // The car sounds its horn at x, `lat`: the vehicle ahead in its lane,
  // within 90 m, moves over to the right if it can, or else hurries on for
  // a while. Returns it, or null.
  honk(x, lat) {
    return this.askToYield(x, lat, 90);
  }
  // The car flashes its headlights: seen in the mirror further off than a
  // horn is heard, and answered at once with a short signal.
  flashedAt(x, lat, range = 150) {
    return this.askToYield(x, lat, range, trafficLayout.yieldLead - trafficLayout.signalLead);
  }
  // The car close behind with its left indicator on: move over, as soon as
  // there is room on the right (asked again while it lasts).
  signalledAt(x, lat, range = 80) {
    return this.askToYield(x, lat, range, trafficLayout.yieldLead - trafficLayout.signalLead);
  }
  askToYield(x, lat, range, reaction = 0) {
    const ahead = this.leaderFor(x, lat);
    if (!ahead || ahead.gap > range) return null;
    const v = ahead.who;
    // Asked to, a camper is one no longer.
    v.camper = false;
    if (v.crash || v.change) return v;
    const users = [...this.vehicles, { x, lat, speed: v.speed, length: 4.9, width: 1.9 }];
    const spec = vehicleTypes[v.type];
    if (
      v.lane < lanes.length - 1 &&
      spec.lanes.includes(v.lane + 1) &&
      this.laneOpen(v, v.lane + 1, users, 12)
    ) {
      this.begin(v, v.lane + 1, reaction);
      v.sinceChange = 0;
      v.gaveWay = trafficLayout.gaveWay;
    } else v.hurried = 8;
    return v;
  }

  // `band` m of `lat`: its distance (or Infinity).
  distanceAhead(x, lat, range = 400, band = 6) {
    let best = Infinity;
    for (const v of this.vehicles) {
      const d = v.x - v.length / 2 - x;
      if (d > 0 && d < range && Math.abs(v.lat - lat) < band) best = Math.min(best, d);
    }
    return best;
  }

  // The nearest vehicle ahead of a car at x, `lat` (its lateral band), as
  // {gap, speed, who}.
  leaderFor(x, lat, length = 4.9, width = 1.9) {
    return this.neighbour({ x, lat, length, width }, lat, this.vehicles, 1);
  }
  // Is a car at x, `lat` clear to move into the lane at `target`?
  laneClearFor(x, speed, target, length = 4.9, width = 1.9, minAhead = 25) {
    const me = { x, lat: target, length, width, speed };
    const ahead = this.neighbour(me, target, this.vehicles, 1),
      behind = this.neighbour(me, target, this.vehicles, -1);
    if (ahead && ahead.gap < minAhead) return false;
    if (behind && behind.gap < 10 + Math.max(0, behind.speed - speed) * 3.5) return false;
    return true;
  }
}

// The car (a simulation, see driving-physics.js) against the traffic: road
// users are boxes along the road. A nose-to-tail hit trades speed between
// the two (a lorry hardly gives), a side hit pushes the car off sideways;
// the contact goes where a guardrail strike's would, for sparks, the sound
// and the scrape marks. Returns the contact, or null.
// How a vehicle's body rides the road's speed bumps, humps and potholes:
// its heave (m), pitch (nose up, rad) and roll (rad, its right side up) follow
// what its four wheels stand on through a stiff, lightly damped suspension,
// so it rocks a moment after a bump. `heightAt(x, lat)` is the road's
// height under a point; the state is kept on `v.ride`.
export const rideSuspension = Object.freeze({ frequency: 1.7, damping: 0.32 });
export function rideOver(v, dt, heightAt) {
  const ride = (v.ride ??= { y: 0, vy: 0, pitch: 0, vp: 0, roll: 0, vr: 0 });
  const axle = v.length * 0.32,
    track = v.width * 0.42;
  const fl = heightAt(v.x + axle, v.lat - track),
    fr = heightAt(v.x + axle, v.lat + track),
    rl = heightAt(v.x - axle, v.lat - track),
    rr = heightAt(v.x - axle, v.lat + track);
  const targets = [
    ['y', 'vy', (fl + fr + rl + rr) / 4],
    ['pitch', 'vp', Math.atan2(fl + fr - rl - rr, 4 * axle)],
    ['roll', 'vr', Math.atan2(fr + rr - fl - rl, 4 * track)],
  ];
  const w = 2 * Math.PI * rideSuspension.frequency,
    k = w * w,
    c = 2 * rideSuspension.damping * w;
  // Small steps, as the spring is stiff.
  const steps = Math.max(1, Math.ceil(Math.min(dt, 0.1) / 0.01)),
    h = Math.min(dt, 0.1) / steps;
  for (const [key, rate, target] of targets)
    for (let i = 0; i < steps; i++) {
      ride[rate] += (k * (target - ride[key]) - c * ride[rate]) * h;
      ride[key] += ride[rate] * h;
    }
  return ride;
}

// The oncoming carriageway's traffic, on the route: vehicles coming the
// other way in its three lanes, lorries mostly in the outer (slow) one,
// each at its own pace and easing back behind a slower one ahead rather
// than changing lanes. Those that have passed the car turn up again far
// ahead of it, out of sight.
export const oncomingLayout = Object.freeze({
  // Where a vehicle turns up (ahead of the car) and how far behind it goes.
  ahead: Object.freeze([500, 950]),
  behind: 250,
  // The gap a faster one keeps behind a slower one in its lane.
  gap: 35,
});
export class OncomingTraffic {
  // `lanes`: the oncoming lanes' centres, fast lane first.
  constructor({ count = 10, random = Math.random, lanes = oncomingLanes } = {}) {
    this.count = count;
    this.random = random;
    this.lanes = lanes;
    this.vehicles = [];
    this.serial = 100000;
  }
  reset(x = 0) {
    this.vehicles = [];
    for (let tries = 0; this.vehicles.length < this.count && tries < 200; tries++)
      this.place(x - oncomingLayout.behind + this.random() * 1150);
  }
  place(at) {
    const type = pick(
      Object.entries(vehicleTypes).map(([name, t]) => [name, t.weight]),
      this.random
    );
    const spec = vehicleTypes[type];
    const index =
      spec.lorry && this.random() < 0.8
        ? this.lanes.length - 1
        : spec.lanes[Math.floor(this.random() * spec.lanes.length)];
    const lat = this.lanes[index];
    const clear = this.vehicles.every(
      (o) =>
        o.lane !== index || Math.abs(o.x - at) > (o.length + spec.length) / 2 + oncomingLayout.gap
    );
    if (!clear) return null;
    const [low, high] = spec.speed;
    const desired = low + (high - low) * this.random();
    const vehicle = {
      id: this.serial++,
      type,
      lorry: spec.lorry,
      length: spec.length,
      width: spec.width,
      x: at,
      lat,
      lane: index,
      speed: desired,
      desired,
      accel: 0,
      latSpeed: 0,
      // Turned round: it drives toward −x.
      yaw: Math.PI,
      crash: null,
      change: null,
      signal: 0,
      clock: this.random() * 0.7,
      oncoming: true,
      colour: spec.lorry
        ? pick(cabPaints, this.random)
        : pick(spec.van ? vanPaints : paints, this.random),
      trailer: spec.lorry ? pick(trailerPaints, this.random) : null,
    };
    this.vehicles.push(vehicle);
    return vehicle;
  }
  // Moves them along by dt with the car at x.
  update(dt, x) {
    for (const v of this.vehicles) {
      // The one ahead of it in its lane (at smaller x).
      let ahead = null;
      for (const o of this.vehicles)
        if (o !== v && o.lane === v.lane && o.x < v.x && (!ahead || o.x > ahead.x)) ahead = o;
      const gap = ahead ? v.x - ahead.x - (v.length + ahead.length) / 2 : Infinity;
      const target = gap < oncomingLayout.gap ? Math.min(v.desired, ahead.speed) : v.desired;
      const before = v.speed;
      v.speed += Math.max(-4, Math.min(1.2, target - v.speed)) * dt;
      v.accel = dt > 0 ? (v.speed - before) / dt : 0;
      v.x -= v.speed * dt;
    }
    // Those well behind the car come again far ahead of it.
    const [low, high] = oncomingLayout.ahead;
    this.vehicles = this.vehicles.filter((v) => v.x > x - oncomingLayout.behind);
    for (let tries = 0; this.vehicles.length < this.count && tries < 6; tries++)
      this.place(x + low + this.random() * (high - low));
  }
}

export const playerBox = Object.freeze({ halfLength: 2.45, halfWidth: 0.95 });
// (The car as the rectangle it is, turned as it is, against each vehicle
// along the road: overlapping on all four axes of the two, and parted along
// the one it overlaps least, nose to tail or side by side.)
function overlapOf(sim, dx, dLat, hx, hz) {
  const turn = sim.heading + Math.atan(roadCenterSlope(sim.x)),
    c = Math.cos(turn),
    s = Math.sin(turn);
  const ahead = [c, -s],
    across = [s, c];
  let least = Infinity,
    along = false;
  for (const a of [[1, 0], [0, 1], ahead, across]) {
    const car =
      playerBox.halfLength * Math.abs(a[0] * ahead[0] + a[1] * ahead[1]) +
      playerBox.halfWidth * Math.abs(a[0] * across[0] + a[1] * across[1]);
    const overlap =
      car + hx * Math.abs(a[0]) + hz * Math.abs(a[1]) - Math.abs(a[0] * dx + a[1] * dLat);
    if (overlap <= 0) return null;
    if (overlap < least) {
      least = overlap;
      along = Math.abs(a[0]) > Math.abs(a[1]);
    }
  }
  return { least, along };
}
export function collideWithTraffic(sim, traffic) {
  const lat = sim.z - roadCenterZ(sim.x);
  let contact = null;
  for (const v of traffic.vehicles) {
    const dx = v.x - sim.x,
      dLat = v.lat - lat;
    if (Math.abs(dx) > 12 || Math.abs(dLat) > 6) continue;
    const overlap = overlapOf(sim, dx, dLat, v.length / 2, v.width / 2);
    if (!overlap) continue;
    const overlapX = overlap.least,
      overlapL = overlap.least;
    const heavy = v.lorry ? 0.12 : 0.5;
    let impact, side;
    if (overlap.along) {
      // Nose to tail: the closing speed is shared out.
      const ahead = dx > 0 ? 1 : -1;
      const closing = ahead * (sim.speed - v.speed);
      impact = Math.max(0, closing);
      if (closing > 0) {
        sim.speed -= ahead * closing * (1 - heavy * 0.6) * 0.85;
        v.speed = Math.max(0, v.speed + ahead * closing * heavy);
      }
      sim.x -= ahead * overlapX;
      sim.z = roadCenterZ(sim.x) + lat;
      side = 0;
    } else {
      // Side by side: pushed apart, the car more than a lorry.
      side = dLat > 0 ? 1 : -1;
      const push = overlapL * (v.lorry ? 1 : 0.7);
      sim.z -= side * push;
      v.lat += side * (overlapL - push);
      impact = Math.abs(sim.lateralVelocity) + Math.abs(v.latSpeed) + 1;
      sim.lateralVelocity *= -0.3;
      if (sim.tyres) sim.tyres.lateralVelocity = sim.lateralVelocity;
      sim.speed *= 0.98;
      v.speed *= 0.97;
    }
    sim.speed = Math.max(0, sim.speed);
    // A hard enough knock stops it, turned off line (a lorry hardly turns).
    if (impact > 2.5) {
      const kick = Math.min(1, impact / 25) * (v.lorry ? 0.15 : 1);
      const turn = side !== 0 ? -side : dLat >= 0 ? -1 : 1;
      v.crash = {
        time: 0,
        wait: 6 + 4 * Math.min(1, impact / 20),
        spin: (v.crash?.spin ?? 0) + turn * kick * 1.6,
        drift: (v.crash?.drift ?? 0) + (side !== 0 ? side : 0) * kick * 2,
      };
      v.yaw ??= 0;
      v.change = null;
      v.signal = 0;
    }
    const c = Math.cos(sim.heading),
      s = Math.sin(sim.heading);
    const hit = {
      x: sim.x + dx * 0.5,
      z: roadCenterZ(sim.x + dx * 0.5) + lat + dLat * 0.5,
      side,
      impact,
      scrape: Math.abs(sim.speed - v.speed),
      strength: impact + 0.25 * Math.abs(sim.speed - v.speed),
      velocityX: c * sim.speed,
      velocityZ: -s * sim.speed,
      railSlope: roadCenterSlope(sim.x),
      traffic: v,
    };
    if (!contact || hit.strength > contact.strength) contact = hit;
  }
  return contact;
}
