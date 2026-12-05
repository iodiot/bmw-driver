import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Real cars for the traffic, from Sketchfab (CC BY, see assets/
// ATTRIBUTION.md), drawn as the made-up ones are (see traffic-view.js): each
// model's meshes sorted by material into the traffic's parts (the paint
// recoloured per car, glass, dark trim, chrome, and the lamps lit by
// instance colour), its wheels cut out so they turn. Their pictures were
// taken out of the files (tools/strip-glb.mjs): the traffic's own materials
// colour them.
//
// Each model: its file, which way its front faces as made (an axis), its
// real length (m), and which materials are which; anything not named is
// dark trim. `tyre` names the tyres' material, if it has one of its own, to
// find the wheels by; `keep` (a box, as made) leaves out stray bits lying
// about the model; `livery`, parts in colours of their own; `head` and
// `tailLamps` add lenses where a model has none of its own (at the front or
// rear corners, `y` up and `z` out, m); `plates`, the heights of the rear
// and front number plates (m); `parts`, kinds by the start of the parts'
// own names, before their materials; `tailDim`, parts of the tail lamps
// lit dimmer; `plateSpots`, its own number plates (ours go on them);
// `lamps`, reflectors front and rear
// (lit as headlamps at the front, and at the back as `lampsRear` says,
// chrome if not); `stretch`, its proportions put right
// (x, y, z, once turned) where the model's are off; `sill`, the height
// (m) under which glass is the lamps' covers; `tyreCell`, how coarse (m)
// to make tyres modelled finer than the traffic needs.
export const trafficModels = Object.freeze({
  camry: {
    file: 'camry.glb',
    forward: '+z',
    length: 4.82,
    paint: ['CAMRY'],
    glass: ['vidrios'],
    metal: ['cromo', 'CAMRY_rin', 'disk'],
    tyre: ['Mold-Tech-8017'],
    tail: ['CAMRY_luz2'],
    headMaterials: ['CAMRY_luz'],
    plates: [0.82, 0.42],
  },
  passat: {
    file: 'passat.glb',
    forward: '+z',
    length: 4.7,
    paint: ['paint'],
    glass: ['glass'],
    hide: ['plate', 'headlight_cover', 'rearlight_cover'],
    metal: ['chrome', 'material', 'mirror'],
    lamps: ['relfector_mirror', 'relfector_mirror_NONE'],
    lampsRear: 'tail',
    tyre: ['tyre'],
    tail: ['rearlight', 'sidemarker_rear'],
    headMaterials: ['headlight', 'lens'],
    indicator: ['sidemarker_front'],
    plates: [0.81, 0.42],
  },
  // (One picture coloured its lamps, badges and black parts: split by
  // colour, tools/strip-glb.mjs --split Renault_Megane_RS_Trophy-R_Albedo.)
  megane: {
    file: 'megane.glb',
    forward: '-z',
    length: 4.36,
    paint: ['Megane_RS_Paint'],
    glass: ['Glass_Parts'],
    metal: ['2014_renault_sport_rs01_wheel.etc', 'Renault_Megane_RS_Trophy-R_Albedo:grey'],
    tyre: ['car_tyre_tread_pirelli_02.etc'],
    tail: ['Renault_Megane_RS_Trophy-R_Albedo:red'],
    lamps: ['Renault_Megane_RS_Trophy-R_Albedo:white'],
    livery: {
      '#5a1418': ['Renault_Megane_RS_Trophy-R_Albedo:other'],
      '#e8b400': ['Renault_Megane_RS_Trophy-R_Albedo:amber'],
    },
    hide: ['Stickers'],
    plates: [0.55, 0.32],
  },
  sprinter: {
    file: 'sprinter.glb',
    forward: '+z',
    // (The short one; something lay a metre behind it, left out.)
    length: 5.24,
    keep: [
      [-1.2, -2, -3],
      [1.2, 2, 3],
    ],
    paint: ['Carrosserie', 'Carrosserie_5'],
    glass: ['Vitre'],
    tyre: ['material'],
    headMaterials: ['Phare'],
    tailLamps: { y: 1.0, z: 0.8, width: 0.12, tall: 0.45 },
    sill: 1.05,
    plates: [0.5, 0.5],
  },
  // A Škoda Octavia of the National Police: white, its blue and yellow
  // stripes and lettering modelled; a light bar on the roof added.
  police: {
    file: 'police.glb',
    forward: '+z',
    length: 4.57,
    keep: [
      [-1.3, 0.45, -7.6],
      [2.25, 3.45, 2.5],
    ],
    paint: ['Color_003.004', 'Camry_Matte__FFFFFFFF__spec_.002', 'Cube.012__0'],
    livery: {
      '#1d3fc4': [
        'Material.009',
        'Material.021',
        'Material.023',
        'Material.024',
        'Material.025',
        'Material.026',
        'Material.027',
        'Material.028',
      ],
      '#e7c000': ['Material.010', 'Material.018', 'Material.019', 'Material.020', 'Material.022'],
      '#15296e': ['Material.017', 'Color_003.003'],
    },
    glass: ['glass.001'],
    metal: ['silver0.001'],
    tyre: ['gum3.001'],
    tyreCell: 0.025,
    tail: ['r_glass.001', 'red_l.001'],
    parts: { head: ['Object_40_material'] },
    stretch: [1, 1.05, 1.12],
    lightBar: true,
    plates: [0.79, 0.48],
  },
});

// Which of the traffic's parts a material goes into ('tyre' goes with the
// trim, kept apart only to find the wheels).
function kindOf(spec, name, part) {
  // (By the part's name first, where the model's are telling.)
  for (const [kind, prefixes] of Object.entries(spec.parts ?? {}))
    if (prefixes.some((prefix) => part.startsWith(prefix))) return kind === 'hide' ? null : kind;
  if (spec.hide?.includes(name)) return null;
  if (spec.paint?.includes(name)) return 'paint';
  for (const [colour, names] of Object.entries(spec.livery ?? {}))
    if (names.includes(name)) return `livery ${colour}`;
  if (spec.glass?.includes(name)) return 'glass';
  if (spec.metal?.includes(name)) return 'metal';
  if (spec.tyre?.includes(name)) return 'tyre';
  if (spec.tail?.includes(name)) return 'tail';
  if (spec.headMaterials?.includes(name)) return 'head';
  if (spec.indicator?.includes(name)) return 'indicator';
  if (spec.tailDim?.includes(name)) return 'tailDim';
  if (spec.plateSpots?.includes(name)) return 'plateSpot';
  if (spec.lamps?.includes(name)) return 'lamp';
  return 'trim';
}

// Turns a model so its front faces +x and its roof +y.
const facing = {
  '+x': new THREE.Matrix4(),
  '-x': new THREE.Matrix4().makeRotationY(Math.PI),
  '+z': new THREE.Matrix4().makeRotationY(Math.PI / 2),
  '-z': new THREE.Matrix4().makeRotationY(-Math.PI / 2),
};

// Triangles as flat lists, position and normal, to be sorted into parts.
class Bucket {
  constructor() {
    this.p = [];
    this.n = [];
  }
  add(p, n, t) {
    for (let k = 0; k < 9; k++) {
      this.p.push(p[t * 9 + k]);
      this.n.push(n[t * 9 + k]);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    return g;
  }
}

const plateAt = (x, y, facing) => {
  const g = new THREE.PlaneGeometry(0.52, 0.112);
  g.rotateY((facing * Math.PI) / 2);
  g.translate(x + facing * 0.075, y, 0);
  return g;
};
const box = (sx, sy, sz, x, y, z) => {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.translate(x, y, z);
  g.deleteAttribute('uv');
  return g;
};

// Fewer triangles for a part: its corners snapped to a grid `cell` metres
// across (each to the first that fell in its cell), those left with no
// area dropped.
function coarsen(g, cell) {
  const p = g.attributes.position.array,
    n = g.attributes.normal.array;
  const firsts = new Map();
  const snapped = new Float32Array(p.length);
  const cells = new Array(p.length / 3);
  for (let i = 0; i < p.length; i += 3) {
    const key = `${Math.round(p[i] / cell)},${Math.round(p[i + 1] / cell)},${Math.round(p[i + 2] / cell)}`;
    if (!firsts.has(key)) firsts.set(key, i);
    const f = firsts.get(key);
    snapped.set([p[f], p[f + 1], p[f + 2]], i);
    cells[i / 3] = key;
  }
  const kept = new Bucket();
  for (let t = 0; t < p.length / 9; t++) {
    const [a, b, c] = [cells[t * 3], cells[t * 3 + 1], cells[t * 3 + 2]];
    if (a !== b && b !== c && a !== c) kept.add(snapped, n, t);
  }
  g.dispose();
  return kept.geometry();
}

// A model's parts, as traffic-view.js builds its own: lists of geometries
// (positions and normals) by kind, those of the wheels marked with their
// hub (see onHub there), sized to its length and stood on the ground with
// its middle at x = 0, z = 0. Its width and height come with them.
export function modelParts(scene, spec) {
  scene.updateMatrixWorld(true);
  const turn = facing[spec.forward];
  const keep = spec.keep && new THREE.Box3(...spec.keep.map((v) => new THREE.Vector3(...v)));
  const pieces = [];
  const centroid = new THREE.Vector3();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const kind = kindOf(spec, o.material?.name ?? '', o.name);
    if (!kind) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const name of Object.keys(g.attributes))
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
      // (Stored small, see tools/strip-glb.mjs: read out as they are meant.)
      else if (!(g.attributes[name].array instanceof Float32Array)) {
        const a = g.attributes[name];
        const values = new Float32Array(a.count * 3);
        for (let i = 0; i < a.count; i++) values.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
        g.setAttribute(name, new THREE.BufferAttribute(values, 3));
      }
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(o.matrixWorld);
    // (Stray bits beside the car left out, triangle by triangle.)
    if (keep) {
      const p = g.attributes.position.array,
        n = g.attributes.normal.array;
      const kept = new Bucket();
      for (let t = 0; t < p.length / 9; t++) {
        centroid.set(
          (p[t * 9] + p[t * 9 + 3] + p[t * 9 + 6]) / 3,
          (p[t * 9 + 1] + p[t * 9 + 4] + p[t * 9 + 7]) / 3,
          (p[t * 9 + 2] + p[t * 9 + 5] + p[t * 9 + 8]) / 3
        );
        if (keep.containsPoint(centroid)) kept.add(p, n, t);
      }
      g.dispose();
      if (!kept.p.length) return;
      pieces.push({ kind, g: kept.geometry() });
    } else pieces.push({ kind, g });
  });
  // Turned, sized and placed: its length along x, the ground under its
  // lowest point.
  const bounds = new THREE.Box3();
  for (const { g } of pieces) {
    g.applyMatrix4(turn);
    g.computeBoundingBox();
    bounds.union(g.boundingBox);
  }
  const scale = spec.length / (bounds.max.x - bounds.min.x);
  const [sx, sy, sz] = (spec.stretch ?? [1, 1, 1]).map((k) => k * scale);
  const centre = bounds.getCenter(new THREE.Vector3());
  const place = new THREE.Matrix4()
    .makeScale(sx, sy, sz)
    .multiply(new THREE.Matrix4().makeTranslation(-centre.x, -bounds.min.y, -centre.z));
  for (const { g } of pieces) g.applyMatrix4(place);
  if (spec.tyreCell)
    for (const piece of pieces)
      if (piece.kind === 'tyre') piece.g = coarsen(piece.g, spec.tyreCell);
  const L = spec.length,
    W = (bounds.max.z - bounds.min.z) * sz,
    H = (bounds.max.y - bounds.min.y) * sy;

  // The wheels. The axles: where the tyres touch the ground, front and
  // rear. The radius: half the height of the tyres' tops over the axles.
  const tyres = pieces.filter(({ kind }) => kind === (spec.tyre ? 'tyre' : 'trim'));
  const touch = [[], []];
  for (const { g } of tyres) {
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 3)
      if (p[i + 1] < 0.03 && Math.abs(p[i + 2]) > W * 0.25) touch[p[i] > 0 ? 0 : 1].push(p[i]);
  }
  const axles = touch.map((xs, end) =>
    xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : (end ? -0.3 : 0.3) * L
  );
  let top = 0;
  for (const { g } of tyres) {
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 3)
      if (
        p[i + 1] < 0.9 &&
        Math.abs(p[i + 2]) > W / 2 - 0.3 &&
        axles.some((a) => Math.abs(p[i] - a) < 0.04)
      )
        top = Math.max(top, p[i + 1]);
  }
  const radius = Math.min(0.42, Math.max(0.27, top / 2));
  // Each wheel's own hub: the middle of its rim, where it has one (or of its
  // tyre), and its radius that height (it stands on the ground). Turned
  // about a point a few centimetres off, a wheel wobbles as it rolls.
  const rims = pieces.filter(({ kind }) => kind === 'metal');
  const hubs = axles.map((axle) => {
    // (From the axle as found, a few times over: the middle of what lies
    // within the wheel's circle round the last guess.)
    const middle = (list, [hx, hy]) => {
      const box = [Infinity, -Infinity, Infinity, -Infinity];
      let n = 0;
      for (const { g } of list) {
        const p = g.attributes.position.array;
        for (let i = 0; i < p.length; i += 3)
          if (
            Math.hypot(p[i] - hx, p[i + 1] - hy) < hy * 0.98 &&
            Math.abs(p[i + 2]) > W / 2 - 0.42
          ) {
            box[0] = Math.min(box[0], p[i]);
            box[1] = Math.max(box[1], p[i]);
            box[2] = Math.min(box[2], p[i + 1]);
            box[3] = Math.max(box[3], p[i + 1]);
            n++;
          }
      }
      return n > 30 ? [(box[0] + box[1]) / 2, (box[2] + box[3]) / 2] : null;
    };
    let hub = [axle, radius];
    for (let k = 0; k < 4; k++) hub = middle(rims, hub) ?? middle(tyres, hub) ?? hub;
    // (Far off, it found something else: the axle as found.)
    return Math.abs(hub[0] - axle) < 0.1 && Math.abs(hub[1] - radius) < 0.08 ? hub : [axle, radius];
  });

  // Each triangle of the tyres, trim and chrome inside a wheel (its middle
  // within the radius of a hub, out toward the side) goes with that wheel
  // and turns with it.
  const buckets = new Map();
  const bucket = (key) => {
    if (!buckets.has(key)) buckets.set(key, new Bucket());
    return buckets.get(key);
  };
  for (const { kind, g } of pieces) {
    const p = g.attributes.position.array,
      n = g.attributes.normal.array;
    // (`rolls`: the kinds that turn with the wheels, where only some do.)
    const rolls = (spec.rolls ?? ['trim', 'metal', 'tyre']).includes(kind);
    const as = kind === 'tyre' ? 'trim' : kind;
    for (let t = 0; t < p.length / 9; t++) {
      const cx = (p[t * 9] + p[t * 9 + 3] + p[t * 9 + 6]) / 3,
        cy = (p[t * 9 + 1] + p[t * 9 + 4] + p[t * 9 + 7]) / 3,
        cz = (p[t * 9 + 2] + p[t * 9 + 5] + p[t * 9 + 8]) / 3;
      let key = as;
      if (rolls && Math.abs(cz) > W / 2 - 0.42) {
        // (All its corners inside too: a long sill's middle may fall there.)
        const a = hubs.findIndex(
          ([hx, hy]) =>
            Math.hypot(cx - hx, cy - hy) < hy * 1.04 &&
            [0, 3, 6].every((k) => Math.hypot(p[t * 9 + k] - hx, p[t * 9 + k + 1] - hy) < hy * 1.15)
        );
        if (a >= 0) key = `${as} wheel ${a}`;
      }
      // (Indicators by side: the car's left is −z.)
      if (kind === 'indicator') key = cz < 0 ? 'left' : 'right';
      // Glass below the windows is the lamps' covers: left off, or the
      // lamps (drawn as glowing faces) would be hidden under it.
      if (kind === 'glass' && cy < (spec.sill ?? 0.8)) continue;
      // Reflectors: lit at the front, chrome at the back (and in the
      // mirrors).
      if (kind === 'lamp')
        key = Math.abs(cx) < L / 2 - 0.6 ? 'metal' : cx > 0 ? 'head' : (spec.lampsRear ?? 'metal');
      bucket(key).add(p, n, t);
    }
    g.dispose();
  }
  const parts = {
    paint: [],
    glass: [],
    trim: [],
    metal: [],
    plate: [],
    tail: [],
    head: [],
    left: [],
    right: [],
    tailDim: [],
  };
  // Its own number plates' places (see plateSpots), not drawn.
  const spots = [];
  for (const [key, b] of buckets) {
    const [kind, wheel, a] = key.split(' ');
    const g = b.geometry();
    if (wheel === 'wheel') g.userData.hub = hubs[+a];
    if (kind === 'livery') (parts[key] ??= []).push(g);
    else if (kind === 'plateSpot') spots.push(g);
    else parts[kind].push(g);
  }

  // How far forward (dir 1) or back (−1) the body reaches at a height,
  // near the middle.
  // (`z`: across, if not in the middle.)
  const reachAt = (y, dir, z = 0, band = W * 0.3) => {
    let reach = -Infinity;
    // (Over all of the body, its chrome and black parts too: a plate set
    // by the paint alone went in behind a bumper's frame.)
    const body = Object.entries(parts)
      .filter(([kind]) => !['plate', 'tail', 'tailDim', 'head', 'left', 'right'].includes(kind))
      .flatMap(([, list]) => list);
    for (const g of body) {
      if (g.userData.hub) continue;
      const p = g.attributes.position.array;
      for (let i = 0; i < p.length; i += 3)
        if (Math.abs(p[i + 1] - y) < 0.05 && Math.abs(p[i + 2] - z) < band)
          reach = Math.max(reach, dir * p[i]);
    }
    return dir * (Number.isFinite(reach) ? reach : L / 2);
  };
  // Lamps it has none of its own: small lenses at the corners.
  if (spec.head)
    for (const side of [-1, 1]) {
      const { y, z, width } = spec.head;
      parts.head.push(box(0.03, 0.09, width, reachAt(y, 1, side * z, 0.06) - 0.02, y, side * z));
    }
  if (spec.tailLamps)
    for (const side of [-1, 1]) {
      const { y, z, width, tall = 0.1 } = spec.tailLamps;
      parts.tail.push(box(0.03, tall, width, reachAt(y, -1, side * z, 0.06) + 0.02, y, side * z));
    }
  // Its number plates, Ukrainian, front and rear.
  // Where the model has plates of its own, ours go on them, as large, a
  // little proud; elsewhere at the heights given, on the body's face.
  const [rearY, frontY] = spec.plates;
  for (const facing of [-1, 1]) {
    const box = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
    for (const g of spots) {
      const p = g.attributes.position.array;
      for (let i = 0; i < p.length; i += 3)
        if (Math.sign(p[i]) === facing)
          for (let k = 0; k < 3; k++) {
            box[k * 2] = Math.min(box[k * 2], p[i + k]);
            box[k * 2 + 1] = Math.max(box[k * 2 + 1], p[i + k]);
          }
    }
    if (Number.isFinite(box[0])) {
      const g = new THREE.PlaneGeometry(
        Math.min(0.6, Math.max(0.44, box[5] - box[4])),
        Math.min(0.15, Math.max(0.1, box[3] - box[2]))
      );
      g.rotateY((facing * Math.PI) / 2);
      g.translate(
        (facing > 0 ? box[1] : box[0]) + facing * 0.012,
        (box[2] + box[3]) / 2,
        (box[4] + box[5]) / 2
      );
      parts.plate.push(g);
    } else {
      const y = facing > 0 ? frontY : rearY;
      parts.plate.push(plateAt(reachAt(y, facing) - facing * 0.06, y, facing));
    }
  }
  for (const g of spots) g.dispose();
  // A patrol car's light bar: a dark base across the roof, the blue lamp on
  // the left and the red on the right (as the made-up one's, see police()
  // in traffic-view.js).
  if (spec.lightBar) {
    // (The roof's height there: a ray down onto the body.)
    const ray = new THREE.Raycaster(new THREE.Vector3(-0.3, 5, 0), new THREE.Vector3(0, -1, 0));
    const hits = ray.intersectObjects(
      [...parts.paint, ...parts.glass].map((g) => new THREE.Mesh(g))
    );
    const roof = hits.length ? hits[0].point.y : H;
    parts.trim.push(box(0.3, 0.06, W * 0.72, -0.3, roof + 0.02, 0));
    parts.beaconBlue = [box(0.25, 0.1, W * 0.32, -0.3, roof + 0.1, -W * 0.18)];
    parts.beaconRed = [box(0.25, 0.1, W * 0.32, -0.3, roof + 0.1, W * 0.18)];
  }
  return { parts, length: L, width: W, height: H, axles: hubs.map(([x]) => x), radius, hubs };
}

// Loads the models (all at once, in the background, each file once);
// resolves to their parts by name, those that failed left out.
export async function loadTrafficModels(names = Object.keys(trafficModels)) {
  const loader = new GLTFLoader();
  const files = new Map();
  const out = {};
  await Promise.all(
    names.map(async (name) => {
      const spec = trafficModels[name];
      try {
        if (!files.has(spec.file))
          files.set(
            spec.file,
            loader.loadAsync(new URL(`./assets/cars/${spec.file}`, import.meta.url).href)
          );
        const gltf = await files.get(spec.file);
        out[name] = modelParts(gltf.scene, spec);
      } catch (e) {
        console.warn(`Traffic model ${name} not loaded`, e);
      }
    })
  );
  return out;
}
