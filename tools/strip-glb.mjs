// Rewrites a GLB for the traffic (see traffic-models.js), which draws the
// cars with its own materials: without its images and textures, with only
// the positions and normals of its meshes, and those stored small
// (KHR_mesh_quantization, read by three.js as it is): positions as 16-bit
// integers within each mesh's bounds (a node above it scales them back),
// normals as 8-bit, indices as 16-bit where they fit.
//   node tools/strip-glb.mjs in.glb out.glb
import { readFileSync, writeFileSync } from 'node:fs';

const [input, output] = process.argv.slice(2);
const file = readFileSync(input);
const jsonLength = file.readUInt32LE(12);
const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString('utf8'));
const binStart = 20 + jsonLength + 8;
const bin = file.subarray(binStart, binStart + file.readUInt32LE(20 + jsonLength));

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
    const values = read(json.accessors[a]);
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
