import * as THREE from 'three';
import { canvasTexture } from './build-kit.js';

// ?gbo: the N-08 in a brother's M5 converted to run on gas (ГБО, the
// Ukrainian name for an LPG kit): its plate, a red gas tank strapped to a
// roof rack, an engine missing on a cylinder and a lot of smoke.
export const gboMode =
  typeof location !== 'undefined' && new URLSearchParams(location.search).has('gbo');
export const gboPlate = 'БРАТАКОНДА';

// The engine missing: one cylinder in eight dropping out once every two
// turns of the crank, and now and then a stumble as a few go at once.
export class Misfire {
  constructor(random = Math.random) {
    this.random = random;
    this.phase = 0;
    this.stumble = 0;
    this.wait = 1;
    this.time = 0;
  }
  // Advances by dt at `rpm`; true when a stumble starts.
  step(dt, rpm) {
    this.time += dt;
    this.phase = (this.phase + (dt * rpm) / 120) % 1;
    this.stumble = Math.max(0, this.stumble - dt * 4);
    this.wait -= dt;
    if (this.wait > 0) return false;
    this.stumble = 1;
    this.wait = 0.5 + 2.5 * this.random();
    return true;
  }
  // The body's shudder (radians of roll, metres of heave): the engine
  // rocking on its mounts at idle, a jolt with each stumble.
  shake(rpm) {
    const idle = 1 - Math.min(1, Math.max(0, (rpm - 900) / 2500));
    const rock = Math.sin(this.phase * 2 * Math.PI) * (0.0018 + 0.003 * idle);
    const jolt = this.stumble * Math.sin(this.time * 38) * 0.006;
    return { roll: rock + jolt, heave: 0.5 * Math.abs(jolt) + 0.15 * Math.abs(rock) };
  }
}

// The tank's paint: red, with the white ГБО and the flammable-gas diamond
// on the side seen from behind. The canvas wraps round the tank (across)
// and runs along it (down the canvas), so the lettering is drawn turned.
function tankTexture() {
  return canvasTexture(1024, 512, (g, w, h) => {
    const shade = g.createLinearGradient(0, 0, w, 0);
    shade.addColorStop(0, '#b3141b');
    shade.addColorStop(0.5, '#d8232a');
    shade.addColorStop(1, '#b3141b');
    g.fillStyle = shade;
    g.fillRect(0, 0, w, h);
    // Facing back (three quarters of the way round), reading across the car.
    g.save();
    g.translate(0.75 * w, h / 2);
    g.rotate(-Math.PI / 2);
    g.fillStyle = '#f4f4f2';
    g.font = '900 150px "Arial Black", "Helvetica Neue", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('ГБО', -85, 6);
    // The diamond with its flame.
    g.translate(175, 0);
    g.lineWidth = 10;
    g.strokeStyle = '#f4f4f2';
    g.beginPath();
    g.moveTo(0, -70);
    g.lineTo(70, 0);
    g.lineTo(0, 70);
    g.lineTo(-70, 0);
    g.closePath();
    g.stroke();
    g.beginPath();
    g.moveTo(0, -38);
    g.bezierCurveTo(26, -10, 22, 14, 0, 30);
    g.bezierCurveTo(-22, 14, -20, -6, -6, -16);
    g.bezierCurveTo(-4, -4, 4, 2, 0, -38);
    g.fillStyle = '#f4f4f2';
    g.fill();
    g.fillRect(-26, 34, 52, 8);
    g.restore();
  });
}

// A gauge's face: white, a scale and a needle.
function gaugeTexture() {
  return canvasTexture(128, 128, (g, w) => {
    g.fillStyle = '#f2f2ee';
    g.beginPath();
    g.arc(w / 2, w / 2, w / 2 - 4, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#222';
    g.lineWidth = 3;
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * (0.75 + (1.5 * i) / 10);
      g.beginPath();
      g.moveTo(w / 2 + Math.cos(a) * 44, w / 2 + Math.sin(a) * 44);
      g.lineTo(w / 2 + Math.cos(a) * 54, w / 2 + Math.sin(a) * 54);
      g.stroke();
    }
    g.strokeStyle = '#c21d1d';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(w / 2, w / 2);
    g.lineTo(w / 2 + 30, w / 2 - 34);
    g.stroke();
  });
}

// The roof's top above (x, z) in the car's frame, found by casting down
// onto its body; null where nothing is there.
function roofAt(rig, x, z) {
  rig.root.updateMatrixWorld(true);
  const from = rig.body.localToWorld(new THREE.Vector3(x, 3, z));
  const down = new THREE.Vector3(0, -1, 0).transformDirection(rig.body.matrixWorld);
  // (Its plain meshes: a sprite needs a camera to be hit.)
  const meshes = [];
  rig.body.traverse((o) => {
    if (o.isMesh && !o.isSprite && o.visible) meshes.push(o);
  });
  const hit = new THREE.Raycaster(from, down, 0, 3).intersectObjects(meshes, false)[0];
  return hit ? rig.body.worldToLocal(hit.point.clone()).y : null;
}

// A roof rack (a black basket on four feet) with the tank strapped across
// it, a brass valve with its gauge on one end and a black hose looping
// down to the rack.
export function addGboTank(rig) {
  const group = new THREE.Group();
  group.name = 'Gas tank';
  // Over the middle of the roof.
  const heights = [-0.7, -0.35, 0, 0.3].map((x) => [x, roofAt(rig, x, 0)]).filter(([, y]) => y);
  const top = Math.max(...heights.map(([, y]) => y));
  const centre = heights.reduce((s, [x]) => s + x, 0) / heights.length + 0.08;
  const rackY = top + 0.07;
  const black = new THREE.MeshStandardMaterial({
    color: 0x15171a,
    roughness: 0.55,
    metalness: 0.4,
  });
  const bar = (length, x, y, z, axis) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, length, 8), black);
    if (axis === 'x') m.rotation.z = Math.PI / 2;
    if (axis === 'z') m.rotation.x = Math.PI / 2;
    m.position.set(x, y, z);
    return m;
  };
  const [halfL, halfW] = [0.5, 0.52];
  // The basket: a frame, a raised rail round it and cross bars.
  for (const side of [-1, 1]) {
    group.add(bar(2 * halfL, centre, rackY, side * halfW, 'x'));
    group.add(bar(2 * halfL, centre, rackY + 0.06, side * halfW, 'x'));
    group.add(bar(2 * halfW, centre + side * halfL, rackY, 0, 'z'));
    group.add(bar(2 * halfW, centre + side * halfL, rackY + 0.06, 0, 'z'));
  }
  for (let i = -2; i <= 2; i++) group.add(bar(2 * halfW, centre + i * 0.25, rackY, 0, 'z'));
  for (let i = -3; i <= 3; i++)
    for (const side of [-1, 1])
      group.add(bar(0.06, centre + (i * halfL) / 3, rackY + 0.03, side * halfW, 'y'));
  // Its feet, down to the roof's edges.
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const x = centre + sx * (halfL - 0.08),
        z = sz * (halfW - 0.04);
      const foot = roofAt(rig, x, z) ?? top - 0.05;
      const h = rackY - foot;
      group.add(bar(h, x, foot + h / 2, z, 'y'));
    }
  // The tank: across the car, rounded ends.
  const radius = 0.2,
    length = 1.0;
  const red = new THREE.MeshStandardMaterial({
    map: tankTexture(),
    roughness: 0.32,
    metalness: 0.15,
  });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 40, 1, true), red);
  body.rotation.x = Math.PI / 2;
  const tankY = rackY + 0.02 + radius;
  body.position.set(centre, tankY, 0);
  const capMaterial = new THREE.MeshStandardMaterial({
    color: 0xc61c22,
    roughness: 0.32,
    metalness: 0.15,
  });
  for (const side of [-1, 1]) {
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      capMaterial
    );
    cap.scale.y = 0.55;
    cap.rotation.x = (side * Math.PI) / 2;
    cap.position.set(centre, tankY, (side * length) / 2);
    group.add(cap);
  }
  group.add(body);
  // Two black straps round it.
  for (const z of [-0.3, 0.3]) {
    const strap = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.006, 0.012, 6, 40), black);
    strap.position.set(centre, tankY, z);
    group.add(strap);
  }
  // The valve on the right end, its gauge facing back, and the hose.
  const brass = new THREE.MeshStandardMaterial({
    color: 0xb8913a,
    roughness: 0.35,
    metalness: 0.8,
  });
  const endZ = length / 2 + radius * 0.55;
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.09, 12), brass);
  valve.rotation.x = Math.PI / 2;
  valve.position.set(centre, tankY + 0.02, endZ + 0.03);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 8), brass);
  stem.position.set(centre, tankY + 0.09, endZ + 0.06);
  const dial = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, 0.025, 24),
    new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.3, metalness: 0.7 })
  );
  dial.rotation.z = Math.PI / 2;
  dial.position.set(centre - 0.005, tankY + 0.17, endZ + 0.06);
  const face = new THREE.Mesh(
    new THREE.CircleGeometry(0.04, 24),
    new THREE.MeshStandardMaterial({ map: gaugeTexture(), roughness: 0.4 })
  );
  face.rotation.y = -Math.PI / 2;
  face.position.set(centre - 0.019, tankY + 0.17, endZ + 0.06);
  const hosePath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(centre + 0.02, tankY + 0.02, endZ + 0.07),
    new THREE.Vector3(centre + 0.06, tankY - 0.02, endZ + 0.13),
    new THREE.Vector3(centre + 0.1, tankY - 0.12, endZ + 0.1),
    new THREE.Vector3(centre + 0.08, tankY - 0.2, endZ + 0.02),
    new THREE.Vector3(centre + 0.14, rackY + 0.01, halfW - 0.02),
  ]);
  const hose = new THREE.Mesh(new THREE.TubeGeometry(hosePath, 40, 0.014, 8), black);
  group.add(valve, stem, dial, face, hose);
  group.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
  rig.body.add(group);
  return group;
}
