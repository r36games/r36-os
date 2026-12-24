// Checked-against: tools/ufetc2.py (the factory's ETC2 KTX2 writer: vkFormat 147/148 RGB8, 151/152 RGBA8-EAC, level index
//   largest-first, no supercompression), three r180 vendored in kit/template/vendor (RGB_ETC2_Format 37492,
//   RGBA_ETC2_EAC_Format 37496, CompressedTexture), ultra-run/ultra_webgl2.mjs (compressedTexImage2D passes through; ETC2/EAC
//   core in GLES 3 on both consoles). three's own KTX2Loader (r170-r180) does not map raw ETC2 vkFormats, hence this module. 12 Dec 2026.
//
// Load the catalogue's console texture variants (`<id>.etc2.ktx2`, from `uf-tool asset get <id>`) as GPU-native ETC2:
//   import { loadEtc2 } from './kit/etc2/etc2.mjs';
//   material.map = await loadEtc2('assets/lib/textures-pbr/brick-4-diff-2k-372740c3.etc2.ktx2', THREE);
// Falls back to null when the GPU lacks WEBGL_compressed_texture_etc (desktop browsers without it): keep the JPG/PNG path then.
const VK = { 147: ['RGB_ETC2_Format', false], 148: ['RGB_ETC2_Format', true], 151: ['RGBA_ETC2_EAC_Format', false], 152: ['RGBA_ETC2_EAC_Format', true] };
const ID = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];

export function parseEtc2Ktx2(buffer, THREE) {
  const u8 = new Uint8Array(buffer), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  for (let i = 0; i < 12; i++) if (u8[i] !== ID[i]) throw new Error('etc2: not a KTX2 file');
  const vk = dv.getUint32(12, true), w = dv.getUint32(20, true), h = dv.getUint32(24, true);
  const levels = Math.max(1, dv.getUint32(40, true)), sc = dv.getUint32(44, true);
  if (!VK[vk] || sc !== 0) throw new Error('etc2: vkFormat ' + vk + ' / supercompression ' + sc + ' is not a factory ETC2 file');
  const [fmt, srgb] = VK[vk], mipmaps = [];
  for (let i = 0; i < levels; i++) {
    const o = 80 + i * 24, off = Number(dv.getBigUint64(o, true)), len = Number(dv.getBigUint64(o + 8, true));
    mipmaps.push({ data: u8.subarray(off, off + len), width: Math.max(1, w >> i), height: Math.max(1, h >> i) });
  }
  const tex = new THREE.CompressedTexture(mipmaps, w, h, THREE[fmt]);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.minFilter = levels > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false; tex.needsUpdate = true;
  return tex;
}

export function etc2Supported(renderer) {
  return !!renderer?.extensions?.has?.('WEBGL_compressed_texture_etc');
}

// A catalogue model's textures as ETC2: `<model>.etc2.json` (written by ufetc2.py bake_glb) maps each glTF texture index to
// its KTX2. After GLTFLoader loads the model, swap every material texture by its glTF index (parser.associations), keeping
// the loader's sampler settings. Returns how many textures were swapped (0 when the GPU lacks ETC2: the JPG/PNG stay).
//   const gltf = await loader.loadAsync(url); await applyEtc2ToGltf(gltf, url.replace(/\.glb$/, '.etc2.json'), THREE, renderer);
export async function applyEtc2ToGltf(gltf, manifestUrl, THREE, renderer) {
  if (renderer && !etc2Supported(renderer)) return 0;
  const man = await (await fetch(manifestUrl)).json(), base = manifestUrl.slice(0, manifestUrl.lastIndexOf('/') + 1);
  const cache = new Map(); let n = 0;
  const slots = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap'];
  const mats = new Set(); gltf.scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => mats.add(m)); });
  for (const m of mats) for (const s of slots) {
    const old = m[s]; if (!old) continue;
    const idx = gltf.parser.associations.get(old)?.textures; const ent = man.textures[String(idx)]; if (!ent) continue;
    if (!cache.has(idx)) cache.set(idx, loadEtc2(base + ent.file, THREE));
    const t = await cache.get(idx);
    t.wrapS = old.wrapS; t.wrapT = old.wrapT; t.flipY = false; t.channel = old.channel; t.offset.copy(old.offset); t.repeat.copy(old.repeat);
    m[s] = t; m.needsUpdate = true; n++;
  }
  return n;
}

export async function loadEtc2(url, THREE, renderer) {
  if (renderer && !etc2Supported(renderer)) return null;
  const r = await fetch(url); if (!r.ok) throw new Error('etc2: ' + url + ' HTTP ' + r.status);
  return parseEtc2Ktx2(await r.arrayBuffer(), THREE);
}
