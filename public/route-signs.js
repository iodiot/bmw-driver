import * as THREE from 'three';
import { canvasTexture } from './build-kit.js';
import { clearOfServiceLane, roadCenterZ, roadCenterSlope } from './road-profile.js';

// On the route, the real places along the road by name, as Ukrainian signs
// show them: a white board with the name where the road enters a village it
// runs through, and the same crossed out in red where it leaves; for a
// village off to one side, a blue sign with its name and an arrow toward
// it. Each stands on the right verge facing the traffic toward the end.
export const routeSignLayout = Object.freeze({
  // Entry and exit this far either side of the place.
  reach: 380,
  // A side village's sign this far before it.
  ahead: 250,
  lateral: 9.4,
  // Signs are only drawn this near the car.
  near: 900,
});

// Where each sign stands and what it shows.
export function routeSigns(places) {
  const { reach, ahead } = routeSignLayout;
  const out = [];
  for (const p of places) {
    if (p.through) {
      out.push({ at: p.at - reach, kind: 'enter', name: p.name });
      out.push({ at: p.at + reach, kind: 'leave', name: p.name });
    } else out.push({ at: p.at - ahead, kind: 'turn', name: p.name, side: p.side });
  }
  return out.filter((s) => s.at > 20).sort((a, b) => a.at - b.at);
}

// The board's face: as on the real signs the lettering is one size and the
// board as long as the name needs (a fixed board left a short name lost in
// white, and squeezed a long one). Returns the texture and its width (m).
const boardHeight = 0.66,
  pixelsPerMetre = 160 / boardHeight;
const signFont = '700 70px "Helvetica Neue", Arial, sans-serif';
let measure = null;
function textWidth(text) {
  if (typeof document === 'undefined') return text.length * 40;
  measure ??= document.createElement('canvas').getContext('2d');
  measure.font = signFont;
  return measure.measureText(text).width;
}
export function boardWidth(kind, name) {
  const px = textWidth(name) + 2 * 52 + (kind === 'turn' ? 104 : 0);
  return Math.min(3.2, Math.max(1.3, px / pixelsPerMetre));
}
function face(kind, name, side) {
  const width = boardWidth(kind, name);
  const texture = canvasTexture(Math.round(width * pixelsPerMetre), 160, (g, w, h) => {
    const blue = kind === 'turn';
    g.fillStyle = blue ? '#1f4fa8' : '#f6f6f2';
    g.fillRect(0, 0, w, h);
    // A thin border just inside the edge.
    g.strokeStyle = blue ? '#ffffff' : '#1b1b1b';
    g.lineWidth = 7;
    g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = blue ? '#ffffff' : '#141414';
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.font = signFont;
    // (Squeezed only past the longest board.)
    const room = w - 2 * 46 - (blue ? 104 : 0);
    const x = blue ? (side === 'left' ? w / 2 + 52 : w / 2 - 52) : w / 2;
    g.fillText(name, x, h / 2 + 4, room);
    if (blue) {
      // The arrow toward it.
      const ax = side === 'left' ? 66 : w - 66,
        dir = side === 'left' ? -1 : 1;
      g.beginPath();
      g.moveTo(ax + dir * 34, h / 2);
      g.lineTo(ax - dir * 6, h / 2 - 32);
      g.lineTo(ax - dir * 6, h / 2 - 12);
      g.lineTo(ax - dir * 34, h / 2 - 12);
      g.lineTo(ax - dir * 34, h / 2 + 12);
      g.lineTo(ax - dir * 6, h / 2 + 12);
      g.lineTo(ax - dir * 6, h / 2 + 32);
      g.closePath();
      g.fill();
    }
    if (kind === 'leave') {
      // Crossed out: leaving the village.
      g.strokeStyle = '#d3242c';
      g.lineWidth = 13;
      g.beginPath();
      g.moveTo(24, h - 22);
      g.lineTo(w - 24, 22);
      g.stroke();
    }
  });
  return { texture, width };
}

export function setupRouteSigns(scene, route) {
  const group = new THREE.Group();
  group.name = 'Route signs';
  scene.add(group);
  const post = new THREE.CylinderGeometry(0.04, 0.04, 2.4, 8);
  post.translate(0, 1.2, 0);
  const steel = new THREE.MeshStandardMaterial({ color: 0x8c9196, metalness: 0.5, roughness: 0.5 });
  const back = new THREE.MeshStandardMaterial({ color: 0x5f6468, roughness: 0.7 });
  const signs = [
    ...routeSigns(route.places),
    // And the end's own at its edge, where the drive ends.
    { at: route.length - 150, kind: 'enter', name: route.to },
  ].map((spec) => {
    const { texture, width } = face(spec.kind, spec.name, spec.side);
    // The board, facing the traffic (along −x), on its backing, between
    // two posts.
    const board = new THREE.PlaneGeometry(width, boardHeight);
    board.rotateY(-Math.PI / 2);
    const sign = new THREE.Group();
    sign.name = `Route sign ${spec.name}`;
    for (const z of [-1, 1]) {
      const p = new THREE.Mesh(post, steel);
      p.position.set(0.03, 0, z * Math.max(0.45, width / 2 - 0.3));
      sign.add(p);
    }
    const panel = new THREE.Mesh(
      board,
      new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6 })
    );
    panel.position.y = 2.2;
    const rear = new THREE.Mesh(new THREE.BoxGeometry(0.03, boardHeight, width), back);
    rear.position.set(0.03, 2.2, 0);
    sign.add(panel, rear);
    sign.visible = false;
    const x = spec.at,
      // (Beyond the service lane where it runs there.)
      lateral = clearOfServiceLane(x, routeSignLayout.lateral + (spec.kind === 'turn' ? 0.6 : 0));
    sign.position.set(x, 0, roadCenterZ(x) + lateral);
    sign.rotation.y = -Math.atan(roadCenterSlope(x));
    group.add(sign);
    return { spec, sign };
  });
  return {
    signs,
    // Shows those near x.
    update(x) {
      for (const { spec, sign } of signs)
        sign.visible = spec.at > x - 150 && spec.at < x + routeSignLayout.near;
    },
  };
}
