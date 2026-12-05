import * as THREE from 'three';
import { drawUkrainianPlate } from './license-plates.js';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { roadCenterZ, roadCenterSlope, roadHeight } from './road-profile.js';
import { tunnelCover, bridgeShade, structureUniforms } from './road-structures.js';
import { OncomingTraffic, Traffic, rideOver, vehicleTypes } from './traffic.js';
import { loadTrafficModels } from './traffic-models.js';
// The part kinds that hold wheels (tyres, recesses and hub caps; rims and
// spokes).
const wheelKinds = Object.freeze({ trim: true, metal: true });
import { roadSeed, seededRandom } from './road-seed.js';

// The traffic's vehicles, drawn: each type a few instanced meshes (paint,
// glass, dark trim, wheels' hubs and the lamps), so all of them take some
// thirty draws. Bodies are side profiles with rounded corners, extruded
// across the vehicle's width with rounded edges; windows a darker, narrower
// greenhouse on top. Lamps glow by instance colour: tail lamps by night and
// brighter when braking, indicators blinking, headlamps lit in the tunnel
// and after dark. A soft shadow lies under each.

// A closed outline through `points` ([x, y]), each corner rounded off by
// its radius.
function roundedShape(points, radii) {
  const shape = new THREE.Shape();
  const n = points.length;
  const v = (p) => new THREE.Vector2(p[0], p[1]);
  points.forEach((p, i) => {
    const here = v(p),
      before = v(points[(i - 1 + n) % n]),
      after = v(points[(i + 1) % n]);
    const r = Array.isArray(radii) ? radii[i] : radii;
    const toBefore = before.clone().sub(here),
      toAfter = after.clone().sub(here);
    const a = here.clone().add(toBefore.clone().setLength(Math.min(r, toBefore.length() / 2)));
    const b = here.clone().add(toAfter.clone().setLength(Math.min(r, toAfter.length() / 2)));
    if (i === 0) shape.moveTo(a.x, a.y);
    else shape.lineTo(a.x, a.y);
    shape.quadraticCurveTo(here.x, here.y, b.x, b.y);
  });
  shape.closePath();
  return shape;
}
// A profile (x forward, y up) extruded `width` wide across z, centred.
function extruded(points, radii, width, bevel = 0.06) {
  const g = new THREE.ExtrudeGeometry(roundedShape(points, radii), {
    depth: Math.max(0.01, width - 2 * bevel),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.6,
    bevelSegments: 3,
    curveSegments: 5,
  });
  g.translate(0, 0, -(width - 2 * bevel) / 2);
  g.deleteAttribute('uv');
  return g;
}
// Narrows a part toward its top (tumblehome): z scaled from 1 at `from` to
// `to` at `top` metres up.
function taper(geometry, from, top, to) {
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = Math.max(0, Math.min(1, (p.getY(i) - from) / (top - from)));
    p.setZ(i, p.getZ(i) * (1 - (1 - to) * t * t));
  }
  geometry.computeVertexNormals();
  return geometry;
}
// Rounds a vehicle `L` long and `W` wide in plan: toward each end (over
// `reach` metres, front and rear) its sides draw in by `inset` (a share of
// the half-width) and its face bows back `bow` metres at the corners (each
// front and rear), so the
// nose and tail curve round rather than end square; every part but the
// wheels and plates follows (lamps and grille wrap with the face). Then
// smooth shading over the rounded surfaces, kept sharp at real edges.
function shapePlan(parts, L, W, { reach = [0.8, 0.6], inset = [0, 0], bow = [0.26, 0.15] } = {}) {
  for (const [kind, list] of Object.entries(parts)) {
    if (kind === 'plate') continue;
    parts[kind] = list.map((g) => {
      if (g.userData.hub) return g;
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
          z = p.getZ(i);
        const end = x >= 0 ? 0 : 1;
        const t = Math.max(0, Math.min(1, 1 - (L / 2 - Math.abs(x)) / reach[end]));
        const s = t * t;
        const across = Math.min(1, (2 * z) / W) ** 2;
        p.setZ(i, z * (1 - inset[end] * s));
        p.setX(i, x - Math.sign(x) * bow[end] * s * across);
      }
      const shaded = toCreasedNormals(g, 0.75);
      // The flat sides are a few long triangles: shaded by their corners'
      // normals, drawn in toward the ends, they streak. Kept facing square
      // out; the rounded edges carry the curve.
      const n = shaded.attributes.normal;
      for (let i = 0; i < n.count; i++)
        if (Math.abs(n.getZ(i)) > 0.85) n.setXYZ(i, 0, 0, Math.sign(n.getZ(i)));
      shaded.userData = g.userData;
      return shaded;
    });
  }
  return parts;
}
// Where a closed outline's front (or, with `dir` −1, its rear) face is at
// height y, and how far it leans back there (radians): `outline` is the
// rounded profile's points in order (see roundedShape).
function faceAt(outline, y, dir = 1) {
  let best = null;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i],
      b = outline[(i + 1) % outline.length];
    if ((y < a.y && y < b.y) || (y > a.y && y > b.y) || a.y === b.y) continue;
    const x = a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
    if (!best || x * dir > best.x * dir) {
      const [lo, hi] = a.y < b.y ? [a, b] : [b, a];
      best = { x, lean: Math.atan2((lo.x - hi.x) * dir, hi.y - lo.y) };
    }
  }
  return best ?? { x: 0, lean: 0 };
}
// A number plate at x, height y, facing forward (+1) or back: 520 × 112 mm,
// the size of the car's own. (Drawn a fifth larger, with its small letters,
// it looked out of proportion on the cars.)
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
// A five-spoke alloy on a tyre's outer face: rim, spokes and centre cap in
// metal over a dark recess.
// A wheel's piece, marked with its hub (x along the vehicle, height r) so
// the shader turns it as the vehicle rolls.
const onHub = (g, x, r) => ((g.userData.hub = [x, r]), g);
function alloy(parts, r, w, x, z, side) {
  const face = z + side * (w / 2 + 0.006);
  const recess = new THREE.CylinderGeometry(r * 0.66, r * 0.66, 0.012, 16);
  recess.rotateX(Math.PI / 2);
  recess.translate(x, r, face - side * 0.004);
  recess.deleteAttribute('uv');
  parts.trim.push(onHub(recess, x, r));
  const rim = new THREE.TorusGeometry(r * 0.64, 0.022, 5, 20);
  rim.translate(x, r, face);
  rim.deleteAttribute('uv');
  parts.metal.push(onHub(rim, x, r));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spoke = new THREE.BoxGeometry(0.05, r * 0.6, 0.02);
    spoke.translate(0, r * 0.3, 0);
    spoke.rotateZ(a);
    spoke.translate(x, r, face + side * 0.004);
    spoke.deleteAttribute('uv');
    parts.metal.push(onHub(spoke, x, r));
  }
  const cap = new THREE.CylinderGeometry(r * 0.14, r * 0.14, 0.03, 10);
  cap.rotateX(Math.PI / 2);
  cap.translate(x, r, face + side * 0.008);
  cap.deleteAttribute('uv');
  parts.metal.push(onHub(cap, x, r));
}

// The parts of a vehicle, by what they are drawn with.
const newParts = (trailer = false) => ({
  paint: [],
  ...(trailer ? { trailer: [] } : {}),
  glass: [],
  trim: [],
  metal: [],
  plate: [],
  tail: [],
  head: [],
  left: [],
  right: [],
});
// A side profile whose bottom edge (its first two points, rear and front)
// is cut away round each wheel: an arch of `r` + clearance over each.
function withArches(points, radii, wheels, r, clearance = 0.06) {
  const ra = r + clearance;
  const arc = [];
  for (const x of [...wheels].sort((a, b) => a - b))
    for (let i = 0; i <= 12; i++) {
      const t = Math.PI - (i / 12) * Math.PI;
      arc.push([x + ra * Math.cos(t), r + ra * Math.sin(t)]);
    }
  const [rear, front, ...rest] = points;
  const [rr, fr, ...restRadii] = Array.isArray(radii) ? radii : points.map(() => radii);
  return {
    points: [rear, ...arc, front, ...rest],
    radii: [rr, ...arc.map(() => 0.015), fr, ...restRadii],
  };
}
// A dark wheel well behind an arch: half a tube across the body.
function wheelWell(r, x, width, clearance = 0.06) {
  const g = new THREE.CylinderGeometry(
    r + clearance,
    r + clearance,
    width,
    14,
    1,
    true,
    -Math.PI / 2,
    Math.PI
  );
  g.rotateX(Math.PI / 2);
  g.translate(x, r, 0);
  g.deleteAttribute('uv');
  return g;
}
// A tyre with its tread and both sidewalls.
function tyre(r, w, x, z) {
  const g = new THREE.CylinderGeometry(r, r, w, 22);
  g.rotateX(Math.PI / 2);
  g.translate(x, r, z);
  g.deleteAttribute('uv');
  return onHub(g, x, r);
}
// A plain steel wheel with its hub cap, on a van or a lorry.
function steelWheel(parts, r, w, x, z, side) {
  parts.trim.push(tyre(r, w, x, z));
  const face = z + side * (w / 2 + 0.004);
  const rim = new THREE.CylinderGeometry(r * 0.66, r * 0.66, 0.02, 18);
  rim.rotateX(Math.PI / 2);
  rim.translate(x, r, face);
  rim.deleteAttribute('uv');
  parts.metal.push(onHub(rim, x, r));
  const cap = new THREE.CylinderGeometry(r * 0.24, r * 0.3, 0.06, 12);
  cap.rotateX(Math.PI / 2);
  cap.translate(x, r, face + side * 0.03);
  cap.deleteAttribute('uv');
  parts.trim.push(onHub(cap, x, r));
}
// A slanted box: `sx` long, `sy` tall, `sz` deep, tilted back by `lean`
// (radians) about its own centre.
const leaning = (sx, sy, sz, x, y, z, lean) => {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.rotateZ(lean);
  g.translate(x, y, z);
  g.deleteAttribute('uv');
  return g;
};

// A police car: the saloon in white, with a light bar on the roof, blue on
// the left and red on the right.
function police(spec) {
  const parts = car(spec, profiles.sedan);
  const { width: W } = spec;
  // The bar: a dark base across the roof and a lamp each side of it.
  parts.trim.push(box(0.32, 0.06, W * 0.8, -0.25, 1.49, 0));
  parts.beaconBlue = [box(0.27, 0.1, W * 0.36, -0.25, 1.57, -W * 0.2)];
  parts.beaconRed = [box(0.27, 0.1, W * 0.36, -0.25, 1.57, W * 0.2)];
  return parts;
}
// Its light bar flashing, blue and red by turns, each a double flash: lamp
// `side` (0 blue, 1 red) lit now?
export function beaconLit(v, side) {
  if (!v.police?.lights) return false;
  const t = (v.clock * 2.2 + side * 0.5) % 1;
  return t < 0.42 && (t < 0.16 || t > 0.24);
}
// A car: a body with its wheel arches cut out and dark wells behind them,
// a glasshouse leaning in with black pillars and a bright line along the
// windows, a roof, bumpers with their dark lower parts, a grille, lamps in
// dark housings, door handles and mirrors, and alloy wheels on tyres.
function car({ length: L, width: W }, profile) {
  const { body, glass, roof, wheelbase, r, frontOverhang, lampY } = profile;
  const parts = newParts();
  const front = L / 2 - frontOverhang,
    rear = front - wheelbase;
  const belt = body.points.reduce((m, p) => Math.max(m, p[1]), 0);
  const top = roof.points.reduce((m, p) => Math.max(m, p[1]), 0);
  // The body, its arches cut out, rounded at the shoulders.
  const cut = withArches(body.points, body.radii, [front, rear], r);
  // (Its edges well rounded, its sides drawn in toward the shoulders.)
  parts.paint.push(taper(extruded(cut.points, cut.radii, W, 0.16), belt - 0.5, belt, 0.9));
  // Its outline as drawn, to set the lamps and plates on its faces, and its
  // half-width at a height (drawn in toward the shoulders).
  // (The extrusion's rounded edge stands its faces out by the bevel's size,
  // 0.6 × 0.16 m, beyond the outline.)
  const outline = roundedShape(cut.points, cut.radii).getPoints(5);
  const face = (y, dir = 1) => {
    const f = faceAt(outline, y, dir);
    return { x: f.x + dir * 0.096, lean: f.lean };
  };
  const sideAt = (y) => {
    const t = Math.max(0, Math.min(1, (y - belt + 0.5) / 0.5));
    return (W / 2) * (1 - 0.1 * t * t);
  };
  for (const x of [front, rear]) parts.trim.push(wheelWell(r, x, W - 0.16));
  // The glasshouse and the roof over it.
  parts.glass.push(
    taper(extruded(glass.points, glass.radii, W * 0.9, 0.05), belt - 0.05, top, 0.78)
  );
  parts.paint.push(taper(extruded(roof.points, roof.radii, W * 0.74, 0.05), belt, top, 0.92));
  const [rearSill, screenBase, screenTop, rearTop] = glass.points;
  // Black pillars between the side windows, and a bright strip along their
  // foot.
  // (Up to the roof's edge, not past it.)
  const pillar = (x, width) => {
    for (const side of [-1, 1]) {
      const g = box(
        width,
        top - belt - 0.08,
        0.02,
        x,
        (belt + top) / 2 - 0.05,
        side * (W * 0.45 + 0.012)
      );
      parts.trim.push(taper(g, belt - 0.05, top, 0.78));
    }
  };
  const bPillar = (screenTop[0] + rearTop[0]) / 2 + 0.05;
  pillar(bPillar, 0.12);
  for (const side of [-1, 1])
    parts.metal.push(
      box(
        screenBase[0] - rearSill[0] - 0.2,
        0.025,
        0.02,
        (screenBase[0] + rearSill[0]) / 2,
        belt + 0.02,
        side * (W * 0.45 + 0.016)
      )
    );
  // Door seams, handles and the sill between the arches.
  const doorFront = screenBase[0] - 0.05,
    doorRear = rearSill[0] + 0.25;
  for (const side of [-1, 1]) {
    for (const x of [doorFront, bPillar, doorRear])
      parts.trim.push(
        box(0.012, belt - 0.5, 0.006, x, 0.3 + (belt - 0.5) / 2 + 0.1, side * (W / 2 + 0.004))
      );
    for (const x of [bPillar - 0.28, doorRear + 0.32])
      parts.metal.push(box(0.16, 0.035, 0.03, x, belt - 0.12, side * (W / 2 + 0.01)));
    parts.trim.push(
      box(
        front - rear - 2 * (r + 0.08),
        0.09,
        0.03,
        (front + rear) / 2,
        0.33,
        side * (W / 2 - 0.004)
      )
    );
    // Door mirrors on the doors just behind the windscreen's foot: a cap in
    // the body's colour on a short dark arm, its glass facing back.
    const mx = screenBase[0] - 0.12;
    const cap = new THREE.SphereGeometry(1, 10, 6);
    cap.scale(0.06, 0.05, 0.09);
    cap.translate(mx, belt + 0.07, side * (W / 2 + 0.05));
    cap.deleteAttribute('uv');
    parts.paint.push(cap);
    parts.trim.push(box(0.05, 0.035, 0.1, mx + 0.01, belt + 0.02, side * (W / 2 - 0.02)));
    parts.glass.push(box(0.01, 0.06, 0.12, mx - 0.056, belt + 0.07, side * (W / 2 + 0.055)));
  }
  // The front: a grille in a bright surround between the lamps, a dark
  // intake low in the bumper; the rear: a dark diffuser.
  const nose = L / 2;
  // On the face, leaning back with it: where it is at the lamps' height.
  const headFace = face(lampY.head),
    tailFace = face(lampY.tail, -1);
  const onFace = (sx, sy, sz, y, z, out = 0) =>
    leaning(sx, sy, sz, face(y).x + out, y, z, face(y).lean);
  parts.trim.push(onFace(0.04, 0.11, W * 0.34, lampY.head - 0.02, 0, -0.02));
  parts.metal.push(onFace(0.03, 0.014, W * 0.35, lampY.head + 0.035, 0, -0.008));
  parts.trim.push(onFace(0.06, 0.1, W * 0.62, 0.4, 0, -0.02));
  parts.trim.push(box(0.12, 0.12, W * 0.86, -nose + 0.06, 0.38, 0));
  // A pickup's bed: a black cover over it, between the cab and the
  // tailgate, a little in from the sides. (On the body's top, which its
  // rounded edge stands 0.6 × 0.16 m above the outline.)
  if (profile.bed) {
    const [from, to] = profile.bed;
    parts.trim.push(box(to - from, 0.03, W * 0.72, (from + to) / 2, belt + 0.105, 0));
  }
  // Roof rails on an SUV.
  if (profile.rails)
    for (const side of [-1, 1])
      parts.metal.push(
        box(
          screenTop[0] - rearTop[0] - 0.3,
          0.05,
          0.05,
          (rearTop[0] + screenTop[0]) / 2,
          top + 0.04,
          side * W * 0.3
        )
      );
  // Number plates, front and rear.
  // (plateAt stands each 75 mm out from x: on its face here.)
  const rearPlateY = lampY.tail - 0.33;
  parts.plate.push(plateAt(face(rearPlateY, -1).x + 0.065, rearPlateY, -1));
  parts.plate.push(plateAt(face(0.46).x - 0.065, 0.46, 1));
  // Alloy wheels on tyres, flush with the body's sides.
  for (const x of [front, rear])
    for (const side of [-1, 1]) {
      const z = side * (W / 2 - 0.13);
      parts.trim.push(tyre(r, 0.22, x, z));
      alloy(parts, r, 0.22, x, z, side);
    }
  // Lamps: each in a dark housing, the tail lamps wrapping round the rear
  // corners, the indicators at the corners.
  const hx = headFace.x,
    tx = tailFace.x;
  for (const side of [-1, 1]) {
    // Headlamps set into the face, a dark housing round a slimmer lens,
    // swept back with the face's curve (see shapePlan), clear of its
    // rounded corners.
    const hz = side * (W / 2 - 0.39);
    parts.trim.push(leaning(0.04, 0.14, 0.42, hx - 0.03, lampY.head, hz, headFace.lean));
    parts.head.push(leaning(0.03, 0.09, 0.34, hx - 0.01, lampY.head + 0.008, hz, headFace.lean));
    // Tail lamps on the rear face, clear of its corners too.
    parts.tail.push(
      leaning(0.03, 0.12, 0.4, tx - 0.008, lampY.tail, side * (W / 2 - 0.38), -tailFace.lean)
    );
    // Each in a dark housing a little larger than its lens, and wrapping
    // round the corner onto the side.
    parts.trim.push(
      leaning(0.02, 0.16, 0.46, tx - 0.002, lampY.tail, side * (W / 2 - 0.38), -tailFace.lean)
    );
    parts.tail.push(
      box(0.16, 0.1, 0.02, tx + 0.11, lampY.tail, side * (sideAt(lampY.tail) - 0.004))
    );
    // The indicators: at the lamps' outer ends.
    const lamps = side < 0 ? parts.left : parts.right;
    const iz = side * (W / 2 - 0.15);
    lamps.push(leaning(0.03, 0.06, 0.07, tx - 0.004, lampY.tail - 0.005, iz, -tailFace.lean));
    lamps.push(leaning(0.03, 0.05, 0.07, hx - 0.01, lampY.head, iz, headFace.lean));
    // Twin tailpipes under the rear bumper.
    const pipe = new THREE.CylinderGeometry(0.035, 0.035, 0.1, 10);
    pipe.rotateZ(Math.PI / 2);
    pipe.translate(face(0.36, -1).x + 0.055, 0.33, side * 0.36);
    pipe.deleteAttribute('uv');
    parts.metal.push(pipe);
  }
  // The rear: a black lower bumper across it, the plate in a dark recess and
  // a small badge between the lamps.
  const valance = face(0.4, -1);
  parts.trim.push(leaning(0.04, 0.17, W * 0.86, valance.x + 0.012, 0.41, 0, -valance.lean));
  const plateFace = face(rearPlateY, -1);
  parts.trim.push(leaning(0.016, 0.15, 0.58, plateFace.x + 0.06, rearPlateY, 0, -plateFace.lean));
  parts.metal.push(leaning(0.012, 0.035, 0.1, tx - 0.004, lampY.tail + 0.03, 0, -tailFace.lean));
  // The boot lid's shut line above the lamps.
  const lid = face(lampY.tail + 0.1, -1);
  parts.trim.push(leaning(0.006, 0.008, W * 0.62, lid.x - 0.002, lampY.tail + 0.1, 0, -lid.lean));
  return shapePlan(parts, L, W, profile.plan);
}
const profiles = {
  hatch: {
    body: {
      points: [
        [-2.1, 0.3],
        [2.06, 0.3],
        [2.12, 0.55],
        [2.0, 0.78],
        [0.98, 0.95],
        [-1.9, 0.98],
        [-2.12, 0.74],
      ],
      radii: [0.1, 0.1, 0.15, 0.25, 0.1, 0.12, 0.12],
    },
    glass: {
      points: [
        [-1.93, 0.9],
        [1.0, 0.9],
        [0.18, 1.4],
        [-1.74, 1.38],
      ],
      radii: [0.02, 0.05, 0.15, 0.15],
    },
    roof: {
      points: [
        [-1.73, 1.34],
        [0.2, 1.37],
        [0.12, 1.46],
        [-1.66, 1.45],
      ],
      radii: 0.06,
    },
    wheelbase: 2.62,
    frontOverhang: 0.85,
    r: 0.31,
    // (The tail lamps low, below the tailgate's slope.)
    lampY: { tail: 0.68, head: 0.68 },
  },
  sedan: {
    body: {
      points: [
        [-2.35, 0.3],
        [2.3, 0.3],
        [2.4, 0.55],
        [2.3, 0.76],
        [1.25, 0.93],
        [-1.55, 0.96],
        [-2.36, 0.98],
        [-2.42, 0.62],
      ],
      radii: [0.1, 0.1, 0.15, 0.25, 0.1, 0.2, 0.1, 0.12],
    },
    glass: {
      points: [
        [-1.62, 0.9],
        [1.24, 0.9],
        [0.35, 1.4],
        [-0.85, 1.42],
      ],
      radii: [0.03, 0.05, 0.15, 0.15],
    },
    roof: {
      points: [
        [-0.86, 1.37],
        [0.38, 1.36],
        [0.3, 1.45],
        [-0.8, 1.46],
      ],
      radii: 0.05,
    },
    wheelbase: 2.8,
    frontOverhang: 0.92,
    r: 0.32,
    lampY: { tail: 0.8, head: 0.67 },
  },
  suv: {
    body: {
      points: [
        [-2.3, 0.4],
        [2.28, 0.4],
        [2.33, 0.65],
        [2.25, 0.92],
        [1.25, 1.06],
        [-2.1, 1.1],
        [-2.33, 0.85],
      ],
      radii: [0.12, 0.12, 0.15, 0.28, 0.1, 0.12, 0.14],
    },
    glass: {
      points: [
        [-2.13, 1.02],
        [1.27, 1.02],
        [0.45, 1.6],
        [-1.96, 1.6],
      ],
      radii: [0.03, 0.05, 0.15, 0.14],
    },
    roof: {
      points: [
        [-1.96, 1.56],
        [0.48, 1.56],
        [0.42, 1.69],
        [-1.9, 1.69],
      ],
      radii: 0.06,
    },
    wheelbase: 2.72,
    frontOverhang: 0.88,
    r: 0.36,
    lampY: { tail: 0.9, head: 0.8 },
    rails: true,
  },
  // An estate: the saloon's front, the roof carried on to an upright
  // tailgate, rails on top.
  wagon: {
    body: {
      points: [
        [-2.4, 0.3],
        [2.35, 0.3],
        [2.42, 0.55],
        [2.32, 0.76],
        [1.25, 0.93],
        [-2.28, 0.98],
        [-2.43, 0.68],
      ],
      radii: [0.1, 0.1, 0.15, 0.25, 0.1, 0.12, 0.12],
    },
    glass: {
      points: [
        [-2.31, 0.9],
        [1.24, 0.9],
        [0.35, 1.4],
        [-2.14, 1.38],
      ],
      radii: [0.02, 0.05, 0.15, 0.15],
    },
    roof: {
      points: [
        [-2.13, 1.34],
        [0.38, 1.36],
        [0.3, 1.45],
        [-2.07, 1.45],
      ],
      radii: 0.05,
    },
    wheelbase: 2.85,
    frontOverhang: 0.92,
    r: 0.32,
    lampY: { tail: 0.78, head: 0.67 },
    rails: true,
  },
  // A people carrier: tall, one box, a long windscreen raked well forward.
  minivan: {
    body: {
      points: [
        [-2.3, 0.36],
        [2.3, 0.36],
        [2.36, 0.6],
        [2.2, 0.86],
        [1.55, 1.0],
        [-2.16, 1.04],
        [-2.34, 0.76],
      ],
      radii: [0.12, 0.12, 0.15, 0.3, 0.1, 0.12, 0.14],
    },
    glass: {
      points: [
        [-2.2, 0.96],
        [1.6, 0.96],
        [0.55, 1.62],
        [-2.04, 1.62],
      ],
      radii: [0.03, 0.06, 0.18, 0.14],
    },
    roof: {
      points: [
        [-2.03, 1.58],
        [0.58, 1.58],
        [0.5, 1.71],
        [-1.97, 1.71],
      ],
      radii: 0.06,
    },
    wheelbase: 2.82,
    frontOverhang: 0.9,
    r: 0.33,
    lampY: { tail: 0.92, head: 0.8 },
  },
  // A double-cab pickup, its bed under a flat cover level with the sills.
  pickup: {
    body: {
      points: [
        [-2.65, 0.45],
        [2.6, 0.45],
        [2.66, 0.72],
        [2.52, 1.0],
        [1.5, 1.14],
        [-2.6, 1.18],
        [-2.68, 0.86],
      ],
      radii: [0.12, 0.12, 0.15, 0.28, 0.1, 0.08, 0.12],
    },
    glass: {
      points: [
        [-0.55, 1.08],
        [1.52, 1.08],
        [0.62, 1.68],
        [-0.46, 1.68],
      ],
      radii: [0.03, 0.05, 0.15, 0.08],
    },
    roof: {
      points: [
        [-0.46, 1.64],
        [0.65, 1.64],
        [0.58, 1.78],
        [-0.41, 1.78],
      ],
      radii: 0.05,
    },
    wheelbase: 3.08,
    frontOverhang: 0.92,
    r: 0.38,
    lampY: { tail: 0.95, head: 0.92 },
    // The bed's covered length (from the tailgate to the cab, m along).
    bed: [-2.5, -0.62],
  },
};
// A panel van: a short bonnet and a raked windscreen, the cab's side
// windows, a sliding side door on its rail, two rear doors, a dark rubbing
// strip along the sides, black bumpers, mirrors on arms, steel wheels.
function van({ length: L, width: W }) {
  const parts = newParts();
  const nose = L / 2,
    tail = -L / 2;
  const r = 0.36,
    front = nose - 0.98,
    rear = front - 3.66;
  const shape = withArches(
    [
      [tail + 0.06, 0.38],
      [nose - 0.1, 0.38],
      [nose, 0.58],
      [nose - 0.05, 0.95],
      [nose - 0.62, 1.15],
      [nose - 1.38, 2.25],
      [nose - 1.62, 2.44],
      [tail + 0.08, 2.46],
      [tail, 2.2],
      [tail, 0.55],
    ],
    [0.05, 0.06, 0.12, 0.2, 0.12, 0.25, 0.3, 0.12, 0.1, 0.06],
    [front, rear],
    r
  );
  parts.paint.push(extruded(shape.points, shape.radii, W, 0.08));
  for (const x of [front, rear]) parts.trim.push(wheelWell(r, x, W - 0.16));
  // The windscreen and the cab's side windows, standing just proud.
  parts.glass.push(
    extruded(
      // (Its face a few centimetres proud of the body's, or the body
      // hid it.)
      [
        [nose - 2.1, 1.36],
        [nose - 0.52, 1.2],
        [nose - 1.26, 2.17],
        [nose - 2.1, 2.17],
      ],
      [0.03, 0.04, 0.06, 0.03],
      W + 0.02,
      0.02
    )
  );
  // The B-pillar behind the cab doors, black.
  for (const side of [-1, 1])
    parts.trim.push(box(0.12, 0.85, 0.02, nose - 2.16, 1.75, side * (W / 2 + 0.012)));
  for (const side of [-1, 1]) {
    const z = side * (W / 2 + 0.005);
    // The sliding door (right side only, as on the real ones) and its rail.
    if (side > 0) {
      for (const x of [nose - 2.25, nose - 3.75])
        parts.trim.push(box(0.014, 1.75, 0.008, x, 1.4, z));
      parts.trim.push(box(1.9, 0.04, 0.03, nose - 3.4, 2.02, z));
    }
    // The cab door's seam, its handle; the rubbing strip; the mirror.
    parts.trim.push(box(0.014, 1.1, 0.008, nose - 1.45, 1.3, z));
    parts.metal.push(box(0.16, 0.035, 0.03, nose - 2.0, 1.2, side * (W / 2 + 0.012)));
    parts.trim.push(box(L - 1.6, 0.14, 0.03, -0.4, 0.68, side * (W / 2 + 0.008)));
    parts.trim.push(box(0.04, 0.04, 0.26, nose - 1.1, 1.62, side * (W / 2 + 0.12)));
    parts.trim.push(box(0.09, 0.3, 0.14, nose - 1.12, 1.72, side * (W / 2 + 0.26)));
    parts.glass.push(box(0.01, 0.25, 0.11, nose - 1.17, 1.72, side * (W / 2 + 0.26)));
  }
  // Bumpers, the grille with its bright bars, the rear doors' seams and
  // their handle.
  parts.trim.push(box(0.16, 0.24, W * 0.98, nose - 0.04, 0.46, 0));
  parts.trim.push(box(0.14, 0.24, W * 0.98, tail + 0.04, 0.46, 0));
  parts.trim.push(box(0.05, 0.3, W * 0.52, nose - 0.02, 0.8, 0));
  for (const y of [0.72, 0.82, 0.92]) parts.metal.push(box(0.03, 0.02, W * 0.5, nose + 0.01, y, 0));
  for (const z of [0, -W / 2 + 0.06, W / 2 - 0.06])
    parts.trim.push(box(0.02, 1.85, 0.025, tail - 0.012, 1.5, z));
  parts.metal.push(box(0.03, 0.04, 0.16, tail - 0.02, 1.25, 0.1));
  parts.plate.push(plateAt(tail - 0.05, 0.62, -1));
  parts.plate.push(plateAt(nose + 0.05, 0.5, 1));
  for (const x of [front, rear])
    for (const side of [-1, 1]) steelWheel(parts, r, 0.24, x, side * (W / 2 - 0.15), side);
  for (const side of [-1, 1]) {
    // Headlamps on the corners of the nose, tail lamps up the rear pillars.
    parts.trim.push(leaning(0.42, 0.2, 0.42, nose - 0.25, 1.0, side * (W / 2 - 0.24), 0.32));
    parts.head.push(leaning(0.36, 0.13, 0.36, nose - 0.22, 1.02, side * (W / 2 - 0.25), 0.32));
    parts.tail.push(box(0.05, 0.5, 0.14, tail - 0.01, 1.1, side * (W / 2 - 0.08)));
    const lamps = side < 0 ? parts.left : parts.right;
    lamps.push(box(0.05, 0.12, 0.14, tail - 0.012, 0.78, side * (W / 2 - 0.08)));
    lamps.push(box(0.05, 0.07, 0.1, nose - 0.08, 0.98, side * (W / 2 - 0.04)));
  }
  return shapePlan(parts, L, W, { reach: [0.6, 0.3], inset: [0, 0], bow: [0.14, 0.03] });
}
// A tractor unit and a box trailer, 16.5 m in all. The cab: a sloped,
// rounded front with a big windscreen under a sun visor, a dark grille with
// bright bars, a heavy bumper with the headlamps in it, mirrors on long
// arms, steps under the doors, a roof fairing up to the trailer's height,
// fuel tanks and side fairings. The trailer: ribbed sides between bright
// top and bottom rails, side guards, landing legs, rear doors with their
// locking bars, a bumper, mud flaps and three axles.
function lorry({ length: L, width: W }) {
  const parts = newParts(true);
  const front = L / 2;
  const cabBack = front - 2.35;
  parts.paint.push(
    extruded(
      [
        [cabBack, 0.95],
        [front - 0.03, 0.95],
        [front + 0.05, 1.6],
        [front + 0.02, 2.25],
        [front - 0.14, 3.4],
        [front - 0.42, 3.86],
        [cabBack, 3.86],
      ],
      [0.05, 0.08, 0.12, 0.1, 0.25, 0.2, 0.05],
      W,
      0.1
    )
  );
  // The roof fairing, up toward the trailer's roof.
  parts.paint.push(
    extruded(
      [
        [cabBack + 0.1, 3.8],
        [front - 0.55, 3.8],
        [cabBack + 0.6, 4.02],
        [cabBack + 0.1, 4.02],
      ],
      [0.02, 0.15, 0.2, 0.02],
      W - 0.2,
      0.05
    )
  );
  // Windscreen, the doors' windows and the sun visor over them.
  parts.glass.push(leaning(0.05, 1.08, W - 0.26, front - 0.06, 2.82, 0, -0.14));
  parts.glass.push(box(0.75, 0.82, W + 0.02, front - 0.82, 2.72, 0));
  parts.trim.push(leaning(0.32, 0.05, W - 0.12, front - 0.12, 3.44, 0, 0.2));
  // Grille with bright bars, the bumper and the headlamps' housings.
  parts.trim.push(box(0.06, 0.82, W * 0.62, front + 0.05, 1.82, 0));
  for (const y of [1.55, 1.72, 1.89, 2.06])
    parts.metal.push(box(0.04, 0.035, W * 0.6, front + 0.08, y, 0));
  parts.trim.push(box(0.28, 0.42, W - 0.02, front - 0.02, 0.82, 0));
  // Mirrors on their arms, the steps, fuel tanks and the side fairings.
  for (const side of [-1, 1]) {
    parts.trim.push(box(0.05, 0.05, 0.42, front - 0.3, 2.9, side * (W / 2 + 0.18)));
    parts.trim.push(box(0.12, 0.62, 0.2, front - 0.32, 2.6, side * (W / 2 + 0.4)));
    parts.glass.push(box(0.01, 0.55, 0.16, front - 0.39, 2.6, side * (W / 2 + 0.4)));
    for (const y of [0.55, 0.85])
      parts.trim.push(box(0.5, 0.05, 0.26, front - 1.75, y, side * (W / 2 - 0.12)));
    const tank = new THREE.CylinderGeometry(0.3, 0.3, 1.2, 16);
    tank.rotateZ(Math.PI / 2);
    tank.translate(front - 3.2, 0.72, side * (W / 2 - 0.32));
    tank.deleteAttribute('uv');
    parts.metal.push(tank);
    parts.paint.push(box(1.6, 0.55, 0.04, front - 3.9, 1.0, side * (W / 2 - 0.02)));
  }
  // The trailer: its box, ribs along both sides and bright rails top and
  // bottom.
  const trailerFront = front - 2.55,
    back = trailerFront - 13.6,
    trailerMid = (trailerFront + back) / 2,
    floor = 1.25,
    height = 2.75;
  parts.trailer.push(box(13.6, height, W, trailerMid, floor + height / 2, 0));
  for (const side of [-1, 1]) {
    for (let x = back + 0.6; x < trailerFront - 0.3; x += 0.62)
      parts.trailer.push(
        box(0.07, height - 0.2, 0.035, x, floor + height / 2, side * (W / 2 + 0.012))
      );
    for (const y of [floor + 0.06, floor + height - 0.06])
      parts.metal.push(box(13.6, 0.1, 0.04, trailerMid, y, side * (W / 2 + 0.02)));
    // Side guards between the legs and the rear axles.
    for (const y of [0.6, 0.95])
      parts.metal.push(box(6.2, 0.06, 0.03, back + 8.4, y, side * (W / 2 - 0.06)));
    // The landing legs.
    parts.trim.push(box(0.1, 0.9, 0.1, trailerFront - 2.4, floor - 0.45, side * (W / 2 - 0.35)));
  }
  // Chassis under it all, the cab's mudguards and the rear underrun bar.
  parts.trim.push(box(L - 0.4, 0.35, 0.9, 0, 0.95, 0));
  parts.trim.push(box(0.16, 0.2, W - 0.3, back + 0.25, 0.55, 0));
  // The rear doors, their hinges and locking bars, and the plates.
  for (const dz of [-0.55, 0.55, -1.18, 1.18])
    parts.metal.push(box(0.05, height - 0.2, 0.045, back - 0.03, floor + height / 2, dz));
  parts.trim.push(box(0.03, height - 0.1, 0.025, back - 0.015, floor + height / 2, 0));
  parts.plate.push(plateAt(back + 0.25 - 0.06, 0.42, -1));
  parts.plate.push(plateAt(front + 0.12, 0.62, 1));
  for (const side of [-1, 1])
    parts.trim.push(box(0.03, 0.55, 0.55, back + 0.15, 0.62, side * (W / 2 - 0.35)));
  // Single tyres in front, pairs of tyres side by side on the drive axle
  // and the trailer's three.
  const r = 0.5;
  for (const [x, dual] of [
    [front - 1.15, false],
    [front - 4.9, true],
    [back + 3.3, true],
    [back + 2.0, true],
    [back + 0.7, true],
  ])
    for (const side of [-1, 1]) {
      const outer = side * (W / 2 - 0.16);
      steelWheel(parts, r, 0.3, x, outer, side);
      if (dual) parts.trim.push(tyre(r, 0.28, x, outer - side * 0.34));
    }
  // Mudguards over the cab's wheels.
  for (const x of [front - 1.15, front - 4.9])
    for (const side of [-1, 1])
      parts.trim.push(box(1.1, 0.05, 0.62, x, 1.14, side * (W / 2 - 0.3)));
  for (const side of [-1, 1]) {
    parts.tail.push(box(0.05, 0.14, 0.42, back + 0.22, 0.68, side * (W / 2 - 0.35)));
    parts.head.push(box(0.05, 0.16, 0.36, front + 0.13, 0.86, side * (W / 2 - 0.3)));
    const lamps = side < 0 ? parts.left : parts.right;
    lamps.push(box(0.05, 0.12, 0.12, back + 0.22, 0.68, side * (W / 2 - 0.08)));
    lamps.push(box(0.05, 0.1, 0.14, front + 0.13, 0.86, side * (W / 2 - 0.06)));
  }
  return parts;
}

// Ukrainian number plates for the traffic, all on one texture: a grid of
// `plateGrid` × `plateGrid`, each with the blue band, the flag and UA, and a
// region's two letters, four digits and two more letters (those in both
// alphabets, as on real plates).
export const plateGrid = 8;
const regions = [
  'AA',
  'KA',
  'AI',
  'BC',
  'AX',
  'BH',
  'AE',
  'BI',
  'AT',
  'BX',
  'AM',
  'CA',
  'BO',
  'BK',
  'AP',
  'BA',
];
const plateLetters = 'ABCEHIKMOPTX';
export function randomPlate(random = Math.random) {
  const letter = () => plateLetters[Math.floor(random() * plateLetters.length)];
  const digits = String(Math.floor(random() * 10000)).padStart(4, '0');
  return `${regions[Math.floor(random() * regions.length)]} ${digits} ${letter()}${letter()}`;
}
function plateAtlas() {
  if (typeof document === 'undefined') return null;
  // Drawn as the car's own plate is (see license-plates.js), with the same
  // characters, at 0.75 px a millimetre.
  const scale = 0.75,
    w = 520 * scale,
    h = 112 * scale;
  const canvas = document.createElement('canvas');
  canvas.width = w * plateGrid;
  canvas.height = h * plateGrid;
  const g = canvas.getContext('2d');
  let seed = 20251;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < plateGrid * plateGrid; i++) {
    g.save();
    g.translate((i % plateGrid) * w, Math.floor(i / plateGrid) * h);
    drawUkrainianPlate(g, randomPlate(random), scale);
    g.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
function shadowTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d');
  const gradient = g.createRadialGradient(32, 64, 4, 32, 64, 64);
  gradient.addColorStop(0, 'rgba(0,0,0,1)');
  gradient.addColorStop(0.55, 'rgba(0,0,0,0.75)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gradient;
  g.save();
  g.scale(1, 2);
  g.fillRect(0, 0, 64, 64);
  g.restore();
  return new THREE.CanvasTexture(c);
}

// `oncoming`: how many come the other way (on the route's dual carriageway);
// `models`: whether to load the real cars (traffic-models.js), drawn as
// made-up ones until they come.
export function setupTraffic(scene, { count, oncoming = 0, models = false } = {}) {
  // The same traffic for the same road (?road=N), for repeatable pictures.
  const traffic = new Traffic({ count, random: seededRandom(roadSeed || 1, 9) });
  const materials = {
    // Glossy paint under a clear coat, reflecting the sky as the car's own
    // does.
    paint: new THREE.MeshPhysicalMaterial({
      name: 'Traffic paint',
      metalness: 0.5,
      roughness: 0.38,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
    }),
    trailer: new THREE.MeshStandardMaterial({
      name: 'Trailer sides',
      metalness: 0.15,
      roughness: 0.55,
    }),
    // (Its reflections of the sky kept down: a raked windscreen facing
    // the sky reflected it so brightly it read as the body.)
    glass: new THREE.MeshStandardMaterial({
      name: 'Traffic glass',
      color: 0x10151a,
      metalness: 0.2,
      roughness: 0.1,
      envMapIntensity: 0.4,
    }),
    // The real cars' (traffic-models.js) see-through: they have seats and
    // dashboards behind it, the made-up ones nothing.
    clearGlass: new THREE.MeshStandardMaterial({
      name: 'Traffic clear glass',
      color: 0x0c1116,
      metalness: 0.2,
      roughness: 0.06,
      envMapIntensity: 0.6,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    }),
    trim: new THREE.MeshStandardMaterial({ name: 'Traffic trim', color: 0x15171a, roughness: 0.8 }),
    metal: new THREE.MeshStandardMaterial({
      name: 'Traffic wheels',
      color: 0xa4a9ad,
      metalness: 0.8,
      roughness: 0.35,
    }),
    plate: new THREE.MeshStandardMaterial({
      name: 'Traffic plates',
      map: plateAtlas(),
      roughness: 0.45,
    }),
    lamp: new THREE.MeshBasicMaterial({ name: 'Traffic lamps', toneMapped: false }),
  };
  // Each vehicle's plate: its cell of the atlas, by an instance attribute.
  materials.plate.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float plateIndex;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        #ifdef USE_MAP
          vec2 plateCell = vec2(mod(plateIndex, ${plateGrid}.), ${plateGrid - 1}. - floor(plateIndex / ${plateGrid}.));
          vMapUv = (vMapUv + plateCell) / ${plateGrid}.;
        #endif`
      );
  };
  materials.plate.customProgramCacheKey = () => 'traffic-plates';
  // The wheels turn as the vehicle rolls: each piece marked with its hub is
  // turned about the axle by the distance rolled over the wheel's radius
  // (the hub's height). The front ones steer too: turned about the upright
  // through the wheel's middle (`wheelHub` z, out to its side; w 2 for a
  // steering wheel, 1 for the rest, 0 for no wheel), `wheelMotion` the
  // distance rolled and the steering angle.
  for (const kind of Object.keys(wheelKinds)) {
    const material = materials[kind];
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec4 wheelHub;
          attribute vec2 wheelMotion;`
        )
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
          float wheelAngle = wheelHub.w > .5 ? -wheelMotion.x / max(wheelHub.y, .05) : 0.;
          mat2 wheelTurn = mat2(cos(wheelAngle), sin(wheelAngle), -sin(wheelAngle), cos(wheelAngle));
          float wheelSteer = wheelHub.w > 1.5 ? wheelMotion.y : 0.;
          mat2 wheelSteerTurn = mat2(cos(wheelSteer), -sin(wheelSteer), sin(wheelSteer), cos(wheelSteer));
          objectNormal.xy = wheelTurn * objectNormal.xy;
          objectNormal.xz = wheelSteerTurn * objectNormal.xz;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          if (wheelHub.w > .5) transformed.xy = wheelHub.xy + wheelTurn * (transformed.xy - wheelHub.xy);
          if (wheelHub.w > 1.5) transformed.xz = wheelHub.xz + wheelSteerTurn * (transformed.xz - wheelHub.xz);`
        );
    };
    material.customProgramCacheKey = () => `traffic-wheels-${kind}`;
  }
  const builders = {
    hatch: (spec) => car(spec, profiles.hatch),
    sedan: (spec) => car(spec, profiles.sedan),
    suv: (spec) => car(spec, profiles.suv),
    wagon: (spec) => car(spec, profiles.wagon),
    minivan: (spec) => car(spec, profiles.minivan),
    pickup: (spec) => car(spec, profiles.pickup),
    van,
    lorry,
    police,
    // The real cars' stand-ins till their models load.
    camry: (spec) => car(spec, profiles.sedan),
    passat: (spec) => car(spec, profiles.sedan),
    megane: (spec) => car(spec, profiles.hatch),
    sprinter: van,
  };
  const group = new THREE.Group();
  group.name = 'Traffic';
  scene.add(group);
  const opposite = oncoming
    ? new OncomingTraffic({ count: oncoming, random: seededRandom(roadSeed || 1, 10) })
    : null;
  const capacity = (traffic.count || 16) + oncoming + 2;
  // Sun shadows: the bodies again, flattened onto the road along the sun's
  // direction (a projection set as the meshes' own matrix, after each
  // vehicle's instance matrix). Drawn translucent and dark, each pixel once:
  // the stencil marks where shadow has been laid, so parts overlapping in
  // the projection do not darken it twice.
  const sunShadow = new THREE.MeshBasicMaterial({
    name: 'Traffic sun shadows',
    color: 0x000000,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
    // Flat or added on: one pass for both faces (three otherwise draws
    // a double-sided transparent material twice, re-checking its program
    // each time).
    forceSinglePass: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp,
  });
  const projection = new THREE.Matrix4();
  const shadowMeshes = [];
  // Per type: one instanced mesh per material, with its part kind (a
  // livery's parts, 'livery #rrggbb', are painted that colour).
  // Each type's wheelbase (m), for the steering angle.
  const wheelbases = {};
  // `flatKinds`: the parts that cast its sun shadow; `model`: a real car's.
  const meshesOf = (
    type,
    parts,
    flatKinds = ['paint', 'trailer', 'glass', 'trim'],
    model = false
  ) => {
    // The steering axle: the front one; its wheels turn about uprights
    // this far out each side (the middle of what is on them).
    const hubbed = Object.keys(wheelKinds).flatMap((kind) =>
      (parts[kind] ?? []).filter((g) => g.userData.hub)
    );
    const xs = hubbed.map((g) => g.userData.hub[0]);
    const front = Math.max(...xs, 0),
      rear = Math.min(...xs, 0);
    wheelbases[type] = Math.max(1.5, front - rear);
    let out = 0,
      n = 0;
    for (const g of hubbed)
      if (Math.abs(g.userData.hub[0] - front) < 0.15) {
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++, n++) out += Math.abs(p.getZ(i));
      }
    const pivot = n ? out / n : 0;
    return Object.entries(parts)
      .filter(([, list]) => list.length)
      .map(([kind, list]) => {
        const rolling = kind in wheelKinds;
        const pieces = list.map((g) => {
          const piece = g.index ? g.toNonIndexed() : g;
          // Each vertex's hub (x, height, its side's upright, 2 steering
          // or 1 not), or nothing (0, 0, 0, 0).
          if (rolling) {
            const [hx, hy] = g.userData.hub ?? [0, 0];
            const flag = g.userData.hub ? (Math.abs(hx - front) < 0.15 ? 2 : 1) : 0;
            const p = piece.attributes.position;
            const hub = new Float32Array(p.count * 4);
            for (let i = 0; i < p.count; i++)
              hub.set([hx, hy, p.getZ(i) < 0 ? -pivot : pivot, flag], i * 4);
            piece.setAttribute('wheelHub', new THREE.BufferAttribute(hub, 4));
          }
          return piece;
        });
        const geometry = mergeGeometries(pieces, false);
        for (const g of pieces) g.dispose();
        for (const g of list) g.dispose();
        const lamp = [
          'tail',
          'tailDim',
          'head',
          'left',
          'right',
          'beaconBlue',
          'beaconRed',
        ].includes(kind);
        const material = lamp
          ? materials.lamp
          : kind.startsWith('livery')
            ? materials.paint
            : kind === 'glass' && model
              ? materials.clearGlass
              : materials[kind];
        // How far each vehicle has rolled (m), turning its wheels, and its
        // steering angle.
        if (rolling)
          geometry.setAttribute(
            'wheelMotion',
            new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(
              THREE.DynamicDrawUsage
            )
          );
        if (kind === 'plate')
          geometry.setAttribute(
            'plateIndex',
            new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(
              THREE.DynamicDrawUsage
            )
          );
        const mesh = new THREE.InstancedMesh(geometry, material, capacity);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.setColorAt(0, new THREE.Color(1, 1, 1));
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.receiveShadow = !lamp;
        mesh.name = `Traffic ${type} ${kind}`;
        group.add(mesh);
        let flat = null;
        if (
          flatKinds.includes(kind) ||
          (flatKinds.includes('livery') && kind.startsWith('livery'))
        ) {
          flat = new THREE.InstancedMesh(geometry, sunShadow, capacity);
          flat.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          flat.count = 0;
          flat.frustumCulled = false;
          flat.matrixAutoUpdate = false;
          flat.renderOrder = 2;
          flat.name = `Traffic ${type} ${kind} shadow`;
          group.add(flat);
          shadowMeshes.push(flat);
        }
        return { kind, mesh, flat };
      });
  };
  const meshes = {};
  for (const [type, spec] of Object.entries(vehicleTypes))
    meshes[type] = meshesOf(type, builders[type](spec));
  // The real cars, once loaded, in place of their stand-ins (the patrol
  // car's too).
  const swap = (type, parts) => {
    for (const { mesh, flat } of meshes[type]) {
      group.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
      if (flat) {
        group.remove(flat);
        flat.dispose();
        shadowMeshes.splice(shadowMeshes.indexOf(flat), 1);
      }
    }
    // (Its shadow from all of it, wheels and black parts too: from the body
    // and glass alone it had holes.)
    meshes[type] = meshesOf(type, parts, ['paint', 'glass', 'trim', 'metal', 'livery'], true);
  };
  const loaded = models
    ? loadTrafficModels().then((cars) => {
        for (const [type, { parts }] of Object.entries(cars)) if (meshes[type]) swap(type, parts);
        return Object.keys(cars);
      })
    : Promise.resolve([]);
  const shadow = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      name: 'Traffic shadows',
      color: 0x000000,
      map: shadowTexture(),
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    capacity
  );
  shadow.frustumCulled = false;
  shadow.count = 0;
  shadow.renderOrder = 1;
  shadow.name = 'Traffic shadows';
  group.add(shadow);
  // Their lamps' light on the road when they are lit (after dark and in
  // the tunnel): a warm fan ahead of each from its headlamps and a red glow
  // behind from its tail lamps, soft additive patches as the car's own
  // tail-lamp glow is (see rear-glow.js), two draws for all of them.
  const lampPool = (name, colour, opacity, draw, count = capacity) => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    draw(canvas.getContext('2d'), 128, 64);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const pool = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        name,
        color: colour,
        map: texture,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
        toneMapped: false,
        fog: false,
        // (The tail glow's is mirrored.)
        side: THREE.DoubleSide,
        // Flat or added on: one pass for both faces (three otherwise draws
        // a double-sided transparent material twice, re-checking its program
        // each time).
        forceSinglePass: true,
      }),
      count
    );
    pool.frustumCulled = false;
    pool.count = 0;
    pool.renderOrder = 3;
    pool.name = name;
    group.add(pool);
    return pool;
  };
  // Every pool fades to nothing at each edge of its patch, so no edge of it
  // shows on the road.
  const smoothEdge = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  const paintPool = (g, w, h, light) => {
    const image = g.createImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const along = x / (w - 1),
          across = (y / (h - 1) - 0.5) * 2;
        const edges =
          smoothEdge(along / 0.12) *
          smoothEdge((1 - along) / 0.35) *
          smoothEdge((1 - Math.abs(across)) / 0.45);
        const i = (y * w + x) * 4;
        image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
        image.data[i + 3] = Math.round(255 * Math.min(1, light(along, across)) * edges);
      }
    g.putImageData(image, 0, 0);
  };
  // Ahead: brightest a few metres in front, widening as it reaches out (the
  // texture's left edge at the bumper).
  const headPool = lampPool(
    'Traffic headlamp light',
    new THREE.Color(1, 0.93, 0.8),
    0.55,
    (g, w, h) =>
      paintPool(g, w, h, (along, across) => {
        const spread = 0.3 + 0.6 * along;
        return (
          1.1 * Math.exp(-(((along - 0.28) / 0.34) ** 2)) * Math.exp(-((across / spread) ** 2) * 2)
        );
      })
  );
  // Behind: a round red glow from the tail lamps.
  const tailPool = lampPool(
    'Traffic tail-lamp light',
    new THREE.Color(1, 0.06, 0.03),
    0.42,
    (g, w, h) =>
      paintPool(g, w, h, (along, across) => Math.exp(-((along / 0.45) ** 2) - (across / 0.6) ** 2))
  );
  // Headlamps seen from in front after dark: each a soft glow with a thin
  // horizontal streak, turned to the eye and brightest straight on, so a car
  // coming the other way dazzles a little (and one behind does in the
  // mirror). One instanced draw for them all, lifted with the land.
  const glareMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const g = canvas.getContext('2d');
    const halo = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    halo.addColorStop(0, 'rgba(255,250,235,1)');
    halo.addColorStop(0.08, 'rgba(255,246,225,0.85)');
    halo.addColorStop(0.3, 'rgba(255,236,205,0.22)');
    halo.addColorStop(1, 'rgba(255,230,200,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, 128, 128);
    const streak = g.createLinearGradient(0, 0, 128, 0);
    streak.addColorStop(0, 'rgba(255,240,220,0)');
    streak.addColorStop(0.5, 'rgba(255,245,230,0.55)');
    streak.addColorStop(1, 'rgba(255,240,220,0)');
    g.fillStyle = streak;
    g.fillRect(0, 62, 128, 4);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  })();
  const glareMaterial = new THREE.MeshBasicMaterial({
    name: 'Headlamp glare',
    map: glareMap,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
  glareMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `vec4 glareAt = modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
      glareAt.y += terrainLift(glareAt.x);
      vec4 mvPosition = viewMatrix * glareAt;
      mvPosition.xy += position.xy * length(instanceMatrix[0].xyz);
      gl_Position = projectionMatrix * mvPosition;`
    );
  };
  glareMaterial.customProgramCacheKey = () => 'traffic-glare';
  const glare = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), glareMaterial, capacity * 2);
  glare.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  glare.setColorAt(0, new THREE.Color(1, 1, 1));
  glare.count = 0;
  glare.frustumCulled = false;
  glare.renderOrder = 4;
  glare.name = 'Headlamp glare';
  group.add(glare);
  const glareAt = new THREE.Vector3(),
    glareSize = new THREE.Vector3(),
    glareColour = new THREE.Color(),
    identity = new THREE.Quaternion();
  // A patrol car's light bar at night: a blue and a red wash on the road
  // either side of it, each lit as its lamp flashes.
  const roundGlow = (g, w, h) => {
    const image = g.createImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const dx = (x / (w - 1)) * 2 - 1,
          dy = (y / (h - 1)) * 2 - 1;
        const i = (y * w + x) * 4;
        image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
        image.data[i + 3] = Math.round(255 * Math.max(0, 1 - Math.hypot(dx, dy)) ** 2);
      }
    g.putImageData(image, 0, 0);
  };
  const blueGlow = lampPool('Police blue glow', new THREE.Color(0.25, 0.45, 1), 0.85, roundGlow),
    redGlow = lampPool('Police red glow', new THREE.Color(1, 0.15, 0.1), 0.75, roundGlow);
  const poolAt = new THREE.Vector3(),
    poolSize = new THREE.Vector3(),
    flatTurn = new THREE.Quaternion();
  // On a wet road after dark each lamp's light lies on it as a long streak
  // running from under the lamp toward the eye (its reflection smeared by
  // the wet asphalt): a flat patch along the way to the eye, which from a
  // driver's height reads as an upright streak. Headlamps facing the eye
  // and tail lamps facing away; one draw for all of them, the car's own
  // tail lamps too.
  const streaks = lampPool(
    'Wet road lamp streaks',
    new THREE.Color(1, 1, 1),
    0.9,
    (g, w, h) =>
      paintPool(
        g,
        w,
        h,
        (along, across) =>
          Math.exp(-((across / 0.42) ** 2) * 3) * (0.25 + 0.75 * Math.exp(-along * 2.4))
      ),
    // (The traffic's lamps, the car's own two, and some by the road.)
    capacity * 4 + 2 + 32
  );
  streaks.setColorAt(0, new THREE.Color(1, 1, 1));
  const up = new THREE.Vector3(0, 1, 0);
  const streakColour = new THREE.Color(),
    headStreak = new THREE.Color(1, 0.9, 0.75),
    tailStreak = new THREE.Color(1, 0.1, 0.06),
    lampStreak = new THREE.Color(1, 0.8, 0.52);
  let streakCount = 0;
  // A streak from the lamp at (lx, lz) toward `eye`, `strength` 0–1.
  const addStreak = (eye, lx, lz, strength, tint) => {
    if (strength < 0.02 || streakCount >= streaks.instanceMatrix.count) return;
    const tx = eye.x - lx,
      tz = eye.z - lz,
      away = Math.hypot(tx, tz);
    if (away < 2) return;
    const length = Math.min(16, 1.5 + away * 0.22),
      dx = tx / away,
      dz = tz / away;
    flatTurn.setFromAxisAngle(up, Math.atan2(-dz, dx));
    poolAt.set(lx + (dx * length) / 2, 0.025, lz + (dz * length) / 2);
    poolSize.set(length, 1, 0.5 + away * 0.004);
    matrix.compose(poolAt, flatTurn, poolSize);
    streaks.setMatrixAt(streakCount, matrix);
    streaks.setColorAt(streakCount++, streakColour.copy(tint).multiplyScalar(strength));
  };

  const rideRange = 220;
  const matrix = new THREE.Matrix4(),
    position = new THREE.Vector3(),
    rotation = new THREE.Quaternion(),
    euler = new THREE.Euler(0, 0, 0, 'YXZ'),
    one = new THREE.Vector3(1, 1, 1),
    hidden = new THREE.Matrix4().makeScale(0, 0, 0),
    colour = new THREE.Color(),
    paint = new THREE.Color(),
    lit = {
      off: new THREE.Color(0.22, 0.03, 0.02),
      tail: new THREE.Color(1.1, 0.07, 0.05),
      brake: new THREE.Color(3.4, 0.2, 0.12),
      // (By day, unlit: clear glass over a silvered reflector.)
      headDay: new THREE.Color(0.55, 0.58, 0.62),
      headNight: new THREE.Color(3, 2.9, 2.6),
      signalOff: new THREE.Color(0.25, 0.12, 0.02),
      signalOn: new THREE.Color(3.2, 1.35, 0.08),
      blueOn: new THREE.Color(0.25, 0.7, 5),
      blueOff: new THREE.Color(0.04, 0.07, 0.3),
      redOn: new THREE.Color(5, 0.25, 0.18),
      redOff: new THREE.Color(0.3, 0.03, 0.03),
    };
  const paintCache = new Map();
  const paintOf = (hex) => {
    if (!paintCache.has(hex)) paintCache.set(hex, new THREE.Color(hex));
    return paintCache.get(hex);
  };

  return {
    traffic,
    group,
    oncoming: opposite,
    // Resolves to the real cars' names once they are on the road.
    loaded,
    reset(x, lateral) {
      traffic.reset(x, lateral);
      opposite?.reset(x);
    },
    // Draws the vehicles; `night` 0–1 lights their lamps, `playerCover`
    // how far the car is under the tunnel's roof (the scene is dimmed for
    // it already); `sun` points toward the sun and `sunlight` (0–1) is how
    // strong its shadows are. Those within `rideRange` of `x` ride the
    // road's bumps and potholes (dt in seconds).
    update({
      night = 0,
      playerCover = 0,
      sun = null,
      sunlight = 0,
      x = 0,
      dt = 0,
      eye = null,
      // How wet the road is after dark (0–1), for the lamps' streaks; and
      // the car's own tail lamps {x, z, heading, brake}, lit.
      wet = 0,
      own = null,
      // Lit lamps standing by the road (a fuel station's canopy, a
      // village's street lamps): world x and z by turns.
      lamps = null,
    } = {}) {
      streakCount = 0;
      // Flatten onto the road (y = 0.02) along the sun's direction, the sun
      // kept off the horizon so shadows stay a sensible length.
      const showShadows = Boolean(sun) && sunlight > 0.02;
      if (showShadows) {
        const y = Math.max(0.22, sun.y);
        const kx = sun.x / y,
          kz = sun.z / y,
          h = 0.02;
        projection.set(1, -kx, 0, kx * h, 0, 0, 0, h, 0, -kz, 1, kz * h, 0, 0, 0, 1);
        sunShadow.opacity = 0.5 * sunlight;
        for (const flat of shadowMeshes) {
          flat.matrix.copy(projection);
          flat.matrixWorld.copy(projection);
        }
      }
      const counts = Object.fromEntries(Object.keys(meshes).map((t) => [t, 0]));
      let shadows = 0,
        pools = 0,
        glares = 0,
        blues = 0,
        reds = 0;
      opposite?.update(dt, x);
      for (const v of opposite ? [...traffic.vehicles, ...opposite.vehicles] : traffic.vehicles) {
        const index = counts[v.type]++;
        // (Kept under a kilometre for the shader's precision; the jump at
        // the wrap is lost in a fast-turning wheel.)
        v.rolled = ((v.rolled ?? 0) + Math.max(0, v.speed) * dt) % 1000;
        const z = roadCenterZ(v.x) + v.lat;
        const heading =
          -Math.atan(roadCenterSlope(v.x)) -
          Math.atan2(v.latSpeed, Math.max(v.speed, 1)) +
          (v.yaw ?? 0);
        // Its front wheels steered as it turns (round a bend, into a lane
        // change): the angle that turns it as fast on its wheelbase, eased.
        if (dt > 0 && v.lastHeading !== undefined) {
          const turning =
            Math.atan2(Math.sin(heading - v.lastHeading), Math.cos(heading - v.lastHeading)) / dt;
          const wanted = THREE.MathUtils.clamp(
            Math.atan((wheelbases[v.type] * turning) / Math.max(v.speed, 3)),
            -0.55,
            0.55
          );
          v.steer = (v.steer ?? 0) + (wanted - (v.steer ?? 0)) * (1 - Math.exp(-dt / 0.12));
        }
        v.lastHeading = heading;
        // Bumps and potholes rock it (the far ones are not worth the work).
        const ride =
          Math.abs(v.x - x) < rideRange
            ? rideOver(v, dt, (rx, lat) => roadHeight(rx, roadCenterZ(rx) + lat))
            : null;
        // The nose dips under braking and lifts a little accelerating; the
        // body leans out of a lane change.
        euler.set(
          THREE.MathUtils.clamp(v.latSpeed * 0.012, -0.03, 0.03) - (ride?.roll ?? 0),
          heading,
          THREE.MathUtils.clamp(v.accel * 0.004, -0.02, 0.012) + (ride?.pitch ?? 0)
        );
        rotation.setFromEuler(euler);
        position.set(v.x, ride?.y ?? 0, z);
        matrix.compose(position, rotation, one);
        // In the tunnel, darker than the daylight the scene is lit by.
        const cover = Math.max(0, tunnelCover(v.x, v.lat) - playerCover);
        const shade = 1 - 0.75 * cover;
        // (A car parked at a fuel station has its lamps off.)
        // (The showroom's vehicle says for itself: `lit` and `brake`.)
        const lamps =
          v.lit ??
          (v.parked && !v.police ? 0 : Math.max(night, tunnelCover(v.x, v.lat) > 0.1 ? 1 : 0));
        const braking = v.brake ?? v.accel < -1.2;
        // No sun shadow in the tunnel or in a bridge's shade.
        const sunlit =
          tunnelCover(v.x, v.lat) < 0.3 &&
          bridgeShade(v.x, z, structureUniforms.structureSunShift.value, 1) < 0.5;
        for (const { kind, mesh, flat } of meshes[v.type]) {
          mesh.setMatrixAt(index, matrix);
          if (kind in wheelKinds) {
            mesh.geometry.attributes.wheelMotion.setXY(index, v.rolled, v.steer ?? 0);
            mesh.geometry.attributes.wheelMotion.needsUpdate = true;
          }
          if (kind === 'plate') {
            mesh.geometry.attributes.plateIndex.setX(index, v.id % (plateGrid * plateGrid));
            mesh.geometry.attributes.plateIndex.needsUpdate = true;
          }
          if (flat) flat.setMatrixAt(index, sunlit ? matrix : hidden);
          if (kind === 'paint') colour.copy(paint.copy(paintOf(v.colour))).multiplyScalar(shade);
          else if (kind.startsWith('livery'))
            colour.copy(paintOf(kind.slice(7))).multiplyScalar(shade);
          else if (kind === 'trailer') colour.copy(paintOf(v.trailer)).multiplyScalar(shade);
          else if (kind === 'tail')
            colour.copy(braking ? lit.brake : lamps > 0.5 ? lit.tail : lit.off);
          else if (kind === 'tailDim')
            colour
              .copy(braking ? lit.brake : lamps > 0.5 ? lit.tail : lit.off)
              .multiplyScalar(0.45);
          else if (kind === 'head') colour.copy(lamps > 0.5 ? lit.headNight : lit.headDay);
          else if (kind === 'beaconBlue' || kind === 'beaconRed')
            colour.copy(
              kind === 'beaconBlue'
                ? beaconLit(v, 0)
                  ? lit.blueOn
                  : lit.blueOff
                : beaconLit(v, 1)
                  ? lit.redOn
                  : lit.redOff
            );
          else if (kind === 'left' || kind === 'right')
            colour.copy(
              Traffic.blink(v) && (v.crash || (kind === 'left') === v.signal < 0)
                ? lit.signalOn
                : lit.signalOff
            );
          else colour.setRGB(shade, shade, shade);
          mesh.setColorAt(index, colour);
        }
        // The soft shadow under it, where the sun casts none (by night, in
        // the tunnel, under a bridge): beside a sun shadow it showed as a
        // square.
        position.y = 0.03;
        euler.set(0, heading, 0);
        rotation.setFromEuler(euler);
        if (!(showShadows && sunlit)) {
          matrix.compose(position, rotation, new THREE.Vector3(v.length + 0.7, 1, v.width + 0.6));
          shadow.setMatrixAt(shadows++, matrix);
        }
        // A patrol car's light bar after dark: its blue and red on the road.
        if (v.police?.lights && lamps > 0.5) {
          euler.set(0, heading, 0);
          flatTurn.setFromEuler(euler);
          for (const [side, glow] of [
            [0, blueGlow],
            [1, redGlow],
          ]) {
            if (!beaconLit(v, side)) continue;
            const off = side ? 1.6 : -1.6;
            poolAt.set(v.x - Math.sin(heading) * off, 0.03, position.z + Math.cos(heading) * off);
            poolSize.set(11, 1, 9);
            matrix.compose(poolAt, flatTurn, poolSize);
            if (side) redGlow.setMatrixAt(reds++, matrix);
            else blueGlow.setMatrixAt(blues++, matrix);
          }
        }
        // Lamps lit: their light on the road ahead and behind.
        if (lamps > 0.5) {
          flatTurn.setFromEuler(euler);
          const c = Math.cos(heading),
            s = Math.sin(heading);
          const reach = v.lorry ? 16 : 13,
            front = v.length / 2;
          poolAt.set(v.x + c * (front + reach / 2), 0.02, position.z - s * (front + reach / 2));
          poolSize.set(reach, 1, v.width + 2.6);
          matrix.compose(poolAt, flatTurn, poolSize);
          headPool.setMatrixAt(pools, matrix);
          // (Behind: the texture turned to face back.)
          poolAt.set(v.x - c * (front + 1.6), 0.02, position.z + s * (front + 1.6));
          poolSize.set(-3.4, 1, v.width + 1.8);
          matrix.compose(poolAt, flatTurn, poolSize);
          tailPool.setMatrixAt(pools, matrix);
          pools++;
          // Its headlamps' glare, as much as it faces the eye.
          if (eye) {
            const fx = v.x + c * (front + 0.25),
              fz = position.z - s * (front + 0.25);
            const tx = eye.x - fx,
              tz = eye.z - fz,
              away = Math.hypot(tx, tz);
            const facing = away > 1 ? (c * tx - s * tz) / away : 0;
            const strength = Math.max(0, facing) ** 3 * (1 - Math.min(1, away / 420));
            if (strength > 0.02) {
              const size = 0.8 + away * 0.026;
              glareColour.setScalar(1.2 * strength);
              for (const side of [-1, 1]) {
                const off = side * (v.width / 2 - 0.35);
                glareAt.set(
                  fx + s * off,
                  0.68 + (vehicleTypes[v.type].van ? 0.32 : 0),
                  fz + c * off
                );
                glareSize.set(size, size, size);
                matrix.compose(glareAt, identity, glareSize);
                glare.setMatrixAt(glares, matrix);
                glare.setColorAt(glares++, glareColour);
              }
            }
          }
          // On a wet road: its lamps' streaks toward the eye, out of the
          // tunnel (whose road is dry).
          if (eye && wet > 0.02) {
            const tx = eye.x - v.x,
              tz = eye.z - position.z,
              away = Math.hypot(tx, tz);
            const fade = wet * (1 - Math.min(1, tunnelCover(v.x, v.lat))) * (1 - away / 260);
            if (fade > 0.02) {
              const facing = away > 1 ? (c * tx - s * tz) / away : 0;
              const head = Math.max(0, facing) ** 1.5 * fade,
                tail = Math.max(0, -facing) ** 1.5 * fade * (braking ? 1 : 0.6);
              for (const side of [-1, 1]) {
                const off = side * (v.width / 2 - 0.35);
                if (head > 0.02)
                  addStreak(
                    eye,
                    v.x + c * (front + 0.1) + s * off,
                    position.z - s * (front + 0.1) + c * off,
                    head,
                    headStreak
                  );
                if (tail > 0.02)
                  addStreak(
                    eye,
                    v.x - c * (front + 0.1) + s * off,
                    position.z + s * (front + 0.1) + c * off,
                    tail,
                    tailStreak
                  );
              }
            }
          }
        }
      }
      for (const [type, list] of Object.entries(meshes))
        for (const { mesh, flat } of list) {
          if (flat) {
            flat.count = showShadows ? counts[type] : 0;
            // (An empty instanced mesh still costs a draw call.)
            flat.visible = flat.count > 0;
            flat.instanceMatrix.needsUpdate = true;
          }
          mesh.count = counts[type];
          mesh.visible = mesh.count > 0;
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
      shadow.count = shadows;
      shadow.instanceMatrix.needsUpdate = true;
      headPool.count = tailPool.count = pools;
      // The car's own tail lamps' streaks.
      if (own && eye && wet > 0.02) {
        const c = Math.cos(own.heading),
          s = Math.sin(own.heading);
        for (const side of [-0.62, 0.62])
          addStreak(
            eye,
            own.x - 2.35 * c + s * side,
            own.z + 2.35 * s + c * side,
            wet * (own.brake ? 0.8 : 0.45),
            tailStreak
          );
      }
      // And the lamps by the road, warm.
      if (lamps && eye && wet > 0.02)
        for (let i = 0; i + 1 < lamps.length; i += 2)
          if (Math.hypot(lamps[i] - eye.x, lamps[i + 1] - eye.z) < 260)
            addStreak(eye, lamps[i], lamps[i + 1], wet * 0.55, lampStreak);
      streaks.count = streakCount;
      streaks.visible = streakCount > 0;
      streaks.instanceMatrix.needsUpdate = true;
      if (streaks.instanceColor) streaks.instanceColor.needsUpdate = true;
      glare.count = glares;
      glare.visible = glares > 0;
      glare.instanceMatrix.needsUpdate = true;
      if (glare.instanceColor) glare.instanceColor.needsUpdate = true;
      blueGlow.count = blues;
      redGlow.count = reds;
      blueGlow.visible = blues > 0;
      redGlow.visible = reds > 0;
      headPool.visible = tailPool.visible = pools > 0;
      blueGlow.instanceMatrix.needsUpdate = redGlow.instanceMatrix.needsUpdate = true;
      headPool.instanceMatrix.needsUpdate = tailPool.instanceMatrix.needsUpdate = true;
    },
  };
}
