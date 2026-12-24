// Checked-against: home.mjs (asks for every picture by job), tools/home_pack.py (pack/<id>.t.jpg, .h.jpg, .c.bin, index.json), ultra-run.mjs
// (saves in <runtime>/state/<game>/localStorage.json; @napi-rs/canvas beside the runtime), ultra_start.mjs (reads the starting picture), 14 Dec 2026.
// THE HOME MENU'S PAINTER. Opening a picture file and writing text cost 3 to 60 ms each on this processor, so none of it happens on the
// thread that moves the menu: this file runs as a worker, paints one job at a time and hands the finished pixels over (premultiplied
// RGBA, ready for the chip). Started with no worker (a test page), the same painter runs in place.
import {createRequire} from 'node:module';
import {readFileSync, writeFileSync, renameSync, existsSync, readdirSync, statSync, mkdirSync, rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {parentPort, workerData} from 'node:worker_threads';
import {sizeOf} from '../../ultra_pictures.mjs';
import {jpegSmall, jpegTurn, filmSecs} from './small.mjs';
import {drawBrandDefault} from './shell/brand/default-art.mjs';   // (the branded default, kit/shell/brand: wherever a game has no art)

// (where a wide picture is cut from a tall one: BLACKLINE's car stands low in its picture)
const LOOKAT = {blackline: .8};
export const ALIAS = {'glam-to-slam': 'glam', 'glam-online': 'glam', 'glam-to-slam-ultra': 'glam', duskwing: 'demo', demo: 'duskwing'};
export const hex = rgb => '#' + rgb.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
// HOME ART QUALITY (18 Dec 2026; how-it-all-fits.md 8: real art at full
// resolution, never low-quality recordings). A background is used only when it covers the screen's own pixels without being blown up
// and, for a JPEG, was saved at a real quality (85 or more, read from its luma table) or holds at least 0.25 bytes a pixel. A clip only
// when its frames are as big as the hero and not starved. Otherwise the brand gradient. (home_art.test.mjs holds every game to this.)
export const jpegQ = buf => { for (let i = 2; i + 4 < buf.length;) { if (buf[i] !== 0xff) return null; const m = buf[i + 1], l = buf.readUInt16BE(i + 2);
  if (m === 0xdb) { const p = buf[i + 4] >> 4, t = []; for (let k = 0; k < 64; k++) t.push(p ? buf.readUInt16BE(i + 5 + 2 * k) : buf[i + 5 + k]); const sc = t.reduce((a, b) => a + b, 0) / 64 * 100 / 57.625;
    return Math.max(1, Math.min(100, Math.round(sc <= 100 ? (200 - sc) / 2 : 5000 / sc))); }
  if (m === 0xda) return null; i += 2 + l; } return null; };
export function artOk({w, h, bytes, jpeg, q}, needW, needH) { if (!(w >= needW - 1 && h >= needH - 1)) return 'smaller than the screen (' + w + 'x' + h + ' for ' + Math.round(needW) + 'x' + Math.round(needH) + ')';
  if (jpeg && !((q || 0) >= 85 || bytes / (w * h) >= .25)) return 'low bitrate (JPEG quality ' + q + ', ' + (bytes / (w * h)).toFixed(2) + ' bytes a pixel)'; return ''; }
// the game's name on its starting picture and on the load screen: the brand's face, one line, its foot 96 above the bottom edge
export function nameOn(x, name, W, HH) { const t = String(name).toUpperCase(); let z = 60; const set = () => { x.font = '900 ' + z + 'px Space, "DejaVu Sans", sans-serif'; }; set(); while (z > 20 && x.measureText(t).width > W - 68) { z -= 2; set(); } x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.fillStyle = '#faf8ff'; x.fillText(t, 33, HH - 96); }
export function painter({rt, home, site, state, S, startFile}) {
  const req = createRequire(path.join(rt, 'ultra-run.mjs')), NC = req('@napi-rs/canvas'); if (!globalThis.Path2D && NC.Path2D) globalThis.Path2D = NC.Path2D;   /* (the brand's handheld mark is drawn with Path2D) */ if (!NC.GlobalFonts.has('DejaVu Sans') && existsSync(path.join(rt, 'fonts'))) try { NC.GlobalFonts.loadFontsFromDir(path.join(rt, 'fonts')); } catch {}
  if ((NC.GlobalFonts.families.find(q => q.family === 'Space') || {styles: []}).styles.length < 2) for (const f of ['space-700.woff2', 'space-400.ttf']) try { NC.GlobalFonts.registerFromPath(path.join(rt, 'kit', 'shell', 'brand', f), 'Space'); } catch {}   /* (the runtime has them already; a page without it does not) */
  const pixels = c => { const {data} = c.getContext('2d').getImageData(0, 0, c.width, c.height), d = new Uint8Array(data.buffer, data.byteOffset, data.byteLength), out = new Uint8Array(d.length); out.set(d);
    for (let i = 3; i < out.length; i += 4) { const a = out[i]; if (a !== 255) { out[i - 3] = out[i - 3] * a / 255; out[i - 2] = out[i - 2] * a / 255; out[i - 1] = out[i - 1] * a / 255; } } return {w: c.width, h: c.height, buf: out}; };
  const spent = c => { const r = pixels(c); c.width = c.height = 1; return r; };   // (the same, and its canvas is not needed again)
  // (an opened picture holds its full size, 2 MB and more, until this thread next tidies up, which for a painter with nothing to do is never: each is swapped for one dot as soon as its job is drawn)
  const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), opened = [], letGo = () => { for (const i of opened.splice(0)) try { i.src = DOT; i.width; } catch {} };
  const open = buf => { const i = new NC.Image(); i.src = buf; opened.push(i); return i.width ? i : null; };
  const CFG = new Map(), cfgOf = id => { if (!CFG.has(id)) { let c = {}; try { c = JSON.parse(readFileSync(path.join(site, id, 'ultra-game.json'), 'utf8')); } catch {} CFG.set(id, c); } return CFG.get(id); };
  // a game's picture: the pack made at release time, then this menu's own art, then the game's own files
  const art = (id, kind) => { const a = cfgOf(id).art || {}, al = ALIAS[id] || id, own = k => a[k] && /\.(jpe?g|png|webp)$/i.test(a[k]) ? path.join(site, id, a[k]) : null;
    const list = kind === 't' ? ['pack/' + id + '.t.jpg', 'pack/' + al + '.t.jpg', 'art/' + al + '-cover.jpg', own('cover'), path.join(site, 'art', id + '-cover.jpg')] : ['pack/' + id + '.h.jpg', 'pack/' + al + '.h.jpg', 'art/' + al + '-hero.jpg', own('background'), path.join(site, 'art', id + '-background.jpg'), own('cover'), 'pack/' + id + '.t.jpg'];
    for (const f of list) if (f) try { const i = open(readFileSync(path.resolve(home, f))); if (i) return i; } catch {} return null; };
  // the hero's art, best first: the Store media stage's key moments (screenshots/store-N.jpg, high bitrate), the game's own background,
  // its screenshots (play first, a title or menu screen last); never its cover (its name is on it and fights the hero's words); the old recording frames (pack .h.jpg, art/<id>-hero.jpg) last, held to the same rule
  const heroDir = id => [id, ALIAS[id], ...Object.keys(ALIAS).filter(k => ALIAS[k] === id)].filter(Boolean).map(d => path.join(site, d)).find(d => existsSync(path.join(d, 'screenshots')) || existsSync(path.join(d, 'ultra-game.json'))) || path.join(site, id);   // (glam is games/glam-online, duskwing games/demo)
  const heroFiles = id => { const dir = heroDir(id), a = cfgOf(path.basename(dir)).art || {}, al = ALIAS[id] || id, out = [], ls = d => { try { return readdirSync(path.join(dir, d)).filter(n => /\.(jpe?g|png|webp)$/i.test(n)).sort().map(n => path.join(dir, d, n)); } catch { return []; } };
    const shots = ls('screenshots'); out.push(...shots.filter(n => /store-\d/.test(n)), ...(a.background ? [path.join(dir, a.background)] : []), ...shots.filter(n => !/store-\d/.test(n)).sort((p, q) => /title|menu/.test(p) - /title|menu/.test(q)),
      path.resolve(home, 'pack/' + id + '.h.jpg'), path.resolve(home, 'pack/' + al + '.h.jpg'), path.resolve(home, 'art/' + al + '-hero.jpg')); return [...new Set(out)]; };
  const heroPick = (id, needW, needH) => { const seen = []; for (const f of heroFiles(id)) { let b; try { b = readFileSync(f); } catch { continue; } const img = open(b); if (!img) continue;
      const jpeg = b[0] === 0xff && b[1] === 0xd8, why = artOk({w: img.width, h: img.height, bytes: b.length, jpeg, q: jpeg ? jpegQ(b) : null}, needW, needH); seen.push([path.basename(f), why || 'ok']); if (!why) return {img, file: f, seen}; }
    return {img: null, file: '', seen}; };
  // EVERY TILE through the same rule (18 Dec): a square tile its cover, then the game's own art; a wide tile its art first. Each candidate must
  // cover the tile's pixels unscaled and not be starved, or it is passed over; none passes: the branded default with the title
  const tilePick = (id, pw, ph, wide) => { const dir = heroDir(id), a = cfgOf(path.basename(dir)).art || {}, al = ALIAS[id] || id;
    const covers = [...(a.cover ? [path.join(dir, a.cover)] : []), path.resolve(home, 'pack/' + id + '.t.jpg'), path.resolve(home, 'pack/' + al + '.t.jpg'), path.resolve(home, 'art/' + al + '-cover.jpg')];
    const tryList = fs => { for (const f of fs) { let b; try { b = readFileSync(f); } catch { continue; } const img = open(b); if (!img) continue; const jpeg = b[0] === 0xff && b[1] === 0xd8;
      if (!artOk({w: img.width, h: img.height, bytes: b.length, jpeg, q: jpeg ? jpegQ(b) : null}, pw, ph)) return {img, file: f}; } return null; };
    const hp = () => { const p = heroPick(id, pw, ph); return p.img ? p : null; }; return (wide ? hp() || tryList(covers) : tryList(covers) || hp()) || {img: null, file: ''}; };
  const fill = (x, img, w, h, X = 0, Y = 0, top = .5) => { const s = Math.max(w / img.width, h / img.height), iw = img.width * s, ih = img.height * s; x.drawImage(img, X + (w - iw) / 2, Y + (h - ih) * top, iw, ih); };
  const plain = (x, rgb, w, h) => { const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, hex(rgb.map(v => v * .8))); g.addColorStop(1, hex(rgb.map(v => v * .28))); x.fillStyle = g; x.fillRect(0, 0, w, h); };
  // SMALL PICTURES OF A PERSON'S PHOTOS (small.mjs), made once and kept beside this menu's saves, named by the file, its size and its date. One at a time; whole only up to 4 million points (16 MB), a bigger JPEG at one eighth of its size,
  // and any other bigger one shows an icon. A photo taken off the console takes its small picture with it (tidy)
  const SMALL = path.join(state, '_media', 'small'), nameOf = (f, w, h) => createHash('sha1').update([f.path, f.size, f.mtime, w, h].join('|')).digest('hex').slice(0, 20) + '.jpg', WHOLE = 4e6, FILE = 32e6;
  const turned = r => { const c = NC.createCanvas(r.w, r.h); c.getContext('2d').putImageData(new NC.ImageData(r.data, r.w, r.h), 0, 0); if (r.turn < 2) return c; const side = r.turn > 4, o = NC.createCanvas(side ? r.h : r.w, side ? r.w : r.h), x = o.getContext('2d'), {w, h} = r; x.setTransform(...[[-1, 0, 0, 1, w, 0], [-1, 0, 0, -1, w, h], [1, 0, 0, -1, 0, h], [0, 1, 1, 0, 0, 0], [0, 1, -1, 0, h, 0], [0, -1, -1, 0, h, w], [0, -1, 1, 0, 0, w]][r.turn - 2]); x.drawImage(c, 0, 0); return o; };
  const J = {
    small({f, w, h, make}) { const to = path.join(SMALL, nameOf(f, w, h)); let b = null; try { b = readFileSync(to); } catch {} if (b && !b.length) return {none: true}; if (!b && !make) return {ask: true}; const c = NC.createCanvas(w, h), x = c.getContext('2d'); if (b) { const i = open(b); if (i) { x.drawImage(i, 0, 0, w, h); return spent(c); } }
      const keep = v => { try { mkdirSync(SMALL, {recursive: true}); writeFileSync(to + '.new', v); renameSync(to + '.new', to); } catch {} }; let src = null, side = false; if (statSync(f.path).size <= FILE) { const o = readFileSync(f.path), z = sizeOf(o) || (o.toString('latin1', 0, 3) === 'GIF' ? [o.readUInt16LE(6), o.readUInt16LE(8)] : o.toString('latin1', 0, 2) === 'BM' ? [Math.abs(o.readInt32LE(18)), Math.abs(o.readInt32LE(22))] : null), jpeg = o[0] === 0xFF && o[1] === 0xD8, r = jpeg && !(z && z[0] * z[1] <= WHOLE) ? jpegSmall(o) : null; src = r && r.w * r.h * 64 > WHOLE ? turned(r) : r || (z && z[0] * z[1] <= WHOLE) ? open(o) : null; side = !!src && !src.getContext && jpegTurn(o) > 4; }
      if (!src) { keep(''); return {none: true}; } x.fillStyle = '#241740'; x.fillRect(0, 0, w, h); { const iw = side ? src.height : src.width, ih = side ? src.width : src.height, k = Math.max(w / iw, h / ih); x.imageSmoothingQuality = 'high'; x.drawImage(src, (w - iw * k) / 2, (h - ih * k) * .4, iw * k, ih * k); } if (src.getContext) src.width = src.height = 1; keep(c.toBuffer('image/jpeg', 82)); return {...spent(c), made: true}; },
    tidy({list, w, h}) { const own = new Set(list.map(f => nameOf(f, w, h))); let n = 0; try { for (const f of readdirSync(SMALL)) if (!own.has(f)) { rmSync(path.join(SMALL, f), {force: true}); n++; } } catch {} return {n}; },
    lengths({list}) { return {secs: list.map(filmSecs)}; },
    // A PICTURE at the size it is shown: a game's own art drawn down, never up, else the brand's own; or the bytes of an asset's picture, filling the tile as in the app
    pic({id, name, w, h, wide, bytes, mark = true}) { const c = NC.createCanvas(w, h), x = c.getContext('2d'); if (bytes) { const i = open(Buffer.from(bytes)); if (!i) return {}; x.fillStyle = '#241740'; x.fillRect(0, 0, w, h); const k = Math.max(w / i.width, h / i.height); x.drawImage(i, (w - i.width * k) / 2, (h - i.height * k) / 2, i.width * k, i.height * k); return spent(c); }
      const p = tilePick(id, w, h, true); if (p.img) fill(x, p.img, w, h, 0, 0, LOOKAT[ALIAS[id] || id] || .42); else { x.scale(S, S); drawBrandDefault(x, w / S, h / S, mark ? {title: name, mark: false} : {mark: false}); } return spent(c); },
    imgSize({f}) { const i = open(readFileSync(f)); return {w: i ? i.width : 0, h: i ? i.height : 0}; },
    tileWhy({id, w, h, wide}) { return {file: tilePick(id, w, h, wide).file}; },
    heroWhy({id, w, h}) { const p = heroPick(id, w, h); return {file: p.file, seen: p.seen}; },
    // the picture a game starts behind (and comes back from): shown here, by the page under the menu and by the game's own start
    start({id, name, rgb, sys, w, h, save}) { const c = NC.createCanvas(w, h), x = c.getContext('2d'); x.fillStyle = '#0c0d12'; x.fillRect(0, 0, w, h); const img = sys ? null : art(id, 'h'); if (img) { x.globalAlpha = .62; fill(x, img, w, h); x.globalAlpha = 1; } else { x.globalAlpha = .7; plain(x, rgb, w, h); x.globalAlpha = 1; }
      const g = x.createLinearGradient(0, h * .35, 0, h); g.addColorStop(0, 'rgba(12,13,18,0)'); g.addColorStop(1, 'rgba(12,13,18,.95)'); x.fillStyle = g; x.fillRect(0, h * .35, w, h * .65); x.scale(S, S); const W = w / S, HH = h / S; nameOn(x, name, W, HH);   // (kit/shell/ultra-load.mjs puts the bar, the tip and our mark around it once the game's program is up: same picture, same place)
      const out = pixels(c); if (save && startFile) try { const head = Buffer.alloc(64); head.write('R36S'); head.writeUInt16LE(w, 4); head.writeUInt16LE(h, 6); head.write(id.slice(0, 54), 8); writeFileSync(startFile + '.new', Buffer.concat([head, Buffer.from(out.buf.buffer)])); renameSync(startFile + '.new', startFile);
        writeFileSync(startFile + '.jpg.new', c.toBuffer('image/jpeg', 80)); renameSync(startFile + '.jpg.new', startFile + '.jpg'); } catch {} return out; }};
  return job => { try { return J[job.k](job); } finally { letGo(); } }; }

if (parentPort && workerData && workerData.homePaint) { const P = painter(workerData.homePaint);
  parentPort.on('message', m => { let r; try { r = P(m); } catch (e) { r = {error: String(e && e.message || e)}; } r.key = m.key; parentPort.postMessage(r, r.buf ? [r.buf.buffer] : []); }); }
