import { vehicleTypes } from './traffic.js';

// The showroom (?showroom): every vehicle the traffic has, one at a time,
// driving down the road in the car's place (the car itself hidden) while
// the camera circles it; switched with [ and ] or the panel's arrows, and
// named on the panel. The one shown runs through its lamps by itself:
// headlamps, brakes, indicators, hazards and the patrol car's light bar,
// alone and together (L steps on and holds them, Shift+L lets them run).
// O stops the camera turning, and starts it again.
// Time of day and weather are the usual buttons'.

// In order: the real cars, the patrol car, the made-up ones.
export const showroomCars = Object.freeze(
  [
    ['camry', 'Toyota Camry XV40'],
    ['passat', 'Volkswagen Passat B5'],
    ['megane', 'Renault Mégane R.S. Trophy 2018'],
    ['sprinter', 'Mercedes-Benz Sprinter 2006'],
    ['police', 'Škoda Octavia II · National Police'],
    ['hatch', 'Hatchback (made-up)'],
    ['sedan', 'Saloon (made-up)'],
    ['suv', 'SUV (made-up)'],
    ['wagon', 'Estate (made-up)'],
    ['minivan', 'People carrier (made-up)'],
    ['pickup', 'Pickup (made-up)'],
    ['van', 'Van (made-up)'],
    ['lorry', 'Articulated lorry (made-up)'],
  ]
    .filter(([type]) => vehicleTypes[type])
    .map(([type, name]) => Object.freeze({ type, name }))
);

// The lamps' round, a step every `stepTime` seconds: `lit` headlamps,
// `brake`, `signal` (−1 left, 1 right), `hazard`, `beacons` (the light bar,
// for the patrol car only).
export const showroomSettings = Object.freeze({
  stepTime: 2.6,
  // Its pace (m/s): 50 km/h.
  speed: 50 / 3.6,
  // The camera's turn round it (rad/s).
  spin: 0.22,
  paints: Object.freeze([
    '#e9eaeb',
    '#1a1c1f',
    '#b9bdc1',
    '#8c1d1d',
    '#22355e',
    '#2f4a39',
    '#c9b99a',
    '#3b5f8c',
  ]),
});
const steps = Object.freeze([
  { name: 'all off' },
  { name: 'headlamps', lit: 1 },
  { name: 'brakes', brake: true },
  { name: 'left indicator', signal: -1 },
  { name: 'right indicator', signal: 1 },
  { name: 'hazards', hazard: true },
  { name: 'light bar', beacons: true },
  { name: 'headlamps + brakes', lit: 1, brake: true },
  { name: 'headlamps + left indicator', lit: 1, signal: -1 },
  { name: 'headlamps + right indicator + brakes', lit: 1, signal: 1, brake: true },
  { name: 'headlamps + hazards + brakes', lit: 1, hazard: true, brake: true },
  { name: 'headlamps + light bar', lit: 1, beacons: true },
]);
// The round for a type (the light bar's steps for the patrol car alone).
export const lampSteps = (type) => steps.filter((s) => !s.beacons || type === 'police');

// How far off the camera stands for a vehicle `length` long (m).
export const viewDistance = (length) => 2.6 + length * 1.05;

export function setupShowroom(container, traffic) {
  const vehicles = showroomCars.map(({ type }, i) => {
    const spec = vehicleTypes[type];
    return {
      id: 9000 + i,
      type,
      lorry: spec.lorry,
      length: spec.length,
      width: spec.width,
      x: 0,
      lat: 0,
      lane: 0,
      speed: 0,
      accel: 0,
      latSpeed: 0,
      yaw: 0,
      crash: null,
      change: null,
      signal: 0,
      clock: 0,
      police: type === 'police' ? { lights: false, chase: 0 } : null,
      colour:
        type === 'police' ? '#f3f4f5' : showroomSettings.paints[i % showroomSettings.paints.length],
      trailer: spec.lorry ? '#f1f1ef' : null,
      parked: null,
      fresh: true,
    };
  });
  let selected = 0,
    clock = 0,
    hold = null,
    spinning = true;

  const panel = document.createElement('section');
  panel.className = 'showroom-panel';
  panel.setAttribute('aria-label', 'Showroom');
  panel.innerHTML = `
    <button type="button" class="showroom-prev" aria-label="Previous car ([)">‹</button>
    <div class="showroom-title">
      <span class="showroom-count"></span>
      <b class="showroom-name"></b>
      <code class="showroom-type"></code>
    </div>
    <button type="button" class="showroom-next" aria-label="Next car (])">›</button>
    <button type="button" class="showroom-lamps" title="Next lamps (L); holds them"></button>
    <button type="button" class="showroom-paint" title="Another paint (K)">Paint</button>`;
  container.append(panel);
  // (Nothing of the car's own on screen: no instruments, map or hints.)
  container.classList.add('showroom-on');
  const $ = (s) => panel.querySelector(s);
  const select = (i) => {
    const old = vehicles[selected];
    Object.assign(old, { lit: undefined, brake: undefined, signal: 0, crash: null });
    if (old.police) old.police.lights = false;
    selected = (i + vehicles.length) % vehicles.length;
    vehicles[selected].fresh = true;
    clock = 0;
    hold = null;
  };
  const nextLamps = () => {
    const round = lampSteps(vehicles[selected].type);
    const now = hold ?? Math.floor(clock / showroomSettings.stepTime) % round.length;
    hold = (now + 1) % round.length;
  };
  const repaint = () => {
    const v = vehicles[selected];
    if (v.police) return;
    const { paints } = showroomSettings;
    v.colour = paints[(paints.indexOf(v.colour) + 1) % paints.length];
  };
  $('.showroom-prev').addEventListener('click', () => select(selected - 1));
  $('.showroom-next').addEventListener('click', () => select(selected + 1));
  $('.showroom-lamps').addEventListener('click', (e) => {
    // (Held: a click on it again with Shift lets it run by itself.)
    if (e.shiftKey) hold = null;
    else nextLamps();
  });
  $('.showroom-paint').addEventListener('click', repaint);
  addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'BracketLeft') select(selected - 1);
    else if (e.code === 'BracketRight') select(selected + 1);
    else if (e.code === 'KeyL') e.shiftKey ? (hold = null) : nextLamps();
    else if (e.code === 'KeyK') repaint();
    else if (e.code === 'KeyO') spinning = !spinning;
  });

  return {
    vehicles,
    get selected() {
      return selected;
    },
    // Whether the camera turns round it by itself.
    get spinning() {
      return spinning;
    },
    // The camera's distance for the one shown.
    get distance() {
      return viewDistance(vehicles[selected].length);
    },
    // Each frame, with the car's place {x, lat, speed}: the one shown put
    // there, its lamps on their round.
    update(dt, car) {
      clock += dt;
      const v = vehicles[selected];
      const round = lampSteps(v.type);
      const index = hold ?? Math.floor(clock / showroomSettings.stepTime) % round.length;
      const step = round[index];
      // (Its sideways speed too, smoothed: the traffic turns a vehicle's
      // body by it, or it would slide across a lane change square on.)
      // (Not on its first frame: where it was is from before.)
      if (v.fresh || !(dt > 0)) v.latSpeed = 0;
      else v.latSpeed += ((car.lat - v.lat) / dt - v.latSpeed) * (1 - Math.exp(-dt / 0.15));
      v.fresh = false;
      v.x = car.x;
      v.lat = car.lat;
      v.speed = car.speed;
      v.clock += dt;
      v.lit = step.lit ?? 0;
      v.brake = Boolean(step.brake);
      v.signal = step.signal ?? 0;
      v.crash = step.hazard ? { time: v.clock } : null;
      if (v.police) v.police.lights = Boolean(step.beacons);
      traffic.vehicles = [v];
      $('.showroom-count').textContent = `${selected + 1}/${vehicles.length}`;
      $('.showroom-name').textContent = showroomCars[selected].name;
      $('.showroom-type').textContent = v.type;
      $('.showroom-lamps').textContent = `${hold === null ? 'Lamps' : 'Held'}: ${step.name}`;
    },
  };
}
