import * as THREE from 'three';
import { Lensflare, LensflareElement } from 'three/addons/objects/Lensflare.js';
import { canvasTexture } from './build-kit.js';

// The sun's flare in the lens: a soft glow round it and a few faint ghosts
// along the line through the middle of the picture. three.js's Lensflare
// tests a few pixels at the sun each frame, so a bridge, the tunnel, a
// lorry or a hill in front of it puts it out. Drawn for the main camera
// only (on its own layer), never in the mirrors.

const glowTexture = () =>
  canvasTexture(256, 256, (g, w) => {
    const r = w / 2;
    const grd = g.createRadialGradient(r, r, 0, r, r, r);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.08, 'rgba(255,248,230,0.85)');
    grd.addColorStop(0.3, 'rgba(255,220,170,0.22)');
    grd.addColorStop(1, 'rgba(255,200,150,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, w);
    // Faint rays.
    g.translate(r, r);
    for (let i = 0; i < 12; i++) {
      g.rotate((Math.PI * 2) / 12);
      const ray = g.createLinearGradient(0, 0, r, 0);
      ray.addColorStop(0, 'rgba(255,245,225,0.25)');
      ray.addColorStop(1, 'rgba(255,245,225,0)');
      g.fillStyle = ray;
      g.beginPath();
      g.moveTo(0, -1.5);
      g.lineTo(r * (0.6 + (0.4 * ((i * 7) % 5)) / 4), 0);
      g.lineTo(0, 1.5);
      g.fill();
    }
  });

// A ghost: the aperture's hexagon, soft-edged, or a thin ring.
const ghostTexture = (ring = false) =>
  canvasTexture(128, 128, (g, w) => {
    const r = w / 2;
    g.translate(r, r);
    if (ring) {
      g.strokeStyle = 'rgba(255,255,255,0.5)';
      g.lineWidth = 4;
      g.filter = 'blur(2px)';
      g.beginPath();
      g.arc(0, 0, r * 0.8, 0, Math.PI * 2);
      g.stroke();
      return;
    }
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, r);
    grd.addColorStop(0, 'rgba(255,255,255,0.55)');
    grd.addColorStop(0.75, 'rgba(255,255,255,0.35)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      g.lineTo(Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92);
    }
    g.closePath();
    g.fill();
  });

export const flareLayer = 2;

export function setupSunFlare(scene) {
  const flare = new Lensflare();
  flare.name = 'Sun flare';
  const glow = glowTexture(),
    hex = ghostTexture(),
    ring = ghostTexture(true);
  // Each element: texture, size (px), distance along the line (0 the sun,
  // 1 the picture's middle and on), its colour at full strength.
  const elements = [
    [glow, 340, 0, new THREE.Color(1, 0.96, 0.88)],
    [hex, 70, 0.42, new THREE.Color(0.4, 0.55, 0.34)],
    [hex, 110, 0.62, new THREE.Color(0.22, 0.36, 0.52)],
    [ring, 150, 0.8, new THREE.Color(0.2, 0.22, 0.25)],
    [hex, 46, 1.05, new THREE.Color(0.55, 0.36, 0.2)],
    [hex, 160, 1.3, new THREE.Color(0.15, 0.22, 0.32)],
  ].map(([texture, size, distance, colour]) => {
    const element = new LensflareElement(texture, size, distance, colour.clone());
    flare.addElement(element);
    return { element, colour };
  });
  flare.traverse((o) => o.layers.set(flareLayer));
  // (Last, over everything drawn before it.)
  flare.renderOrder = 2000;
  flare.visible = false;
  scene.add(flare);
  return {
    // `eye` the camera's position, `sun` the direction to the sun,
    // `strength` (0–1) how clear and high it is, `warmth` (0–1) how low.
    update(eye, sun, strength, warmth = 0) {
      flare.visible = strength > 0.02;
      if (!flare.visible) return;
      // Inside the sky dome and the camera's reach.
      flare.position.copy(eye).addScaledVector(sun, 500);
      for (const { element, colour } of elements) {
        element.color.copy(colour).multiplyScalar(strength);
        // Redder low in the sky.
        element.color.g *= 1 - 0.25 * warmth;
        element.color.b *= 1 - 0.5 * warmth;
      }
    },
  };
}
