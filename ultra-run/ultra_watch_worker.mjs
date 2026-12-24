// Checked-against: ultra_watch.mjs messages ({w, h, buf RGBA bottom row first, t, meta, save} and {full, name, w, h, buf}),
// @napi-rs/canvas createCanvas/putImageData/toBuffer as ultra-run.mjs savePng uses them, 12 Dec 2026.
// The watch's worker thread: measures each small picture and writes the recording, off the game's thread.
import {parentPort, workerData} from 'node:worker_threads';
import {createRequire} from 'node:module';
import {writeFileSync, renameSync, statSync} from 'node:fs';
import path from 'node:path';
const require = createRequire(path.join(workerData.here, 'x.js'));
let J = {n: 0, ms: 0, max: 0, kb: 0}, NC = null; try { NC = require('@napi-rs/canvas'); } catch {}
const flip = (buf, w, h) => { const out = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) out.set(buf.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); for (let i = 3; i < out.length; i += 4) out[i] = 255; return out; };
const save = (buf, w, h, file, type) => { const px = flip(buf, w, h);
  if (NC) { const c = NC.createCanvas(w, h), x = c.getContext('2d'), im = x.createImageData(w, h); im.data.set(px); x.putImageData(im, 0, 0); writeFileSync(file, type === 'png' ? c.toBuffer('image/png') : c.toBuffer('image/jpeg', 72)); return; }
  const rgb = Buffer.alloc(w * h * 3); for (let i = 0, j = 0; i < px.length; i += 4) { rgb[j++] = px[i]; rgb[j++] = px[i + 1]; rgb[j++] = px[i + 2]; }
  writeFileSync(file.replace(/\.(png|jpg)$/, '.ppm'), Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), rgb])); };
parentPort.on('message', m => { const buf = new Uint8Array(m.buf.buffer || m.buf);
  if (m.full) { try { save(buf, m.w, m.h, m.name, 'png'); } catch (e) { console.error('[ultra-run] watch save', e.message); } return; }
  let sum = 0, mg = 0, h = 2166136261 >>> 0, c = 0; const step = m.w * m.h > 20000 ? 4 : 1;
  for (let i = 0; i < buf.length; i += 4 * step) { const r = buf[i], g = buf[i + 1], b = buf[i + 2]; sum += 0.299 * r + 0.587 * g + 0.114 * b; c++;
    if (r > 200 && g < 60 && b > 200) mg++; h = Math.imul(h ^ (r >> 2) ^ (g >> 2) << 6 ^ (b >> 2) << 12, 16777619) >>> 0; }
  if (m.png) try { save(buf, m.w, m.h, m.png, 'png'); } catch (e) { console.error('[ultra-run] watch save', e.message); }
  parentPort.postMessage({t: m.t, luma: sum / c, magenta: mg / c, hash: h, meta: m.meta});
  const LV = workerData.live || m.live;   /* (a devkit run's --live, or the paired computer's screen ask) */
  if (LV) try { const f = path.join(LV, 'live.new.jpg'), a = performance.now(); save(buf, m.w, m.h, f, 'jpg'); const d = performance.now() - a; J.n++; J.ms += d; J.max = Math.max(J.max, d); try { J.kb += statSync(f).size / 1024; } catch {} renameSync(f, path.join(LV, 'live.jpg'));
    if (J.n === 50) { console.log('[ultra-run] live pictures: ' + m.w + 'x' + m.h + ' JPEG ' + (J.ms / J.n).toFixed(1) + ' ms each on the worker, longest ' + J.max.toFixed(1) + ', ' + (J.kb / J.n).toFixed(1) + ' KB each'); J = {n: 0, ms: 0, max: 0, kb: 0}; } } catch (e) { console.error('[ultra-run] watch live', e.message); }
  if (m.save) try { save(buf, m.w, m.h, path.join(workerData.dir, 'f-' + String(m.meta.n).padStart(6, '0') + '.jpg'), 'jpg'); } catch (e) { console.error('[ultra-run] watch frame', e.message); } });
