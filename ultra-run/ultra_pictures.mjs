// Checked-against: ultra-run.mjs UImage and prePixels as they were (every picture unpacked as it loaded; its copies stayed in main memory for as long as the game held the texture), the test card's file of this
// name (the same, and packed pictures, which are not in this one). 20 Dec 2026, deep speed, for 0.3.10.
// A GAME'S PICTURES COST LESS MEMORY. Each 1024x1024 picture cost about 11 MB as a game loaded: unpacked by Skia, drawn on a canvas of its own, read back, and turned over into a fourth copy, most of it where
// Node cannot see it, and every picture at once. Two parts, each with its own switch (and both only in games: ultra-run.mjs says so):
//  - late (OFF unless ULTRA_PICTURES_LATE=1: with let go it gave Blackline one late frame of 45 to 48 ms as driving starts, in 3 runs of 3 on the test Pi, 20 Dec; off until that is found): a large picture stays the small file it came as until the game sends it. Up to EARLY bytes are unpacked ahead as it loads, so a game with few pictures still has no stop at its
//    first frame. It is unpacked through a strip 64 rows high into one copy, in memory Node counts, turned over in place, and handed back the moment it has been sent. The same pixels to the last one.
//  - let go (ULTRA_LETGO=0): a picture that has been sent lets go of Skia's unpacked copy. Should the game draw it on a 2D canvas, or send it again, it is read again from its file there and then.
// _px, A DOOR THE RUNTIME KEEPS (20 Dec 2026). Games' kits read a picture's unpacked bytes straight from img._px to send it in strips (shell/place.mjs pictureSteps, r36-base.mjs sendTexture), and say they are done
// by img._px = null. So asking for it unpacks the picture, once, whole, right way up; null gives the bytes back there and then and, with let go, Skia's copy too. A kit that hands the buffer back itself as well
// (Off Lead's handBack) does no harm: whoever is second finds it gone. After that _px stays null, so that only looking unpacks nothing. Safe while the graphics thread is behind: the add-on copies what it queues.
// MOVING PICTURES (24 Dec 2026). A camera gives the same Image one picture after another, 15 a second, and each left two 1.2 MB copies for Node to clear up: 26 to 34 ms stops. From an Image's second picture on, its pixels are
// ours: turned over where they stand, given back the moment they are sent, or when a newer picture comes before they were. The canvas they are read through is kept for the next. Pixels a game has looked at (_px) may still be in
// its hands, so those are never touched again and never given back here.
//   makePictures({NC, bytesOf, again, log, fault, late, letGo}) -> {Image, back, source, stats}
import {setImmediate} from './ultra_realtime.mjs';
const BIG = 65536, NONE = Buffer.alloc(0), ROWS = 64, EARLY = (+process.env.ULTRA_PICTURES_EARLY_MB || 16) * 1e6, LATE = process.env.ULTRA_PICTURES_LATE === '1';
/** a picture's size from the first bytes of its file, [w, h], or null: then it is unpacked to find out, as before. Only plain PNG, WebP and JPEG without a note that turns it */
export function sizeOf(b) { try { if (b.length > 32 && b.readUInt32BE(0) === 0x89504E47 && b.toString('latin1', 12, 16) === 'IHDR') return [b.readUInt32BE(16), b.readUInt32BE(20)];
    if (b.length > 32 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') { const k = b.toString('latin1', 12, 16); if (k === 'VP8X') return b[20] & 10 ? null : [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];   // (moving, or with a note that may turn it: asked of Skia)
      if (k === 'VP8L' && b[20] === 0x2F) { const v = b.readUInt32LE(21); return [1 + (v & 0x3FFF), 1 + (v >>> 14 & 0x3FFF)]; } if (k === 'VP8 ' && b.readUIntBE(23, 3) === 0x9D012A) return [b.readUInt16LE(26) & 0x3FFF, b.readUInt16LE(28) & 0x3FFF]; return null; }
    if (b[0] === 0xFF && b[1] === 0xD8) for (let p = 2; p + 9 < b.length && b[p] === 0xFF;) { const m = b[p + 1]; if (m === 0xE1) return null; if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return [b.readUInt16BE(p + 7), b.readUInt16BE(p + 5)]; if (m === 0xDA) return null; p += 2 + b.readUInt16BE(p + 2); } } catch {} return null; }
/** rows of w RGBA points turned over where they stand */
export function turnOver(d, w, h) { const r = w * 4, t = new Uint8Array(r); for (let a = 0, b = (h - 1) * r; a < b; a += r, b -= r) { t.set(d.subarray(a, a + r)); d.copyWithin(a, b, b + r); d.set(t, b); } return d; }
// TOLD ONCE (20 Dec 2026). The drawing library reads onload or onerror off a picture itself, a moment after it was given bytes, and calls it: so a game's onload ran twice, and again each time a picture that had been let
// go was read once more. The game is told by _emit and by nothing else. A read with no code of ours or the game's behind it is the library's, and finds nothing; so does one while the bytes are being given (an SVG)
let giving = 0; const byLibrary = () => { if (giving) return true; const most = Error.stackTraceLimit, o = {}; Error.stackTraceLimit = 3; Error.captureStackTrace(o, byLibrary); Error.stackTraceLimit = most; return String(o.stack).split('\n').filter(l => /^\s+at /.test(l)).length < 2; };
const shut = c => { try { c.width = 1; c.height = 1; } catch {} };   // (a canvas of our own, done with: its pixels, 4 MB for 1024x1024, go now. Node cannot see them, so it never hurried to clear them up)
const giveBack = d => { try { if (d && d.buffer.byteLength === d.byteLength) d.buffer.transfer(0); } catch {} };
export function makePictures({NC, bytesOf, again, log = () => {}, fault = () => {}, late = LATE, letGo = process.env.ULTRA_LETGO !== '0'}) {
  const stats = {late: 0, letGo: 0, readAgain: 0}, NI = NC.Image.prototype, size = k => Object.getOwnPropertyDescriptor(NI, k).get, W = size('width'), H = size('height');
  // (Skia unpacks a picture when it is first drawn, about 200 ms for a 1024x1024 webp on the console, so it is done as it loads, during the game's loading; the bytes go after their first use)
  let stage = null; const prePixels = img => { try { const w = img.width, h = img.height, moving = img._turn > 1; if (w * h < BIG) return; let s; if (moving && stage && stage.width === w && stage.height === h) { s = stage; s.getContext('2d').clearRect(0, 0, w, h); } else s = NC.createCanvas(w, h);
    const x = s.getContext('2d'); x.drawImage(img, 0, 0); img._have = {width: w, height: h, data: x.getImageData(0, 0, w, h).data, moving, seen: false}; if (moving) { if (stage && stage !== s) shut(stage); stage = s; } else if (letGo) shut(s); } catch { img._have = null; } };
  // one picture's pixels, right way up, in one copy; Skia's own goes before this returns
  let strip = null; const unpack = (b, w, h) => { const i = new NC.Image(); i.src = b; if (i.width !== w || i.height !== h) { i.src = NONE; return null; } const out = new Uint8Array(w * h * 4); if (!strip || strip.width !== w) { if (strip) shut(strip); strip = NC.createCanvas(w, ROWS); } const x = strip.getContext('2d');
    for (let y = 0; y < h; y += ROWS) { const n = Math.min(ROWS, h - y); x.clearRect(0, 0, w, ROWS); x.drawImage(i, 0, -y); const s = x.getImageData(0, 0, w, n).data; out.set(s, y * w * 4); giveBack(s); } i.src = NONE; return out; };
  let ahead = 0, busy = false; const queue = [], lost = new FinalizationRegistry(n => { ahead -= n; more(); }),   // (a picture the game threw away before it was ever sent)
    take = img => { const d = img._have.data; ahead -= d.length; lost.unregister(img); img._have = null; more(); return d; }, drop = img => { const h = img._have; if (h && h.own) giveBack(take(img)); else { img._have = null; if (h && !h.seen && img._turn > 0) giveBack(h.data); } },
    hold = img => { const w = img.width, h = img.height, d = unpack(img._buf || again(img._src), w, h); if (d) { ahead += d.length; lost.register(img, d.length, img); img._have = {width: w, height: h, data: d, own: true}; } return !!d; },
    early = img => { const n = img._size[0] * img._size[1] * 4; if (img._have || !img._buf || ahead + n > EARLY) return false; hold(img); return true; },
    more = () => { if (busy || !queue.length) return; busy = true; setImmediate(() => { busy = false; while (queue.length) { const r = queue[0].deref(), i = r && r._late ? r : null; if (!i || i._have || i._done || !i._buf) { queue.shift(); continue; } if (early(i)) { queue.shift(); more(); } return; } }); };
  class UImage extends NC.Image {
    constructor() { super(); this._l = {}; this._src = ''; this._onload = null; this._onerror = null; this._have = null; this._done = false; this._size = null; this._buf = null; this._kept = false; this._turn = 0; this._late = false; this._reads = 0; this.crossOrigin = null; this.style = {}; }
    get onload() { return this._onload && byLibrary() ? null : this._onload; } set onload(f) { this._onload = f; } get onerror() { return this._onerror && byLibrary() ? null : this._onerror; } set onerror(f) { this._onerror = f; }
    addEventListener(t, f) { (this._l[t] || (this._l[t] = [])).push(f); } removeEventListener(t, f) { const l = this._l[t]; if (l) { const i = l.indexOf(f); if (i >= 0) l.splice(i, 1); } }
    _give(b) { giving++; try { super.src = b; } finally { giving--; } }
    _emit(t, e) { const ev = {type: t, target: this, ...e}; const h = t === 'load' ? this._onload : this._onerror; try { if (h) h.call(this, ev); for (const f of [...(this._l[t] || [])]) f.call(this, ev); } catch (err) { fault(err); } }
    // (_size: what the picture measures while its pixels are not in memory)
    get width() { return this._size ? this._size[0] : W.call(this); } get height() { return this._size ? this._size[1] : H.call(this); } get naturalWidth() { return this.width; } get naturalHeight() { return this.height; }
    set width(v) { super.width = v; } set height(v) { super.height = v; }
    // (the door, told above)
    get _px() { if (!this._have && this._late && !this._done) try { hold(this); } catch {} if (this._have) this._have.seen = true; return this._have; }
    set _px(v) { if (v) { this._have = v; return; } const h = this._have; if (h && h.own) giveBack(take(this)); else { this._have = null; if (h && letGo) giveBack(h.data); } if (h || this._late) { this._done = true; if (this._late && !this._own) this._buf = null; this.__letGo(); } }
    get src() { return this._src; }
    set src(u) { this._src = String(u); drop(this); this._size = this._buf = null; this._late = this._done = false; this._reads = 0; this._kept = false; const turn = ++this._turn;   // (only the newest src counts, as in a browser)
      bytesOf(u).then(buf => { if (turn !== this._turn) return; const own = /^(blob|data):/.test(this._src);
        const s = late ? sizeOf(buf) : null; if (s && s[0] * s[1] >= BIG && s[0] <= 16384 && s[1] <= 16384) { this._size = s; this._buf = own ? Buffer.from(buf) : buf; this._own = own; this._late = true; stats.late++; if (!early(this) && s[0] * s[1] * 4 <= EARLY) queue.push(new WeakRef(this)); this._emit('load'); return; }
        if (own) this._buf = buf; this._give(buf); if (this.width > 0) { prePixels(this); this._emit('load'); } else this._emit('error', {message: 'could not read picture ' + this._src.slice(0, 80)}); })
      .catch(err => { if (!this._onerror && !this._l.error) log('picture not loaded:', this._src.slice(0, 120), String(err && err.message || err).slice(0, 160)); this._emit('error', {message: String(err && err.message || err)}); }); }   // i18n-ok
    // its pixels back in memory, at once: from its own bytes, or its file
    __real() { if (!this._size) return this; const was = this._size, b = this._buf || again(this._src); this._size = null; this._give(b); stats.readAgain++; this._kept = !late || ++this._reads > 2; if (!(W.call(this) > 0)) { this._size = was; throw new Error('picture gone: ' + this._src.slice(0, 80)); }
      // (drawn small once to see its colour, as Blackline does with 25: it goes again when this turn is over. Drawn a third time, it stays)
      if (!this._kept) setImmediate(() => this.__letGo()); return this; }   // i18n-ok
    __letGo() { if (!letGo) return; if (this._size || this._kept || W.call(this) * H.call(this) < BIG) return; this._size = [W.call(this), H.call(this)]; if (!(this._have && this._have.own)) this._have = null; this._give(NONE); stats.letGo++; }
    decode() { return Promise.resolve(); } get nodeName() { return 'IMG'; } get tagName() { return 'IMG'; } }
  return {Image: UImage, stats, ahead: () => ahead,
    /** a canvas or picture as the 2D drawing library knows it */
    back: s => s && s.__back ? s.__back() : s instanceof UImage ? s.__real() : s,
    /** the pixels a game sends: {width, height, data, spent}. spent(): they have been sent, and go back */
    source(src, ...how) { const p = this.pick(src, ...how); if (src instanceof UImage) src.__letGo(); return p; },   /* (its pixels are in p now, so Skia's own copy can go) */
    pick(src, flipY, premult, format) { let w, h, data, mine = false, moving = false;
      if (src instanceof UImage && src._late) { w = src.width; h = src.height; mine = true; if (src._have && src._have.own) data = take(src); else try { data = unpack(src._buf || again(src._src), w, h); } catch {}
        if (!data) { log('a picture could not be read as it was sent, and went up empty:', src._src.slice(0, 120)); data = new Uint8Array(w * h * 4); } if (!src._own) src._buf = null; src._done = true; }   // i18n-ok
      else if (src && src._have && src._have.width === src.width && src._have.height === src.height) { ({width: w, height: h, data} = src._have); mine = moving = !!src._have.moving && !src._have.seen; src._have = null; src._done = true; }
      else if (src && ArrayBuffer.isView(src.data) && src.width) { w = src.width; h = src.height; data = src.data; }
      else { let c = this.back(src); if (!c || !c.width) throw new Error('texImage2D: a picture source ultra-run does not know: ' + (src && src.constructor && src.constructor.name));   // i18n-ok
        let own = null; if (!(c instanceof NC.Canvas)) { const s = own = NC.createCanvas(c.width, c.height); s.getContext('2d').drawImage(c, 0, 0); c = s; }
        w = c.width; h = c.height; data = c.getContext('2d').getImageData(0, 0, w, h).data; mine = late; if (own && letGo) shut(own); }
      const comps = format === 0x1907 ? 3 : format === 0x1903 || format === 0x1909 || format === 0x1906 ? 1 : format === 0x8227 || format === 0x190A ? 2 : 4, done = d => (late || moving) && d !== (mine ? null : data) ? () => giveBack(d) : null;
      if (!flipY && !premult && comps === 4) return {width: w, height: h, data, spent: done(data)};
      if (!premult && comps === 4 && mine) return {width: w, height: h, data: turnOver(data instanceof Uint8Array ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength), w, h), spent: done(data)};
      if (!premult && comps === 4) { const row = w * 4, out = new Uint8Array(w * h * 4), d = data instanceof Uint8Array ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);   /* flip only: whole rows (16 ms, not 85 to 470, for 1024x1024) */
        for (let y = 0; y < h; y++) out.set(d.subarray((h - 1 - y) * row, (h - y) * row), y * row); return {width: w, height: h, data: out, spent: done(out)}; }
      const out = new Uint8Array(w * h * comps);
      for (let y = 0; y < h; y++) { let i = (flipY ? h - 1 - y : y) * w * 4, o = y * w * comps;
        for (let x = 0; x < w; x++, i += 4, o += comps) { let r = data[i], g = data[i + 1], b = data[i + 2]; const a = data[i + 3];
          if (premult && a < 255) { r = r * a / 255; g = g * a / 255; b = b * a / 255; }
          if (comps === 4) { out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = a; } else if (comps === 3) { out[o] = r; out[o + 1] = g; out[o + 2] = b; } else if (comps === 2) { out[o] = r; out[o + 1] = format === 0x190A ? a : g; } else out[o] = format === 0x1906 ? a : r; } }
      if (mine) giveBack(data); return {width: w, height: h, data: out, spent: done(out)}; }};
}
