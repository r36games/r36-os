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
import {cardWords} from '../../ultra_progress.mjs';
import {drawShellCard} from '../../kit/shell/load-card.mjs';
import {jpegSmall, jpegTurn, jpegSize, filmSecs, songSecs} from './small.mjs';
import {drawBrandDefault} from './shell/brand/default-art.mjs';   // (the branded default, kit/shell/brand: wherever a game has no art)

// (where a wide picture is cut from a tall one: BLACKLINE's car stands low in its picture)
const LOOKAT = {blackline: .8};
export const ALIAS = {'glam-to-slam': 'glam', 'glam-online': 'glam', 'glam-to-slam-ultra': 'glam', duskwing: 'demo', demo: 'duskwing'};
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
export function painter({rt, home, site, state, S, startFile}) {
  const req = createRequire(path.join(rt, 'ultra-run.mjs')), NC = req('@napi-rs/canvas'); if (!globalThis.Path2D && NC.Path2D) globalThis.Path2D = NC.Path2D;   /* (the brand's handheld mark is drawn with Path2D) */ if (!NC.GlobalFonts.has('DejaVu Sans') && existsSync(path.join(rt, 'fonts'))) try { NC.GlobalFonts.loadFontsFromDir(path.join(rt, 'fonts')); } catch {}
  if ((NC.GlobalFonts.families.find(q => q.family === 'Space') || {styles: []}).styles.length < 2) for (const f of ['space-700.woff2', 'space-400.ttf']) try { NC.GlobalFonts.registerFromPath(path.join(rt, 'kit', 'shell', 'brand', f), 'Space'); } catch {}   /* (the runtime has them already; a page without it does not) */
  const pixels = c => { const {data} = c.getContext('2d').getImageData(0, 0, c.width, c.height), d = new Uint8Array(data.buffer, data.byteOffset, data.byteLength), out = new Uint8Array(d.length); out.set(d);
    for (let i = 3; i < out.length; i += 4) { const a = out[i]; if (a !== 255) { out[i - 3] = out[i - 3] * a / 255; out[i - 2] = out[i - 2] * a / 255; out[i - 1] = out[i - 1] * a / 255; } } return {w: c.width, h: c.height, buf: out}; };
  const spent = c => { const r = pixels(c); c.width = c.height = 1; return r; };   // (the same, and its canvas is not needed again)
  // (an opened picture holds its full size, 2 MB and more, until this thread next tidies up, which for a painter with nothing to do is never: each is swapped for one dot as soon as its job is drawn)
  const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), opened = [], letGo = () => { for (const i of opened.splice(0)) try { i.src = DOT; i.width; } catch {} };
  const open = buf => { const i = new NC.Image(); i.src = buf; opened.push(i); return i.width ? i : null; };
  // (a game's own file, read once for each picture and no longer: one that was asked for before the game was added stayed "has none" until the menu started again, and the game kept the plain card. 27 Dec 2026)
  const CFG = new Map(), cfgOf = id => { if (!CFG.has(id)) { let c = {}; try { c = JSON.parse(readFileSync(path.join(site, id, 'ultra-game.json'), 'utf8')); } catch {} CFG.set(id, c); } return CFG.get(id); };
  // the hero's art: the game's own background, then the old recording frames (pack .h.jpg, art/<id>-hero.jpg), held to the same rule. Never a screenshot: it can be a page full of words (Blackline's was its garage settings),
  // and the menu writes over it (26 Dec 2026). None of them: the cover (tilePick)
  const heroDir = id => [id, ALIAS[id], ...Object.keys(ALIAS).filter(k => ALIAS[k] === id)].filter(Boolean).map(d => path.join(site, d)).find(d => existsSync(path.join(d, 'screenshots')) || existsSync(path.join(d, 'ultra-game.json'))) || path.join(site, id);   // (glam is games/glam-online, duskwing games/demo)
  const heroFiles = id => { const dir = heroDir(id), a = cfgOf(path.basename(dir)).art || {}, al = ALIAS[id] || id, out = [...(a.background ? [path.join(dir, a.background)] : [])]; out.push(path.resolve(home, 'pack/' + id + '.h.jpg'), path.resolve(home, 'pack/' + al + '.h.jpg'), path.resolve(home, 'art/' + al + '-hero.jpg')); return [...new Set(out)]; };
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
  // SMALL PICTURES OF A PERSON'S PHOTOS (small.mjs), made once and kept beside this menu's saves, named by the file, its size and its date. One at a time; whole only up to 4 million points (16 MB), a bigger JPEG at one eighth of its size,
  // and any other bigger one shows an icon. A photo taken off the console takes its small picture with it (tidy)
  const SMALL = path.join(state, '_media', 'small'), nameOf = (f, w, h) => createHash('sha1').update([f.path, f.size, f.mtime, w, h].join('|')).digest('hex').slice(0, 20) + '.jpg', WHOLE = 4e6, FILE = 32e6;
  const turned = r => { const c = NC.createCanvas(r.w, r.h); c.getContext('2d').putImageData(new NC.ImageData(r.data, r.w, r.h), 0, 0); if (r.turn < 2) return c; const side = r.turn > 4, o = NC.createCanvas(side ? r.h : r.w, side ? r.w : r.h), x = o.getContext('2d'), {w, h} = r; x.setTransform(...[[-1, 0, 0, 1, w, 0], [-1, 0, 0, -1, w, h], [1, 0, 0, -1, 0, h], [0, 1, 1, 0, 0, 0], [0, 1, -1, 0, h, 0], [0, -1, -1, 0, h, w], [0, -1, 1, 0, 0, w]][r.turn - 2]); x.drawImage(c, 0, 0); return o; };
  // A PHOTO WHOLE, for the screen and for the wallpaper (28 Dec 2026). Opened at its full size on this thread only, and let go as soon as it is drawn; a JPEG that would need more than half of the memory that is free now (opened whole, one of 24 million points holds 190 MB for a third of a second) is read at one eighth, which still is most of a screen
  const freeMB = () => { try { return +process.env.ULTRA_FREE_MB || +/MemAvailable:\s+(\d+)/.exec(readFileSync('/proc/meminfo', 'utf8'))[1] / 1024; } catch { return 1e4; } };
  const photo = file => { const o = readFileSync(file), jpeg = o[0] === 0xFF && o[1] === 0xD8, z = (jpeg ? jpegSize(o) : sizeOf(o)) || [0, 0], need = z[0] * z[1] * 4 * 2 / 1e6, tight = need > freeMB() / 2, r = tight && jpeg ? jpegSmall(o) : null; if (tight && !r) throw new Error('too large: ' + z.join('x')); const src = r ? turned(r) : open(o); if (!src) throw new Error('not a picture this can read');   // i18n-ok
    const side = !r && jpegTurn(o) > 4, w = side ? src.height : src.width, h = side ? src.width : src.height, k = r ? 8 : 1; return {src, w, h, W: w * k, H: h * k, done: () => { if (src.getContext) src.width = src.height = 1; }}; };
  // OUR WORDS ON ANY PHOTO: how much of the menu's own dark (#140a2c) has to lie over a picture until no more than one point in a hundred is lighter than .165, also where a photo is one white field: then every word stands at 4.5 to 1 or better, which is what our own sunset is held to
  const LIGHT = .165, LEAST = .16, lin = v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  const darkFor = c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, step = 4 * Math.max(1, Math.floor(d.length / 4 / 6e4)), at = a => { const l = []; for (let i = 0; i < d.length; i += step) l.push(.2126 * lin(d[i] * (1 - a) + 20 * a) + .7152 * lin(d[i + 1] * (1 - a) + 10 * a) + .0722 * lin(d[i + 2] * (1 - a) + 44 * a)); return Float32Array.from(l).sort()[Math.floor(l.length * .99)]; }; let lo = LEAST, hi = .9; if (at(lo) <= LIGHT) return lo; for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (at(m) > LIGHT) lo = m; else hi = m; } return Math.round(hi * 1000) / 1000; };
  // (what stands beside a photo that does not fill the screen: the photo itself, 20 points wide and drawn large, so only its colours are left)
  const softOf = p => { const w = 20, h = Math.max(4, Math.min(40, Math.round(20 * p.h / p.w))), c = NC.createCanvas(w, h), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(p.src, 0, 0, w, h); return c; };
  const J = {
    /** a photo no larger than the screen needs (zoom: so many times larger), {w, h, buf}, and W, H: its own size. wall: also its soft colours and how dark it must be */
    shot({path: file, w, h, zoom = 1, wall}) { const p = photo(file), k = Math.min(1, (wall ? Math.max(w / p.w, h / p.h) : Math.min(w / p.w, h / p.h)) * zoom, 4096 / Math.max(p.w, p.h), Math.sqrt(5e6 / (p.w * p.h))), c = NC.createCanvas(Math.max(1, Math.round(p.w * k)), Math.max(1, Math.round(p.h * k))), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(p.src, 0, 0, c.width, c.height); const more = wall ? {dim: darkFor(c), soft: spent(softOf(p))} : {}; p.done(); return {...spent(c), W: p.W, H: p.H, ...more}; },
    /** the wallpaper, made once: the photo as it was placed (at: k points of the screen for one of its own, moved by x and y), its soft colours where it does not reach, the dark over it, in one JPEG of the screen's size. The photo itself is only read */
    wall({path: file, w, h, at, dim, to}) { const p = photo(file), c = NC.createCanvas(w, h), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; if (!at.covers) { const s = softOf(p); fill(x, s, w, h); x.fillStyle = 'rgba(13,8,32,.45)'; x.fillRect(0, 0, w, h); } const iw = p.W * at.k, ih = p.H * at.k; x.drawImage(p.src, (w - iw) / 2 + at.x, (h - ih) / 2 + at.y, iw, ih); p.done(); const a = Math.max(dim || 0, darkFor(c)); x.fillStyle = `rgba(20,10,44,${a})`; x.fillRect(0, 0, w, h);
      mkdirSync(path.dirname(to), {recursive: true}); writeFileSync(to + '.new', c.toBuffer('image/jpeg', 92)); renameSync(to + '.new', to); c.width = c.height = 1; return {ok: true, dim: a}; },
    small({f, w, h, make}) { const to = path.join(SMALL, nameOf(f, w, h)); let b = null; try { b = readFileSync(to); } catch {} if (b && !b.length) return {none: true}; if (!b && !make) return {ask: true}; const c = NC.createCanvas(w, h), x = c.getContext('2d'); if (b) { const i = open(b); if (i) { x.drawImage(i, 0, 0, w, h); return spent(c); } }
      const keep = v => { try { mkdirSync(SMALL, {recursive: true}); writeFileSync(to + '.new', v); renameSync(to + '.new', to); } catch {} }; let src = null, side = false; if (statSync(f.path).size <= FILE) { const o = readFileSync(f.path), z = sizeOf(o) || (o.toString('latin1', 0, 3) === 'GIF' ? [o.readUInt16LE(6), o.readUInt16LE(8)] : o.toString('latin1', 0, 2) === 'BM' ? [Math.abs(o.readInt32LE(18)), Math.abs(o.readInt32LE(22))] : null), jpeg = o[0] === 0xFF && o[1] === 0xD8, r = jpeg && !(z && z[0] * z[1] <= WHOLE) ? jpegSmall(o) : null; src = r && r.w * r.h * 64 > WHOLE ? turned(r) : r || (z && z[0] * z[1] <= WHOLE) ? open(o) : null; side = !!src && !src.getContext && jpegTurn(o) > 4; }
      if (!src) { keep(''); return {none: true}; } x.fillStyle = '#241740'; x.fillRect(0, 0, w, h); { const iw = side ? src.height : src.width, ih = side ? src.width : src.height, k = Math.max(w / iw, h / ih); x.imageSmoothingQuality = 'high'; x.drawImage(src, (w - iw * k) / 2, (h - ih * k) * .4, iw * k, ih * k); } if (src.getContext) src.width = src.height = 1; keep(c.toBuffer('image/jpeg', 82)); return {...spent(c), made: true}; },
    tidy({list, w, h}) { const own = new Set(list.map(f => nameOf(f, w, h))); let n = 0; try { for (const f of readdirSync(SMALL)) if (!own.has(f)) { rmSync(path.join(SMALL, f), {force: true}); n++; } } catch {} return {n}; },
    /** how long the films or the songs of a list are, [{p: path, k: path, date and size}] -> {secs, more}. Read from the card once and kept in _media/lengths.json; no more than a fifth of a second at a time (null: not yet, more: ask again), so the pictures of the menu never wait for a long list */
    lengths({list, kind}) { const F = path.join(state, '_media', 'lengths.json'); let all = {}; try { all = JSON.parse(readFileSync(F, 'utf8')) || {}; } catch {} let had = all[kind] || {}, n = 0; const t = Date.now(), secs = list.map(({p, k}) => { if (had[k] != null) return had[k]; if (n && Date.now() - t > 200) return null; if (!existsSync(p)) return 0; n++; return had[k] = Math.round((kind === 'music' ? songSecs : filmSecs)(p) * 10) / 10; });
      if (n) try { if (Object.keys(had).length > list.length + 2000) had = Object.fromEntries(list.filter(f => had[f.k] != null).map(f => [f.k, had[f.k]])); mkdirSync(path.dirname(F), {recursive: true}); writeFileSync(F + '.new', JSON.stringify({...all, [kind]: had})); renameSync(F + '.new', F); } catch {} return {secs, more: secs.includes(null)}; },
    // a maker's picture: one of our own twelve (art/by, the same files as r36sgames.com/assets/by)
    face({name, w}) { let i = null; try { i = /^[a-z]{2,20}$/.test(name) && open(readFileSync(path.resolve(home, 'art/by/' + name + '.webp'))); } catch {} if (!i) return {}; const c = NC.createCanvas(w, w), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, w, w); return spent(c); },
    // A PICTURE at the size it is shown: a game's own art drawn down, never up, else the brand's own; or the bytes of an asset's picture, filling the tile as in the app
    pic({id, name, w, h, wide, bytes, mark = true}) { const c = NC.createCanvas(w, h), x = c.getContext('2d'); if (bytes) { const i = open(Buffer.from(bytes)); if (!i) return {}; x.fillStyle = '#241740'; x.fillRect(0, 0, w, h); const k = Math.max(w / i.width, h / i.height); x.drawImage(i, (w - i.width * k) / 2, (h - i.height * k) / 2, i.width * k, i.height * k); return spent(c); }
      const p = tilePick(id, w, h, true); if (p.img) fill(x, p.img, w, h, 0, 0, LOOKAT[ALIAS[id] || id] || .42); else { x.scale(S, S); drawBrandDefault(x, w / S, h / S, mark ? {title: name, mark: false} : {mark: false}); } return {...spent(c), plain: !p.img}; },   // (plain: no picture of its own is here)
    imgSize({f}) { const i = open(readFileSync(f)); return {w: i ? i.width : 0, h: i ? i.height : 0}; },
    tileWhy({id, w, h, wide}) { return {file: tilePick(id, w, h, wide).file}; },
    heroWhy({id, w, h}) { const p = heroPick(id, w, h); return {file: p.file, seen: p.seen}; },
    // the picture a game starts behind (and comes back from): shown here, by the page under the menu and by the game's own start
    // (27 Dec 2026: it is the loading card itself, with empty pills, for every game, with or without art. The game's program goes on with it: ultra_progress.mjs)
    start({id, name, kid = false, text = 1, sys, w, h, save}) { const c = NC.createCanvas(w, h), words = cardWords({id, name, cfg: sys ? {} : cfgOf(id), dir: sys ? '' : path.join(site, id), kid, text}); drawShellCard(c.getContext('2d'), w, h, words);
      const out = pixels(c); if (save && startFile) try { const head = Buffer.alloc(64); head.write('R36S'); head.writeUInt16LE(w, 4); head.writeUInt16LE(h, 6); head.write(id.slice(0, 54), 8); writeFileSync(startFile + '.new', Buffer.concat([head, Buffer.from(out.buf.buffer)])); renameSync(startFile + '.new', startFile); writeFileSync(startFile + '.json.new', JSON.stringify(words)); renameSync(startFile + '.json.new', startFile + '.json');
        writeFileSync(startFile + '.jpg.new', c.toBuffer('image/jpeg', 80)); renameSync(startFile + '.jpg.new', startFile + '.jpg'); } catch {} return out; }};
  return job => { try { return J[job.k](job); } finally { letGo(); CFG.clear(); } }; }

if (parentPort && workerData && workerData.homePaint) { const P = painter(workerData.homePaint);
  parentPort.on('message', m => { let r; try { r = P(m); } catch (e) { r = {error: String(e && e.message || e)}; } r.key = m.key; parentPort.postMessage(r, r.buf ? [r.buf.buffer] : []); }); }
