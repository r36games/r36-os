// Checked-against: glTF 2.0 binary layout (12-byte header, JSON chunk, BIN chunk, 4-byte alignment), @napi-rs/canvas
// (loadImage, createCanvas, canvas.encode) in ultra-run's node_modules, meshoptimizer 1.3.0 MeshoptSimplifier (MIT, vendor/
// meshoptimizer), and the measured cost on the live Library (16 Dec 2026: the 1960s classic convertible, three 2048 px
// textures and 19,678 triangles, took Studio from 253 MB empty to 388 MB on the shelf and 591 MB after an edit).
// The console copy of a library model, made once when it is downloaded (the factory rule: shrink textures and meshes before
// use, never at start-up): every embedded picture at most maxTex px on its long side (same format), and the triangles cut to
// the device's budget with meshoptimizer's simplifier, keeping borders. The original file stays as it was for sharing and
// credit; Studio draws the copy. Files it cannot handle safely (compressed geometry, outside buffers) are copied unchanged.
//   prepareModel(src, dst, {maxTex: 512, maxTris: 15000}) -> {tex: [[w, h, nw, nh]...], tris: [before, after], bytes: [before, after]}
import fs from 'node:fs';
import {createRequire} from 'node:module';
// (the simplifier is loaded when a model needs it: its WebAssembly unpacks when the file is evaluated, and this file is imported by every
// program through ultra_library.mjs, so it ran in the menu's start, 6 to 8 ms of it on a PC; 0.3.6)
let MS = null; const simplifier = async () => { if (!MS) MS = (await import('./vendor/meshoptimizer/meshopt_simplifier.js')).MeshoptSimplifier; await MS.ready; return MS; };

const require = createRequire(import.meta.url);
export const BUDGET = {ultra: {maxTex: 512, maxTris: 15000}, r36s: {maxTex: 512, maxTris: 8000}};
const SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}, COMPS = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4};

function readGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
  let o = 12, json = null, bin = null;
  while (o < buf.length) { const len = buf.readUInt32LE(o), type = buf.readUInt32LE(o + 4), d = buf.subarray(o + 8, o + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(d.toString('utf8')); else if (type === 0x004e4942) bin = d; o += 8 + len; }
  return {json, bin}; }
function writeGlb(json, bin) {
  let j = Buffer.from(JSON.stringify(json), 'utf8'); if (j.length % 4) j = Buffer.concat([j, Buffer.alloc(4 - j.length % 4, 0x20)]);
  let b = bin; if (b.length % 4) b = Buffer.concat([b, Buffer.alloc(4 - b.length % 4)]);
  const h = Buffer.alloc(12); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(12 + 8 + j.length + 8 + b.length, 8);
  const c = (len, type) => { const x = Buffer.alloc(8); x.writeUInt32LE(len, 0); x.writeUInt32LE(type, 4); return x; };
  return Buffer.concat([h, c(j.length, 0x4e4f534a), j, c(b.length, 0x004e4942), b]); }

export async function prepareModel(src, dst, {maxTex = 512, maxTris = 15000} = {}) {
  const raw = fs.readFileSync(src), out = {tex: [], tris: [0, 0], bytes: [raw.length, raw.length]};
  const {json, bin} = readGlb(raw);
  const unsafe = !bin || (json.extensionsRequired || []).length || (json.buffers || []).some((b, i) => i > 0 || b.uri);
  if (unsafe) { fs.copyFileSync(src, dst); return out; }
  const views = json.bufferViews.map(v => ({v, data: bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength)}));
  // 1. pictures: decoded, shrunk to maxTex on the long side, encoded again in their own format
  const NC = require('@napi-rs/canvas');
  for (const im of json.images || []) { if (im.bufferView == null) continue; const V = views[im.bufferView];
    try { const img = await NC.loadImage(Buffer.from(V.data)), w = img.width, h = img.height, k = maxTex / Math.max(w, h);
      if (k >= 1) { out.tex.push([w, h, w, h]); continue; }
      const nw = Math.max(1, Math.round(w * k)), nh = Math.max(1, Math.round(h * k)), c = NC.createCanvas(nw, nh); c.getContext('2d').drawImage(img, 0, 0, nw, nh);
      V.data = /png/.test(im.mimeType || '') ? await c.encode('png') : await c.encode('jpeg', 86); out.tex.push([w, h, nw, nh]); }
    catch { /* a picture that will not decode is left as it was */ } }
  // 2. triangles: every indexed triangle list cut by the same share so the model meets maxTris
  const prims = []; for (const m of json.meshes || []) for (const p of m.primitives) if ((p.mode == null || p.mode === 4) && p.indices != null && p.attributes.POSITION != null) prims.push(p);
  const total = prims.reduce((s, p) => s + json.accessors[p.indices].count / 3, 0); out.tris = [total, total];
  if (total > maxTris) { const MeshoptSimplifier = await simplifier(); let after = 0;
    for (const p of prims) { const ia = json.accessors[p.indices], pa = json.accessors[p.attributes.POSITION];
      if (pa.componentType !== 5126 || pa.type !== 'VEC3' || ia.bufferView == null || pa.bufferView == null) { after += ia.count / 3; continue; }
      const pv = views[pa.bufferView], stride = pv.v.byteStride || 12, pos = new Float32Array(pa.count * 3);
      for (let i = 0; i < pa.count; i++) for (let c = 0; c < 3; c++) pos[i * 3 + c] = pv.data.readFloatLE((pa.byteOffset || 0) + i * stride + c * 4);
      const iv = views[ia.bufferView], sz = SIZE[ia.componentType], idx = new Uint32Array(ia.count);
      for (let i = 0; i < ia.count; i++) { const at = (ia.byteOffset || 0) + i * sz; idx[i] = sz === 1 ? iv.data[at] : sz === 2 ? iv.data.readUInt16LE(at) : iv.data.readUInt32LE(at); }
      const target = Math.max(3, Math.floor(ia.count * maxTris / total / 3) * 3);
      const [ni] = MeshoptSimplifier.simplify(idx, pos, 3, target, 0.02, ['LockBorder']);
      const wide = pa.count > 65535, nb = Buffer.alloc(ni.length * (wide ? 4 : 2)); ni.forEach((v, i) => wide ? nb.writeUInt32LE(v, i * 4) : nb.writeUInt16LE(v, i * 2));
      views.push({v: {buffer: 0, byteLength: nb.length, target: 34963}, data: nb});
      json.accessors[p.indices] = {bufferView: views.length - 1, componentType: wide ? 5125 : 5123, count: ni.length, type: 'SCALAR'}; after += ni.length / 3; }
    out.tris[1] = Math.round(after); }
  // 3. one new BIN from the views in order, each on a 4-byte boundary
  const parts = []; let at = 0;
  views.forEach(({v, data}) => { const pad = (4 - at % 4) % 4; if (pad) { parts.push(Buffer.alloc(pad)); at += pad; } v.byteOffset = at; v.byteLength = data.length; parts.push(Buffer.from(data)); at += data.length; });
  json.bufferViews = views.map(x => x.v); json.buffers = [{byteLength: at}];
  const glb = writeGlb(json, Buffer.concat(parts)); fs.writeFileSync(dst + '.tmp', glb); fs.renameSync(dst + '.tmp', dst); out.bytes[1] = glb.length; return out; }
