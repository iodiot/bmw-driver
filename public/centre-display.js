import * as THREE from 'three';
import {
  roadCenterZ,
  branchOffset,
  roadEdge,
  guardrailOffset,
  oncomingCentre,
  servicesBetween,
  fuelStationPlace,
} from './road-profile.js';
import { route } from './route.js';
import { currentLand } from './route-land.js';
import { villageShown, villageSetback, villageYards } from './village.js';
import { formatClock } from './time-of-day.js';
import { ambientLight, roundedBlock } from './door-trim.js';
import { dashLayout } from './dashboard.js';

// The centre of the dashboard. The model shows a blurred portrait picture
// there; the F10 has a wide iDrive screen set into the dashboard top, above
// the centre stack (built in dashboard.js). The screen shows a live navigation map of the road ahead, the
// country roads branching off and the car, beside the time, outside
// temperature and radio, redrawn a few times a second.
export const centreLayout = Object.freeze({
  // The iDrive screen (its place is in dashboard.js): wide, about 3.6:1.
  screen: Object.freeze({ width: 0.27, height: 0.0745, pixels: [1280, 354] }),
  // Redrawn this often, while it is in view.
  refresh: 1 / 8,
  // Map scale (pixels per metre) and how far ahead the car sits.
  mapScale: 1.3,
  // The trim band on the dashboard's sloping face (body space): across z,
  // its centre, height and the face's tilt.
  band: Object.freeze({ from: 0.16, to: 0.615, x: 0.594, y: 0.297, height: 0.046, tilt: -0.16 }),
});

const inside = { envMapIntensity: 0.25 };
const dashMaterial = new THREE.MeshStandardMaterial({
  name: 'Dashboard leather',
  color: 0x121316,
  roughness: 0.7,
  ...inside,
});
const trimMaterial = new THREE.MeshStandardMaterial({
  name: 'Dashboard Aluminium Trace',
  color: 0x80848a,
  metalness: 0.6,
  roughness: 0.42,
  ...inside,
});
const chromeMaterial = new THREE.MeshStandardMaterial({
  name: 'Dashboard chrome',
  color: 0xc4c8cc,
  metalness: 1,
  roughness: 0.22,
});

// A quad from four corners (top left, bottom left, top right, bottom right).
function quad(corners, material) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      corners.flatMap((q) => q.toArray()),
      3
    )
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 1, 1, 0], 2));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
}

function canvasTexture(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { canvas, ctx: canvas.getContext('2d'), texture };
}

// Map position of a world point relative to the car, heading up.
export function mapPoint(simulation, x, z, scale, cx, cy) {
  const dx = x - simulation.x,
    dz = z - simulation.z;
  const c = Math.cos(simulation.heading),
    s = Math.sin(simulation.heading);
  // Forward is (cos h, -sin h) in x/z; right is (sin h, cos h).
  const forward = dx * c - dz * s,
    right = dx * s + dz * c;
  return [cx + right * scale, cy - forward * scale];
}

// The screen, as iDrive draws it: a status line along the top; on the left
// two thirds the navigation map in its tilted 3D view (fields, the
// motorway and the country road, the route in blue, villages, fuel stations,
// the car), light by day and dark at night; on the right the time, the
// weather, the way ahead and the radio.
const palettes = {
  day: {
    sky: ['#c9d9e6', '#e9efe9'],
    fields: ['#dfe6c4', '#e6e0c2', '#d2ddb2', '#e9e4cd', '#d8e2bc'],
    water: '#9cc2e4',
    building: '#c2bbb0',
    country: ['#b9b0a0', '#fbfaf6'],
    motorway: ['#c98a2c', '#f5c25a'],
    route: 'rgba(40, 120, 235, 0.62)',
    label: '#2c3540',
    halo: 'rgba(255,255,255,0.9)',
    panel: '#f3f5f7',
    panelLine: '#d5dbe1',
    text: '#1d2530',
    dim: '#66737f',
    bar: 'rgba(250,251,252,0.92)',
  },
  night: {
    sky: ['#0a1018', '#152230'],
    fields: ['#1b2631', '#1f2a35', '#18222c', '#1d2833', '#1a242e'],
    water: '#163a5c',
    building: '#33414f',
    country: ['#3c4957', '#6f7d8b'],
    motorway: ['#7a5a26', '#c08a35'],
    route: 'rgba(70, 160, 255, 0.7)',
    label: '#c9d6e2',
    halo: 'rgba(8,14,22,0.85)',
    panel: '#0e1723',
    panelLine: '#22313f',
    text: '#e6eef6',
    dim: '#7e91a4',
    bar: 'rgba(6,11,18,0.9)',
  },
};

// A hash of two integers to 0–1, for the fields' colours.
const cellHash = (i, j) => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// The map's tilted view: ground points ahead shrink toward a horizon. A
// point `forward` metres ahead of the car and `right` to its right lands at
// [x, y] on the map (null behind the eye); the car stands at (cx, carY).
export function mapView(cx, horizon, carY, { back = 55, scale = 2.7 } = {}) {
  const k = (carY - horizon) * back,
    f = scale * back;
  return (forward, right) => {
    const depth = forward + back;
    if (depth < 6) return null;
    return [cx + (right * f) / depth, horizon + k / depth];
  };
}

function drawScreen(ctx, w, h, simulation, state) {
  const { hours, weather, winter, radio, night } = state;
  const look = night ? palettes.night : palettes.day;
  const mapW = Math.round(w * 0.64),
    barH = Math.round(h * 0.11);
  const font = (weight, size) =>
    `${weight} ${Math.round(size)}px "Helvetica Neue", Arial, sans-serif`;

  // --- The map.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, mapW, h);
  ctx.clip();
  const horizon = barH + h * 0.1,
    carY = h * 0.84,
    cx = mapW * 0.5;
  const view = mapView(cx, horizon, carY);
  const c = Math.cos(simulation.heading),
    sn = Math.sin(simulation.heading);
  // World x along the road and `lat` off its centre to the map.
  const at = (x, lat) => {
    const dx = x - simulation.x,
      dz = roadCenterZ(x) + lat - simulation.z;
    return view(dx * c - dz * sn, dx * sn + dz * c);
  };
  const sky = ctx.createLinearGradient(0, barH, 0, horizon + 6);
  sky.addColorStop(0, look.sky[0]);
  sky.addColorStop(1, look.sky[1]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, mapW, h);
  const from = simulation.x - 40,
    to = simulation.x + 1600;
  // Fields: parcels along the road, each its own shade.
  const cellX = 160,
    cellL = 130;
  for (let i = Math.floor(from / cellX); i * cellX < to; i++)
    for (let j = -5; j < 5; j++) {
      const x0 = i * cellX,
        x1 = x0 + cellX,
        l0 = j * cellL,
        l1 = l0 + cellL;
      const p = [at(x0, l0), at(x1, l0), at(x1, l1), at(x0, l1)];
      if (p.some((q) => !q)) continue;
      ctx.fillStyle = look.fields[Math.floor(cellHash(i, j) * look.fields.length)];
      ctx.beginPath();
      p.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.closePath();
      ctx.fill();
    }
  // Near the horizon the land fades into the sky.
  const haze = ctx.createLinearGradient(0, horizon, 0, horizon + h * 0.12);
  haze.addColorStop(0, look.sky[1]);
  haze.addColorStop(1, look.sky[1] + '00');
  ctx.fillStyle = haze;
  ctx.fillRect(0, horizon - 2, mapW, h * 0.12 + 2);
  // Water, and buildings (the route's real ones; the endless road's
  // village past each service area).
  if (currentLand) {
    ctx.fillStyle = look.water;
    for (const pond of currentLand.water) {
      if (pond.maxX < from || pond.minX > to) continue;
      const pts = pond.points.map(([x, lat]) => at(x, lat));
      if (pts.some((q) => !q)) continue;
      ctx.beginPath();
      pts.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = look.building;
    for (const b of currentLand.buildings) {
      if (b.x < from || b.x > simulation.x + 700) continue;
      const q = at(b.x, b.lat);
      if (!q) continue;
      const size = Math.max(
        1.5,
        ((b.length + b.width) / 2) * ((carY - horizon) / (q[1] - horizon || 1)) * 0.05
      );
      ctx.fillRect(q[0] - size / 2, q[1] - size * 0.35, size, size * 0.7);
    }
  } else if (villageShown) {
    ctx.fillStyle = look.building;
    for (const origin of servicesBetween(from - 1200, to, 0))
      for (const u of villageYards)
        for (const lat of [villageSetback + 12, villageSetback + 34]) {
          const q = at(origin + u, lat);
          if (!q) continue;
          const size = Math.max(1.5, 10 * ((carY - horizon) / Math.max(1, q[1] - horizon)) * 0.12);
          ctx.fillRect(q[0] - size / 2, q[1] - size * 0.35, size, size * 0.7);
        }
  }
  // A band of road between two lateral offsets (each a number or a
  // function of x, null where there is none), as a filled strip.
  const band = (lat0, lat1, colour, x0 = from, x1 = to) => {
    let left = [],
      right = [];
    const flush = () => {
      if (left.length > 1) {
        ctx.beginPath();
        left.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        for (let k = right.length - 1; k >= 0; k--) ctx.lineTo(...right[k]);
        ctx.closePath();
        ctx.fill();
      }
      left = [];
      right = [];
    };
    ctx.fillStyle = colour;
    for (let x = x0; x <= x1; x += x - simulation.x < 200 ? 4 : 16) {
      const a = typeof lat0 === 'function' ? lat0(x) : lat0,
        b = typeof lat1 === 'function' ? lat1(x) : lat1;
      const p = a === null || b === null ? null : at(x, a),
        q = a === null || b === null ? null : at(x, b);
      if (!p || !q) {
        flush();
        continue;
      }
      left.push(p);
      right.push(q);
    }
    flush();
  };
  const branch = (d) => (x) => {
    const o = branchOffset(x);
    return o === null ? null : o + d;
  };
  // The service lane and the way to the station: a country road's colours.
  band(branch(-3.4), branch(3.4), look.country[0]);
  band(branch(-2.4), branch(2.4), look.country[1]);
  // The motorway, both carriageways, outlined; then the route on ours.
  const outer = guardrailOffset + 1,
    far = oncomingCentre - roadEdge - 1;
  band(far - 2, outer + 2, look.motorway[0]);
  band(far, outer, look.motorway[1]);
  band(-roadEdge + 0.5, roadEdge - 0.5, look.route, simulation.x);
  // Fuel stations: a blue pin with a pump.
  const pins = [];
  for (const origin of servicesBetween(from, to, fuelStationPlace.at)) {
    const x = origin + fuelStationPlace.at;
    const q = at(x, (branchOffset(x) ?? 11) + 22);
    if (q) pins.push({ q, kind: 'fuel', x });
  }
  // Places on the route, by name.
  for (const place of route?.places ?? []) {
    if (place.at < from || place.at > to) continue;
    const q = at(place.at, place.side === 'left' ? -150 : 150);
    if (q) pins.push({ q, kind: 'place', name: place.name, town: place.town });
  }
  pins.sort((a, b) => a.q[1] - b.q[1]);
  for (const pin of pins) {
    const [px, py] = pin.q;
    const near = Math.min(1, Math.max(0.45, (py - horizon) / (carY - horizon)));
    if (pin.kind === 'fuel') {
      const r = 11 * near + 3;
      ctx.fillStyle = '#1f6fd6';
      ctx.beginPath();
      ctx.roundRect(px - r, py - 2 * r, 2 * r, 2 * r, r * 0.35);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px - r * 0.45, py - 1.65 * r, r * 0.6, r * 1.3);
      ctx.fillRect(px + r * 0.25, py - 1.4 * r, r * 0.25, r * 0.9);
    } else {
      ctx.font = font(pin.town ? 600 : 500, (pin.town ? 22 : 18) * near + 4);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = look.halo;
      ctx.strokeText(pin.name, px, py);
      ctx.fillStyle = look.label;
      ctx.fillText(pin.name, px, py);
    }
  }
  // The car: iDrive's arrow in a soft disc.
  ctx.save();
  ctx.translate(cx, carY);
  ctx.fillStyle = 'rgba(40,120,235,0.22)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 30, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#1b5fc4';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -22);
  ctx.lineTo(15, 12);
  ctx.lineTo(0, 4);
  ctx.lineTo(-15, 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  // The scale and the compass.
  const metres = 50,
    length = metres * 2.7;
  ctx.strokeStyle = look.label;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(18, h - 16);
  ctx.lineTo(18, h - 10);
  ctx.lineTo(18 + length, h - 10);
  ctx.lineTo(18 + length, h - 16);
  ctx.stroke();
  ctx.fillStyle = look.label;
  ctx.font = font(500, h * 0.05);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`${metres} m`, 24 + length, h - 6);
  ctx.save();
  ctx.translate(mapW - 30, barH + 28);
  ctx.fillStyle = look.bar;
  ctx.beginPath();
  ctx.arc(0, 0, 17, 0, Math.PI * 2);
  ctx.fill();
  // (North taken as the world's −z.)
  ctx.rotate(-simulation.heading + Math.PI / 2);
  ctx.fillStyle = '#d33b2c';
  ctx.beginPath();
  ctx.moveTo(0, -12);
  ctx.lineTo(5, 0);
  ctx.lineTo(-5, 0);
  ctx.fill();
  ctx.fillStyle = look.dim;
  ctx.beginPath();
  ctx.moveTo(0, 12);
  ctx.lineTo(5, 0);
  ctx.lineTo(-5, 0);
  ctx.fill();
  ctx.restore();
  ctx.restore();

  // --- The way ahead: the next place, or the next fuel.
  const next = route?.places?.find((p) => p.at > simulation.x + 50) ?? null;
  const fuelAhead = servicesBetween(simulation.x, simulation.x + 6000, fuelStationPlace.at)[0];
  const km = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
  const chip = next
    ? { title: next.name, distance: km(next.at - simulation.x) }
    : fuelAhead !== undefined
      ? { title: 'WOG', distance: km(fuelAhead + fuelStationPlace.at - simulation.x), fuel: true }
      : null;
  if (chip) {
    ctx.font = font(600, h * 0.062);
    const text = `${chip.title}  ·  ${chip.distance}`;
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = look.bar;
    ctx.beginPath();
    ctx.roundRect(14, barH + 10, tw + 58, h * 0.11, 8);
    ctx.fill();
    ctx.fillStyle = chip.fuel ? '#1f6fd6' : '#2878eb';
    ctx.beginPath();
    ctx.moveTo(32, barH + 10 + h * 0.025);
    ctx.lineTo(42, barH + 10 + h * 0.085);
    ctx.lineTo(22, barH + 10 + h * 0.085);
    ctx.fill();
    ctx.fillStyle = look.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 50, barH + 10 + h * 0.056);
  }

  // --- The right pane.
  ctx.fillStyle = look.panel;
  ctx.fillRect(mapW, 0, w - mapW, h);
  ctx.fillStyle = look.panelLine;
  ctx.fillRect(mapW, barH, 2, h - barH);
  const px = mapW + 28,
    pw = w - mapW - 56;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = look.text;
  ctx.font = font(300, h * 0.25);
  ctx.fillText(formatClock(hours), px, barH + h * 0.27);
  const temperature = Math.round(
    14 +
      9 * Math.sin((Math.PI * (hours - 9)) / 12) -
      ({ rain: 4, storm: 6, fog: 2, snow: 3, blizzard: 5 }[weather] ?? 0) -
      // A winter's day: some twenty degrees colder, a little below freezing.
      (winter ? 20 : 0)
  );
  const label =
    { rain: 'Rain', storm: 'Storm', fog: 'Fog', snow: 'Snow', blizzard: 'Blizzard' }[weather] ??
    'Clear';
  ctx.fillStyle = look.dim;
  ctx.font = font(400, h * 0.062);
  ctx.textAlign = 'right';
  ctx.fillText(`${temperature} °C`, px + pw, barH + h * 0.15);
  ctx.fillText(label, px + pw, barH + h * 0.24);
  // The way: arrival on the route, else the next fuel.
  ctx.fillStyle = look.panelLine;
  ctx.fillRect(px, barH + h * 0.33, pw, 1.5);
  ctx.textAlign = 'left';
  if (route) {
    const left = Math.max(0, route.length - simulation.x);
    const arrive = hours + left / Math.max(22, Math.abs(simulation.speed)) / 3600;
    ctx.fillStyle = look.dim;
    ctx.font = font(400, h * 0.058);
    ctx.fillText(`Arrival  ·  ${route.to}`, px, barH + h * 0.43);
    ctx.fillStyle = look.text;
    ctx.font = font(500, h * 0.085);
    ctx.fillText(`${formatClock(arrive % 24)}    ${km(left)}`, px, barH + h * 0.53);
  } else if (fuelAhead !== undefined) {
    ctx.fillStyle = look.dim;
    ctx.font = font(400, h * 0.058);
    ctx.fillText('Next fuel  ·  WOG', px, barH + h * 0.43);
    ctx.fillStyle = look.text;
    ctx.font = font(500, h * 0.085);
    ctx.fillText(km(fuelAhead + fuelStationPlace.at - simulation.x), px, barH + h * 0.53);
  }
  // The radio: the station and what it plays, with a level meter.
  ctx.fillStyle = look.panelLine;
  ctx.fillRect(px, barH + h * 0.6, pw, 1.5);
  ctx.fillStyle = radio ? (night ? '#ffcf8a' : '#c46a12') : look.dim;
  ctx.font = font(500, h * 0.07);
  ctx.fillText(radio ? radio.name : 'Radio off', px + 34, barH + h * 0.7);
  ctx.fillStyle = look.dim;
  ctx.font = font(400, h * 0.055);
  ctx.fillText(radio ? radio.note : 'Press N', px + 34, barH + h * 0.79);
  for (let i = 0; i < 4; i++) {
    const level = radio ? 0.35 + 0.65 * Math.abs(Math.sin(hours * 4000 + i * 1.7)) : 0.15;
    ctx.fillStyle = radio ? '#2878eb' : look.panelLine;
    ctx.fillRect(px + i * 6, barH + h * 0.71 - level * h * 0.08, 4, level * h * 0.08);
  }

  // --- The status line.
  ctx.fillStyle = look.bar;
  ctx.fillRect(0, 0, w, barH);
  ctx.fillStyle = look.panelLine;
  ctx.fillRect(0, barH - 1, w, 1);
  ctx.fillStyle = look.text;
  ctx.font = font(500, barH * 0.5);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(
    route ? `Navigation  ·  ${route.road} ${route.from} → ${route.to}` : 'Navigation',
    16,
    barH / 2
  );
  ctx.textAlign = 'right';
  ctx.fillText(formatClock(hours), w - 16, barH / 2);
  ctx.fillStyle = look.dim;
  ctx.fillText(`${temperature} °C`, w - 16 - barH * 2.4, barH / 2);
  if (radio) ctx.fillText(`♪ ${radio.name}`, w - 16 - barH * 4.6, barH / 2);
}

export function setupCentreDisplay(rig) {
  const { screen, refresh } = centreLayout;
  const body = rig.body;
  // The model's centre picture is its own mesh (beside the cluster, which
  // cockpit-cluster.js replaced): hide it entirely.
  const old = body.getObjectByName('Object_31');
  if (old) old.visible = false;
  // The screen in its recess under the dash top's brow (dashboard.js).
  const placed = dashLayout.screen;
  const top = new THREE.Vector3(placed.top[0], placed.top[1], placed.z),
    bottom = new THREE.Vector3(placed.bottom[0], placed.bottom[1], placed.z);
  const up = top.clone().sub(bottom).normalize(),
    right = new THREE.Vector3(0, 0, 1),
    normal = new THREE.Vector3().crossVectors(right, up).normalize();
  const screenCentre = top.clone().add(bottom).multiplyScalar(0.5).addScaledVector(normal, 0.003);
  const hw = screen.width / 2,
    hh = screen.height / 2;
  const corner = (sx, sy) =>
    screenCentre
      .clone()
      .addScaledVector(right, sx * hw)
      .addScaledVector(up, sy * hh);
  const display = canvasTexture(...screen.pixels);
  const screenMesh = quad(
    [corner(-1, 1), corner(-1, -1), corner(1, 1), corner(1, -1)],
    // (Lit from within, as a screen is: the scene's tone curve and the
    // eye's adaptation leave it as it is.)
    new THREE.MeshBasicMaterial({
      name: 'iDrive screen',
      map: display.texture,
      color: 0xffffff,
      toneMapped: false,
    })
  );
  screenMesh.name = 'iDrive screen';
  const bezel = new THREE.Mesh(
    new THREE.BoxGeometry(screen.width + 0.008, screen.height + 0.008, 0.01),
    new THREE.MeshStandardMaterial({ name: 'Screen bezel', color: 0x07080a, roughness: 0.25 })
  );
  bezel.position.copy(screenCentre).addScaledVector(normal, -0.0055);
  bezel.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, normal));
  // The hood over it is part of the dashboard (dashboard.js).
  // The trim band across the dashboard, from the centre stack to the
  // passenger side vent at the height of the centre vents, Aluminium Trace over a thin chrome line,
  // on the dash's sloping face.
  const { band } = centreLayout;
  const length = band.to - band.from;
  const trim = new THREE.Mesh(roundedBlock(0.012, band.height, length, 0.004), trimMaterial);
  trim.position.set(band.x, band.y, (band.from + band.to) / 2);
  trim.rotation.z = band.tilt;
  trim.name = 'Dashboard trim band';
  const chromeLine = new THREE.Mesh(roundedBlock(0.006, 0.004, length, 0.0015), chromeMaterial);
  chromeLine.position.set(
    band.x + Math.sin(-band.tilt) * 0.004 - 0.002,
    band.y - band.height / 2 - 0.004,
    (band.from + band.to) / 2
  );
  chromeLine.rotation.z = band.tilt;
  chromeLine.name = 'Dashboard chrome line';
  // The ambient light line just under the chrome.
  const glowLine = chromeLine.clone();
  glowLine.material = ambientLight;
  glowLine.scale.set(0.6, 0.7, 1);
  glowLine.position.y -= 0.0045;
  glowLine.position.x -= 0.001;
  glowLine.name = 'Dashboard ambient light';
  const group = new THREE.Group();
  group.name = 'Centre display';
  group.add(bezel, screenMesh, trim, chromeLine, glowLine);
  body.add(group);
  let elapsed = Infinity;
  return {
    group,
    // `weather`: 'clear', 'rain', 'storm' or 'fog' (or `raining` for rain).
    update(
      dt,
      simulation,
      {
        hours = 13,
        raining = false,
        weather = raining ? 'rain' : 'clear',
        winter = false,
        night = false,
        visible = true,
        radio = null,
      } = {}
    ) {
      screenMesh.material.color.setScalar(night ? 0.62 : 0.8);
      elapsed += dt;
      if (elapsed < refresh || !simulation || !visible) return;
      elapsed = 0;
      drawScreen(display.ctx, ...screen.pixels, simulation, {
        hours,
        weather,
        winter,
        radio,
        night,
      });
      display.texture.needsUpdate = true;
    },
  };
}
