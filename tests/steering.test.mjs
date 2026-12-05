import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DrivingSimulation, keySteering, stepKeySteer } from '../public/driving-physics.js';
import { roadLateral, roadLanes, guardedRoad } from '../public/road-profile.js';
import { laneKeepingSteer, LaneShift, laneChange } from '../public/lane-keeping.js';

const dt = 1 / 60;
const timeTo = (want, speed, from = 0, dscOff = false) => {
  let at = from,
    t = 0;
  while (at !== want && t < 5) {
    at = stepKeySteer(at, want, dt, speed, dscOff);
    t += dt;
  }
  return t;
};

test('A steering key turns the wheel in gradually, more slowly at speed', () => {
  const town = timeTo(1, 5),
    motorway = timeTo(1, 36);
  assert.ok(Math.abs(town - keySteering.rise[0]) < 0.03, `${town.toFixed(2)} s in town`);
  assert.ok(Math.abs(motorway - keySteering.rise[1]) < 0.03, `${motorway.toFixed(2)} s at 130`);
  // Let go, it comes back to the middle sooner than it went out.
  assert.ok(timeTo(0, 36, 1) < motorway);
  // The other key: back through the middle at the quicker rate, then out.
  assert.ok(timeTo(-1, 36, 1) < timeTo(0, 36, 1) + motorway + 0.03);
  // DSC off: quicker, to throw the car into a slide.
  assert.ok(timeTo(1, 36, 0, true) < motorway * 0.7);
  // A short tap turns it part of the way only.
  let tap = 0;
  for (let t = 0; t < 0.15; t += dt) tap = stepKeySteer(tap, 1, dt, 36);
  assert.ok(tap > 0.2 && tap < 0.5, `a 0.15 s tap turns it ${tap.toFixed(2)} of the way`);
});

test('Holding a key at motorway pace builds the turn smoothly, not in a jolt', () => {
  const sim = new DrivingSimulation(undefined, guardedRoad);
  sim.z = roadLanes[1];
  sim.speed = 36;
  for (let t = 0; t < 1; t += dt)
    sim.step(dt, { cruiseSpeed: 36, steerAngle: laneKeepingSteer(sim, roadLanes[1]) }, true);
  let last = sim.lateralAcceleration,
    jerk = 0;
  for (let t = 0; t < 0.6; t += dt) {
    sim.step(dt, { cruiseSpeed: 36, left: true }, true);
    jerk = Math.max(jerk, Math.abs(sim.lateralAcceleration - last) / dt);
    last = sim.lateralAcceleration;
  }
  assert.ok(jerk < 20, `peak jerk ${jerk.toFixed(1)} m/s³`);
  assert.ok(sim.keySteer > 0.99, 'and the wheel is full over by then');
});

test('A lane shift eases from one lane to the next and ends there', () => {
  const shift = new LaneShift(3.6, 0, 100, 36);
  assert.equal(shift.at(50), 3.6);
  assert.equal(shift.at(100), 3.6);
  assert.ok(Math.abs(shift.at(100 + shift.length / 2) - 1.8) < 1e-9);
  assert.equal(shift.at(100 + shift.length), 0);
  assert.ok(shift.done(100 + shift.length) && !shift.done(100 + shift.length - 1));
  // Some 3.5 s at motorway pace; brisker when hurried; never shorter than
  // the shortest at a crawl.
  assert.ok(Math.abs(shift.length / 36 - 3.6) < 0.2, `${(shift.length / 36).toFixed(2)} s`);
  assert.ok(new LaneShift(3.6, 0, 0, 36, { hurried: true }).length < shift.length * 0.8);
  assert.equal(new LaneShift(3.6, 0, 0, 2).length, laneChange.shortest);
});

for (const [speed, hurried, most] of [
  [25, false, 3],
  [36, false, 3],
  [50, false, 3],
  [36, true, 5],
]) {
  test(`The autopilot changes lanes smoothly at ${Math.round(speed * 3.6)} km/h${hurried ? ', in a hurry' : ''}`, () => {
    const sim = new DrivingSimulation(undefined, guardedRoad);
    const [to, from] = roadLanes;
    sim.z = from;
    sim.speed = speed;
    for (let t = 0; t < 3; t += dt)
      sim.step(dt, { cruiseSpeed: speed, steerAngle: laneKeepingSteer(sim, from) }, true);
    const shift = new LaneShift(roadLateral(sim.x, sim.z), to, sim.x, sim.speed, { hurried });
    let worst = 0,
      steerRate = 0,
      last = sim.steer;
    for (let t = 0; t < 8; t += dt) {
      const path = shift.done(sim.x) ? to : (x) => shift.at(x);
      sim.step(dt, { cruiseSpeed: speed, steerAngle: laneKeepingSteer(sim, path) }, true);
      worst = Math.max(worst, Math.abs(sim.lateralAcceleration));
      steerRate = Math.max(steerRate, Math.abs(sim.steer - last) / dt);
      last = sim.steer;
      assert.equal(sim.railContact, null);
    }
    // (The bends add their own few m/s² to what the move asks.)
    assert.ok(worst < most, `sideways at most ${worst.toFixed(2)} m/s²`);
    assert.ok(
      steerRate < 0.15,
      `the wheel turns at most ${((steerRate * 180) / Math.PI).toFixed(1)}°/s`
    );
    assert.ok(Math.abs(roadLateral(sim.x, sim.z) - to) < 0.3, 'and it ends in the new lane');
  });
}
