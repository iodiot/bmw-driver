import * as THREE from 'three';

// Ukrainian registration plates (520 × 112 mm): white reflective field, thin
// dark border, light-blue band with the national flag and "UA", black
// characters. The character shapes and proportions are measured from a
// photographed plate: wide geometric letters with rounded bowls, about
// 64 mm tall and 46–48 mm wide, drawn bold with an 11 mm stroke so they read
// at a distance (the photographed plate's 8.3 mm looked thin on screen).
// Glyphs are drawn as vector
// shapes rather than with a system font, so the plate looks the same
// everywhere.
export const ukrainianPlate = Object.freeze({
  text: 'AP 1011 CX',
  width: 0.52,
  height: 0.112,
});

// Character geometry in millimetres.
const glyphHeight = 64,
  stroke = 11,
  advance = 7.5,
  groupGap = 22;
const glyphWidths = {
  A: 47,
  B: 44,
  C: 46,
  E: 40,
  H: 46,
  I: 11,
  K: 46,
  M: 54,
  O: 47,
  P: 42,
  T: 44,
  X: 46,
  0: 45,
  1: 27,
  2: 44,
  3: 43,
  4: 46,
  5: 43,
  6: 45,
  7: 42,
  8: 45,
  9: 45,
};
// Rounded letters use a superellipse: rounder than a stadium, squarer than an
// ellipse, matching the plate typeface.
const roundness = 2.6;

function superellipse(ctx, cx, cy, a, b, from, to, move = true) {
  const steps = 72;
  for (let i = 0; i <= steps; i++) {
    const t = from + ((to - from) * i) / steps,
      c = Math.cos(t),
      s = Math.sin(t);
    const px = cx + a * Math.sign(c) * Math.pow(Math.abs(c), 2 / roundness),
      py = cy + b * Math.sign(s) * Math.pow(Math.abs(s), 2 / roundness);
    if (i === 0 && move) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
}

// A bowl from the stem at x out to x + width, between rows top and bottom.
function bowl(ctx, x, top, bottom, width, sw) {
  const b = (bottom - top - sw) / 2,
    a = Math.min((bottom - top) / 2, width * 0.45) - sw / 2,
    cx = x + width - sw / 2 - a;
  ctx.beginPath();
  ctx.moveTo(x + sw / 2, top + sw / 2);
  ctx.lineTo(cx, top + sw / 2);
  superellipse(ctx, cx, (top + bottom) / 2, a, b, -Math.PI / 2, Math.PI / 2, false);
  ctx.lineTo(x + sw / 2, bottom - sw / 2);
  ctx.stroke();
}
// A straight stroke `sw` wide (its ends cut by the glyph's box, see clipped).
function diagonal(ctx, x0, y0, x1, y1, sw) {
  ctx.beginPath();
  ctx.lineWidth = sw;
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}
// Draws inside the glyph's box only, so slanted strokes end square with it.
function clipped(ctx, x, y, w, h, draw) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  draw();
  ctx.restore();
}
function glyph(ctx, ch, x, y, w, h, sw) {
  ctx.beginPath();
  ctx.lineWidth = sw;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  if (ch === 'A') {
    // Pointed letter with a narrow flat apex and a low crossbar.
    const apex = sw * 0.42,
      cx = x + w / 2,
      slope = (w / 2 - apex) / h,
      leg = sw * Math.sqrt(1 + slope * slope);
    ctx.moveTo(x, y + h);
    ctx.lineTo(cx - apex, y);
    ctx.lineTo(cx + apex, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + w - leg, y + h);
    ctx.lineTo(cx, y + h - (w / 2 - leg) / slope);
    ctx.lineTo(x + leg, y + h);
    ctx.closePath();
    ctx.fill();
    const barTop = y + h * 0.64,
      barBottom = barTop + sw * 0.95,
      inner = (yy) => leg + (y + h - yy) * slope;
    ctx.beginPath();
    ctx.moveTo(x + inner(barTop) - 1, barTop);
    ctx.lineTo(x + w - inner(barTop) + 1, barTop);
    ctx.lineTo(x + w - inner(barBottom) + 1, barBottom);
    ctx.lineTo(x + inner(barBottom) - 1, barBottom);
    ctx.closePath();
    ctx.fill();
  } else if (ch === 'X') {
    const slope = (w - sw) / h,
      b = sw * Math.sqrt(1 + slope * slope);
    for (const [x0, x1] of [
      [x, x + w - b],
      [x + w - b, x],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x0 + b, y);
      ctx.lineTo(x1 + b, y + h);
      ctx.lineTo(x1, y + h);
      ctx.closePath();
      ctx.fill();
    }
  } else if (ch === '0') {
    superellipse(ctx, x + w / 2, y + h / 2, (w - sw) / 2, (h - sw) / 2, 0, 2 * Math.PI);
    ctx.closePath();
    ctx.stroke();
  } else if (ch === 'C') {
    // Open on the right; the terminals end where the bowl turns upright.
    const open = 0.62;
    superellipse(ctx, x + w / 2, y + h / 2, (w - sw) / 2, (h - sw) / 2, open, 2 * Math.PI - open);
    ctx.stroke();
  } else if (ch === 'P') {
    ctx.fillRect(x, y, sw, h);
    const bowl = h * 0.56,
      a = Math.min(bowl / 2, w * 0.42) - sw / 2,
      b = bowl / 2 - sw / 2,
      cx = x + w - sw / 2 - a,
      cy = y + bowl / 2;
    ctx.moveTo(x + sw / 2, y + sw / 2);
    ctx.lineTo(cx, y + sw / 2);
    superellipse(ctx, cx, cy, a, b, -Math.PI / 2, Math.PI / 2, false);
    ctx.lineTo(x + sw / 2, y + bowl - sw / 2);
    ctx.stroke();
  } else if (ch === 'E') {
    // A stem with three arms, the middle one a little shorter.
    ctx.fillRect(x, y, sw, h);
    ctx.fillRect(x, y, w, sw);
    ctx.fillRect(x, y + (h - sw) / 2, w * 0.86, sw);
    ctx.fillRect(x, y + h - sw, w, sw);
  } else if (ch === '8') {
    // Two bowls sharing a stroke, the upper one a little smaller.
    const top = h * 0.47 + sw / 2;
    superellipse(ctx, x + w / 2, y + top / 2, (w * 0.88 - sw) / 2, (top - sw) / 2, 0, 2 * Math.PI);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    const bottom = h - top + sw;
    superellipse(
      ctx,
      x + w / 2,
      y + h - bottom / 2,
      (w - sw) / 2,
      (bottom - sw) / 2,
      0,
      2 * Math.PI
    );
    ctx.closePath();
    ctx.stroke();
  } else if (ch === '6') {
    // A closed lower bowl, its left side rising into an arch that ends at
    // the upper right.
    const bowl = h * 0.6,
      a = (w - sw) / 2,
      cx = x + w / 2,
      cy = y + h - bowl / 2;
    superellipse(ctx, cx, cy, a, (bowl - sw) / 2, 0, 2 * Math.PI);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    superellipse(ctx, cx, y + h / 2, a, (h - sw) / 2, Math.PI, 2 * Math.PI - 0.62);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + sw / 2, y + h / 2);
    ctx.lineTo(x + sw / 2, cy);
    ctx.stroke();
  } else if (ch === 'B') {
    // A stem with two bowls, the upper one a little narrower.
    ctx.fillRect(x, y, sw, h);
    bowl(ctx, x, y, y + h * 0.5 + sw / 2, w * 0.9, sw);
    bowl(ctx, x, y + h * 0.5 - sw / 2, y + h, w, sw);
  } else if (ch === 'H') {
    ctx.fillRect(x, y, sw, h);
    ctx.fillRect(x + w - sw, y, sw, h);
    ctx.fillRect(x, y + (h - sw) / 2, w, sw);
  } else if (ch === 'I') {
    ctx.fillRect(x, y, sw, h);
  } else if (ch === 'T') {
    ctx.fillRect(x, y, w, sw);
    ctx.fillRect(x + (w - sw) / 2, y, sw, h);
  } else if (ch === 'O') {
    superellipse(ctx, x + w / 2, y + h / 2, (w - sw) / 2, (h - sw) / 2, 0, 2 * Math.PI);
    ctx.closePath();
    ctx.stroke();
  } else if (ch === 'K') {
    // A stem, an arm up from its middle and a leg down from the arm.
    ctx.fillRect(x, y, sw, h);
    clipped(ctx, x, y, w, h, () => {
      diagonal(ctx, x + sw * 0.5, y + h * 0.66, x + w + sw * 0.3, y - sw * 0.35, sw * 1.05);
      diagonal(ctx, x + w * 0.32, y + h * 0.4, x + w + sw * 0.25, y + h + sw * 0.35, sw * 1.1);
    });
  } else if (ch === 'M') {
    // Upright sides, the middle meeting two thirds of the way down.
    ctx.fillRect(x, y, sw, h);
    ctx.fillRect(x + w - sw, y, sw, h);
    clipped(ctx, x, y, w, h, () => {
      diagonal(ctx, x + sw * 0.4, y - sw * 0.2, x + w / 2, y + h * 0.68, sw);
      diagonal(ctx, x + w - sw * 0.4, y - sw * 0.2, x + w / 2, y + h * 0.68, sw);
    });
  } else if (ch === '2') {
    // An arch over a diagonal to the foot.
    const r = h * 0.29;
    superellipse(
      ctx,
      x + w / 2,
      y + r,
      (w - sw) / 2,
      r - sw / 2,
      Math.PI - 0.15,
      2 * Math.PI + 0.55
    );
    ctx.lineTo(x + sw * 0.55, y + h - sw * 0.6);
    ctx.stroke();
    ctx.fillRect(x, y + h - sw, w, sw);
  } else if (ch === '3') {
    // Two bowls open on the left, the lower one larger.
    const upper = h * 0.5;
    superellipse(
      ctx,
      x + w / 2 + 1,
      y + upper / 2,
      (w * 0.9 - sw) / 2,
      (upper - sw / 2) / 2,
      Math.PI + 0.6,
      2.5 * Math.PI
    );
    ctx.stroke();
    ctx.beginPath();
    const lower = h - upper + sw / 2;
    superellipse(
      ctx,
      x + w / 2,
      y + h - lower / 2,
      (w - sw) / 2,
      (lower - sw) / 2,
      -Math.PI / 2,
      Math.PI - 0.6
    );
    ctx.stroke();
  } else if (ch === '4') {
    // An upright, a diagonal up to its top and a bar across.
    const stem = x + w * 0.66;
    ctx.fillRect(stem, y, sw, h);
    clipped(ctx, x, y, w, h, () =>
      diagonal(ctx, stem + sw * 0.6, y - sw * 0.2, x + sw * 0.1, y + h * 0.72, sw * 1.05)
    );
    ctx.fillRect(x, y + h * 0.66, w, sw);
  } else if (ch === '5') {
    // A flag and a short upright over an open bowl.
    ctx.fillRect(x + sw * 0.3, y, w - sw * 0.3, sw);
    ctx.fillRect(x + sw * 0.3, y, sw, h * 0.47);
    const bowlH = h * 0.62;
    superellipse(
      ctx,
      x + w / 2,
      y + h - bowlH / 2,
      (w - sw) / 2,
      (bowlH - sw) / 2,
      Math.PI + 1.05,
      3 * Math.PI - 0.55
    );
    ctx.stroke();
  } else if (ch === '7') {
    ctx.fillRect(x, y, w, sw);
    clipped(ctx, x, y, w, h, () =>
      diagonal(ctx, x + w - sw * 0.55, y + sw * 0.5, x + w * 0.22, y + h + sw, sw * 1.1)
    );
  } else if (ch === '9') {
    // A six turned upside down.
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(Math.PI);
    glyph(ctx, '6', -w / 2, -h / 2, w, h, sw);
    ctx.restore();
  } else if (ch === '1') {
    // Upright stem with a long diagonal flag and no foot.
    const stem = x + w - sw;
    ctx.fillRect(stem, y, sw, h);
    const flagY = y + h * 0.34,
      thick = sw * 1.05;
    ctx.beginPath();
    ctx.moveTo(stem + 0.2, y);
    ctx.lineTo(stem + 0.2, y + thick * 1.35);
    ctx.lineTo(x, flagY + thick / 2);
    ctx.lineTo(x, flagY - thick / 2);
    ctx.closePath();
    ctx.fill();
  }
}

// Text the plate's own characters cannot spell (a joke plate, in Cyrillic)
// is set in a bold font instead, narrowed to fit the field.
const ownCharacters = (text) => [...text.replace(/\s+/g, '')].every((ch) => ch in glyphWidths);
function freeText(ctx, text, left, right, height) {
  ctx.save();
  ctx.font = `700 ${glyphHeight / 0.72}px "Arial Narrow", Arial, Helvetica, sans-serif`;
  const width = ctx.measureText(text).width;
  ctx.translate((left + right) / 2, (height + glyphHeight) / 2);
  ctx.scale(Math.min(1, (right - left - 12) / width), 1);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

export function plateLayout(text) {
  const groups = text.trim().split(/\s+/);
  let width = 0;
  const glyphs = [];
  groups.forEach((group, g) => {
    if (g) width += groupGap - advance;
    for (const ch of group) {
      if (!(ch in glyphWidths)) throw new Error(`Unsupported plate character: ${ch}`);
      glyphs.push({ ch, x: width, w: glyphWidths[ch] });
      width += glyphWidths[ch] + advance;
    }
  });
  return { glyphs, width: width - advance };
}

// Draws the plate at `scale` pixels per millimetre.
export function drawUkrainianPlate(ctx, text = ukrainianPlate.text, scale = 4) {
  const W = 520,
    H = 112;
  ctx.save();
  ctx.scale(scale, scale);
  const round = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  };
  // Pressed metal rim, then the reflective white field.
  ctx.fillStyle = '#2b2f33';
  round(0, 0, W, H, 6);
  ctx.fill();
  const field = ctx.createLinearGradient(0, 0, 0, H);
  field.addColorStop(0, '#fafbfb');
  field.addColorStop(1, '#eef0f1');
  ctx.fillStyle = field;
  round(2.4, 2.4, W - 4.8, H - 4.8, 4.5);
  ctx.fill();
  // Blue band with the flag on top and the country code below.
  const band = { x: 2.4, y: 2.4, w: 47, h: H - 4.8 };
  ctx.save();
  round(band.x, band.y, W - 4.8, band.h, 4.5);
  ctx.clip();
  ctx.fillStyle = '#2a76d6';
  ctx.fillRect(band.x, band.y, band.w, band.h);
  ctx.restore();
  const flag = { x: band.x + 9, y: band.y + 15, w: 29, h: 17 };
  ctx.fillStyle = '#1f5fbf';
  ctx.fillRect(flag.x, flag.y, flag.w, flag.h / 2);
  ctx.fillStyle = '#f5cd1c';
  ctx.fillRect(flag.x, flag.y + flag.h / 2, flag.w, flag.h / 2);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 19px Arial, Helvetica, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('UA', band.x + band.w / 2, band.y + band.h - 15);
  // Characters, centred in the white field, with a faint stamped emboss.
  if (!ownCharacters(text)) {
    for (const [dx, dy, color] of [
      [0.6, 0.8, '#0000002a'],
      [-0.3, -0.4, '#ffffffa0'],
      [0, 0, '#141518'],
    ]) {
      ctx.fillStyle = color;
      freeText(ctx, text, band.x + band.w + dx, W - 2.4 + dx, H + 2 * dy);
    }
    ctx.restore();
    return;
  }
  const { glyphs, width } = plateLayout(text);
  // (Wide letters together, as in "KM", are narrowed a little to keep a
  // margin at the end.)
  const fieldLeft = band.x + band.w,
    room = W - 2.4 - fieldLeft - 24,
    narrow = Math.min(1, room / width),
    left = fieldLeft + (W - 2.4 - fieldLeft - width * narrow) / 2,
    top = (H - glyphHeight) / 2;
  ctx.save();
  ctx.translate(left, 0);
  ctx.scale(narrow, 1);
  for (const [dx, dy, color] of [
    [0.6, 0.8, '#0000002a'],
    [-0.3, -0.4, '#ffffffa0'],
    [0, 0, '#141518'],
  ]) {
    ctx.fillStyle = ctx.strokeStyle = color;
    for (const g of glyphs) glyph(ctx, g.ch, g.x + dx, top + dy, g.w, glyphHeight, stroke);
  }
  ctx.restore();
  ctx.restore();
}

// Relief of a stamped plate (white raised, black flat) at `scale` pixels per
// millimetre: the pressed rim round the field and the characters stand
// proud of the sheet.
export function drawPlateRelief(ctx, text = ukrainianPlate.text, scale = 4) {
  const W = 520,
    H = 112;
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W * scale, H * scale);
  ctx.scale(scale, scale);
  ctx.strokeStyle = ctx.fillStyle = '#fff';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(1.8, 1.8, W - 3.6, H - 3.6, 5);
  ctx.stroke();
  if (!ownCharacters(text)) {
    freeText(ctx, text, 2.4 + 47, W - 2.4, H);
    ctx.restore();
    return;
  }
  const { glyphs, width } = plateLayout(text);
  // (Narrowed as the plate's face is, see drawUkrainianPlate.)
  const fieldLeft = 2.4 + 47,
    narrow = Math.min(1, (W - 2.4 - fieldLeft - 24) / width),
    left = fieldLeft + (W - 2.4 - fieldLeft - width * narrow) / 2,
    top = (H - glyphHeight) / 2;
  ctx.translate(left, 0);
  ctx.scale(narrow, 1);
  for (const g of glyphs) glyph(ctx, g.ch, g.x, top, g.w, glyphHeight, stroke);
  ctx.restore();
}

// Normal map (tangent space) from a relief canvas: slopes by central
// differences, softened by drawing the relief blurred first. Canvas rows run
// down; the texture's v runs up.
export function reliefNormals(relief, strength = 2.2) {
  const { width, height } = relief;
  const soft = document.createElement('canvas');
  soft.width = width;
  soft.height = height;
  const sctx = soft.getContext('2d');
  sctx.filter = 'blur(3px)';
  sctx.drawImage(relief, 0, 0);
  const h = sctx.getImageData(0, 0, width, height).data;
  const out = sctx.createImageData(width, height);
  const at = (x, y) =>
    h[(Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4] /
    255;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength,
        dy = (at(x, y - 1) - at(x, y + 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * width + x) * 4;
      out.data[i] = (-dx / len) * 127.5 + 127.5;
      out.data[i + 1] = (-dy / len) * 127.5 + 127.5;
      out.data[i + 2] = (1 / len) * 127.5 + 127.5;
      out.data[i + 3] = 255;
    }
  sctx.filter = 'none';
  sctx.putImageData(out, 0, 0);
  return soft;
}

// Finds a flat, upright plane that sits just outside the body over the plate
// area, following the body's mean tilt there.
function fitPlate(meshes, { end, centreY }) {
  const { width, height } = ukrainianPlate,
    direction = end === 'front' ? -1 : 1,
    ray = new THREE.Raycaster(),
    origin = new THREE.Vector3(),
    dir = new THREE.Vector3(direction, 0, 0);
  const rows = [-0.42, -0.21, 0, 0.21, 0.42].map((f) => centreY + f * height),
    cols = [-0.48, -0.32, -0.16, 0, 0.16, 0.32, 0.48].map((f) => f * width);
  const surface = rows.map((y) =>
    cols.map((z) => {
      origin.set(-direction * 4, y, z);
      ray.set(origin, dir);
      return ray.intersectObjects(meshes, false)[0]?.point.x ?? null;
    })
  );
  // Mean tilt from the centre column; then push the plane clear of every hit.
  const centre = surface.map((row) => row[3]);
  if (centre.some((x) => x === null)) throw new Error(`No ${end} plate surface found.`);
  const slope = (centre[centre.length - 1] - centre[0]) / (rows[rows.length - 1] - rows[0]) || 0;
  let x = direction * Infinity;
  surface.forEach((row, i) =>
    row.forEach((hit) => {
      if (hit === null) return;
      const atCentre = hit - slope * (rows[i] - centreY);
      x = direction < 0 ? Math.max(x, atCentre) : Math.min(x, atCentre);
    })
  );
  return { x: x - direction * 0.004, y: centreY, slope };
}

// A black plastic holder round the plate: its lip covers the plate's edge
// and stands a few millimetres proud, so the plate sits in a frame rather
// than lying flat on the bumper.
const holderMaterial = new THREE.MeshStandardMaterial({
  name: 'Plate holder',
  color: 0x0b0c0e,
  roughness: 0.5,
});
function plateHolder(width, height, thickness) {
  const rect = (path, w, h, r) => {
    path.moveTo(-w / 2 + r, -h / 2);
    path.lineTo(w / 2 - r, -h / 2);
    path.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
    path.lineTo(w / 2, h / 2 - r);
    path.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
    path.lineTo(-w / 2 + r, h / 2);
    path.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
    path.lineTo(-w / 2, -h / 2 + r);
    path.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
    return path;
  };
  const shape = rect(new THREE.Shape(), width + 0.016, height + 0.016, 0.008);
  shape.holes.push(rect(new THREE.Path(), width - 0.004, height - 0.004, 0.005));
  const depth = 0.006;
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.0012,
    bevelSize: 0.0012,
    bevelSegments: 2,
    curveSegments: 6,
  });
  // From behind the plate to a few millimetres in front of its face.
  geometry.translate(0, 0, thickness / 2 + 0.0025 - depth);
  const holder = new THREE.Mesh(geometry, holderMaterial);
  holder.name = 'Plate holder';
  holder.castShadow = true;
  return holder;
}

export function setupLicensePlates(rig, { text = ukrainianPlate.text } = {}) {
  rig.root.updateMatrixWorld(true);
  // The model carries a taller, blank US-size rear plate. Hide it so it does
  // not show above and below the narrower Ukrainian plate.
  const blank = rig.root.getObjectByName('Object_55');
  if (blank?.isMesh) blank.visible = false;
  const meshes = [];
  rig.body.traverse((o) => {
    if (o.isMesh && o.visible) meshes.push(o);
  });
  const canvas = document.createElement('canvas');
  const scale = 4;
  canvas.width = 520 * scale;
  canvas.height = 112 * scale;
  drawUkrainianPlate(canvas.getContext('2d'), text, scale);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  // Stamped relief: raised characters and rim as a normal map.
  const relief = document.createElement('canvas');
  relief.width = 520 * 2;
  relief.height = 112 * 2;
  drawPlateRelief(relief.getContext('2d'), text, 2);
  const normalMap = new THREE.CanvasTexture(reliefNormals(relief));
  normalMap.anisotropy = 8;
  const face = new THREE.MeshStandardMaterial({
    name: 'Ukrainian_plate',
    map: texture,
    normalMap,
    normalScale: new THREE.Vector2(1, 1),
    roughness: 0.42,
    metalness: 0,
  });
  const rearFace = face.clone();
  rearFace.name = 'Ukrainian_plate_rear';
  rearFace.emissive.set(0xffffff);
  rearFace.emissiveMap = texture;
  rearFace.emissiveIntensity = 0;
  const edge = new THREE.MeshStandardMaterial({ color: 0xb9bec2, roughness: 0.35, metalness: 0.8 });
  const { width, height } = ukrainianPlate,
    thickness = 0.0012;
  const plates = [
    { end: 'front', centreY: 0.42, material: face },
    { end: 'rear', centreY: 0.737, material: rearFace },
  ].map(({ end, centreY, material }) => {
    const fit = fitPlate(meshes, { end, centreY });
    // Box faces: +x, -x, +y, -y, +z (printed side), -z (back).
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, thickness), [
      edge,
      edge,
      edge,
      edge,
      material,
      edge,
    ]);
    mesh.name = `LicencePlate_${end}`;
    const outward = end === 'front' ? 1 : -1;
    // Face the printed side outward along ±x, then lean with the body.
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = (outward * Math.PI) / 2;
    mesh.rotation.x = outward * Math.atan(fit.slope);
    const local = rig.body.worldToLocal(
      new THREE.Vector3(fit.x + outward * (thickness / 2), fit.y, 0)
    );
    mesh.position.copy(local);
    mesh.castShadow = true;
    mesh.add(plateHolder(width, height, thickness));
    rig.body.add(mesh);
    return mesh;
  });
  return {
    plates,
    texture,
    // Rear plate lamps light the plate at night.
    setNight(night) {
      rearFace.emissiveIntensity = night ? 0.22 : 0;
    },
  };
}
