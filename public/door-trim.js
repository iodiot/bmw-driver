import * as THREE from 'three';

// Front door cards after the F10 M5's: black Merino leather under the sill,
// an Aluminium Trace strip along the door, the chrome opener in a dark
// recess, an armrest with the window and mirror switches and a pull handle
// curving up from its front, a round speaker grille with a chrome ring and a
// door pocket. They replace the model's door panels, two flat triangles
// each. Body space: x forward, y up, z to the right; the driver's door is on
// the left (negative z). The model's cabin is low, so heights are fitted to
// its sill and seats rather than to factory dimensions.
export const doorTrim = Object.freeze({
  // Front door, between the dashboard and the B-pillar.
  from: -0.6,
  to: 0.56,
  // The card's face (|z|), its bottom and the sill above it.
  face: 0.712,
  bottom: 0.12,
  sill: 0.386,
  // Where the leather upper meets the lower panel, and the trim strip.
  leatherFrom: 0.33,
  strip: 0.335,
  armrest: Object.freeze({ from: -0.42, to: 0.2, top: 0.312, depth: 0.068 }),
  opener: Object.freeze([0.42, 0.333]),
  speaker: Object.freeze({ x: 0.33, y: 0.215, r: 0.056 }),
});

// The model's door panels: triangles facing across the car on the inside
// of a front door, below the sill.
export function isOldDoorTriangle(a, b, c, meshName) {
  if (meshName !== 'Object_53') return false;
  const x = (a.x + b.x + c.x) / 3,
    y = (a.y + b.y + c.y) / 3,
    z = Math.abs((a.z + b.z + c.z) / 3);
  const normal = new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3());
  return (
    x > doorTrim.from &&
    x < doorTrim.to &&
    y > 0.02 &&
    y < doorTrim.sill - 0.01 &&
    z > 0.6 &&
    z < 0.8 &&
    Math.abs(normal.z) > 0.7
  );
}

// Leather grain: a tileable relief of small rounded pebbles, as a normal
// map. The image is made once; each surface takes its own repeat so the
// grain is the same size (a 256-pixel tile spans `tile` metres on surfaces
// whose uvs are in metres).
let grainImage = null;
function leatherGrainImage(size = 256) {
  if (grainImage) return grainImage;
  const height = new Float32Array(size * size);
  let seed = 9173;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Pebbles of a few pixels, wrapping at the edges so the tile repeats.
  for (let n = 0; n < 2600; n++) {
    const cx = random() * size,
      cy = random() * size,
      r = 2.2 + random() * 3.2,
      h = 0.5 + random() * 0.5;
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++)
      for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
        const d = Math.hypot(dx, dy) / r;
        if (d >= 1) continue;
        const x = (Math.floor(cx + dx) + size) % size,
          y = (Math.floor(cy + dy) + size) % size;
        height[y * size + x] = Math.max(height[y * size + x], h * Math.sqrt(1 - d * d));
      }
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d'),
    image = g.createImageData(size, size);
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 1.6,
        dy = (at(x, y - 1) - at(x, y + 1)) * 1.6;
      const len = Math.hypot(dx, dy, 1),
        i = (y * size + x) * 4;
      image.data[i] = (-dx / len) * 127.5 + 127.5;
      image.data[i + 1] = (-dy / len) * 127.5 + 127.5;
      image.data[i + 2] = (1 / len) * 127.5 + 127.5;
      image.data[i + 3] = 255;
    }
  g.putImageData(image, 0, 0);
  grainImage = canvas;
  return canvas;
}
export function leatherGrain(repeatU = 1 / 0.07, repeatV = repeatU) {
  const texture = new THREE.CanvasTexture(leatherGrainImage());
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatU, repeatV);
  texture.anisotropy = 4;
  return texture;
}
// The grain's strength on leather surfaces.
export const grainScale = new THREE.Vector2(0.45, 0.45);

// BMW Cognac leather for the seats, door armrests and the centre armrest,
// against the black dashboard and lining: a warm brown with an orange cast.
export const cognac = Object.freeze({ colour: 0x48210f, sheen: 0x7c4e31 });
export function cognacLeather(name, extra = {}) {
  return new THREE.MeshPhysicalMaterial({
    name,
    color: cognac.colour,
    roughness: 0.55,
    sheen: 0.5,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color(cognac.sheen),
    envMapIntensity: 0.3,
    normalMap: leatherGrain(),
    normalScale: grainScale,
    ...extra,
  });
}

// The cabin's ambient lighting: thin amber lines under the door rolls and
// along the dashboard's trim band, dark by day and lit after dusk
// (setAmbientLight). One shared unlit material, no light sources.
export const ambientLightColour = new THREE.Color(0xff9440);
export const ambientLight = new THREE.MeshBasicMaterial({
  name: 'Ambient light',
  color: 0x000000,
  toneMapped: false,
});
export function setAmbientLight(level) {
  ambientLight.color.copy(ambientLightColour).multiplyScalar(Math.max(0, Math.min(1, level)) * 1.4);
}

// A block w × h (x, y) and d deep (z) with rounded edges, centred. The
// bevel grows the outline by r on every side, so the outline is drawn r
// smaller to keep the block to its stated size.
export function roundedBlock(w, h, d, r) {
  r = Math.min(r, w / 4 - 1e-4, h / 4 - 1e-4, d / 2 - 1e-4);
  w -= 2 * r;
  h -= 2 * r;
  const shape = new THREE.Shape(),
    x = w / 2 - r,
    y = h / 2 - r;
  shape.moveTo(-x, -h / 2);
  shape.lineTo(x, -h / 2);
  shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -y);
  shape.lineTo(w / 2, y);
  shape.quadraticCurveTo(w / 2, h / 2, x, h / 2);
  shape.lineTo(-x, h / 2);
  shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, y);
  shape.lineTo(-w / 2, -y);
  shape.quadraticCurveTo(-w / 2, -h / 2, -x, -h / 2);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(1e-4, d - 2 * r),
    bevelEnabled: true,
    bevelThickness: r,
    bevelSize: r,
    bevelSegments: 3,
    curveSegments: 4,
  });
  geometry.translate(0, 0, -(d - 2 * r) / 2);
  geometry.computeVertexNormals();
  return geometry;
}

// A flat panel in the x–y plane through outline points, d thick.
function panel(points, d) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 6,
  });
  geometry.translate(0, 0, -d / 2);
  return geometry;
}

// Speaker cloth: dark perforated metal, drawn once.
function grilleTexture() {
  const size = 128,
    canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#26282c';
  g.fillRect(0, 0, size, size);
  g.fillStyle = '#060607';
  for (let y = 4; y < size; y += 8)
    for (let x = (y / 8) % 2 ? 8 : 4; x < size; x += 8) {
      g.beginPath();
      g.arc(x, y, 2.4, 0, Math.PI * 2);
      g.fill();
    }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  return texture;
}

export function doorMaterials() {
  // Inside the cabin the sky and grass reflect only faintly.
  const inside = { envMapIntensity: 0.25 };
  return {
    // The armrest and pull handle in Cognac, matching the seats.
    accent: cognacLeather('Door armrest leather'),
    leather: new THREE.MeshPhysicalMaterial({
      name: 'Door leather',
      color: 0x1c1c1f,
      roughness: 0.6,
      sheen: 0.4,
      sheenRoughness: 0.55,
      sheenColor: new THREE.Color(0x45454d),
      ...inside,
      normalMap: leatherGrain(),
      normalScale: grainScale,
    }),
    lower: new THREE.MeshStandardMaterial({
      name: 'Door panel',
      color: 0x121315,
      roughness: 0.7,
      ...inside,
    }),
    trim: new THREE.MeshStandardMaterial({
      name: 'Aluminium Trace',
      color: 0x7c8086,
      metalness: 0.85,
      roughness: 0.38,
      ...inside,
    }),
    chrome: new THREE.MeshStandardMaterial({
      name: 'Door chrome',
      color: 0xc4c8cc,
      metalness: 1,
      roughness: 0.18,
      envMapIntensity: 0.6,
    }),
    recess: new THREE.MeshStandardMaterial({
      name: 'Door recess',
      color: 0x060607,
      roughness: 0.8,
      ...inside,
    }),
    gloss: new THREE.MeshStandardMaterial({
      name: 'Switch panel',
      color: 0x0a0b0d,
      roughness: 0.15,
      ...inside,
    }),
    switches: new THREE.MeshStandardMaterial({
      name: 'Switches',
      color: 0x1b1d21,
      roughness: 0.45,
      ...inside,
    }),
    grille: new THREE.MeshStandardMaterial({
      name: 'Speaker grille',
      map: grilleTexture(),
      metalness: 0.5,
      roughness: 0.55,
      ...inside,
    }),
  };
}

// A bar swept along `curve` with an oval section, `high` tall and `thick`
// across, upright whatever way the curve runs (a tube would be round).
function ovalSweep(curve, high, thick, steps = 28, around = 14) {
  const positions = [],
    indices = [];
  const up = new THREE.Vector3(0, 1, 0),
    side = new THREE.Vector3(),
    rise = new THREE.Vector3();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps,
      p = curve.getPointAt(t),
      tangent = curve.getTangentAt(t);
    side.crossVectors(tangent, up).normalize();
    rise.crossVectors(side, tangent).normalize();
    for (let j = 0; j < around; j++) {
      const a = (j / around) * Math.PI * 2;
      positions.push(
        p.x + side.x * Math.cos(a) * thick + rise.x * Math.sin(a) * high,
        p.y + side.y * Math.cos(a) * thick + rise.y * Math.sin(a) * high,
        p.z + side.z * Math.cos(a) * thick + rise.z * Math.sin(a) * high
      );
    }
  }
  for (let i = 0; i < steps; i++)
    for (let j = 0; j < around; j++) {
      const a = i * around + j,
        b = i * around + ((j + 1) % around),
        c = a + around,
        d = b + around;
      indices.push(a, c, b, b, c, d);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// One front door card. `side` is -1 for the driver's door (left), +1 for
// the passenger's.
export function buildDoorCard(side, materials) {
  const { from, to, face, bottom, sill, leatherFrom, strip, armrest, opener, speaker } = doorTrim;
  const card = new THREE.Group();
  card.name = side < 0 ? 'Driver door card' : 'Passenger door card';
  // Inward from the card's face by `depth` (towards the cabin).
  const at = (mesh, x, y, depth, name) => {
    mesh.position.set(x, y, side * (face - depth));
    mesh.name = name;
    card.add(mesh);
    return mesh;
  };
  // Lower panel and the leather upper, their front corner following the
  // A-pillar; flat-backed so both sit on the old door's plane.
  const lower = new THREE.Mesh(
    panel(
      [
        [from + 0.03, bottom],
        [to - 0.06, bottom],
        [to, bottom + 0.06],
        [to, leatherFrom],
        [from, leatherFrom],
        [from, bottom + 0.03],
      ],
      0.012
    ),
    materials.lower
  );
  at(lower, 0, 0, 0.002, 'Door lower panel');
  const upper = new THREE.Mesh(
    panel(
      [
        [from, leatherFrom],
        [to, leatherFrom],
        [to - 0.02, sill - 0.025],
        [to - 0.06, sill],
        [from, sill],
      ],
      0.02
    ),
    materials.leather
  );
  at(upper, 0, 0, 0.006, 'Door leather upper');
  // The padded roll along the door top under the window, standing into
  // the cabin, as on the F10: a soft leather section run along the door.
  // Its section (depth into the cabin, height); the strip and opener sit
  // under it.
  const rollSection = [
    [-0.012, sill + 0.006],
    [0.024, sill + 0.004],
    [0.042, sill - 0.012],
    [0.044, sill - 0.026],
    [0.03, sill - 0.034],
    [0.008, sill - 0.036],
    [-0.012, sill - 0.036],
  ];
  const rollShape = new THREE.Shape(
    rollSection.map(([w, y]) => new THREE.Vector2(-side * (face - w), y))
  );
  const rollLength = to - from - 0.09;
  const roll = new THREE.Mesh(
    new THREE.ExtrudeGeometry(rollShape, {
      depth: rollLength,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.006,
      bevelSegments: 4,
      curveSegments: 12,
    }),
    materials.leather
  );
  // The section's plane is (z, y); it runs along x from the B-pillar.
  roll.rotation.y = Math.PI / 2;
  roll.position.x = from + 0.025;
  roll.name = 'Door top roll';
  card.add(roll);
  // Ambient light line just under the roll (clear of its rounded edge).
  at(
    new THREE.Mesh(roundedBlock(rollLength - 0.02, 0.004, 0.004, 0.0012), ambientLight),
    from + 0.025 + rollLength / 2,
    sill - 0.047,
    0.02,
    'Door ambient light'
  );
  // Aluminium Trace strip, from the B-pillar to the opener.
  at(
    new THREE.Mesh(roundedBlock(to - from - 0.16, 0.02, 0.012, 0.004), materials.trim),
    (from + to) / 2 - 0.08,
    strip,
    0.017,
    'Door trim strip'
  );
  // Opener: a chrome lever in a dark recess.
  at(
    new THREE.Mesh(roundedBlock(0.12, 0.04, 0.01, 0.012), materials.recess),
    opener[0],
    opener[1],
    0.014,
    'Door opener recess'
  );
  const lever = at(
    new THREE.Mesh(roundedBlock(0.095, 0.014, 0.014, 0.006), materials.chrome),
    opener[0] - 0.006,
    opener[1] - 0.004,
    0.024,
    'Door opener'
  );
  lever.rotation.z = 0.06;
  // Armrest.
  const length = armrest.to - armrest.from;
  at(
    new THREE.Mesh(roundedBlock(length, 0.034, armrest.depth, 0.014), materials.accent),
    (armrest.from + armrest.to) / 2,
    armrest.top - 0.017,
    armrest.depth / 2,
    'Door armrest'
  );
  // Its support down to the pocket, set back under the armrest.
  at(
    new THREE.Mesh(roundedBlock(length - 0.06, 0.07, 0.03, 0.01), materials.lower),
    (armrest.from + armrest.to) / 2,
    armrest.top - 0.065,
    0.018,
    'Door armrest support'
  );
  // Switch panel at the armrest's front: four window switches and the
  // mirror pad, gloss black.
  const panelX = armrest.to - 0.11;
  const switchPanel = at(
    new THREE.Mesh(roundedBlock(0.17, 0.006, 0.044, 0.003), materials.gloss),
    panelX,
    armrest.top + 0.001,
    armrest.depth * 0.55,
    'Window switch panel'
  );
  switchPanel.rotation.z = -0.04;
  // Its chrome rim, a little proud of the leather round it.
  const rim = at(
    new THREE.Mesh(roundedBlock(0.178, 0.005, 0.051, 0.0035), materials.chrome),
    panelX,
    armrest.top - 0.0005,
    armrest.depth * 0.55,
    'Window switch rim'
  );
  rim.rotation.z = -0.04;
  for (let i = 0; i < 4; i++) {
    const x = panelX + 0.045 - (i % 2) * 0.034,
      depth = armrest.depth * 0.55 + (i < 2 ? -0.011 : 0.011);
    at(
      new THREE.Mesh(roundedBlock(0.024, 0.01, 0.016, 0.004), materials.switches),
      x,
      armrest.top + 0.007,
      depth,
      'Window switch'
    );
    // Its chrome tip, where the finger pulls it up.
    at(
      new THREE.Mesh(roundedBlock(0.004, 0.003, 0.014, 0.0012), materials.chrome),
      x + 0.0115,
      armrest.top + 0.0118,
      depth,
      'Window switch tip'
    );
  }
  // The mirrors' L/R selector beside the pad.
  at(
    new THREE.Mesh(roundedBlock(0.012, 0.006, 0.02, 0.003), materials.chrome),
    panelX - 0.074,
    armrest.top + 0.005,
    armrest.depth * 0.55,
    'Mirror selector'
  );
  const pad = at(
    new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.007, 20), materials.switches),
    panelX - 0.05,
    armrest.top + 0.005,
    armrest.depth * 0.55,
    'Mirror switch'
  );
  pad.rotation.set(0, 0, -0.04);
  // Pull handle: a leather bar curving up from the armrest's front into the
  // door, below the opener.
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(armrest.to - 0.03, armrest.top - 0.004, side * (face - armrest.depth + 0.01)),
    new THREE.Vector3(
      armrest.to + 0.05,
      armrest.top + 0.008,
      side * (face - armrest.depth + 0.004)
    ),
    new THREE.Vector3(armrest.to + 0.11, armrest.top + 0.024, side * (face - 0.045)),
    new THREE.Vector3(armrest.to + 0.15, armrest.top + 0.03, side * (face - 0.02)),
  ]);
  // A broad grip, oval in section (taller than thick), with a fine chrome
  // strip along its top, as the F10's.
  const pull = new THREE.Mesh(ovalSweep(curve, 0.017, 0.011), materials.accent);
  pull.name = 'Door pull handle';
  const pullTop = new THREE.CatmullRomCurve3(
    curve.points.map((p) => p.clone().add(new THREE.Vector3(0, 0.0165, 0)))
  );
  const pullTrim = new THREE.Mesh(ovalSweep(pullTop, 0.0022, 0.006, 28, 8), materials.chrome);
  pullTrim.name = 'Door pull trim';
  card.add(pull, pullTrim);
  // Speaker: perforated grille in a thin chrome ring.
  const grille = at(
    new THREE.Mesh(new THREE.CircleGeometry(speaker.r, 40), materials.grille),
    speaker.x,
    speaker.y,
    0.009,
    'Door speaker grille'
  );
  grille.rotation.y = side < 0 ? 0 : Math.PI;
  const ring = at(
    new THREE.Mesh(new THREE.TorusGeometry(speaker.r + 0.002, 0.0025, 8, 48), materials.chrome),
    speaker.x,
    speaker.y,
    0.009,
    'Door speaker ring'
  );
  ring.rotation.y = grille.rotation.y;
  // Door pocket: a lip along the bottom.
  at(
    new THREE.Mesh(roundedBlock(0.5, 0.045, 0.034, 0.01), materials.lower),
    -0.12,
    bottom + 0.045,
    0.017,
    'Door pocket'
  );
  // Inside the body: shaded by it, casting nothing (see the interior).
  card.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true;
  });
  return card;
}
