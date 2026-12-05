import * as THREE from 'three';
import {
  guardrailOffset,
  nearestService,
  oncomingCentre,
  roadCenterSlope,
  roadCenterZ,
} from './road-profile.js';
import { structureLayout } from './road-structures.js';
import { powerLineLayout } from './power-lines.js';
import { Kit } from './build-kit.js';
import { route } from './route.js';
import { shadowMaterial, shadowOpacity, sunProjection } from './sun-shadows.js';

// The buildings beside a real route as they are, from OpenStreetMap (see
// tools/routes/build.py): the villages' houses, sheds and garages, farm
// buildings, shops and works, and blocks of flats on the cities' edges,
// and the ponds, each where it stands, x along the road and `lat` across
// it (right of the road positive). They are placed as the game places its
// own things, at (x, the road's centre + lat). (The shelterbelts' trees
// were tried and cost too much to draw.)
//
// Only what the camera can see is drawn (it sees 700 m): the buildings are
// built a few hundred metres of road at a time as the car comes near, into
// one mesh for their walls and roofs and two for their windows (lit and
// unlit at night).
export const landLayout = Object.freeze({
  reach: 700,
  // Buildings are built this many metres of road at a time.
  block: 400,
});

// Where the game's own road and roadside stand, nothing real goes: the two
// carriageways, their verges and rails, the power line beyond the oncoming
// one, the service area on the right (its lane, fuel station and bus
// stop) and the farm-track overpasses with their ramps. `half` is how far
// the thing reaches across the road either side of `lat`.
export function keptClear(x, lat, half = 0) {
  // (Beyond the oncoming carriageway's outer rail, and the service lane's
  // bus stops on the right.)
  if (lat + half > oncomingCentre - guardrailOffset - 4 && lat - half < guardrailOffset + 14.7)
    return true;
  if (Math.abs(lat - powerLineLayout.lateral) < 4 + half) return true;
  const service = x - nearestService(x, 760);
  if (service > -560 && service < 560 && lat + half > 0 && lat - half < 85) return true;
  const period = structureLayout.period;
  const u = ((x % period) + period) % period;
  for (const b of structureLayout.bridges)
    if (Math.abs(u - b) < 40 && Math.abs(lat) - half < 140) return true;
  return false;
}

// A repeatable random number (0–1) for a pair of whole numbers.
export function hash2(i, j, salt = 0) {
  let h = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263) ^ Math.imul(salt, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Outlines as [x, lat] points with their bounds.
function outlines(list = []) {
  return list.map((flat) => {
    const points = [];
    for (let i = 0; i + 1 < flat.length; i += 2) points.push([flat[i], flat[i + 1]]);
    const xs = points.map((p) => p[0]),
      ls = points.map((p) => p[1]);
    return {
      points,
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minL: Math.min(...ls),
      maxL: Math.max(...ls),
    };
  });
}

// The buildings, each a rectangle: its centre, length and width, its angle
// to the road (radians), height and kind (0 a house under a pitched roof,
// 1 a shed or garage, 2 a large flat-roofed building, 3 a block of flats),
// with how far it reaches along and across the road. Those that would
// stand on the game's own road are left out.
export function landBuildings(land) {
  const list = land?.buildings ?? [];
  const out = [];
  for (let i = 0; i + 6 < list.length; i += 7) {
    const [x, lat, length, width, degrees, height, kind] = list.slice(i, i + 7);
    const angle = (degrees * Math.PI) / 180,
      c = Math.abs(Math.cos(angle)),
      s = Math.abs(Math.sin(angle));
    const along = (length * c + width * s) / 2,
      across = (length * s + width * c) / 2;
    if (keptClear(x, lat, across + 1) || keptClear(x - along, lat, across + 1)) continue;
    if (keptClear(x + along, lat, across + 1)) continue;
    out.push({ x, lat, length, width, angle, height, kind, along, across, seed: i / 7 });
  }
  return out.sort((a, b) => a.x - b.x);
}

// The first index in a list sorted by x at or past `x`.
function firstFrom(list, x) {
  let a = 0,
    b = list.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (list[m].x < x) a = m + 1;
    else b = m;
  }
  return a;
}

// Everything known about one route's land.
export function routeLand(land) {
  if (!land) return null;
  const buildings = landBuildings(land);
  return {
    buildings,
    water: outlines(land.water),
    // What the car can hit near x: the buildings, as boxes along the road
    // (see obstacles.js). A building turned to the road is held by a box a
    // little inside its corners.
    solidsNear(x, range = 40) {
      const out = [];
      for (let i = firstFrom(buildings, x - range - 60); i < buildings.length; i++) {
        const b = buildings[i];
        if (b.x - b.along > x + range) break;
        if (b.x + b.along < x - range) continue;
        const k = 1 - 0.25 * Math.abs(Math.sin(2 * b.angle));
        out.push({ x: b.x, lat: b.lat, hx: b.along * k, hz: b.across * k });
      }
      return out;
    },
  };
}

// Colours of the buildings.
const walls = [0xe9e4d6, 0xe6d6a8, 0xdcc78e, 0xb9c9d6, 0xa65a3c, 0xc9c1b0, 0xe2ddd0, 0xd4b48a];
const roofs = [0x8a3a2e, 0x6b4a35, 0x7d7f80, 0x4f6b4a, 0x40566e, 0x9a4a38, 0x6f7275];
const large = [0xc8c6c0, 0xb8bcc0, 0xd8d2c4, 0x9fa9b0, 0xe0ddd6];
const blocks = [0xd6d0c4, 0xc4c0b8, 0xe0d6c0, 0xb7bcc0];
const pickOf = (list, r) => list[Math.floor(r * list.length) % list.length];

// One building, in its own frame (centred, its length along x), into the
// kits: walls and roof into `solid`, windows into `lit` or `dark`.
function addBuilding(b, solid, lit, dark) {
  const r = (n) => hash2(b.seed, n, 71);
  const { length: L, width: W, height: h } = b;
  // A window: one quad on the wall, facing out (z < 0 the front, else the
  // back), two triangles where a box would take twelve.
  const pane = (kit, x, y, z, w, tall) =>
    kit.add(
      new THREE.PlaneGeometry(w, tall),
      0x2a3440,
      new THREE.Matrix4().makeRotationY(z < 0 ? Math.PI : 0).setPosition(x, y + tall / 2, z)
    );
  const glass = (n) => (r(n) < 0.55 ? lit : dark);
  if (b.kind === 0) {
    solid.box(L, h, W, 0, 0, 0, pickOf(walls, r(1)));
    // A plinth, and the roof: a gable along the length.
    solid.box(L + 0.1, 0.45, W + 0.1, 0, 0, 0, 0x8d8478);
    solid.gable(L, W, Math.min(2.8, W * 0.36), 0, h, 0, pickOf(roofs, r(2)), 0.35);
    const count = Math.max(1, Math.floor(L / 3.4));
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * (L / count);
      for (const z of [-W / 2 - 0.06, W / 2 + 0.06])
        pane(glass(10 + i * 2 + (z > 0 ? 1 : 0)), x, 0.95, z, 1.05, 1.25);
    }
    return;
  }
  if (b.kind === 1) {
    solid.box(L, h, W, 0, 0, 0, r(1) < 0.5 ? 0x7a6a58 : 0x9a9a94);
    solid.gable(L, W, 0.6, 0, h, 0, r(2) < 0.5 ? 0x6f7275 : 0x7b5a44, 0.2);
    return;
  }
  // A door or a gate on an end wall (facing ±x).
  const endPane = (kit, colour, end, y, w, tall) =>
    kit.add(
      new THREE.PlaneGeometry(w, tall),
      colour,
      new THREE.Matrix4()
        .makeRotationY((end * Math.PI) / 2)
        .setPosition(end * (L / 2 + 0.06), y + tall / 2, 0)
    );
  // A long, low farm building (a cowshed, a grain store, a machine shed):
  // whitewashed walls on a plinth under a shallow roof of grey sheets, a
  // row of small windows high along each side and a wide gate in each end.
  // (As one plain flat-topped box, as all large buildings were, they stood
  // round the villages like white crates.)
  if (b.kind === 2 && h < 7.5 && L > 20 && L > 1.8 * W) {
    solid.box(L, h, W, 0, 0, 0, r(1) < 0.6 ? 0xe4e0d4 : 0xc8c2b2);
    solid.box(L + 0.1, 0.55, W + 0.1, 0, 0, 0, 0x8d8478);
    solid.gable(L, W, Math.min(2.4, W * 0.2), 0, h, 0, r(2) < 0.7 ? 0x8e9192 : 0x7a5b46, 0.45);
    const count = Math.max(2, Math.floor(L / 4.2));
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * (L / count);
      for (const z of [-W / 2 - 0.06, W / 2 + 0.06])
        pane(dark, x, Math.max(1.2, h - 1.5), z, 1.1, 0.7);
    }
    for (const end of [-1, 1])
      endPane(solid, 0x4a4540, end, 0, Math.min(4.2, W * 0.4), Math.min(3.6, h - 0.4));
    return;
  }
  const colour = b.kind === 3 ? pickOf(blocks, r(1)) : pickOf(large, r(1));
  solid.box(L, h, W, 0, 0, 0, colour);
  solid.box(L + 0.3, 0.35, W + 0.3, 0, h, 0, 0x55575a);
  // A darker band along its foot, so it stands on the ground rather than
  // floating white on it.
  solid.box(L + 0.06, 0.6, W + 0.06, 0, 0, 0, 0x8a8781);
  if (b.kind === 3) {
    // A block of flats: rows of windows on its long sides, a floor apart.
    const floors = Math.max(1, Math.round(h / 3)),
      columns = Math.max(1, Math.floor(L / 3.3));
    for (let f = 0; f < floors; f++)
      for (let i = 0; i < columns; i++) {
        const x = (i - (columns - 1) / 2) * (L / columns);
        for (const z of [-W / 2 - 0.06, W / 2 + 0.06])
          pane(glass(100 + f * 97 + i * 2 + (z > 0 ? 1 : 0)), x, f * 3 + 0.9, z, 1.3, 1.45);
      }
  } else if (r(3) < 0.5) {
    // A shop or an office: a band of windows along the front.
    for (const z of [-W / 2 - 0.06, W / 2 + 0.06])
      pane(glass(5 + (z > 0 ? 1 : 0)), 0, 1.1, z, L * 0.7, Math.min(2, h - 1.6));
  } else {
    // Works or a warehouse: roller doors along one side, a row of high
    // windows along the other, a door in an end.
    const doors = Math.max(1, Math.min(4, Math.floor(L / 12)));
    for (let i = 0; i < doors; i++)
      pane(solid, (i - (doors - 1) / 2) * (L / doors), 0, -W / 2 - 0.06, 3.6, Math.min(3.8, h - 1));
    const count = Math.max(2, Math.floor(L / 5));
    for (let i = 0; i < count; i++)
      pane(dark, (i - (count - 1) / 2) * (L / count), Math.max(1.5, h - 2), W / 2 + 0.06, 2.2, 0.8);
    endPane(solid, 0x5a5650, r(4) < 0.5 ? -1 : 1, 0, 1.1, 2.1);
  }
}

// Shelterbelts: the rows of trees between the fields, along the road some
// way off and across the fields from it, as on the steppe. Drawn as their
// outline only, a ridge with a ragged top of crowns 9–15 m up, coloured
// darker at its foot: from the road that is what a belt is, and it costs a
// few hundred triangles where its trees, each drawn, cost too much. Each
// belt is a list of [x, lat] points 5 m apart; none goes where the road
// and its roadside are kept clear, or among a village's houses.
export const beltLayout = Object.freeze({ step: 5, width: 9, height: [9, 15] });
export function beltsIn(from, to, buildings = []) {
  const { step } = beltLayout;
  const k = Math.round(from / landLayout.block);
  // (Only the buildings by this block: the route has thousands.)
  const local = buildings.filter((b) => b.x + b.along > from - 60 && b.x - b.along < to + 60);
  const near = (x, lat) =>
    keptClear(x, lat, beltLayout.width) ||
    local.some((b) => Math.abs(b.x - x) < b.along + 40 && Math.abs(b.lat - lat) < b.across + 40);
  // A run of points, split where it may not go.
  const runs = (points) => {
    const out = [];
    let run = [];
    for (const p of points) {
      if (near(p[0], p[1])) {
        if (run.length > 2) out.push(run);
        run = [];
      } else run.push(p);
    }
    if (run.length > 2) out.push(run);
    return out;
  };
  const belts = [];
  // Along the road, on either side, in some blocks.
  for (const side of [-1, 1])
    if (hash2(k, side, 5) < 0.55) {
      const lat = side * (150 + 80 * hash2(k, side, 6));
      const points = [];
      for (let x = from; x <= to; x += step) points.push([x, lat + 3 * Math.sin(x / 37)]);
      belts.push(...runs(points));
    }
  // Across the fields, now and then, out from the roadside.
  if (hash2(k, 0, 7) < 0.6) {
    const x = from + (0.2 + 0.6 * hash2(k, 0, 8)) * (to - from);
    for (const side of [-1, 1]) {
      const points = [];
      for (let lat = 45; lat <= 520; lat += step)
        points.push([x + 2 * Math.sin(lat / 23), side * lat]);
      belts.push(...runs(points));
    }
  }
  return belts;
}
// A belt's ridge: two faces from the ground up to its ragged top, along
// its points (in the road's frame, placed as the buildings are).
function beltGeometry(belts, seed) {
  const positions = [],
    colours = [];
  const foot = new THREE.Color(0x26331e),
    crown = new THREE.Color(0x4f6136);
  const [low, high] = beltLayout.height,
    half = beltLayout.width / 2;
  const at = (x, lat, y) => [x, y, roadCenterZ(x) + lat];
  belts.forEach((points, b) => {
    // The crowns' line: rounded swells of a few trees each, smoothed so the
    // top runs in curves (taken raw, it was a saw's edge).
    const raw = points.map(([x], i) => {
      const n = hash2(Math.round(x), i, 13 + seed + b);
      return 0.5 + 0.3 * Math.sin(i * 0.7 + b) + 0.2 * Math.sin(i * 1.9 + 2 * b) + 0.25 * (n - 0.5);
    });
    const tops = raw.map((_, i) => {
      let sum = 0,
        count = 0;
      for (let j = Math.max(0, i - 2); j <= Math.min(raw.length - 1, i + 2); j++) {
        sum += raw[j];
        count++;
      }
      // (Its ends come down to a last low tree or two, not cut off.)
      const end = Math.min(i, raw.length - 1 - i);
      const taper = 0.3 + 0.7 * Math.min(1, end / 4);
      return (low + (high - low) * Math.min(1, Math.max(0, sum / count))) * taper;
    });
    // Across it: the trunks' line near upright, the crowns swelling out a
    // little above, and over to the top (fractions of the half-width, of
    // the height).
    const profile = [
      [0.75, 0],
      [1, 0.45],
      [0.8, 0.82],
      [0, 1],
    ];
    for (let i = 0; i + 1 < points.length; i++) {
      const [x0, l0] = points[i],
        [x1, l1] = points[i + 1];
      const dx = x1 - x0,
        dl = l1 - l0,
        len = Math.hypot(dx, dl) || 1;
      const ox = (-dl / len) * half,
        ol = (dx / len) * half;
      for (const s of [-1, 1])
        for (let p = 0; p + 1 < profile.length; p++) {
          const [w0, h0] = profile[p],
            [w1, h1] = profile[p + 1];
          const a0 = at(x0 + s * ox * w0, l0 + s * ol * w0, tops[i] * h0),
            a1 = at(x1 + s * ox * w0, l1 + s * ol * w0, tops[i + 1] * h0),
            t0 = at(x0 + s * ox * w1, l0 + s * ol * w1, tops[i] * h1),
            t1 = at(x1 + s * ox * w1, l1 + s * ol * w1, tops[i + 1] * h1);
          // (Wound to face out on each side.)
          const quad = s > 0 ? [a0, a1, t1, a0, t1, t0] : [a0, t1, a1, a0, t0, t1];
          for (const v of quad) {
            positions.push(...v);
            const shade = foot.clone().lerp(crown, Math.min(1, v[1] / low));
            const vary = 0.88 + 0.24 * hash2(Math.round(v[0] / 3), Math.round(v[2] / 3), 3);
            colours.push(shade.r * vary, shade.g * vary, shade.b * vary);
          }
        }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  return geometry;
}

// This visit's route's land, shared by the drawing and the car's
// collisions.
export const currentLand = routeLand(route?.land);

export function setupRouteLand(scene) {
  const land = currentLand;
  if (!land) return null;
  const group = new THREE.Group();
  group.name = 'Route land';
  scene.add(group);
  // Ponds and reservoirs: still water, frozen and snowed over in winter.
  const waterMaterial = new THREE.MeshStandardMaterial({
    color: 0x2c4a52,
    roughness: 0.06,
    metalness: 0.1,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  for (const pond of land.water) {
    const shape = new THREE.Shape(
      pond.points.map(([x, lat]) => new THREE.Vector2(x, -(roadCenterZ(x) + lat)))
    );
    const geometry = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    geometry.translate(0, 0.06, 0);
    const water = new THREE.Mesh(geometry, waterMaterial);
    water.name = 'Route pond';
    water.receiveShadow = true;
    water.userData.noShadow = true;
    group.add(water);
  }
  // The buildings, built a block of road at a time when the car comes near.
  const solidMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 });
  const litGlass = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.15,
    metalness: 0.3,
    emissive: 0xffc77a,
    emissiveIntensity: 0,
  });
  const darkGlass = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.15,
    metalness: 0.3,
  });
  // Windows lie just off the walls: pulled toward the camera in depth so
  // far off they do not flicker through them.
  for (const m of [litGlass, darkGlass])
    Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  const beltMaterial = new THREE.MeshStandardMaterial({
    name: 'Shelterbelt',
    vertexColors: true,
    roughness: 0.95,
  });
  const blocks = new Map();
  const buildingShadow = shadowMaterial('Route building shadows'),
    projection = new THREE.Matrix4();
  let shadowsOn = false;
  const matrix = new THREE.Matrix4();
  function buildBlock(k) {
    const from = k * landLayout.block,
      to = from + landLayout.block;
    const solid = new Kit(),
      lit = new Kit(),
      dark = new Kit();
    for (let i = firstFrom(land.buildings, from); i < land.buildings.length; i++) {
      const b = land.buildings[i];
      if (b.x >= to) break;
      const s = new Kit(),
        l = new Kit(),
        d = new Kit();
      addBuilding(b, s, l, d);
      const turn = -(Math.atan(roadCenterSlope(b.x)) + b.angle);
      matrix.makeRotationY(turn).setPosition(b.x, 0, roadCenterZ(b.x) + b.lat);
      solid.append(s, matrix);
      lit.append(l, matrix);
      dark.append(d, matrix);
    }
    const meshes = [];
    // The shelterbelts in this block (see beltsIn).
    const belts = beltsIn(from, to, land.buildings);
    if (belts.length) {
      const mesh = new THREE.Mesh(beltGeometry(belts, k), beltMaterial);
      mesh.name = 'Route shelterbelts';
      mesh.receiveShadow = true;
      mesh.userData.noShadow = true;
      group.add(mesh);
      meshes.push(mesh);
    }
    for (const [kit, material, name] of [
      [solid, solidMaterial, 'Route buildings'],
      [lit, litGlass, 'Route windows'],
      [dark, darkGlass, 'Route windows unlit'],
    ]) {
      if (!kit.parts.length) continue;
      const mesh = new THREE.Mesh(kit.geometry(), material);
      mesh.name = name;
      // (They stand well outside the few metres the sun's shadow map
      // covers round the car, so they cast nothing into it.)
      mesh.receiveShadow = material === solidMaterial;
      mesh.userData.noShadow = true;
      group.add(mesh);
      meshes.push(mesh);
      // Their sun shadows: the walls and roofs again (already where they
      // stand), flattened onto the ground along the sun, as the village's
      // and the fuel station's are.
      if (material === solidMaterial) {
        const shadow = new THREE.Mesh(mesh.geometry, buildingShadow);
        shadow.name = 'Route building shadows';
        shadow.matrixAutoUpdate = false;
        shadow.frustumCulled = false;
        shadow.renderOrder = 2;
        shadow.userData.noShadow = true;
        shadow.userData.sunShadow = true;
        shadow.matrix.copy(projection);
        shadow.matrixWorld.copy(projection);
        group.add(shadow);
        meshes.push(shadow);
      }
    }
    return meshes;
  }
  return {
    land,
    group,
    // `x`: where the car is; `evening` (0–1) lights the windows; `sun`
    // and `sunlight` lay the buildings' shadows.
    update(x, { evening = 0, winter = 0, sun = null, sunlight = 0 } = {}) {
      shadowsOn = Boolean(sun) && sunlight > 0.02;
      if (shadowsOn) {
        // (Laid a little above the ground: far off, a shadow 2 cm up is lost
        // in the depth buffer under the fields.)
        sunProjection(sun, projection, 0.3);
        buildingShadow.opacity = shadowOpacity(sunlight);
      }
      // Buildings within sight, one block built a frame.
      const first = Math.floor((x - landLayout.reach - 60) / landLayout.block),
        last = Math.floor((x + landLayout.reach + 60) / landLayout.block);
      let built = false;
      for (let k = first; k <= last; k++)
        if (!blocks.has(k) && !built) {
          blocks.set(k, buildBlock(k));
          built = true;
        }
      for (const [k, meshes] of blocks) {
        // Blocks well behind (or ahead, after a restart) are let go.
        if (k < first - 4 || k > last + 4) {
          for (const m of meshes) {
            group.remove(m);
            // (A shadow shares its block's geometry.)
            if (!m.userData.sunShadow) m.geometry.dispose();
          }
          blocks.delete(k);
          continue;
        }
        for (const m of meshes) {
          m.visible = k >= first && k <= last;
          if (m.userData.sunShadow) {
            m.visible &&= shadowsOn;
            m.matrix.copy(projection);
            m.matrixWorld.copy(projection);
          }
        }
      }
      litGlass.emissiveIntensity = (0.9 + 0.4 * winter) * evening;
    },
  };
}
