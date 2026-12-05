// Rewrites a GLB for the traffic (see traffic-models.js), which draws the
// cars with its own materials: without its images and textures, with only
// the positions and normals of its meshes, and those stored small
// (KHR_mesh_quantization, read by three.js as it is): positions as 16-bit
// integers within each mesh's bounds (a node above it scales them back),
// normals as 8-bit, indices as 16-bit where they fit.
//   node tools/strip-glb.mjs in.glb out.glb [--split Fonar,Fara] [--uv plate=0,0,0.6,0.15]
// --split: the parts (by the start of their names, or their materials')
// whose picture told
// their pieces apart, a lamp's red lens from its amber indicator, white
// reversing lamp and dark housing: each split by the colour under it into
// materials of their own, named after the old with the colour after a colon
// (red, amber, white, grey, dark, other).
// --uv: a name for what lies within a rectangle of the picture (u0, v0, u1,
// v1, as glTF counts them, from the top left), before its colour: the
// number plates printed on it, say. Several, comma-joined.
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const [input, output] = process.argv.slice(2);
const splitAt = process.argv.indexOf('--split');
const splitParts = splitAt > 0 ? process.argv[splitAt + 1].split(',') : [];
const uvAt = process.argv.indexOf('--uv');
const uvRects =
  uvAt > 0
    ? process.argv[uvAt + 1].split(/,(?=[a-z])/i).map((entry) => {
        const [name, rect] = entry.split('=');
        return { name, rect: rect.split(',').map(Number) };
      })
    : [];
const file = readFileSync(input);
const jsonLength = file.readUInt32LE(12);
const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString('utf8'));
const binStart = 20 + jsonLength + 8;
const bin = file.subarray(binStart, binStart + file.readUInt32LE(20 + jsonLength));

// An accessor's values, as numbers (normalized integers as they read).
const sizes = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const kinds = {
  5120: [Int8Array, 127],
  5121: [Uint8Array, 255],
  5122: [Int16Array, 32767],
  5123: [Uint16Array, 65535],
  5125: [Uint32Array, 0],
  5126: [Float32Array, 0],
};
function read(accessor) {
  const n = sizes[accessor.type];
  const [Type, max] = kinds[accessor.componentType];
  const view = json.bufferViews[accessor.bufferView];
  const stride = view.byteStride ?? n * Type.BYTES_PER_ELEMENT;
  const start = bin.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const out = new Float64Array(accessor.count * n);
  for (let i = 0; i < accessor.count; i++) {
    const row = new Type(bin.buffer, start + i * stride, n);
    for (let k = 0; k < n; k++)
      out[i * n + k] = accessor.normalized ? Math.max(row[k] / max, -1) : row[k];
  }
  return out;
}

// A PNG's pixels (8-bit RGB or RGBA, not interlaced).
function decodePNG(png) {
  let at = 8,
    width = 0,
    height = 0,
    type = 0;
  const data = [];
  while (at < png.length) {
    const length = png.readUInt32BE(at),
      name = png.toString('latin1', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (name === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[12] !== 0) throw new Error('Only 8-bit, non-interlaced PNGs');
      type = body[9];
    } else if (name === 'IDAT') data.push(body);
    at += 12 + length;
  }
  const channels = { 2: 3, 6: 4 }[type];
  if (!channels) throw new Error(`PNG colour type ${type} not read`);
  const raw = inflateSync(Buffer.concat(data));
  const row = width * channels;
  const out = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const v = raw[y * (row + 1) + 1 + x];
      const a = x >= channels ? out[y * row + x - channels] : 0;
      const b = y ? out[(y - 1) * row + x] : 0;
      const c = x >= channels && y ? out[(y - 1) * row + x - channels] : 0;
      let p = 0;
      if (filter === 1) p = a;
      else if (filter === 2) p = b;
      else if (filter === 3) p = (a + b) >> 1;
      else if (filter === 4) {
        const e = a + b - c,
          da = Math.abs(e - a),
          db = Math.abs(e - b),
          dc = Math.abs(e - c);
        p = da <= db && da <= dc ? a : db <= dc ? b : c;
      }
      out[y * row + x] = (v + p) & 255;
    }
  }
  return { width, height, channels, data: out };
}
// What a colour (sRGB, 0–255) is on a lamp.
function colourClass([r, g, b]) {
  const lo = Math.min(r, g, b),
    hi = Math.max(r, g, b);
  if (r > 130 && g < 0.55 * r && b < 0.55 * r) return 'red';
  if (r > 160 && g > 0.45 * r && g < 0.85 * r && b < 0.45 * r) return 'amber';
  if (lo > 165) return 'white';
  if (hi - lo < 40) return hi < 95 ? 'dark' : 'grey';
  return 'other';
}
const pictures = new Map();
const picture = (index) => {
  if (!pictures.has(index)) {
    const image = json.images[json.textures[index].source];
    const view = json.bufferViews[image.bufferView];
    const start = view.byteOffset ?? 0;
    pictures.set(index, decodePNG(bin.subarray(start, start + view.byteLength)));
  }
  return pictures.get(index);
};
const sample = ({ width, height, channels, data }, u, v) => {
  const x = Math.min(width - 1, Math.floor((((u % 1) + 1) % 1) * width)),
    y = Math.min(height - 1, Math.floor((((v % 1) + 1) % 1) * height));
  const i = (y * width + x) * channels;
  return [data[i], data[i + 1], data[i + 2]];
};
for (const node of json.nodes ?? []) {
  if (node.mesh === undefined) continue;
  const named = splitParts.some((part) => node.name?.startsWith(part));
  const mesh = json.meshes[node.mesh];
  mesh.primitives = mesh.primitives.flatMap((p) => {
    const material = json.materials[p.material];
    if (!named && !splitParts.some((part) => material?.name?.startsWith(part))) return [p];
    const texture = material?.pbrMetallicRoughness?.baseColorTexture;
    if (!texture || p.attributes.TEXCOORD_0 === undefined) return [p];
    const image = picture(texture.index);
    const uv = read(json.accessors[p.attributes.TEXCOORD_0]);
    const index =
      p.indices !== undefined
        ? read(json.accessors[p.indices])
        : Float64Array.from({ length: json.accessors[p.attributes.POSITION].count }, (_, i) => i);
    const classes = new Map();
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
      const corners = [a, b, c].map((v) => [uv[v * 2], uv[v * 2 + 1]]);
      corners.push([
        (corners[0][0] + corners[1][0] + corners[2][0]) / 3,
        (corners[0][1] + corners[1][1] + corners[2][1]) / 3,
      ]);
      const sum = [0, 0, 0];
      for (const [u, v] of corners) sample(image, u, v).forEach((x, k) => (sum[k] += x / 4));
      const [cu, cv] = corners[3];
      const name =
        uvRects.find(({ rect: [u0, v0, u1, v1] }) => cu >= u0 && cu <= u1 && cv >= v0 && cv <= v1)
          ?.name ?? colourClass(sum);
      if (!classes.has(name)) classes.set(name, { list: [], colour: [0, 0, 0] });
      const e = classes.get(name);
      e.list.push(a, b, c);
      sum.forEach((x, k) => (e.colour[k] += x));
    }
    return [...classes].map(([name, { list, colour }]) => {
      json.accessors.push({
        componentType: 5125,
        count: list.length,
        type: 'SCALAR',
        data: Uint32Array.from(list),
      });
      const n = list.length / 3;
      json.materials.push({
        ...structuredClone(material),
        name: `${material.name}:${name}`,
        pbrMetallicRoughness: {
          ...structuredClone(material.pbrMetallicRoughness),
          baseColorFactor: [...colour.map((x) => (x / n / 255) ** 2.2), 1],
        },
      });
      // (Each its own attributes: they are rewritten one primitive at a time.)
      return {
        ...p,
        attributes: { ...p.attributes },
        indices: json.accessors.length - 1,
        material: json.materials.length - 1,
      };
    });
  });
}

// No pictures: materials keep their colours and factors only.
delete json.images;
delete json.textures;
delete json.samplers;
for (const m of json.materials ?? []) {
  const pbr = m.pbrMetallicRoughness ?? {};
  delete pbr.baseColorTexture;
  delete pbr.metallicRoughnessTexture;
  delete m.normalTexture;
  delete m.occlusionTexture;
  delete m.emissiveTexture;
  delete m.extensions;
}
delete json.extensionsUsed;
delete json.extensionsRequired;
delete json.animations;
delete json.skins;

// What stays: each primitive's positions, normals and indices.
for (const mesh of json.meshes ?? [])
  for (const p of mesh.primitives) {
    for (const name of Object.keys(p.attributes))
      if (name !== 'POSITION' && name !== 'NORMAL') delete p.attributes[name];
    delete p.targets;
  }

// Each mesh's bounds, shared by meshes that share positions: a cube round
// its middle, so one scale (the same on every axis, keeping the normals
// true) brings its positions back.
const roots = new Map();
const find = (m) => (roots.get(m) === m ? m : find(roots.get(m)));
const owner = new Map();
(json.meshes ?? []).forEach((mesh, m) => {
  roots.set(m, m);
  for (const p of mesh.primitives) {
    const a = p.attributes.POSITION;
    if (owner.has(a)) roots.set(find(m), find(owner.get(a)));
    else owner.set(a, m);
  }
});
const bounds = new Map();
for (const [a, m] of owner) {
  const { min, max } = json.accessors[a];
  const root = find(m);
  const b = bounds.get(root) ?? {
    min: [Infinity, Infinity, Infinity],
    max: [-Infinity, -Infinity, -Infinity],
  };
  for (let k = 0; k < 3; k++) {
    b.min[k] = Math.min(b.min[k], min[k]);
    b.max[k] = Math.max(b.max[k], max[k]);
  }
  bounds.set(root, b);
}
const frames = new Map();
for (const [root, { min, max }] of bounds) {
  const centre = min.map((v, k) => (v + max[k]) / 2);
  const half = Math.max(...max.map((v, k) => (v - min[k]) / 2), 1e-6);
  frames.set(root, { centre, half });
}

// The new buffer: each accessor's data packed in a view of its own.
const chunks = [];
let offset = 0;
const views = [];
const accessors = [];
function add(data, accessor, target, stride) {
  const pad = (4 - (offset % 4)) % 4;
  if (pad) chunks.push(Buffer.alloc(pad));
  offset += pad;
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  chunks.push(bytes);
  views.push({
    buffer: 0,
    byteOffset: offset,
    byteLength: bytes.length,
    ...(stride ? { byteStride: stride } : {}),
    target,
  });
  offset += bytes.length;
  accessors.push({ ...accessor, bufferView: views.length - 1 });
  return accessors.length - 1;
}
const done = new Map();
const once = (key, make) => {
  if (!done.has(key)) done.set(key, make());
  return done.get(key);
};
// Positions: 16-bit, four to a vertex (the fourth is padding).
const position = (a, frame) =>
  once(`p${a}`, () => {
    const values = read(json.accessors[a]);
    const count = values.length / 3;
    const out = new Int16Array(count * 4);
    const min = [32767, 32767, 32767],
      max = [-32767, -32767, -32767];
    for (let i = 0; i < count; i++)
      for (let k = 0; k < 3; k++) {
        const q = Math.round(((values[i * 3 + k] - frame.centre[k]) / frame.half) * 32767);
        out[i * 4 + k] = q;
        min[k] = Math.min(min[k], q);
        max[k] = Math.max(max[k], q);
      }
    return add(
      out,
      { componentType: 5122, normalized: true, count, type: 'VEC3', min, max },
      34962,
      8
    );
  });
// Normals: 8-bit, four to a vertex.
const normal = (a) =>
  once(`n${a}`, () => {
    const values = read(json.accessors[a]);
    const count = values.length / 3;
    const out = new Int8Array(count * 4);
    for (let i = 0; i < count; i++) {
      const l = Math.hypot(values[i * 3], values[i * 3 + 1], values[i * 3 + 2]) || 1;
      for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.round((values[i * 3 + k] / l) * 127);
    }
    return add(out, { componentType: 5120, normalized: true, count, type: 'VEC3' }, 34962, 4);
  });
// Indices: 16-bit when they fit.
const indices = (a) =>
  once(`i${a}`, () => {
    const accessor = json.accessors[a];
    const values = accessor.data ?? read(accessor);
    const big = values.some((v) => v > 65535);
    const out = big ? Uint32Array.from(values) : Uint16Array.from(values);
    return add(
      out,
      { componentType: big ? 5125 : 5123, count: values.length, type: 'SCALAR' },
      34963
    );
  });
(json.meshes ?? []).forEach((mesh, m) => {
  const frame = frames.get(find(m));
  for (const p of mesh.primitives) {
    p.attributes.POSITION = position(p.attributes.POSITION, frame);
    if (p.attributes.NORMAL !== undefined) p.attributes.NORMAL = normal(p.attributes.NORMAL);
    if (p.indices !== undefined) p.indices = indices(p.indices);
  }
});
json.accessors = accessors;
json.bufferViews = views;
const pad = (4 - (offset % 4)) % 4;
if (pad) chunks.push(Buffer.alloc(pad));
const newBin = Buffer.concat(chunks);
json.buffers = [{ byteLength: newBin.length }];

// Each mesh moved to a node of its own under its old one (with its name,
// which the traffic reads), that node scaling and placing the positions back.
for (const node of [...(json.nodes ?? [])]) {
  if (node.mesh === undefined) continue;
  const { centre, half } = frames.get(find(node.mesh));
  json.nodes.push({
    name: node.name,
    mesh: node.mesh,
    translation: centre,
    scale: [half, half, half],
  });
  delete node.mesh;
  (node.children ??= []).push(json.nodes.length - 1);
}
json.extensionsUsed = ['KHR_mesh_quantization'];
json.extensionsRequired = ['KHR_mesh_quantization'];

let text = Buffer.from(JSON.stringify(json), 'utf8');
const textPad = (4 - (text.length % 4)) % 4;
if (textPad) text = Buffer.concat([text, Buffer.alloc(textPad, 0x20)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + text.length + 8 + newBin.length, 8);
const jsonHeader = Buffer.alloc(8);
jsonHeader.writeUInt32LE(text.length, 0);
jsonHeader.writeUInt32LE(0x4e4f534a, 4);
const binHeader = Buffer.alloc(8);
binHeader.writeUInt32LE(newBin.length, 0);
binHeader.writeUInt32LE(0x004e4942, 4);
writeFileSync(output, Buffer.concat([header, jsonHeader, text, binHeader, newBin]));
console.log(`${input}: ${file.length} → ${12 + 8 + text.length + 8 + newBin.length} bytes`);
