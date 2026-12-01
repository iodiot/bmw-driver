import * as THREE from 'three';
import { cognacLeather, grainScale, leatherGrain, roundedBlock } from './door-trim.js';

// The lower cabin the model lacks: footwells, pedals and the centre console.
//
// The model's cabin floor is one flat sheet at the height of the seat
// mounts, so from the driver's seat the view under the wheel ended on a
// featureless sheet, and the bottom of the steering wheel's rim went
// through it. Each front footwell is dropped below it as in a real car:
// a carpeted well from the front of the seat to a toe board rising to the
// dashboard, with a floor mat; the driver's has the M5's aluminium
// accelerator and brake pedals and a footrest. Between the seats runs the
// centre console with the M DCT selector, the iDrive controller and the
// armrest. Body space: x forward, y up, z to the right (driver at -z).
export const footwell = Object.freeze({
  // From the front of the seat to the toe board, and the toe board's top
  // where it meets the dashboard's lower edge.
  rear: 0.1,
  toe: 0.4,
  front: 0.586,
  floor: 0.02,
  toeTop: 0.125,
  // Across: from the console's side to the door sill.
  inner: 0.155,
  outer: 0.69,
  // The seat floor's height at the riser.
  step: 0.142,
});
export const consoleLayout = Object.freeze({
  halfWidth: 0.11,
  // From the centre stack's foot back between the seats.
  front: 0.56,
  rear: -0.78,
  top: 0.19,
  armrestFrom: -0.22,
  armrestTop: 0.29,
  selector: 0.22,
  controller: 0.05,
});

// The model's front floor sheet: four large flat triangles from the rear
// seat to the dashboard at the seat floor's height. The carpet covers it up
// to the front of the seats and the dropped footwells take over from there,
// so it is cut whole.
export function isOldFootwellTriangle(a, b, c, meshName) {
  if (meshName !== 'Object_53') return false;
  const normal = new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3());
  const ys = [a.y, b.y, c.y],
    xs = [a.x, b.x, c.x];
  return (
    normal.y > 0.8 &&
    Math.min(...ys) > 0.05 &&
    Math.max(...ys) < 0.25 &&
    Math.max(...xs) > footwell.rear &&
    Math.min(...xs) < footwell.front &&
    Math.max(Math.abs(a.z), Math.abs(b.z), Math.abs(c.z)) < footwell.outer + 0.06
  );
}

// Fine carpet pile and a ribbed rubber pedal face, drawn once.
function noiseTexture(size, draw, repeat) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d'), size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 4;
  return texture;
}
function carpetTexture() {
  return noiseTexture(
    128,
    (g, size) => {
      const image = g.createImageData(size, size);
      for (let i = 0; i < size * size; i++) {
        const v = 26 + Math.random() * 20;
        image.data.set([v, v, v + 2, 255], i * 4);
      }
      g.putImageData(image, 0, 0);
    },
    6
  );
}
function pedalTexture() {
  return noiseTexture(
    64,
    (g, size) => {
      g.fillStyle = '#7d8187';
      g.fillRect(0, 0, size, size);
      g.fillStyle = '#121315';
      for (let y = 4; y < size; y += 10) g.fillRect(5, y, size - 10, 5);
    },
    1
  );
}

export function cabinFloorMaterials() {
  // Inside the cabin the sky reflects only faintly.
  const inside = { envMapIntensity: 0.1 };
  return {
    carpet: new THREE.MeshStandardMaterial({
      name: 'Footwell carpet',
      map: carpetTexture(),
      color: 0x8a8d94,
      roughness: 1,
      side: THREE.DoubleSide,
      ...inside,
    }),
    mat: new THREE.MeshStandardMaterial({
      name: 'Floor mat',
      color: 0x151619,
      roughness: 0.95,
      ...inside,
    }),
    piping: new THREE.MeshStandardMaterial({
      name: 'Floor mat piping',
      color: 0x34373d,
      roughness: 0.7,
      ...inside,
    }),
    pedal: new THREE.MeshStandardMaterial({
      name: 'Aluminium pedal',
      map: pedalTexture(),
      metalness: 0.5,
      roughness: 0.45,
      ...inside,
    }),
    plastic: new THREE.MeshStandardMaterial({
      name: 'Console',
      color: 0x111215,
      roughness: 0.7,
      ...inside,
    }),
    gloss: new THREE.MeshStandardMaterial({
      // Satin rather than piano black: the scene's sky map, reflected at
      // the grazing angle the driver sees it from, turned a gloss top white
      // where a real cabin would mirror its dark roof.
      name: 'Console black panel',
      color: 0x0a0b0d,
      roughness: 0.62,
      ...inside,
    }),
    trim: new THREE.MeshStandardMaterial({
      name: 'Console Aluminium Trace',
      color: 0x55585e,
      metalness: 0.4,
      roughness: 0.6,
      ...inside,
    }),
    armrest: cognacLeather('Console armrest leather'),
    leather: new THREE.MeshPhysicalMaterial({
      name: 'Console leather',
      color: 0x1c1c1f,
      roughness: 0.6,
      sheen: 0.4,
      sheenRoughness: 0.55,
      sheenColor: new THREE.Color(0x45454d),
      ...inside,
      normalMap: leatherGrain(),
      normalScale: grainScale,
    }),
    chrome: new THREE.MeshStandardMaterial({
      name: 'Console chrome',
      color: 0xc4c8cc,
      metalness: 1,
      roughness: 0.2,
      envMapIntensity: 0.6,
    }),
  };
}

// A flat polygon in the x–y plane (points [x, y]) placed at depth z.
function wall(points, z, material, name) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), material);
  mesh.position.z = z;
  mesh.name = name;
  return mesh;
}
// A flat quad through four corners.
function quad(corners, material, name) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  return mesh;
}
// A mesh at a position, tilted about z (pitch, positive raises the front).
function placed(mesh, [x, y, z], pitch = 0, name = mesh.name) {
  mesh.position.set(x, y, z);
  mesh.rotation.z = pitch;
  mesh.name = name;
  return mesh;
}

// One footwell: side -1 for the driver's, +1 for the passenger's.
export function buildFootwell(side, materials) {
  const { rear, toe, front, floor, toeTop, inner, outer, step } = footwell;
  const group = new THREE.Group();
  group.name = side < 0 ? 'Driver footwell' : 'Passenger footwell';
  const zi = side * inner,
    zo = side * outer;
  // Floor, toe board, the riser up to the seat floor, and the sill side.
  group.add(
    quad(
      [
        [rear, floor, zi],
        [toe, floor, zi],
        [toe, floor, zo],
        [rear, floor, zo],
      ],
      materials.carpet,
      'Footwell floor'
    ),
    quad(
      [
        [toe, floor, zi],
        [front, toeTop, zi],
        [front, toeTop, zo],
        [toe, floor, zo],
      ],
      materials.carpet,
      'Toe board'
    ),
    quad(
      [
        [rear, floor, zi],
        [rear, step, zi],
        [rear, step, zo],
        [rear, floor, zo],
      ],
      materials.carpet,
      'Footwell riser'
    ),
    wall(
      [
        [rear, floor],
        [toe, floor],
        [front, toeTop],
        [front, step + 0.01],
        [rear, step + 0.01],
      ],
      zo,
      materials.carpet,
      'Footwell sill side'
    )
  );
  // Floor mat with lighter piping round its edge.
  const matLength = toe - rear - 0.05,
    matWidth = outer - inner - 0.08,
    matCentre = [(rear + toe) / 2, floor + 0.004, (side * (inner + outer)) / 2];
  const piping = new THREE.Mesh(roundedBlock(matLength, matWidth, 0.004, 0.03), materials.piping);
  piping.rotation.x = -Math.PI / 2;
  piping.position.set(...matCentre);
  piping.name = 'Floor mat piping';
  const mat = new THREE.Mesh(
    roundedBlock(matLength - 0.016, matWidth - 0.016, 0.006, 0.026),
    materials.mat
  );
  mat.rotation.x = -Math.PI / 2;
  mat.position.set(matCentre[0], matCentre[1] + 0.002, matCentre[2]);
  mat.name = 'Floor mat';
  group.add(piping, mat);
  if (side < 0) {
    // The toe board's slope, for the pedals that lie on it.
    const slope = Math.atan2(toeTop - floor, front - toe);
    const onToe = (t, lift) => [
      toe + (front - toe) * t - Math.sin(slope) * lift,
      floor + (toeTop - floor) * t + Math.cos(slope) * lift,
    ];
    // Accelerator: a tall floor-hinged pad, right of the brake.
    const [ax, ay] = onToe(0.5, 0.014);
    const accelerator = placed(
      new THREE.Mesh(roundedBlock(0.115, 0.01, 0.05, 0.004), materials.pedal),
      [ax, ay, -0.27],
      slope + 0.12,
      'Accelerator pedal'
    );
    // Brake: a wide pad hanging from under the dashboard.
    // Its face leans forward at the top.
    const brake = placed(
      new THREE.Mesh(roundedBlock(0.01, 0.045, 0.08, 0.004), materials.pedal),
      [0.49, 0.1, -0.395],
      -0.35,
      'Brake pedal'
    );
    const arm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.1, 10),
      materials.plastic
    );
    arm.position.set(0.53, 0.13, -0.395);
    arm.rotation.z = -0.9;
    arm.name = 'Brake pedal arm';
    // Footrest on the left.
    const [fx, fy] = onToe(0.45, 0.008);
    const footrest = placed(
      new THREE.Mesh(roundedBlock(0.13, 0.008, 0.06, 0.004), materials.pedal),
      [fx, fy, -0.6],
      slope,
      'Footrest'
    );
    group.add(accelerator, brake, arm, footrest);
  }
  return group;
}

// A legend lying on a key's top, readable from the driver's seat: its
// letters run across the car (+z) and up toward the dashboard (+x).
const legendBasis = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 1, 0)
  )
);
function topLegend(along, across, texture) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(across, along),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false })
  );
  mesh.quaternion.copy(legendBasis);
  return mesh;
}
function legendTexture(text, { size = 22, width = 128, height = 96 } = {}) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  g.fillStyle = '#c9cfd6';
  g.font = `600 ${size}px "Helvetica Neue", Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, width / 2, height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
// The selector's top: the M stripes and its pattern (R up, D down, S to
// the side), light on its dark inlay.
function selectorTopTexture() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 208;
  const g = canvas.getContext('2d');
  g.fillStyle = '#16181b';
  g.beginPath();
  g.roundRect(4, 4, 120, 200, 26);
  g.fill();
  const stripes = ['#3c8ad8', '#2a3f8f', '#d9332b'];
  stripes.forEach((c, i) => {
    g.fillStyle = c;
    g.fillRect(30 + i * 12, 26, 9, 34);
  });
  g.fillStyle = '#e8ecf0';
  g.font = '800 34px "Helvetica Neue", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('M', 88, 44);
  g.font = '600 26px "Helvetica Neue", Arial, sans-serif';
  g.fillText('R', 52, 92);
  g.fillText('N', 52, 132);
  g.fillText('D', 52, 172);
  g.fillText('S', 96, 172);
  g.strokeStyle = '#8a9097';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(52, 106);
  g.lineTo(52, 118);
  g.moveTo(52, 146);
  g.lineTo(52, 158);
  g.moveTo(66, 172);
  g.lineTo(82, 172);
  g.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
// A console key: a satin block with its legend on top.
function key(along, across, label, at, materials, { size = 20 } = {}) {
  const mesh = placed(
    new THREE.Mesh(roundedBlock(along, 0.008, across, 0.004), materials.plastic),
    at,
    0,
    `Console key ${label}`
  );
  const legend = topLegend(
    along * 0.9,
    across * 0.92,
    legendTexture(label, { size, width: 128, height: Math.round((128 * along) / across) })
  );
  legend.position.y = 0.0045;
  mesh.add(legend);
  return mesh;
}
// The iDrive controller's chrome, knurled: fine ribs round it.
function knurledChrome(chrome) {
  const material = chrome.clone();
  material.name = 'Console knurled chrome';
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 8;
    const g = canvas.getContext('2d');
    for (let x = 0; x < 256; x += 4) {
      g.fillStyle = x % 8 ? '#8d9196' : '#f2f4f6';
      g.fillRect(x, 0, 4, 8);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.repeat.set(3, 1);
    material.map = texture;
    material.roughness = 0.3;
  }
  return material;
}

export function buildConsole(materials) {
  const { halfWidth, front, rear, top, armrestFrom, armrestTop, selector, controller } =
    consoleLayout;
  const group = new THREE.Group();
  group.name = 'Centre console';
  const floor = footwell.floor;
  // The body: from the footwells' floor up, between the seats; in front of
  // the selector it slopes down to the stack's foot (so the climate keys
  // above it stay in view), the cupholders' cover lying on the slope.
  const rampFrom = selector + 0.085,
    low = top - 0.04;
  group.add(
    placed(
      new THREE.Mesh(
        roundedBlock(rampFrom - rear, top - floor, halfWidth * 2, 0.02),
        materials.plastic
      ),
      [(rampFrom + rear) / 2, (top + floor) / 2, 0],
      0,
      'Console body'
    )
  );
  const profile = new THREE.Shape(
    [
      [rampFrom - 0.03, floor],
      [front, floor],
      [front, low],
      [rampFrom, top],
      [rampFrom - 0.03, top],
    ].map(([x, y]) => new THREE.Vector2(x, y))
  );
  const rampGeometry = new THREE.ExtrudeGeometry(profile, {
    depth: halfWidth * 2,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 3,
  });
  rampGeometry.translate(0, 0, -halfWidth);
  rampGeometry.scale(1, 1, (halfWidth * 2 - 0.012) / (halfWidth * 2));
  group.add(placed(new THREE.Mesh(rampGeometry, materials.plastic), [0, 0, 0], 0, 'Console front'));
  const slope = Math.atan2(top - low, front - rampFrom),
    slopeLength = Math.hypot(front - rampFrom, top - low),
    onSlope = (along, up) => [
      rampFrom + Math.cos(slope) * along + Math.sin(slope) * up,
      top - Math.sin(slope) * along + Math.cos(slope) * up,
    ];
  // On the slope: the aluminium band, the gloss cover with its split, and
  // the chrome lines either side.
  const coverLength = slopeLength - 0.035;
  group.add(
    placed(
      new THREE.Mesh(
        roundedBlock(slopeLength - 0.01, 0.004, halfWidth * 2 - 0.012, 0.002),
        materials.trim
      ),
      [...onSlope(slopeLength / 2, 0.008), 0],
      -slope,
      'Console front trim'
    ),
    placed(
      new THREE.Mesh(
        roundedBlock(coverLength, 0.003, halfWidth * 2 - 0.05, 0.0015),
        materials.gloss
      ),
      [...onSlope(slopeLength / 2, 0.0105), 0],
      -slope,
      'Cupholder cover'
    ),
    placed(
      new THREE.Mesh(
        new THREE.BoxGeometry(0.0014, 0.0006, halfWidth * 2 - 0.054),
        materials.plastic
      ),
      [...onSlope(slopeLength / 2, 0.0123), 0],
      -slope,
      'Cupholder cover split'
    )
  );
  for (const side of [-1, 1])
    group.add(
      placed(
        new THREE.Mesh(roundedBlock(coverLength, 0.0022, 0.0018, 0.0008), materials.chrome),
        [...onSlope(slopeLength / 2, 0.0112), side * (halfWidth - 0.0255)],
        -slope,
        'Console chrome edge'
      )
    );
  // Top: a black panel set flush into an Aluminium Trace surround (a band
  // either side), from the armrest to the slope.
  const panelLength = rampFrom - armrestFrom - 0.03;
  group.add(
    placed(
      new THREE.Mesh(
        roundedBlock(panelLength, 0.004, halfWidth * 2 - 0.012, 0.002),
        materials.trim
      ),
      [armrestFrom + 0.03 + panelLength / 2, top + 0.002, 0],
      0,
      'Console trim'
    ),
    placed(
      new THREE.Mesh(
        roundedBlock(panelLength - 0.02, 0.003, halfWidth * 2 - 0.05, 0.0015),
        materials.gloss
      ),
      [armrestFrom + 0.03 + panelLength / 2, top + 0.0045, 0],
      0,
      'Console panel'
    )
  );
  // Armrest over the storage box.
  group.add(
    placed(
      new THREE.Mesh(
        roundedBlock(armrestFrom - rear, armrestTop - top + 0.02, halfWidth * 2 + 0.01, 0.03),
        materials.armrest
      ),
      [(armrestFrom + rear) / 2, (armrestTop + top) / 2, 0],
      0,
      'Console armrest'
    )
  );
  // A fine pearl-chrome line where the black meets the aluminium either
  // side, the gloss cupholder cover at the front, flush, with its split,
  // and an oval chrome surround round the selector and its keys.
  const edgeLength = rampFrom - armrestFrom - 0.05;
  for (const side of [-1, 1])
    group.add(
      placed(
        new THREE.Mesh(roundedBlock(edgeLength, 0.0022, 0.0018, 0.0008), materials.chrome),
        [armrestFrom + 0.04 + edgeLength / 2, top + 0.0052, side * (halfWidth - 0.0255)],
        0,
        'Console chrome edge'
      )
    );
  const surround = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.0028, 8, 48), materials.chrome);
  surround.rotation.x = Math.PI / 2;
  surround.scale.set(1.25, 0.82, 1);
  surround.position.set(selector + 0.005, top + 0.0065, 0);
  surround.name = 'Selector surround';
  group.add(surround);
  // M DCT selector: a chrome-ringed gate, a black leather stem and the
  // lever's chrome head leaning back, its grip's front in leather, the M
  // stripes and the shift pattern inlaid on its top, the unlock key on its
  // left flank; the P key in front of it.
  const gate = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.012, 32), materials.chrome);
  gate.position.set(selector, top + 0.014, 0);
  gate.name = 'Selector gate';
  const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.01, 32), materials.gloss);
  boot.position.set(selector, top + 0.02, 0);
  boot.name = 'Selector boot';
  const stem = placed(
    new THREE.Mesh(roundedBlock(0.034, 0.05, 0.03, 0.012), materials.leather),
    [selector, top + 0.045, 0],
    0.12,
    'Selector stem'
  );
  const head = placed(
    new THREE.Mesh(roundedBlock(0.078, 0.04, 0.046, 0.016), materials.chrome),
    [selector - 0.01, top + 0.084, 0],
    0.15,
    'Selector head'
  );
  const grip = new THREE.Mesh(roundedBlock(0.026, 0.034, 0.049, 0.011), materials.leather);
  grip.position.set(0.03, -0.004, 0);
  grip.name = 'Selector grip';
  const inlay = topLegend(0.052, 0.03, selectorTopTexture());
  inlay.position.set(-0.008, 0.0207, 0);
  inlay.name = 'Selector inlay';
  const unlock = new THREE.Mesh(roundedBlock(0.02, 0.012, 0.006, 0.0025), materials.chrome);
  unlock.position.set(0.012, 0.002, -0.025);
  unlock.name = 'Selector unlock key';
  head.add(grip, inlay, unlock);
  group.add(gate, boot, stem, head);
  group.add(
    key(0.022, 0.022, 'P', [selector + 0.075, top + 0.0095, 0], materials, { size: 34 }),
    // Drivelogic and the M settings beside the selector.
    key(0.034, 0.026, 'POWER', [selector - 0.02, top + 0.0095, -0.068], materials),
    key(0.034, 0.026, 'DSC', [selector + 0.03, top + 0.0095, -0.068], materials),
    key(0.034, 0.026, 'EDC', [selector - 0.02, top + 0.0095, 0.068], materials),
    key(0.034, 0.026, 'STEER', [selector + 0.03, top + 0.0095, 0.068], materials)
  );
  // iDrive controller: a knurled chrome ring round a black dial, MENU and
  // the source keys in front of it, BACK and OPTION behind.
  const ring = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.038, 0.022, 48),
    knurledChrome(materials.chrome)
  );
  ring.position.set(controller, top + 0.02, 0);
  ring.name = 'iDrive controller ring';
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.033, 0.026, 36), materials.gloss);
  dial.position.set(controller, top + 0.024, 0);
  dial.name = 'iDrive controller';
  const dialRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0012, 6, 40), materials.chrome);
  dialRing.rotation.x = Math.PI / 2;
  dialRing.position.set(controller, top + 0.0372, 0);
  dialRing.name = 'iDrive controller top ring';
  group.add(ring, dial, dialRing);
  group.add(key(0.024, 0.05, 'MENU', [controller + 0.062, top + 0.0095, 0], materials));
  for (const [dz, label] of [
    [-0.066, 'RADIO'],
    [-0.04, 'MEDIA'],
    [0.04, 'NAV'],
    [0.066, 'TEL'],
  ])
    group.add(
      key(0.024, 0.024, label, [controller + 0.062, top + 0.0095, dz], materials, { size: 19 })
    );
  for (const [dz, label] of [
    [-0.05, 'BACK'],
    [0.05, 'OPTION'],
  ])
    group.add(
      key(0.022, 0.032, label, [controller - 0.05, top + 0.0095, dz], materials, { size: 19 })
    );
  return group;
}

// Footwells, pedals and the console, receiving the body's shadow only.
export function buildCabinFloor() {
  const materials = cabinFloorMaterials();
  const group = new THREE.Group();
  group.name = 'Cabin floor';
  group.add(buildFootwell(-1, materials), buildFootwell(1, materials), buildConsole(materials));
  group.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true;
  });
  return { group, materials };
}
