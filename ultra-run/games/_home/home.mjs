// Checked-against: kit/shell/one-look.mjs (createLook: every screen here), games/_home/model.mjs (which games, which order, what a game's page offers), ultra_run_launcher.py
// (/menu, /start, /pic, /running, /usb on 8082), ultra_store_client.mjs and ultra_library.mjs (/store/*, /library/* on 8083), ultra_settings.mjs (open(page, embed)), ultra_onetile.mjs,
// paint.mjs (the pictures, on another thread), ultra_leave.mjs (the way back). 23 Dec 2026, from the home of 14 Dec 2026.
// THE CONSOLE'S MENU: the places every R36 screen has, in their one order, without the two for a computer or a phone (Games, Movies, Music, Photos, Friends, My devices, Account, Settings: model.mjs placesFor) and one page beside them, made of the shared parts.
// Games is the store and the library in one: BLACKLINE first, then My games, each game once, A plays it (and adds it first when it is not here), Y opens its one page. Account and Settings are
// the Settings program's own pages, drawn in the same place. Nothing here asks anybody to sign in: Account is there for who wants it.
// The page is a layer the kit draws when something changed; the picture under it (WebGL2) is only for what moves: the power-on picture, a game growing out of its tile and back, a photo.
// Keys: D-pad or stick moves (held, it speeds up), A Enter, B space, X s or Y r a game's page, L1 x Settings, SELECT c search, START Escape the top of Games.
'use strict';
import {painter} from './paint.mjs';
import {createLook, places, LOOK} from '../../kit/shell/one-look.mjs';
import {placesFor, controlRows, title, key, shelves, find, press as press0, acts, stands, WORDS} from './model.mjs';
import {jpegTurn} from './small.mjs';
import {menuSound} from './sound.mjs';
import {REST, backdrop, drawRolling, drawPills, pillsAt} from './shell/brand/splash.mjs';
import {drawWord, drawAppLogo, stackAt, wordWidth} from './shell/brand/logo.mjs';
const tr = (id, v) => globalThis.ultraT ? globalThis.ultraT(id, v) : id;   // (the console's words: lang/<language>.mjs through kit/shell/strings.mjs; the English words are the id)
const L8082 = 'http://127.0.0.1:' + ((() => { try { return process.env.ULTRA_RUN_PORT; } catch { return ''; } })() || 8082), L8083 = 'http://127.0.0.1:' + ((() => { try { return process.env.ULTRA_STORE_PORT; } catch { return ''; } })() || 8083), Q = new URLSearchParams(location.search), W = 720;
const H = Math.max(480, Math.min(720, Math.round(720 * (innerHeight || 720) / (innerWidth || 720)))), SHORT = H < 720, SHELF = Q.get('shelf') || '';
const S = Math.min(1, (innerWidth || 720) / 720), FB = SHORT ? 1.12 : 1;   /* (screen pixels per design unit; font boost on short screens) */
// KID MODE (0.3.2, 16 Dec 2026) is OFF by default on every device: the kid profile (Settings > Profiles, behind the Parents PIN:
// settings/profiles.mjs isKid), or the first start's "Who's playing?" Kids / Settings > Kid mode On; never the console model (it was
// "every R36S", 3140e9e2, so a public R36S card hid BLACKLINE and every game not marked kidSafe). ?kid=1 / ?kid=0 for tests.
let PROF = null; const STATEDIR = () => { try { if (process.env.ULTRA_STATE_ROOT) return process.env.ULTRA_STATE_ROOT; } catch {} return decodeURIComponent(new URL('../../state', import.meta.url).pathname); };
let KID = await (async () => { const query = Q.get('kid'), setting = globalThis.ultraSettings && ultraSettings.get ? ultraSettings.get('access.kid') : null;   /* (settings/profiles.mjs kidModeOn: the one rule, tested) */
  try { const P = await import('../../settings/profiles.mjs'); PROF = P; return P.kidModeOn({query, setting, st: STATEDIR(), drawn: true}); } catch { return query ? query === '1' : setting === 'on'; } })();
const one = await import('../../ultra_onetile.mjs').catch(() => null);   // (an added newer version of a built-in game is that game: one tile, one save)
const cv = document.getElementById('view'); cv.width = Math.round(W * S); cv.height = Math.round(H * S);
const gl = cv.getContext('webgl2', {antialias: false, alpha: false, depth: false, premultipliedAlpha: true, preserveDrawingBuffer: !!Q.get('shot')});
// ---------- one shader: a rectangle, textured or plain, with alpha ----------
const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
const prog = gl.createProgram();
gl.attachShader(prog, sh(gl.VERTEX_SHADER, `#version 300 es
in vec2 p; uniform vec4 r; uniform vec4 t2; out vec2 uv; void main(){ uv = t2.xy + p * t2.zw; vec2 q = r.xy + p * r.zw; gl_Position = vec4(q.x / 360.0 - 1.0, 1.0 - q.y / ${(H / 2).toFixed(1)}, 0.0, 1.0); }`));
gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `#version 300 es
precision mediump float; in vec2 uv; uniform sampler2D t; uniform vec4 c; uniform float tex; out vec4 o;
void main(){ vec4 k = tex > 0.5 ? texture(t, uv) : vec4(c.rgb, 1.0); o = k * c.a; }`));
gl.linkProgram(prog); gl.useProgram(prog);
const U = n => gl.getUniformLocation(prog, n), uR = U('r'), uC = U('c'), uTex = U('tex'), uUV = U('t2'); gl.uniform4f(uUV, 0, 0, 1, 1);
const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
const ap = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 2, gl.FLOAT, false, 0, 0);
gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
const texOf = src => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
const quad = (x, y, w, h, tex, a = 1, rgb = null) => { if (a <= .002 || !(w > 0) || !(h > 0)) return; gl.uniform4f(uR, x, y, w, h);
  if (tex) { gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1f(uTex, 1); gl.uniform4f(uC, 1, 1, 1, a); } else { gl.uniform1f(uTex, 0); gl.uniform4f(uC, rgb[0], rgb[1], rgb[2], a); }
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
const texRaw = (w, h, buf) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
const quadUV = (x, y, w, h, tex, a, u, v, uw, vh) => { gl.uniform4f(uUV, u, v, uw, vh); quad(x, y, w, h, tex, a); gl.uniform4f(uUV, 0, 0, 1, 1); };
// a picture drawn to cover a rectangle of another shape, cropped evenly
const cover = (x, y, w, h, tex, a, iw, ih) => { const s = Math.max(w / iw, h / ih), uw = w / s / iw, vh = h / s / ih; quadUV(x, y, w, h, tex, a, (1 - uw) / 2, (1 - vh) / 2, uw, vh); };
const canvas2d = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }, now = () => performance.now();
const BARX = canvas2d(1, 1)[1];
const rgbOf = (() => { const [, x] = canvas2d(1, 1), M = new Map(); return css => { if (M.has(css)) return M.get(css); x.clearRect(0, 0, 1, 1); x.fillStyle = '#000'; x.fillStyle = css; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data, v = [d[0] / 255, d[1] / 255, d[2] / 255]; M.set(css, v); return v; }; })();
// ---------- the painter: pictures are opened and scaled on another thread, at exactly the size they are shown ----------
const toolDir = (() => { try { return process.argv[1].replace(/[\\/][^\\/]*$/, ''); } catch { return '.'; } })(), here = decodeURIComponent(new URL('.', import.meta.url).pathname).replace(/\/$/, '');
const START_FILE = (() => { try { return process.env.ULTRA_START_FILE || (Q.get('shot') || Q.get('bench') ? '' : '/run/ultra-start.rgba'); } catch { return ''; } })();
let send = () => {};
{ const opt = {rt: toolDir, home: here, site: here.replace(/\/[^/]*$/, ''), state: STATEDIR(), S, FB, SHORT, startFile: START_FILE};
  const inPlace = () => { let P = null; send = m => setTimeout(() => { let r; try { P = P || painter(opt); r = P(m); } catch (e) { r = {error: String(e)}; } r.key = m.key; painted(r); }, 0); };
  try { const {Worker} = await import('node:worker_threads'); const w = new Worker(new URL('./paint.mjs', import.meta.url), {workerData: {homePaint: opt}, execArgv: []}); w.unref(); send = m => w.postMessage(m); w.on('message', r => painted(r));
    w.on('error', e => { console.log('[home] the painter stopped, painting in place:', e.message); inPlace(); for (const f of CALLS.values()) f({}); CALLS.clear(); }); } catch { inPlace(); } }
const CALLS = new Map(); let callN = 0;
const ask = job => new Promise(res => { const key = '#' + ++callN; CALLS.set(key, res); send({...job, key}); });
function painted(r) { const f = CALLS.get(r.key); CALLS.delete(r.key); if (f) f(r); }
// A PICTURE of a game or an asset, ready to draw: every one a page has is asked for as the page is made, the ones in view first, and the page is drawn once when they are all here. So a
// page comes up whole and scrolling meets pictures that are already there (23 Dec: pictures filling in one after another are distracting). The last 140 are kept.
const PICS = new Map(); let left = 0, wantDraw = false;
function pic(k, job) { let p = PICS.get(k); if (p) { PICS.delete(k); PICS.set(k, p); return p.c; } PICS.set(k, p = {c: null}); left++; const mine = inView.n > 0 && inView.n--;
  (async () => { try { const j = await job(), r = j && await ask(j); if (r && r.buf) { const [c, x] = canvas2d(r.w, r.h); x.putImageData(new ImageData(new Uint8ClampedArray(r.buf.buffer, r.buf.byteOffset, r.buf.byteLength), r.w, r.h), 0, 0); p.c = c; wantDraw = true; } else if (r && r.error) console.log('[home] picture', k, r.error); } catch {} })()   // i18n-ok
    .then(() => { left--; if (mine && !--inView.left) inView.here(); if (!left) { settled.splice(0).forEach(f => f()); if (wantDraw) { wantDraw = false; draw(); } } });
  if (PICS.size > 140) { const o = PICS.keys().next().value; PICS.delete(o); } return null; }
const settled = [];
// SMALL PICTURES OF PHOTOS (24 Dec 2026): only for the tiles on the screen and the two screens either side, never for the whole list. One kept from before is shown at once; one that has to be made waits until no button has been pressed for
// 400 ms, and they are made one at a time on the painter's thread, the ones nearest the chosen one first. The page is drawn when all of those are there, or every 1.5 s while they come. The last 40 are held, about 5 MB
const SMALLS = new Map(), HOLD = 40; let making = false, smallT = 0, drewAt = 0, asked = 0;
const canvasOf = r => { const [c, x] = canvas2d(r.w, r.h); x.putImageData(new ImageData(new Uint8ClampedArray(r.buf.buffer, r.buf.byteOffset, r.buf.byteLength), r.w, r.h), 0, 0); return c; };
function smallPic(f) { const k = f.path + '|' + f.mtime + '|' + f.size; let p = SMALLS.get(k); if (p) { SMALLS.delete(k); SMALLS.set(k, p); p.want = now(); if (p.wait) makeSmall(); return p.c; } SMALLS.set(k, p = {c: null, f, want: now(), wait: false}); if (SMALLS.size > HOLD) SMALLS.delete(SMALLS.keys().next().value);
  const [w, h] = tileSize(); asked++; ask({k: 'small', f: {path: f.path, size: f.size, mtime: f.mtime}, w, h}).then(r => { asked--; if (r.buf) p.c = canvasOf(r); else if (r.ask) p.wait = true; else if (r.error) console.log('[home] photo', r.error); if (!asked) draw(); makeSmall(); }); return null; }   // i18n-ok
function makeSmall() { if (making || smallT) return; smallT = setTimeout(async () => { smallT = 0; const l = [...SMALLS.values()].filter(p => p.wait); const v = VIEWS.photos; if (!l.length || mode !== 'home' || !drawable() || !v || top() !== v.page) return; if (now() - RUN.last < 400) return makeSmall(); const at = v.items.findIndex(f => 'm:' + f.path === ui.chosen), far = p => Math.abs(v.items.indexOf(p.f) - Math.max(0, at)), p = l.reduce((a, b) => far(b) < far(a) ? b : a); making = true; p.wait = false; const [w, h] = tileSize(), t = now();
    const r = await ask({k: 'small', f: {path: p.f.path, size: p.f.size, mtime: p.f.mtime}, w, h, make: true}); making = false; if (r.buf) p.c = canvasOf(r); if (r.error) console.log('[home] photo', r.error); console.log('[home] small picture: ' + Math.round(now() - t) + ' ms' + (r.buf ? '' : ', none')); const more = [...SMALLS.values()].some(p => p.wait); if (!more || now() - drewAt > 1500) { drewAt = now(); draw(); } if (more) makeSmall(); }, 60); }   // i18n-ok
// the start waits for the pictures a person sees first (the featured one and two rows of tiles), not for the ones under them
const inView = {n: 0, left: 0, here: () => {}}, firstPics = n => { inView.n = inView.left = n; return ms => new Promise(res => { inView.left -= inView.n; inView.n = 0; if (inView.left <= 0) return res(); inView.here = res; setTimeout(res, ms); }); };
const tileSize = () => { const z = ui.size, n = Math.max(2, Math.floor((z.cw + z.gap) / (230 + z.gap))), w = (z.cw - z.gap * (n - 1)) / n; return [Math.round(w * z.px), Math.round(w * z.ratio * z.px)]; };
const gamePic = g => pic('g|' + g.id, () => { const [w, h] = tileSize(); return {k: 'pic', id: g.id, name: g.name, w, h}; });
const widePic = (g, h) => pic('w|' + g.id + '|' + h, () => ({k: 'pic', id: g.id, name: g.name, w: Math.round(ui.size.cw * ui.size.px), h: Math.round(h * ui.size.px), wide: true, mark: false}));
// ---------- kept state (this menu's own storage file) ----------
const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem('ultra.' + k) || 'null'); localStorage.setItem('ultra.' + k, JSON.stringify(v)); } catch { return null; } };
const stats = store('stats') || {}; if (stats.demo && !stats.duskwing) { stats.duskwing = stats.demo; delete stats.demo; store('stats', stats); }   // (13 Dec: DUSKWING's one ID)
// THE FIRST START (16 Dec): language, then Wi-Fi, then a short "You're all set" into the home; once, skippable. A console that
// has already run the menu (it has seen games or kept prefs) never shows it. ?welcome=1 shows it, ?welcome=0 never (pictures, tests).
// (0.3.2) a card made with the desktop app carried its own setup (BOOT/r36-setup.json, applied by r36-setup-import before the menu):
// no questions on the console then
const SETUP_FROM_CARD = await (async () => { try { const f = await import('node:fs'), m = process.env.R36_SETUP_MARK || '/var/lib/r36/setup-from-card.json'; if (!f.existsSync(m)) return false; try { if (JSON.parse(f.readFileSync(m, 'utf8')).ask === true) return false; } catch {} return true; } catch { return false; } })();   /* (20 Dec 2026: "ask": the app set the time and the language only; the questions are still asked) */
// THE STORAGE CHECK (22 Dec 2026, joined from the 21 Dec Home work): one answer for "where is the games drive". null: it is there
// (or this is not a console). 'driveaway': usb-drive.sh marked it as given to a computer; the mark is written before the drive is
// handed over, so it says "given", never "mounted there". 'drive': not mounted and not given. Mounts that cannot be read count as 'drive'.
const fsMod = await import('node:fs').catch(() => null);
function driveProblem(fs) {
  try {
    if (!fs?.existsSync('/etc/r36/version')) return null;
    if (/^\S+ \/games /m.test(fs.readFileSync('/proc/mounts', 'utf8'))) return null;
    return fs.existsSync('/run/r36-usb-drive') ? 'driveaway' : 'drive';
  } catch { return 'drive'; }
}
// With the drive away the menu reads its second save place, which has no prefs: that is hidden saves, not a first use. No questions then,
// so setup is never marked done from the wrong place.
// Questions begun and not finished (another language starts the menu again; the power went) go on where they were: by then the list of games seen is saved, which alone means a menu in use.
// A CARD MADE FOR A CHILD (24 Dec 2026): /etc/r36/first-start-kids says so. Its first start does not ask who plays: it turns Kid mode on by itself, as choosing Kids would, and a parent changes it in Settings. The other questions are asked. A card without the file is as it was
const KIDFIRST = (() => { try { return !!fsMod && fsMod.existsSync(process.env.R36_KIDS_FIRST || '/etc/r36/first-start-kids'); } catch { return false; } })();
const FIRSTRUN = Q.get('welcome') ? Q.get('welcome') !== '0' : !store('welcomed') && (store('firstrun') != null || (!store('seen') && !store('prefs'))) && (!KID || KIDFIRST) && !SETUP_FROM_CARD && !driveProblem(fsMod);
const prefs = Object.assign({sound: true, dim: true}, store('prefs') || {});
if (Q.get('fake')) { const n = Date.now(); Object.assign(stats, {strike: {secs: 17940, last: n - 9e4, runs: 22}, dustline: {secs: 8040, last: n - 72e6, runs: 14}, blackline: {secs: 15660, last: n - 15e5 - 9e6, runs: 31}, demo: {secs: 420, last: n - 5184e5, runs: 2}}); prefs.fav = ['last-fare', 'golf']; }
const takeRun = () => { const r = store('run'); if (!r || !r.id) return null; const secs = Math.max(0, Math.min(21600, (Date.now() - r.at) / 1000)), s = stats[r.id] || (stats[r.id] = {secs: 0, last: 0, runs: 0});
  s.secs += secs; s.last = Date.now(); s.runs = (s.runs || 0) + 1; store('run', null); store('stats', stats); return {id: r.id, secs}; };
let back = takeRun();
const seenIds = store('seen');
const savePrefs = () => store('prefs', prefs);
const menuOn = () => globalThis.ultraSettings && ultraSettings.get ? ultraSettings.get('sound.menu') !== false : prefs.sound;   // (16 Dec: one switch, Settings > Sound > Menu sounds)
const {SND, play} = menuSound(menuOn);   // (one set of sounds for the menu and the Store: sound.mjs)
// ---------- types: types.json is the one table; a game not in it is sorted by its genre words ----------
const readJson = async (u, d) => { try { const r = await fetch(u); return r.ok ? await r.json() : d; } catch { return d; } };
const [TYPES, PACK] = await Promise.all([readJson('types.json', {types: {arcade: ['Games', '#8d949b']}, games: {}}), readJson('pack/index.json', {})]);   /* (both at once: boot speed, 18 Dec) */
const CAT = Object.fromEntries(Object.entries(TYPES.types).map(([k, [name, color]]) => [k, {k, name: tr(name), color}])), CATS = Object.keys(CAT), MULTI = new Set(['dustline', 'strike', 'bumper-park', 'glam', 'glam-online']);
const GENRE = [[/race|racing|rally|kart|moto/i, 'racing'], [/driv|open.?world|city|taxi|truck|drift/i, 'driving'], [/golf|sport|ball|tennis|skat|surf|bmx|cricket/i, 'sports'], [/flight|flying|glid|aerial|helicopter/i, 'flying'], [/shoot|fps|action|combat|fight|military|war|rogue/i, 'action'],
  [/puzzle|tactic|strategy|defence|maze|word/i, 'puzzle'], [/adventure|story|explor|rpg|quest|island|fishing|platform/i, 'adventure'], [/farm|build|creat|cozy/i, 'build'], [/toddler|kid|dress|family/i, 'kids'], [/arcade|casual|pinball|runner|rhythm/i, 'arcade']];
const typeOf = g => { const t = (TYPES.games[g.id] || [])[0]; if (t && CAT[t]) return t; for (const [re, k] of GENRE) if (CAT[k] && re.test((g.genre || '') + ' ' + (g.tagline || ''))) return k; return CAT.arcade ? 'arcade' : CATS[0]; };
const catsOf = g => { const out = [typeOf(g)]; if (CAT.multi && (MULTI.has(g.id) || (g.multiplayer && g.multiplayer.max > 1))) out.push('multi'); return out; };
const lineOf = g => g.tagline || (TYPES.games[g.id] || [])[1] || (PACK[g.id] || {}).line || g.description || '';
const aboutOf = g => (g.updated ? tr('Updated: ') + (g.updated.notes && g.updated.notes !== 'Update' ? g.updated.notes : tr('version ') + g.updated.to) + '. ' : '') + ([g.description, (PACK[g.id] || {}).about].find(t => t && t !== g.tagline) || lineOf(g));
const kidSafe = g => g.sys || g.kidSafe === true || (!/mature|teen/i.test(g.rating || '') && !g.cats.includes('action') && g.kidSafe !== false);
// ---------- the games ----------
const hue = id => { let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % 360; };
const ago = ms => { const m = ms / 6e4; return m < 2 ? tr('just now') : m < 60 ? Math.round(m) + tr(' min ago') : m < 1440 ? Math.round(m / 60) + tr(' h ago') : Math.round(m / 1440) === 1 ? 'yesterday' : Math.round(m / 1440) + tr(' days ago'); };
const dur = s => s < 60 ? tr('<1 min') : s < 3600 ? Math.round(s / 60) + ' min' : Math.floor(s / 3600) + ' h' + (s % 3600 >= 60 ? ' ' + Math.floor(s % 3600 / 60) + ' min' : '');
const MB = n => !n ? '' : n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + ' MB';
const BROWSER = [{id: 'glam', name: tr('GLAM TO SLAM'), tagline: tr('Dress up and walk the town'), url: '/glam/', color: '#e0559b', kidSafe: true}];   // (plays only in the browser kiosk)
const demoLocked = id => !!(globalThis.ultraDemo && ultraDemo.locked && ultraDemo.locked(id));   // (shop demo, settings/demo.mjs: Settings says Ask staff)
let ALL = [], storeSt = null, ready = false, mode = 'home', sheet = null, go = null;
const byId = id => ALL.find(g => g.id === id) || ALL.find(g => key(g) === id);
const played = g => stats[key(g)] && stats[key(g)].last ? stats[key(g)] : null;
const sizeOf = g => g.size || (storeSt && (storeSt.games || []).find(s => s.id === g.id) || {}).size || 0;
// (which button and which words: model.mjs, one place. A list with no way to add over the internet, a console with no Wi-Fi, still keeps the press: it waits for the computer)
const pressOf = g => press0(g, {kid: KID}), ONLINE = () => net.wifi === null || !(storeSt && storeSt.online === false), wordsOf = l => l.map(w => tr(w)).join(''), SYNCW = g => g.sync || g.removing ? wordsOf(stands(Object.assign({}, g, {pct: 0}), {kid: KID, online: ONLINE(), mb: MB})) : '', WHYW = g => wordsOf(stands(g, {kid: KID, online: ONLINE(), mb: MB}));
const MINEW = {in_progress: () => tr('In progress'), passed: () => tr('Passed check'), published: () => tr('Published')};
const sysReady = () => !!(storeSt && storeSt.sys && storeSt.sys.staged && storeSt.systemUpdate);
const STOREG = new Map(), MINEG = {};
const kidOk = g => !KID || g.kidSafe === true || /everyone/i.test(g.rating || '');
const storeGame = s => { let g = byId(s.id); if (!g) { g = STOREG.get(s.id) || prepGame(Object.assign({}, s)); STOREG.set(s.id, Object.assign(g, s, {name: title(s.name), storeOnly: !s.installed})); g.cats = catsOf(g); } if (g.id === s.id) g.update = !!s.update; g.size = s.size || g.size; g.plays = +s.plays || 0; if (Array.isArray(s.devices)) g.devices = s.devices.filter(d => ['pc', 'phone', 'tv', 'devices'].includes(d)); return g; };
// (the newest game the Store has, kept for a day with no network: it leads the New row until it is played)
let LATEST = store('latest'), LOGGED = '';
const firstAt = s => Date.parse(s.first || s.published || '') || 0;
function latestGame() { const sg = storeSt ? (storeSt.games || []).filter(g => !g.gone && !g.needsSystem && g.channel !== 'pulled' && firstAt(g)) : [];
  if (sg.length) { const s = sg.reduce((a, b) => firstAt(b) > firstAt(a) ? b : a), k = {id: s.id, name: s.name, tagline: s.tagline, genre: s.genre, color: s.color, rating: s.rating, kidSafe: s.kidSafe, art: s.art, published: s.published, first: s.first};
    if (!LATEST || LATEST.id !== k.id) { LATEST = k; store('latest', k); } }
  if (!LATEST || !kidOk(LATEST) || (KID && !byId(LATEST.id))) return null;   /* (a child adds nothing: a game that is not here is not offered) */
  const s = storeSt && (storeSt.games || []).find(g => g.id === LATEST.id), g = storeGame(s || Object.assign({}, LATEST, {installed: byId(LATEST.id) ? 1 : null})); for (const o of [...ALL, ...STOREG.values()]) o.latest = false; g.latest = !played(g);
  if (g.id !== LOGGED) console.log('[home] newest game tile: ' + (LOGGED = g.id) + (g.latest ? ' NEW' : '')); return g; }   // i18n-ok
// every game this console can show: the ones on it (always, whatever the online list says), your own and the ones shared with you, and what the online list has for it
function gamesHere() { const here = ALL.filter(g => !g.sys && (!KID || kidSafe(g))), set = new Set(here), add = g => { if (g && !set.has(g)) { set.add(g); here.push(g); } }; for (const g of here) { g.mineState = ''; g.sharedBy = ''; g.mine = !!g.mine || /^my-/.test(g.id) && !g.builtin; }
  if (LINKED()) { for (const m of MINE) { const g = byId(m.id) || MINEG[m.id] || (MINEG[m.id] = prepGame({id: m.id, name: title(m.name || m.id), noplay: true, tagline: tr('Your game. Syncing when it is ready')})); Object.assign(g, {mine: true, mineState: m.state, visibility: m.visibility || '', passed: m.state === 'passed' || m.state === 'published' || !!m.passed}); add(g); }
    for (const m of SHARED) { const g = byId(m.id) || MINEG[m.id] || (MINEG[m.id] = prepGame({id: m.id, name: title(m.name || m.id), noplay: true})); g.sharedBy = m.from || tr('a friend'); add(g); } }
  if (!SHELF) { if (storeSt) for (const s of storeSt.games || []) if (!s.gone && !s.needsSystem && s.channel !== 'pulled') { const g = storeGame(s); if (!KID || (!g.storeOnly && kidOk(s))) add(g); } add(latestGame()); } return here; }
// ---------- the screens ----------
const textSize = () => globalThis.ultraSettings && ultraSettings.textScale ? ultraSettings.textScale() : 1;
const kitSound = k => play(k === 'move' ? SND.move[2 + (Math.random() * 4 | 0)] : k === 'edge' ? SND.edge : k === 'back' ? SND.close : SND.open);
const ui = createLook({id: 'home', keys: false, handheld: true, text: textSize, sound: kitSound}), LOGO = {x: 18, y: 52, h: SHORT ? 38 : 42};   // (LOGO: where the handheld stands, for the power-on picture to fly to)
let covered = false, place = 'games', stack = [], q = '', logoOff = false, veiled = false, embed = '';
const sys = () => globalThis.ultraSystem || null, setg = () => globalThis.ultraSettings || null, linkNow = () => sys() && sys().link ? sys().link() : null;
// top right, on the title's row of every page and of Settings (23 Dec): the clock, Wi-Fi, the heat and the battery. The title gives way, then the clock; the battery and the heat never
const logoKey = () => { const w = sys() && sys().wifi ? sys().wifi() : null, b = sys() && sys().battery ? sys().battery() : null, l = linkNow(); return [clock12(new Date()), w && w.st, w && w.bars, b && b.battery, b && b.state, l && l.trusted, sys() && sys().warmth ? sys().warmth() : null, logoOff].join(); };
const logo = (x, z) => { Object.assign(LOGO, {y: z.titleY}); if (!logoOff) drawAppLogo(x, LOGO.x, z.titleY, LOGO.h, z.side - LOGO.x - LOGO.h - 14); };
const TITLE_MIN = 150, bar = (x, z, right, midY) => { if (!(sys() && sys().statusBar)) return null; const k = SHORT ? .84 : .92, at = (c, clock) => sys().statusBar(c, right, midY, k, LOOK.colour.text, false, clock); return at(x, at(BARX, true) - z.x >= TITLE_MIN); };   /* (measured first: with a computer, a card and 12:59 the clock may not fit) */
const kitPlaces = () => { const l = places(placesFor(KID)).map(p => ({id: p.id, icon: p.icon, label: p.label})); if (sysReady()) l[l.length - 1].dot = true; return l; };
const LINKED = () => !!(storeSt && storeSt.signedIn);
const say = (t, ms = 3600) => { if (setg() && setg().isOpen && setg().isOpen()) sys() && sys().toast ? sys().toast(t, null, ms) : 0; else ui.say(t, ms); };
const tile = g => { const s = played(g), sync = SYNCW(g); return {kind: 'tile', id: 'g:' + g.id, g, label: g.name, mine: !!g.mine, devices: g.devices || ['devices'], sub: g.removing ? tr('Removed') : sync || (g.mineState && MINEW[g.mineState] ? MINEW[g.mineState]() : g.sharedBy ? tr('From ') + g.sharedBy : (CAT[(g.cats || [])[0]] || {}).name || ''),
  badge: g.sync || g.removing ? '' : g.update ? tr('Update') : (g.isNew || g.latest) && !s ? tr('New') : g.updated ? tr('Updated') : '', ...(g.sync === 'syncing' ? {pct: Math.max(20, Math.ceil((+g.pct || 0) / 20) * 20)} : {}), get image() { return gamePic(g); }, act: () => press(g), does: tr(WORDS[pressOf(g)] || 'Details'), more: () => open(gamePage(g)), moreDoes: tr('Details')}; };
const ABOUT_BL = () => tr('Drift a rear-wheel-drive car round a mountain park. Roam free, link slides for a score, or go online with up to eight drivers.');
const feature = g => ({...tile(g), kind: 'feature', sub: (CAT[(g.cats || [])[0]] || {}).name || '', about: key(g) === 'blackline' ? ABOUT_BL() : lineOf(g), button: tr(WORDS[pressOf(g)]) || SYNCW(g), get image() { const z = ui.size; return widePic(g, z.H < 600 ? 226 : Math.min(z.H * .37, 320)); }});
const KINDS = () => Object.values(CAT).filter(c => c.k !== 'multi' && !(KID && c.k === 'action')).map(c => [c.k, c.name]);
const words = g => [g.name, g.genre, lineOf(g), (CAT[(g.cats || [])[0]] || {}).name, g.mine ? tr('My games') : ''].join(' ');
const searchBox = (label, on) => ({label, value: q, on: t => { q = String(t || '').trim(); show({fresh: true, focus: 'content'}); }});
let SIG = '';
const MINE_FIRST = 6, myGames = () => ({title: tr('My games'), rows: gamesHere().filter(g => g.mine).map(tile)});   // (more of them than this: the rest are one press away, so Keep playing is never far down)
const ROOT = {
  games: () => { const l = gamesHere(), f = q ? find(l, q, words) : null, rows = []; if (f) rows.push(...(f.length ? f.map(tile) : [{kind: 'text', label: tr('No games for "') + q + '"'}]), {id: 'all', label: tr('Show all games'), act: () => { q = ''; draw(); }});
    else for (const s of shelves(l, {stats, kinds: KINDS(), shelf: !!SHELF})) if (s.feature) rows.push(feature(s.feature)); else { const all = s.title === 'My games' && s.games.length > MINE_FIRST; rows.push({kind: 'head', label: tr(s.title)}, ...(all ? s.games.slice(0, MINE_FIRST) : s.games).map(tile), ...(all ? [{id: 'mine', icon: 'games', label: tr('All my games'), right: String(s.games.length), act: () => open(myGames)}] : [])); }
    const sig = rows.filter(r => r.kind === 'head').map(r => r.label).join(' | '); if (sig !== SIG) console.log('[home] rows: ' + (SIG = sig));   // i18n-ok
    return {title: tr('Games'), search: l.length > 6 || q ? searchBox(tr('Search games')) : null, rows, onBack: q ? () => { q = ''; draw(); } : null}; },
  get movies() { return mediaView('movies').page; }, get music() { return mediaView('music').page; }, get photos() { return mediaView('photos').page; },
  friends: () => { const multi = gamesHere().filter(g => isMulti(g) && pressOf(g) === 'play'), tog = ALL.find(g => g.id === 'together'), iv = (PEOPLE.invites || [])[0]; return {title: tr('Friends'), rows: [...(iv ? [{id: 'invite', label: iv.name, sub: (byId(iv.game) || {name: iv.game}).name, button: iv.kind === 'share' ? tr('Add') : tr('Join'), act: () => takeInvite(iv)}] : []),
      ...(tog ? [{kind: 'main', id: 'online', label: tr('Play online'), act: () => launch(tog)}] : []), ...(PEOPLE.people.length ? [{kind: 'head', label: tr('Played with')}, ...PEOPLE.people.map(p => ({id: 'p:' + p.device, label: p.name, sub: p.at ? tr('Last played ') + ago(Date.now() - p.at) : '', right: p.nearby ? tr('Nearby') : tr('Online'), rightColour: 'on', act: () => open(() => ({title: p.name, rows: multi.length ? multi.map(g => ({...tile(g), does: tr('Play'), act: () => playWith(g, p)})) : [{kind: 'text', label: tr('No game here plays together yet')}]}))}))]
        : [{kind: 'text', label: tr('People you play with show here, so you can play again with one press.')}])]}; },
  devices: () => { const l = linkNow(), has = p => setg() && setg().open ? {id: p[0], icon: p[1], label: p[2], right: p[3] || '', rightColour: 'muted', act: () => openSettings(p[0])} : null, free = setg() && setg().free ? setg().free() : ''; return {title: tr('My devices'), rows: [has(['storage', 'devices', tr('This R36'), free]), has(['computers', 'pc', tr('Computers'), l ? (l.trusted ? tr('Connected') : tr('Not trusted yet')) : '']),
      MED ? {id: 'external', icon: 'devices', label: tr('External storage'), act: () => openMedia('external')} : null, MODELS && !KID && byId('studio') ? {id: 'studio', icon: 'assets', label: tr('Change a model'), sub: tr('Colours, parts and size'), act: () => launch(byId('studio'))} : null].filter(Boolean)}; },
  // (a child's console: these pages are behind the parent PIN, asked when the row is pressed, never by walking past)
  account: () => ({title: tr('Account'), rows: []}), settings: () => ({title: tr('Settings'), rows: [{kind: 'main', id: 'open', label: tr('Open Settings'), act: () => openSettings('main')}, {kind: 'text', label: tr('A parent PIN is asked first.')}]})};
const top = () => stack[stack.length - 1];
let kept = [];   // (the chosen row of each page under this one)
function open(page) { kept.push(ui.chosen); stack.push(page); show({fresh: true}); const p = ui.data || {}; console.log('[home] page ' + p.title + ': ' + (p.rows || []).map(r => r.id).filter(Boolean).join(' | ')); }   // i18n-ok
function back1() { if (stack.length < 2) return false; const was = stack.pop(); if (was.leave) was.leave(); show({fresh: true, row: kept.pop() ?? null}); return true; }
const drawable = () => ready && !HIDE && !veiled && !covered && !embed && mode !== 'photo';
/** the page again: new words, the same row chosen */
function draw() { if (!drawable()) return; if (mode === 'welcome') drawWelcome(); else if (mode === 'home') show(); else ui.redraw(); }
function show(o = {}) { if (!drawable() || !stack.length) return; const p = top()(); if (stack.length > 1) p.onBack = () => { play(SND.close); back1(); }; if (!p.onBack && SHELF) p.onBack = () => { play(SND.close); fetch(L8082 + '/start?game=_back').catch(() => {}); };
  if (!ui.shown) ui.show(shown()); ui.page(p, stack.length > 1 && o.fresh ? {focus: 'content', ...o} : o); kick(); }
const shown = () => ({places: mode === 'welcome' || SHELF ? [] : kitPlaces(), place, logo, logoKey, status: mode === 'welcome' || SHELF ? null : bar, onPlace: id => openPlace(id, true), onBack: null, onStart: () => { if (mode !== 'home') return; q = ''; openPlace('games'); }, onSelect: () => searchNow(), onX: o => { if (o && o.more) o.more(); else play(SND.edge); }});
/** a place: walked past in the list (side: the buttons stay there) or asked for by something on a page */
function openPlace(id, side = false) { if (setg() && ['account', 'settings'].includes(id) && demoLocked('ultra-settings')) return ultraDemo.askStaff(); place = id; stack = [ROOT[id] || ROOT.games]; kept = []; mode = 'home'; q = ''; console.log('[home] place: ' + id);   // i18n-ok
  if (VIEWS[id]) enterMedia(VIEWS[id], side);
  if ((id === 'account' || (id === 'settings' && !KID)) && setg() && setg().open) return openSettings(id === 'account' ? 'account' : 'main', side); const was = embed; embed = ''; ui.show({...shown(), focus: side ? 'places' : 'content'}); show({fresh: true, focus: side ? 'places' : 'content'}); ui.now(); if (was) setg().close(); if (id === 'games' || id === 'friends') refreshStore(); if (id === 'devices') askModels(); }
// Account, Settings, Storage and the rest: the Settings program's own pages with the places beside them. It takes the buttons while it is up
function openSettings(page, side = false) { if (demoLocked('ultra-settings')) return ultraDemo.askStaff(); const root = page === 'main' || page === 'account', had = embed, mine = embed = page + ':' + ++callN; console.log('[home] settings page: ' + page);   // i18n-ok
  if (had) setg().close();   /* (the new name first: the old one's onClose then knows it was only changed) */
  setg().open(page, {places: SHELF ? [] : kitPlaces(), place, logo, logoKey, status: SHELF ? null : bar, focus: side ? 'places' : 'content', sound: kitSound, onPlace: id => openPlace(id, true), onStart: () => openPlace('games'), back: root ? null : () => { setg().close(); }, onOpen: () => { ui.hide(); kick(); },
    onClose: () => { if (embed !== mine) return; embed = ''; if (KID || !['account', 'settings'].includes(place)) { if (VIEWS[place]) enterMedia(VIEWS[place]); ui.show(shown()); show(); ui.now(); } else openPlace('games'); }, onRefused: () => { if (embed === mine) { embed = ''; draw(); } }}); }
function searchNow() { if (mode !== 'home' || KID && place !== 'games') return; if (place !== 'games') openPlace('games'); while (stack.length > 1) back1(); if (!ui.data.search) return play(SND.edge); ui.page(ui.data, {focus: 'content', row: 'search'}); ui.key('a'); }
// ---------- one press on a game ----------
function press(g) { const p = pressOf(g); if (p === 'play') return launch(g); if (p === 'add') return add(g, true); if (p === 'room') return openSettings('storage'); if (p === 'mine') return openMine(g); if (p === 'retry') return retry(g); open(gamePage(g)); }
/** it did not finish: again now, at the front. One that the console brings in with its library starts with the next look at the account, which is also now */
async function retry(g) { play(SND.go); let e = null; try { e = await (await fetch(L8083 + '/store/mygames?id=' + encodeURIComponent(g.id) + '&open=1')).json(); if (!e || e.phase === 'none') await fetch(L8083 + '/store/sync-now'); } catch { return say(tr('The store is not answering')); } g.sync = 'waiting'; draw(); say(tr('Trying again')); }
/** Add: the pills run on its picture; when it is here and the player has not gone elsewhere, it starts */
async function add(g, then = false) { if (net.wifi === null) return addLater(g); if (storeSt && storeSt.online === false) { play(SND.edge); return say(plainLine('net')); } g.sync = 'syncing'; g.pct = 0; draw();
  try { await fetch(L8083 + '/store/install?id=' + encodeURIComponent(g.id)); } catch { g.sync = null; draw(); return say(tr('The store is not answering')); } play(SND.go); const at = [place, stack.length, ui.chosen].join('|'); watchJob(g, () => { const n = byId(g.id); if (then && n && mode === 'home' && !embed && [place, stack.length, ui.chosen].join('|') === at) launch(n); else say(g.name + tr(' is ready')); }); }
async function update(g) { if (storeSt && storeSt.online === false) { play(SND.edge); return say(plainLine('net')); } try { await fetch(L8083 + '/store/update?id=' + encodeURIComponent(g.id)); } catch { return say(tr('The store is not answering')); } g.sync = 'syncing'; g.pct = 0; play(SND.go); draw(); watchJob(g, () => say(g.name + tr(' is ready'))); }
function watchJob(g, done) { const step = async () => { let j = {}; try { j = await (await fetch(L8083 + '/store/job')).json(); } catch {} const on = JOBON.includes(j.phase); g.sync = on ? 'syncing' : null; g.pct = j.pct ?? g.pct;
    if (on) { draw(); return setTimeout(step, 700); } if (j.error) console.log('[home] stopped ' + g.id + ' (' + (j.why || 'retry') + '): ' + j.error);   /* (the raw one, for the report) */
    if (j.why === 'space') { g.sync = 'full'; g.need = +j.need || 0; draw(); return; } await refreshAll(); if (j.error) say(g.name + ': ' + plainLine(j.why)); else if (done) done(); }; setTimeout(step, 400); }
// (your own game on its way, ultra_mygames.mjs: opened, it goes first; its picture shows how far it is)
function openMine(g) { play(SND.go); const step = async first => { let e = null; try { e = await (await fetch(L8083 + '/store/mygames?id=' + encodeURIComponent(g.id) + (first ? '&open=1' : ''))).json(); } catch {} if (!e) return say(tr('The store is not answering')); if (e.phase === 'full') return problemCard('full', g);
    if (e.phase === 'ready' || e.phase === 'none') { g.sync = null; await refreshAll(); return e.phase === 'ready' ? say(g.name + tr(' is ready')) : say(tr('Not ready to play yet')); } if (e.phase === 'error') { g.sync = null; draw(); console.log('[home] stopped ' + g.id + ': ' + (e.error || '')); return say(g.name + ': ' + plainLine(e.why)); }
    g.sync = 'syncing'; g.pct = e.pct || 0; draw(); setTimeout(() => step(false), 700); }; step(true); }
// ---------- a game's one page ----------
const VIS = [['private', () => tr('Private')], ['friends', () => tr('Friends')], ['link', () => tr('Link')], ['store', () => tr('Everyone')]], visWord = g => { const v = VIS.find(x => x[0] === g.visibility); return v ? v[1]() : ''; };   /* (read only: who can see a game is changed on r36sgames.com or in the R36 Games app; '' when the site has not said) */
const isMulti = g => !!(g.multiplayer || g.online || ['blackline', 'glam', 'glam-online', 'strike'].includes(key(g)));
const removable = g => !g.sys && (WANTED.some(w => w.id === g.id) || (storeSt && (storeSt.games || []).some(s => s.id === g.id && s.installed && !s.gone)));
const SITE = here.replace(/\/[^/]*$/, ''), CFG = new Map(), cfgOf = id => { if (!CFG.has(id)) { let c = null; try { c = JSON.parse(fsMod.readFileSync(SITE + '/' + id + '/ultra-game.json', 'utf8')); } catch {} CFG.set(id, c); } return CFG.get(id); };
const controlsOf = g => { const c = g.controls || (cfgOf(g.id) || {}).controls, l = Array.isArray(c) ? c.filter(r => Array.isArray(r) && r[0] && r[1]).slice(0, 10) : []; return l.length ? l.map(r => [String(r[0]), String(r[1])]) : typeof c === 'string' && c || (PACK[g.id] || {}).pad || ''; };
// (24 Dec 2026: a game put on from a computer that says nothing of the memory it needs and was never measured: said on its page, never passed off as checked. One that came with the system or from the Store was)
const FITS = await import('../../ultra_fits.mjs').catch(() => null);
const unchecked = g => { if (g.sys || !FITS || !fsMod) return false; const rd = f => { try { return JSON.parse(fsMod.readFileSync(SITE + '/' + g.id + '/' + f, 'utf8')); } catch { return null; } }, d = rd('.from-my-drive.json'), s = rd('.ultra-store.json'); return !!((d && !d.checked) || (s && (s.from === 'mine' || s.from === 'share'))) && !FITS.fits({...(cfgOf(g.id) || {}), id: g.id}).known; };
const useOther = (id, on) => { if (!one) return; one.useAdded(STATEDIR(), id, on); console.log('[home] ' + id + (on ? ' takes the tile again' : ' set aside: the built-in version is back')); return loadList().then(draw); };   // i18n-ok
function gamePage(g0) { return () => { const g = byId(g0.id) || g0, s = played(g), sg = storeSt && (storeSt.games || []).find(x => x.id === g.id), h = SHORT ? 150 : 200, ROW = {
    play: () => ({kind: 'main', id: 'play', label: tr('Play'), act: () => launch(g)}), add: () => ({kind: 'main', id: 'play', label: tr('Add and play'), act: () => add(g, true)}), mine: () => ({kind: 'main', id: 'play', label: tr('Get it now'), act: () => openMine(g)}), room: () => ({kind: 'main', id: 'play', label: tr('Make room'), act: () => openSettings('storage')}), retry: () => ({kind: 'main', id: 'play', label: tr('Retry'), act: () => retry(g)}),
    cancel: () => ({id: 'cancel', label: tr('Cancel'), act: async () => { try { await fetch(L8083 + '/store/unwant?id=' + encodeURIComponent(g.id)); } catch { return say(tr('The store is not answering')); } back1(); await refreshAll(); }}),
    update: () => ({id: 'update', label: tr('Update'), right: g.size ? MB(g.size) : '', act: () => update(g)}), playWith: () => ({id: 'with', label: tr('Play with'), right: PEOPLE.people.length ? String(PEOPLE.people.length) : '', act: () => open(withPage(g))}),
    builtin: () => ({id: 'builtin', label: tr('Go back to the built-in version'), right: g.builtinVersion || '', rightColour: 'muted', act: () => { back1(); useOther(g.id, false).then(() => say(tr('The built-in version is back. Your save is the same.'))); }}), added: () => ({id: 'builtin', label: tr('Use the newer version'), act: () => { back1(); useOther(g.setAside, true); }}),
    ask: () => ({id: 'ask', label: tr('Share'), sub: tr('A parent is asked first'), act: () => open(askPage(g))}), share: () => ({id: 'share', label: tr('Share over the cable'), act: () => shareCable(g)}),
    undo: () => ({id: 'undo', label: tr('Undo remove'), act: () => undoAccount(g)}), remove: () => ({id: 'remove', label: tr('Remove'), act: () => { back1(); removeLater(g); }})};
  const c = controlsOf(g), ver = g.versionHere || (sg && (sg.installed || sg.version)) || g.version || (cfgOf(g.id) || {}).version || '', im = widePic(g, h), rows = acts(g, {kid: KID, online: ONLINE(), linked: LINKED(), cable: !!CABLE, multi: isMulti(g), removable: removable(g), undo: !!RMV[g.id]}).map(k => ROW[k]());
  if (sg && sg.installed && LINKED() && !KID) rows.push({id: 'backup', label: tr('Back up save'), act: () => saveDoor(g, 'backup')}, {id: 'restore', label: tr('Restore save'), act: () => saveDoor(g, 'restore')});
  const text = aboutOf(g) || ''; return {title: g.name, hole: h, artKey: g.id + (im ? 1 : 0), art: (x, b) => { if (im) x.drawImage(im, b.x, b.y, b.w, b.h); }, rows: [...(WHYW(g) ? [{kind: 'text', label: WHYW(g)}] : []), ...rows, ...(text ? [{kind: 'text', label: key(g) === 'blackline' && !g.updated ? ABOUT_BL() : text}] : []),
    {kind: 'head', label: tr('Controls')}, ...controlRows(c).map(([k, t], i) => k ? {info: true, id: 'c:' + i, label: k, right: t, rightColour: 'text'} : {kind: 'text', id: 'c:' + i, label: t}),
    {info: true, id: 'c:START', label: 'START', right: tr('ctl.homeRow'), rightColour: 'text'},
    ...(visWord(g) ? [{info: true, id: 'i:who', label: tr('Who can see it'), right: visWord(g)}] : []), ...(sizeOf(g) ? [{info: true, id: 'i:size', label: tr('Size'), right: MB(sizeOf(g))}] : []), ...(unchecked(g) ? [{info: true, id: 'i:fit', label: tr('Memory'), right: tr('Not checked for this console')}] : []), ...(ver ? [{info: true, id: 'i:ver', label: tr('Version'), right: String(ver)}] : []), {info: true, id: 'i:save', label: tr('Saves'), right: sg && sg.saves ? tr('Synced') : s ? tr('This console') : tr('None yet')}, ...(s && s.secs >= 60 ? [{info: true, id: 'i:time', label: tr('Played'), right: dur(s.secs)}] : [])]}; }; }
async function saveDoor(g, k) { say(k === 'backup' ? tr('store.backingUp') : tr('store.restoring'), 20000); let r = {}; try { r = await (await fetch(L8083 + '/store/' + k + '?id=' + encodeURIComponent(g.id))).json(); } catch {} say(r && !r.error && r.ok !== false ? tr(k === 'backup' ? 'store.saveBacked' : 'store.saveRestored') : tr('Did not finish. Retry')); }
const withPage = g => () => ({title: tr('Play with'), rows: PEOPLE.people.length ? PEOPLE.people.map(p => ({id: 'p:' + p.device, label: p.name, right: p.nearby ? tr('Nearby') : tr('Online'), rightColour: 'on', sub: p.at ? ago(Date.now() - p.at) : '', act: () => playWith(g, p)})) : [{kind: 'text', label: tr('Nobody to play with yet')}, ...(ALL.some(t => t.id === 'together') && key(g) !== 'blackline' ? [{id: 'online', label: tr('Play online'), act: () => launch(byId('together'))}] : [])]});
async function playWith(g, p) { play(SND.go); say(tr('Asking ') + p.name); try { await fetch(L8083 + '/store/play-with?id=' + encodeURIComponent(g.id) + '&to=' + encodeURIComponent(p.device)); } catch { say(tr('Not sent')); } }
// (a child shares by asking: a name from the people played with, then the parent has one Allow)
const askPage = g => () => { const l = PEOPLE.played || []; return {title: tr('Share'), rows: l.length ? l.map(p => ({id: 'p:' + p.device, label: p.name, act: async () => { back1(); let j = {}; try { j = await (await fetch(L8083 + '/store/kidask?id=' + encodeURIComponent(g.id) + '&to=' + encodeURIComponent(p.device))).json(); } catch {} say(j.ok ? tr('Asked your parent') : j.queued ? tr('Not sent yet. It sends by itself later.') : tr('Not sent')); }})) : [{kind: 'text', label: tr('Nobody to share with yet')}]}; };
async function shareCable(g) { try { const j = await (await fetch(L8083 + '/store/share?id=' + encodeURIComponent(g.id))).json(); say(j.ok ? tr('Sharing ') + g.name : tr('Not shared')); } catch {} }
async function undoAccount(g) { try { await fetch(L8083 + '/store/undo-remove?id=' + encodeURIComponent(g.id)); } catch {} g.removing = false; delete RMV[g.id]; say(tr('Undone: ') + g.name + tr(' stays')); draw(); }
async function addLater(g) { try { await fetch(L8083 + '/store/want?id=' + encodeURIComponent(g.id) + '&name=' + encodeURIComponent(g.name || g.id)); } catch { return say(tr('The store is not answering')); } play(SND.go); await refreshAll(); }
// (Remove: at once, no question; Y puts it back for five seconds)
let UNDO = null, PEOPLE = {people: [], invites: []}, INVSEEN = 0;
function removeLater(g) { if (UNDO) UNDO.commit(); g.removing = true; const u = UNDO = {g, commit: async () => { clearTimeout(u.t); if (UNDO === u) UNDO = null; const w = WANTED.some(x => x.id === g.id); try { await fetch(L8083 + '/store/' + (w ? 'unwant' : 'remove') + '?id=' + encodeURIComponent(g.id)); } catch {} g.removing = false; await refreshAll(); setTimeout(followRoom, 1500); }};
  u.t = setTimeout(u.commit, 5000); say(g.name + tr(' removed.  Y  Undo'), 5000); draw(); }
function undoRemove() { const u = UNDO; if (!u) return false; clearTimeout(u.t); UNDO = null; if (u.undo) u.undo(); else { u.g.removing = false; say(tr('Undone: ') + u.g.name + tr(' stays')); } play(SND.open); draw(); return true; }
function takeInvite(v) { INV = null; PEOPLE.invites = (PEOPLE.invites || []).filter(x => x !== v); play(SND.go); fetch(L8083 + (v.kind === 'share' ? '/store/receive-share?id=' + encodeURIComponent(v.game) + '&from=' + encodeURIComponent(v.addr) : '/store/join?id=' + encodeURIComponent(v.game) + '&code=' + encodeURIComponent(v.code))).then(() => refreshAll()).catch(() => {}); draw(); }
// (models a person has on this R36, from the library folder: Studio opens them, one row in My devices, and nothing at all when there are none)
let MODELS = false;
async function askModels() { try { const l = await (await fetch(L8083 + '/library/local')).json(), has = !!((l.assets || []).length || (l.remixes || []).length); if (!l.usb && has !== MODELS) { MODELS = has; draw(); } } catch {} }
// ---------- Movies, Music, Photos and a card in the second slot, from the library service (window.ultraMedia, mpv) ----------
const MED = globalThis.ultraMedia || null, MEDIA = [['movies', tr('Movies')], ['music', tr('Music')], ['photos', tr('Photos')], ['external', tr('External storage')]], VIEWS = {};
const EMPTY = {movies: ['No movies yet', 'Movies'], music: ['No music yet', 'Music'], photos: ['No photos yet', 'Photos'], external: ['No card in the second slot', '']};
const howTo = k => KID && k !== 'external' ? tr('Ask a grown-up to add some.') : k === 'external' ? tr('Put a card with Movies, Music or Photos folders in the second slot. Its files show here.')
  : tr('Press Transfer files to send them from your phone. Or add them with the R36 Games app on a computer, or copy them to the {folder} folder on the card.', {folder: EMPTY[k][1]}) + (k === 'photos' ? '  ' + tr('Screenshots you take show here too.') : '');
/** one list, kept while the menu is up: Movies, Music and Photos are places, External storage is a page of My devices */
/** a photo's row is a tile; its picture is asked for only when that tile is near the screen (so it is never copied with ... , which would ask for them all) */
/* image is only asked for near the screen, so it is left out of what the page compares; made says a tile has its picture now and the page is drawn again */
const smallOn = (k, f, row) => k === 'photos' ? Object.defineProperty(Object.assign(row, {kind: 'tile', icon: 'photo', late: true, made: !!(SMALLS.get(keyOf(f)) || {}).c}), 'image', {get: () => smallPic(f)}) : row;
function mediaView(k) { if (VIEWS[k]) return VIEWS[k]; const v = VIEWS[k] = {k, items: [], loading: true}, name = MEDIA.find(m => m[0] === k)[1]; v.page = () => ({title: name, rows: [...(nowLine && k === 'music' ? [{id: 'now', icon: 'music', label: nowLine, does: tr('Pause'), act: async () => { await MED.musicCmd(['cycle', 'pause']); pollNow(); }}] : []), ...(v.items.length ? v.items.map((f, i) => smallOn(k, f, {id: 'm:' + (f.path || f.id || i), label: f.title || f.path || '', sub: f.credit || (f.source === 'external' && k !== 'external' ? tr('External storage') : k === 'photos' ? MB(f.size) : ''), right: f.kind === 'eject' ? '' : SECS.get(keyOf(f)) ? dur(SECS.get(keyOf(f))) : MB(f.size), rightColour: 'muted', does: f.kind === 'eject' ? tr('Eject') : (f.kind || k) === 'photos' ? tr('Open') : tr('Play'), act: () => mediaPick(v, f), ...(removableMedia(v, f) ? {more: () => mediaRemove(v, f), moreDoes: tr('Remove')} : {})}))
    : v.loading ? [{kind: 'text', label: tr('Looking\u2026')}] : [{kind: 'text', label: tr(EMPTY[k][0]) + '. ' + howTo(k)}, ...(k !== 'external' && setg() && setg().open ? [{kind: 'main', id: 'transfer', label: tr('xfer.row'), act: () => openSettings('transfer')}] : [])])]}); return v; }
function openMedia(k) { const v = mediaView(k); open(v.page); enterMedia(v); }
/** past: only walked past in the list of places, so the library service is asked when somebody stays */
function enterMedia(v, past = false) { loadMedia(v, past).then(() => { if (!v.loading && v.said !== v.items.length) console.log('[home] ' + v.k + ': ' + (v.said = v.items.length)); extras(v); });   // i18n-ok
  if (v.k === 'music') pollNow(); }
/** what the files themselves say, asked once for a list: how long a film is; and small pictures of photos that have gone are thrown away */
const SECS = new Map(), keyOf = f => f.path + '|' + f.mtime + '|' + f.size;
async function extras(v) { if (v.k === 'photos' && v.sure) { const [w, h] = tileSize(); v.sure = false; ask({k: 'tidy', list: v.items.map(({path, size, mtime}) => ({path, size, mtime})), w, h}); } if (v.k !== 'movies') return; const l = v.items.filter(f => f.path && !SECS.has(keyOf(f))); if (l.length) { const r = await ask({k: 'lengths', list: l.map(f => f.path)}); l.forEach((f, i) => SECS.set(keyOf(f), (r.secs || [])[i] || 0)); if (top() === v.page) draw(); } }
async function loadMedia(v, past = false) { const k = v.k, here = () => top() === v.page; if (MED && MED.saved && k !== 'external') { const old = MED.saved(k); if (old && old.length) { v.items = old; v.loading = false; if (here()) draw(); } if (past) { await new Promise(r => setTimeout(r, 300)); if (!here()) return; } const n = await MED.fresh(k).catch(() => null); if (n) { v.items = n; v.sure = true; } v.loading = false; if (here()) draw(); return; }
  try { if (!MED) v.items = []; else if (k === 'external') { const x = await MED.external(); const all = (await Promise.all(['movies', 'music', 'photos'].map(m => MED.list(m).then(l => (l || []).map(f => f && {...f, kind: f.kind || m}))))).flat().filter(f => f && f.source === 'external'); v.items = [...all, ...(x ? [{id: '_eject', title: tr('Eject'), kind: 'eject'}] : [])]; } else v.items = (await MED.list(k)) || []; } catch { v.items = []; } v.loading = false; if (here()) draw(); }
let nowLine = '', nowFile = '';
async function pollNow() { if (!MED || !MED.nowPlaying) return; let p = null; try { p = await MED.nowPlaying(); } catch {} const s = p ? (p.paused ? tr('Paused  \u00b7  ') : '\u266a  ') + p.title : ''; if (!p) nowFile = ''; if (s !== nowLine) { nowLine = s; draw(); } }
async function mediaPick(v, f) { const kind = f.kind || v.k; if (kind === 'eject') { const r = await MED.eject(); say(r && r.ok !== false ? tr('You can take the card out') : tr('The card is busy: close what uses it')); return loadMedia(v); }
  if (kind === 'music') { if (nowFile === f.path) { await MED.musicCmd(['cycle', 'pause']); return pollNow(); } const l = v.items.filter(x => (x.kind || v.k) === 'music'); nowFile = f.path; await MED.music(l.map(x => x.path), Math.max(0, l.indexOf(f))); return setTimeout(pollNow, 600); }
  if (kind === 'photos' || kind === 'screenshots') { const l = v.items.filter(x => ['photos', 'screenshots'].includes(x.kind || v.k)); PH = {list: l, i: Math.max(0, l.indexOf(f)), tex: null}; mode = 'photo'; ui.hide(); return showPhoto(); }
  if (nowLine) await MED.musicCmd(['set_property', 'pause', true]); mode = 'movie'; play(SND.go); const r = await MED.movie(f.path); mode = 'home'; if (!r.ok && r.how !== 'offscreen') say(r.how === 'none' ? tr('No movie player on this console') : tr('That movie would not play')); draw(); }
const removableMedia = (v, f) => !!(f && f.path && MED && MED.remove && ['movies', 'music'].includes(f.kind || v.k));
async function mediaRemove(v, f) { if (UNDO) UNDO.commit(); if (nowFile === f.path) { await MED.musicCmd(['stop']).catch(() => {}); nowFile = ''; } const r = await MED.remove(f.path); if (!r || !r.ok) { play(SND.edge); return say(tr('Not removed')); } play(SND.close); await loadMedia(v);
  const u = UNDO = {g: {name: f.title}, commit: () => { clearTimeout(u.t); if (UNDO === u) UNDO = null; }, undo: async () => { const b = await MED.restore(r.token); say(b && b.ok ? tr('Undone: ') + f.title + tr(' stays') : tr('Could not put it back')); loadMedia(v); }}; u.t = setTimeout(u.commit, 6000); say(tr('Removed. ') + Math.max(1, Math.round((r.freed || 0) / 1e6)) + tr(' MB freed.  Y  Undo'), 6000); }
let PH = null;
async function showPhoto() { const v = PH, f = v.list[v.i]; if (v.tex) gl.deleteTexture(v.tex); v.tex = null; kick(); const buf = MED && await MED.photo(f.path).catch(() => null); if (!buf) return; const img = await new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = URL.createObjectURL(new Blob([buf])); }); if (!img || v !== PH || v.list[v.i] !== f) return; const side = jpegTurn(Buffer.from(buf)) > 4; v.w = side ? img.height : img.width; v.h = side ? img.width : img.height; if (side) { const k = Math.min(1, 1440 / Math.max(v.w, v.h)), [c, x] = canvas2d(Math.round(v.w * k), Math.round(v.h * k)); x.drawImage(img, 0, 0, c.width, c.height); v.tex = texOf(c); c.width = c.height = 1; } else v.tex = texOf(img); kick(); }   /* (a photo taken with the phone upright: small.mjs jpegTurn) */
// keys while a movie has the screen: left and right 10 s, X back a minute, R1 on B ahead a minute, up and down the volume, A pauses, B stops (the place is kept)
function movieKey(k, once) { const c = MED.movieCmd; if (LEFT(k)) c(['seek', -10]); else if (RIGHT(k)) c(['seek', 10]); else if (UP(k)) c(['add', 'volume', 5]); else if (DOWN(k)) c(['add', 'volume', -5]);
  else if (k === 'x') c(['seek', -60]); else if (k === 'Enter' && once) c(['cycle', 'pause']);
  else if (k === ' ' && once) setTimeout(() => { if (MED.button && MED.button() === 'R1') c(['seek', 60]); else c(['quit']); }, 60); }
// ---------- who is playing ----------
// WHO IS PLAYING (20 Dec 2026, settings/profiles.mjs who): the list, kid mode, favourites and play times are one person's, read once as this menu starts. Choosing another profile left the
// one before's on the screen, and a child could see an adult's games. Now nothing of anybody's is drawn while the question is open or from the moment another is chosen, and the menu starts again as them.
const demoOn = () => !!(globalThis.ultraDemo && ultraDemo.on && ultraDemo.on()), whoIs = () => { try { return PROF.who(STATEDIR()); } catch { return {id: '', kid: false, due: false}; } }, WHO0 = globalThis.ultraWho || whoIs(); let HIDE = (() => { const w = whoIs(); return (w.due && !demoOn()) || (!!w.id && w.id !== WHO0.id); })(), againOn = false;
/** nothing of this player's menu on the screen, and back */
function hide(on) { HIDE = on; if (on) { ui.hide(); if (T) { gl.deleteTexture(T); T = null; } veiled = false; ui.hold(false); } else if (ready) { logoOff = false; draw(); } kick(); }
function whoAgain() { if (againOn || typeof location === 'undefined' || !location.reload) return; againOn = true; hide(true); console.log('[home] another is playing: the menu starts again'); try { drawNow(); } catch {} location.reload(); }   // i18n-ok
globalThis.ultraWhoPicked = (id, changed) => { if (changed || id !== WHO0.id) return whoAgain(); if (HIDE) { console.log('[home] chosen: the same as before'); hide(false); } };   // i18n-ok
// (chosen by another program, or before this file was here; and the question is never left shut without an answer)
setInterval(() => { if (SHELF || againOn) return; const w = whoIs(); if (w.id && (w.id !== WHO0.id || (!w.due && w.kid !== WHO0.kid))) return whoAgain(); if (!HIDE) { if (!w.due || demoOn()) return; hide(true); try { drawNow(); } catch {} } if (demoOn() || !w.due) hide(false); else if (globalThis.ultraSettings && ultraSettings.open && ultraSettings.isOpen && !ultraSettings.isOpen()) ultraSettings.open('picker'); }, 300);
// ---------- one frame of the picture under the page: only while something there moves ----------
let raf = 0, T = null; const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
/** the page as a texture, the layers put away, so the picture under it can move; and back */
function veil(on) { if (on === veiled) return; veiled = on; if (on) { ui.now(); if (T) gl.deleteTexture(T); T = texOf(ui.canvas); ui.hold(true); } else { ui.hold(false); if (T) gl.deleteTexture(T); T = null; draw(); } }
function frame(t) { raf = 0; let moving = false; gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(.11, .071, .212, 1); gl.clear(gl.COLOR_BUFFER_BIT); if (T && !HIDE) quad(0, 0, W, H, T);
  if (go) moving = drawGo(t) || moving; if (PH && mode === 'photo') { quad(0, 0, W, H, null, 1, [0, 0, 0]); if (PH.tex) { const k = Math.min(W / PH.w, H / PH.h), w = PH.w * k, h = PH.h * k; quad((W - w) / 2, (H - h) / 2, w, h, PH.tex); } } if (BOOT) moving = drawBoot(t) || moving; if (moving) kick(); }
// ---------- the power-on picture opens into the menu: the boot film ends on this same picture (brand/splash.mjs), its road goes on while the
// menu gets ready, then the handheld and the word fly to their places in the header while the menu comes up behind. Also the rare cold start
// after a game (the waiting menu was ended for memory). No cut, and nothing here waits: it ends the moment the menu is ready. ----------
let BOOT = null, bootPart = [0, 0];
const bootTrack = p => { bootPart[1]++; return Promise.resolve(p).finally(() => { bootPart[0]++; kick(); }); };
function bootOpen() { const w = cv.width, h = cv.height, mk = (a, b) => { const c = document.createElement('canvas'); c.width = Math.ceil(a); c.height = Math.ceil(b); return c; }, R = REST(w, h), A = stackAt(R.cx, R.cy, R.h), full = mk(w, h), fx = full.getContext('2d'); fx.fillStyle = '#0b0b18'; fx.fillRect(0, 0, w, h); backdrop(fx, w, h);
  const m = R.h * .16, hand = mk(R.h + 2 * m, R.h + 2 * m), hx = hand.getContext('2d'), wc = mk(wordWidth(hx, A.px) + A.px, A.px * 1.6); drawRolling(hx, m, m, R.h, 0); drawWord(wc.getContext('2d'), A.px * .5, A.px * .8, A.px);
  BOOT = {at: now(), R, A, m, hand, hx, full: texOf(full), ht: texOf(hand), wt: texOf(wc), ww: wc.width, wh: wc.height, wx: R.cx - (wc.width - A.px) / 2 + A.px * .03 - A.px * .5, wy: A.wordY - A.px * .8, drawn: now(), p: 0, out: 0}; }
function bootEnd() { if (!BOOT) return; for (const t of [BOOT.full, BOOT.ht, BOOT.wt, BOOT.pt]) if (t) gl.deleteTexture(t); BOOT = null; logoOff = false; if (ready) { veil(false); kick(); } }
function drawBoot(t) { const B = BOOT, q = (x, y, w, h, tx, a) => quad(x / S, y / S, w / S, h / S, tx, a);
  if (!B.out) { quad(0, 0, W, H, B.full, 1); if (t - B.drawn > 90) { B.drawn = t; B.hx.clearRect(0, 0, B.hand.width, B.hand.height); drawRolling(B.hx, B.m, B.m, B.R.h, (t - B.at) / 1000); gl.deleteTexture(B.ht); B.ht = texOf(B.hand); } q(B.A.left - B.m, B.A.top - B.m, B.hand.width, B.hand.height, B.ht, 1); q(B.wx, B.wy, B.ww, B.wh, B.wt, 1);
    /* (no gold bar under the word, ever: the menu's boot picture goes on with the power-on splash's pill loader, the same five coloured
       pills in the same place, the last one filled by the menu's own loading (bootPart), 18 Dec 2026: one loader look) */
    { const P = pillsAt(cv.width, cv.height), to = 4 + (bootPart[1] ? bootPart[0] / bootPart[1] : 0); B.p = Math.max(B.p, B.p + (to - B.p) * .2, 4);
      if (!B.pc) { B.pc = document.createElement('canvas'); B.pc.width = P.tot + 2 * P.pad; B.pc.height = P.bh + 2 * P.pad; B.px = B.pc.getContext('2d'); }
      if (B.pDrawn !== Math.round(B.p * 200)) { B.pDrawn = Math.round(B.p * 200); B.px.clearRect(0, 0, B.pc.width, B.pc.height); drawPills(B.px, cv.width, cv.height, B.p, {ox: P.x0 - P.pad, oy: P.y0 - P.pad}); if (B.pt) gl.deleteTexture(B.pt); B.pt = texOf(B.pc); }
      q(P.x0 - P.pad, P.y0 - P.pad, B.pc.width, B.pc.height, B.pt, 1); }
    return true; }
  const k = Math.min(1, (t - B.out) / 460), e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2, mix = (a, b) => a + (b - a) * e, L = LOGO; quad(0, 0, W, H, B.full, Math.max(0, 1 - k * 1.9));
  const s = mix(1, L.h * S / B.R.h), f = 1; q(mix(B.A.left, L.x * S) - B.m * s, mix(B.A.top, (L.y - L.h / 2) * S) - B.m * s, B.hand.width * s, B.hand.height * s, B.ht, f);
  const ws = mix(1, L.h * .5 * S / B.A.px), wx = mix(B.wx, (L.x + L.h * 1.05) * S - B.A.px * .5 * (L.h * .5 * S / B.A.px)), wy = mix(B.wy, (L.y - L.h * .02) * S - B.A.px * .8 * (L.h * .5 * S / B.A.px)); q(wx, wy, B.ww * ws, B.wh * ws, B.wt, Math.max(0, 1 - k * 4.5));   /* (the bar holds the handheld alone: the word is gone in the first 100 ms, while the dark picture still covers the menu) */
  if (k >= 1) bootEnd(); return true; }
// ---------- starting a game: its tile grows into its starting picture; leaving one: the game's own last picture shrinks into its tile ----------
const GROW = 360, tileBox = () => { const r = ui.rect; return r ? {x: r.x / S, y: r.y / S, w: r.w / S, h: r.h / S} : {x: 260, y: 260, w: 200, h: 113}; };
function drawGo(t) { if (go.hold) go.at = t; const k0 = Math.min(1, Math.max(0, (t - go.at) / GROW)), k = go.back ? 1 - k0 : k0, e = go.back ? Math.pow(k, 2.4) : 1 - Math.pow(1 - k, 3), r = go.r, x = r.x * (1 - e), y = r.y * (1 - e), w = r.w + (W - r.w) * e, h = r.h + (H - r.h) * e; let moving = k0 < 1;
  quad(0, 0, W, H, null, e * .85, [.11, .071, .212]); if (go.im) cover(x, y, w, h, go.im, 1, go.iw, go.ih);
  if (go.tex) { if (!go.texAt) go.texAt = t; const a = go.back ? Math.min(1, k * 2.2) : Math.min(1, (t - go.texAt) / 110, k0 * 3); cover(x, y, w, h, go.tex, a, W, H); if (!go.back && a < 1) moving = true; }
  if (go.back && k0 >= 1) { goEnd(); return true; } return moving; }
let goTimer = 0;
function goEnd() { if (go) { if (go.tex) gl.deleteTexture(go.tex); if (go.im) gl.deleteTexture(go.im); } go = null; if (!BOOT) veil(false); }
function launch(g) { if (!g || mode === 'going') return; if (embed) return; mode = 'going'; play(SND.go); const wait = ms => new Promise(r => setTimeout(r, ms)), im = g.sys ? null : gamePic(g);
  store('where', {id: g.id, place, row: ui.chosen}); if (!g.sys && !SHELF && !g.shelf) store('run', {id: key(g), at: Date.now()}); const mine = {g, at: now(), r: tileBox(), tex: null, ...(im ? {im: texOf(im), iw: im.width, ih: im.height} : {})}; veil(true); go = mine; kick();
  const start = ask({k: 'start', id: g.id, name: g.name, rgb: g.rgb, sys: !!g.sys, w: cv.width, h: cv.height, save: true}).then(p => { if (p.buf && go === mine) { go.tex = texRaw(p.w, p.h, p.buf); kick(); } return fetch(L8082 + '/pic?set=1').catch(() => {}); });   // (the page under the menu shows the same picture while the programs change over)
  Promise.race([Promise.all([start, wait(GROW + 160)]), wait(1200)]).then(() => { fetch(g.url ? L8082 + '/goto?url=' + encodeURIComponent(g.url) : L8082 + '/start?game=' + encodeURIComponent(g.id)).catch(() => {}); goTimer = setTimeout(() => { mode = 'home'; if (go === mine) goEnd(); kick(); }, 8000); }); }   // (if the launcher does not take over, the menu comes back)
// ---------- a question or a problem over the page ----------
function panel(p) { sheet = sheet || 'panel'; ui.panel({onBack: closePanel, ...p}); kick(); }
function closePanel() { sheet = null; mode = 'home'; ui.panel(null); play(SND.close); draw(); }
const closeSheet = closePanel;
// ---------- input: a press is a step at once; a held D-pad repeats, faster and faster (a held stick does the same in ultra_stickmenu.mjs) ----------
const [dimC, dimX] = canvas2d(2, 2); dimC.id = 'home-dim'; dimC.setAttribute('data-ultra-layer', 'home-dim'); dimC.setAttribute('data-ultra-top', '9'); dimC.setAttribute('style', `position:fixed;left:0px;top:0px;width:${cv.width}px;height:${cv.height}px;pointer-events:none;`); dimX.fillStyle = 'rgba(0,0,0,.55)'; dimX.fillRect(0, 0, 2, 2); dimC.hidden = true; document.body.appendChild(dimC);
let idleT = 0; const wake = () => { if (!dimC.hidden) { dimC.hidden = true; kick(); } clearTimeout(idleT); idleT = setTimeout(() => { if (prefs.dim) { dimC.hidden = false; dimC.__dirty = true; kick(); } }, 18e4); };
globalThis.ultraHome = {cover: on => { covered = on; if (on) ui.hide(); else draw(); }, dim: () => prefs.dim, setDim: v => { prefs.dim = !!v; savePrefs(); wake(); }, clearHistory: () => { for (const k in stats) delete stats[k]; store('stats', stats); }};   // (Settings > Display and Settings > Family show these two)
const UP = k => k === 'ArrowUp' || k === 'PageUp', DOWN = k => k === 'ArrowDown' || k === 'PageDown', LEFT = k => k === 'ArrowLeft', RIGHT = k => k === 'ArrowRight', DIR = k => UP(k) || DOWN(k) || LEFT(k) || RIGHT(k);
const spaceIs = () => setg() && setg().spaceIs ? setg().spaceIs() : 'b', KEYS = {Enter: 'a', Backspace: 'b', Escape: 'start', r: 'y', s: 'x', c: 'select'};   // i18n-ok
const RUN = {k: '', t: 0, gap: 1e3, last: 0, from: 0}, runStop = () => { clearTimeout(RUN.t); RUN.k = ''; RUN.gap = 1e3; };
function runOn() { if (!RUN.k || now() - RUN.from > 15000) return runStop(); RUN.gap = RUN.gap > 900 ? 150 : Math.max(55, RUN.gap * .88); press1(RUN.k, false); RUN.t = setTimeout(runOn, RUN.gap); }
addEventListener('keyup', e => { if (e.key === RUN.k) { clearTimeout(RUN.t); RUN.k = ''; } });
addEventListener('keydown', e => { if (!ready || HIDE || e.repeat) return; wake(); runStop(); if (DIR(e.key)) { RUN.k = e.key; RUN.from = now(); RUN.gap = now() - RUN.last < 125 ? 100 : 1e3; RUN.t = setTimeout(() => { RUN.gap = 1e3; runOn(); }, 320); } press1(e.key, true); });
function press1(k, once) { RUN.last = now(); if (mode === 'movie') { if (MED) movieKey(k, once); return; } if (mode === 'going' || embed) return; if (go && go.back) goEnd(); if (BOOT) { if (!BOOT.out) return; bootEnd(); }   /* (no press is lost to the way back or to the power-on picture) */
  if (mode === 'photo') { const n = PH.i + (RIGHT(k) ? 1 : LEFT(k) ? -1 : 0); if (k === ' ' || k === 'Escape' || k === 'Backspace') { if (PH.tex) gl.deleteTexture(PH.tex); PH = null; mode = 'home'; play(SND.close); draw(); } else if (n !== PH.i && PH.list[n]) { PH.i = n; play(SND.move[3]); showPhoto(); } else if (once) play(SND.edge); return; }
  if (k === ' ') k = {a: 'Enter', x: 's', y: 'r'}[spaceIs()] || k;   // i18n-ok (the stick grip, ultra_settings.mjs gripButton: R1 is A, R2 is X, L2 is Y)
  if (k === 'r' && once && UNDO && undoRemove()) return; if (k === 'r' && once && INV && Date.now() - INV.at < 60e3) return takeInvite(INV);   /* (Y right after Remove: Undo; Y on an invite: Join) */
  if (k === 'x' && once && mode === 'home' && !SHELF) return openPlace('settings'); const b = UP(k) ? 'up' : DOWN(k) ? 'down' : LEFT(k) ? 'left' : RIGHT(k) ? 'right' : k === ' ' ? 'b' : KEYS[k];
  if (b) { const t = BENCH ? now() : 0; ui.key(b); if (BENCH && ui.shown) { ui.now(); BENCH.keys.push(now() - t); } kick(); } }
// ---------- the first start: Language, Wi-Fi, the time zone; once ----------
// (the Wi-Fi rows are Settings' own, ultraSettings.wifi. A chooses, B skips the step, START skips the rest)
const SYSX = () => (globalThis.ultraSystem && ultraSystem.experience) || {};
const WF = () => (globalThis.ultraSettings && ultraSettings.wifi) || null;
let wRadioAt = 0, wJoinAt = 0, wScanned = false, wSteps = [], wStep = 0, wSig = '', wPoll = 0, WSHOW = null;
let wZone = null, wZoneBusy = false; const ZN = await import('../../ultra_zone.mjs').catch(() => null);
const wPages = () => { const st = []; if (globalThis.ultraSettings && ultraSettings.languages) st.push({id: 'lang'}); if (!KIDFIRST && globalThis.ultraSettings && ultraSettings.set) st.push({id: 'who'}); if (SYSX().wifi !== false && WF() && WF().able() && !WF().current()) st.push({id: 'wifi'});   /* (16 Dec: the step is there whenever the console can have Wi-Fi and is not on a network now; the radio may still be starting) */ if (ZN && ZN.canSet() && ZN.zoneUnset()) st.push({id: 'zone'});   /* (20 Dec 2026: nobody told the card where it is, so its clock is on UTC) */ return st; };
// (no PIN on this console: the starting PIN goes on with Kid mode, and the end of the questions says it once)
let wPin = false; const kidOn = () => { ultraSettings.set('access.kid', 'on'); KID = true; try { if (PROF && PROF.startPin(STATEDIR())) wPin = true; } catch {} };
function wRows() { const st = wSteps[wStep] || {};
  if (st.id === 'zone') { if (!wZone) return ZN.zones().map(([r, l]) => ({label: tr(r), act: () => { wZone = [r, l]; drawWelcome(true); }}));
    return [...wZone[1].map(z => ({label: ZN.zoneName(z), act: () => { if (wZoneBusy) return; wZoneBusy = true; ZN.setZone(z).then(ok => { wZoneBusy = false; console.log('[home] time zone ' + (ok || 'not set') + ', the clock says ' + clock12(new Date())); if (ok) {  welcomeNext(); } else drawWelcome(); }); }})), {label: tr('Another part of the world'), act: () => { wZone = null; drawWelcome(true); }}]; }
  if (st.id === 'who') { const on = KID; return [{label: tr('Everyone'), check: !on, act: () => { ultraSettings.set('access.kid', 'off'); KID = false; welcomeNext(); }}, {label: tr('Kids'), check: on, act: () => { kidOn(); welcomeNext(); }}]; }
  if (st.id === 'lang') { const cur = ultraSettings.get('access.lang') || 'en'; return ultraSettings.languages().map(([l, n]) => ({label: n, check: l === cur, act: () => { const was = ultraSettings.get('access.lang') || 'en'; ultraSettings.set('access.lang', l); if (l !== was && typeof location !== 'undefined' && location.reload) { store('firstrun', wStep + 1); return location.reload(); } welcomeNext(); }})); }
  const w = WF(); if (!w) return [];
  // the radio starting (the Ultra loads its Wi-Fi a few seconds after the menu): wait up to 20 s, then say so and let the person go on
  if (!w.radio()) { if (!wRadioAt) wRadioAt = now(); if (now() - wRadioAt < 20000) return []; /* (20 Dec 2026: no timer here. Each look at the rows started one more, each of them drew and looked again: 57 pictures a second after 12 s. wPoll looks every 0.4 s and draws what changed) */ return [{label: tr('Continue'), act: welcomeNext}]; }
  if (!wScanned) { wScanned = true; w.scan(); }
  const on = w.current(); if (on) return [{label: tr('Continue'), act: welcomeNext}];   /* (connected now, never a stale record of an import) */
  // the card carried Wi-Fi (r36-wifi-import at boot): wait for that network to join, up to 40 s after the radio, never a list meanwhile
  if (w.card && w.card()) { if (!wJoinAt) wJoinAt = now(); if (now() - wJoinAt < 40000) { if (!wPoll) wPoll = setInterval(() => { if (mode !== 'welcome') { clearInterval(wPoll); wPoll = 0; return; } w.scan(); drawWelcome(); }, 2000); return []; } }
  return [...w.nets().map(n => ({label: n.ssid, sig: n.signal, lock: n.lock, act: () => { w.join(n.ssid).then(() => { drawWelcome(true); }); drawWelcome(); }})),
    {label: w.busy() && !w.nets().length ? tr('Looking for networks…') : tr('Retry'), act: () => { w.scan(true); drawWelcome(); }}, {label: tr('Skip for now'), act: welcomeNext}]; }
function wText() { const st = wSteps[wStep] || {}; if (st.id === 'zone') return [tr('Where are you?'), tr('So the clock shows your time. This stays on your console.')]; if (st.id === 'lang') return [tr('Choose your language'), tr('You can change it any time in Settings.')]; if (st.id === 'who') return [tr("Who's playing?"), tr('Kids shows kid-safe games only. You can change it any time in Settings.')];
  const w = WF(), on = w && w.current(), msg = w ? w.msg() : '';
  if (on) return [tr("You're online"), tr('Connected to ') + on + (w.card && w.card() === on ? tr(', from your card') : '') + tr('. New games and updates come in by themselves.')];
  if (w && w.card && w.card() && (!w.radio() || now() - (wJoinAt || now()) < 40000)) return [tr('Getting online'), !w.radio() ? tr('Turning on Wi-Fi…') : tr('Joining {name}, from your card…', {name: w.card()})];
  if (w && !w.radio()) return now() - (wRadioAt || now()) < 20000 ? [tr('Connect to Wi-Fi'), tr('Turning on Wi-Fi…')] : [tr('No Wi-Fi yet'), tr('Wi-Fi did not start. You can join a network later in Settings, Wi-Fi.')];
  return [tr('Connect to Wi-Fi'), msg || tr('For new games, updates and playing with friends.')]; }
const wSignature = () => { const rs = wRows(); return JSON.stringify([wStep, wText(), rs.map(r => [r.label, r.sig, r.check])]); };
function drawWelcome(fresh = false) { if (mode !== 'welcome') return; if (!ui.shown) ui.show(WSHOW); wSig = wSignature(); const [t, s] = wText(), rows = wRows(); ui.page({title: t, rows: [{kind: 'text', label: (wSteps.length > 1 ? tr('Step ') + (wStep + 1) + tr(' of ') + wSteps.length + '.  ' : '') + s}, ...(rows.length ? rows.map((r, i) => ({id: 'w' + i, label: r.label, tick: !!r.check, signal: r.sig ?? undefined, lock: r.lock, act: r.act})) : [{kind: 'text', label: tr('One moment\u2026')}])], onBack: welcomeNext}, fresh ? {fresh: true, row: 'w' + Math.max(0, rows.findIndex(r => r.check))} : {}); kick(); }
// (while the first-run screens are up no background job runs beside them: bg.sh, shader-warm.sh and home.sh look for this file)
const HOLDF = (() => { try { return (process.env.R36_BG_RUN || '/run') + '/r36-first-run'; } catch { return ''; } })(), holdJobs = on => import('node:fs').then(f => { if (on) f.writeFileSync(HOLDF, '1'); else f.unlinkSync(HOLDF); }).catch(() => {});
if (FIRSTRUN) await holdJobs(true);   /* (before the menu says it is ready, which is what the jobs wait for) */
function welcome(from = 0) { if (KIDFIRST && !KID && globalThis.ultraSettings && ultraSettings.set) kidOn(); wSteps = wPages(); if (!wSteps.length) { store('welcomed', 1); holdJobs(false); return; } holdJobs(true); wStep = Math.min(from, wSteps.length - 1); mode = 'welcome'; ui.show(WSHOW = {places: [], hints: [['A', tr('choose')], ['B', tr('Skip')], ['START', tr('Skip all')]], onStart: welcomeDone}); drawWelcome(true);
  clearInterval(wPoll); wPoll = setInterval(() => { if (mode !== 'welcome') return clearInterval(wPoll); if (wSignature() !== wSig) drawWelcome(); }, 400); }
function welcomeNext() { play(SND.move[(wStep * 2 + 2) % SND.move.length]); if (++wStep < wSteps.length) { store('firstrun', wStep); return drawWelcome(true); } welcomeDone(); }
function welcomeDone() { holdJobs(false); store('welcomed', 1); store('firstrun', null); clearInterval(wPoll); mode = 'home'; play(SND.go); ui.show({hints: null}); openPlace('games'); say(wPin ? tr('prof.startpin') : tr("You're all set") + '. ' + tr('Have fun.')); }
async function refreshNet() { try { const m2 = await (await fetch(L8082 + '/menu')).json(); net.wifi = m2.wifi === null ? null : m2.wifi || {}; draw(); } catch {} }
// PLAIN STOPS (UX Brief 4, 18 Dec): every stop is one of three lines; the store client gives the word (plainError), the raw one is logged
const plainLine = why => why === 'space' ? tr('No room on the card') : why === 'memory' ? tr('Needs more memory than this console has') : why === 'net' ? tr('No internet') : tr('Did not finish. Retry');
const JOBON = ['starting', 'downloading', 'updating', 'checking', 'switching'];
async function followRoom() { if (!ALL.some(g => g.sync === 'full')) return; let j = {}; try { j = await (await fetch(L8083 + '/store/job')).json(); } catch { return; }
  const g = JOBON.includes(j.phase) && ALL.find(x => x.id === j.game && x.sync === 'full'); if (!g) return; g.sync = 'syncing'; g.pct = j.pct || 0; draw(); watchJob(g, null); }
setInterval(() => { if (ready) followRoom(); }, 5000);
// ---------- PROBLEMS IN PLAIN WORDS, each with a way out (16 Dec 2026): one panel, A does the one thing that helps, B goes back ----------
//   crash    a game closed by itself            A plays it again          nostart  it ended in its first seconds   A tries again (an added version: the built-in one is offered first)
//   full     no room on the card for a game     A opens Storage           drive    the card's games part did not open   A looks again
//   memory   a game was ended because it took the console's memory (the OS's r36-memguard)   A goes back: playing again would end the same way
const PROBLEMS = {
  crash: g => [g.name + tr(' closed'), tr('It closed by itself. Your save is safe.'), tr('Play again'), () => launch(g)],
  nostart: g => [g.name + tr(' did not start'), g.update && !KID ? tr('Something stopped it starting. Your saves are safe.\nTry once more. If it happens again, press Y on it, then Update.') : tr('Something stopped it starting. Your saves are safe.\nTry once more.'), tr('Retry'), () => launch(g)],
  memory: g => [g.name + tr(' closed'), tr('This game needs more memory than your R36 has.\nYour save is from the last time it saved.'), tr('Back to home'), () => {}],
  full: g => [tr('Card full'), tr('There is no room on the card for ') + (g ? g.name : 'that') + (g && g.where === 'drive' ? tr('.\nDelete a game or a movie you are done with, then try again.') : tr('.\nDelete a game you are done with, then try again.')), tr('See what uses space'), () => globalThis.ultraSettings && ultraSettings.open('storage')],
  drive: () => [tr('Games drive missing'), tr("Your saves are on it, and they are safe.\nUnplug the USB cable: it comes back by itself in a minute.\nIf it does not, turn the console off and on again."), tr('Retry'), () => retryDrive()],
  // (20 Dec 2026: the same card came up while a computer simply had the drive)
  driveaway: () => [tr('Your computer has the games drive'), tr("Your saves are on it. Eject R36GAMES on the computer,\nor unplug the USB cable, and it comes back by itself."), tr('OK'), () => {}]};
let crashKind = '';
function problemCard(kind, g) { crashKind = kind; const [t, sub, a, act] = PROBLEMS[kind](g), old = g && g.builtin && (kind === 'nostart' || kind === 'crash'), go1 = f => () => { closePanel(); f && f(); }; if (embed) { setg().close(); } mode = 'crash'; sheet = 'crash'; play(SND.edge);
  if (!ui.shown) ui.show(shown()); ui.panel({title: t, text: sub.replace(/\n/g, ' '), onBack: closePanel, rows: [...(old ? [{kind: 'main', id: 'builtin', label: tr('Play the built-in version'), act: go1(() => useOther(g.id, false).then(() => launch(byId(g.builtin))))}, {id: 'a', label: a, act: go1(act)}] : [{kind: 'main', id: 'a', label: a, act: go1(act)}]), ...(kind === 'memory' || kind === 'driveaway' ? [] : [{id: 'b', label: tr('Back'), act: closePanel}])]}); kick(); console.log('[home] problem ' + kind + (g ? ' ' + g.id : '')); }   // i18n-ok
const crashCard = (g, secs, memory) => problemCard(memory ? 'memory' : secs != null && secs < 5 ? 'nostart' : 'crash', g);
// the card goes by itself once the drive is there again: usb-drive.sh puts it back without a new start
let driveT = null;
function checkDrive() {
  if (mode !== 'home') return;
  const issue = driveProblem(fsMod);
  if (!issue) return;
  problemCard(issue); clearInterval(driveT);
  driveT = setInterval(() => { if (driveProblem(fsMod)) return; clearInterval(driveT); driveT = null; if (mode === 'crash' && sheet === 'crash' && /^drive/.test(crashKind)) closeSheet(); refreshAll().then(kick).catch(() => {}); }, 2000);
}
// Retry: while the drive is still away the list is not read again (it would be the wrong list); the card says so again.
function retryDrive() {
  if (driveProblem(fsMod)) return checkDrive();
  return refreshAll().then(kick).then(checkDrive);
}
// (the header clock, 12-hour with no AM/PM, as toLocaleTimeString gave it on the console's en-US: written out because the first Intl call
// loads ICU from the node binary, seconds on a cold card while the menu starts; FAST START 16 Dec 2026)
function clock12(d) { return (d.getHours() % 12 || 12) + ':' + String(d.getMinutes()).padStart(2, '0'); }
// ---------- start: the list, then the pictures as they are needed ----------
function prepGame(g) { g.rgb = g.rgb || (g.sys && !g.color ? [.55, .58, .64] : rgbOf(g.color || 'hsl(' + hue(g.id) + ',70%,56%)')); if (!g.sys && Math.max(...g.rgb) < .35) g.rgb = rgbOf((CAT[typeOf(g)] || {}).color || '#8d949b'); g.cats = g.sys ? [] : catsOf(g); return g; }
async function refreshStore() { try { CABLE = ((await (await fetch(L8083 + '/store/cable')).json()).cable || ''); } catch {} try { PEOPLE = {people: [], invites: [], ...await (await fetch(L8083 + '/store/people')).json()}; const iv = (PEOPLE.invites || [])[0]; if (iv && iv.at > INVSEEN) { INVSEEN = iv.at; INV = iv; const gg = byId(iv.game); say(iv.kind === 'share' ? iv.name + tr(' shares ') + (gg ? gg.name : iv.game) + tr('.  Y  Get') : iv.name + ': ' + (gg ? gg.name : iv.game) + tr('.  Y  Join')); } } catch {} try { RMV = ((await (await fetch(L8083 + '/store/removing')).json()).games || {}); for (const g of ALL) if (g.removing !== !!RMV[g.id] && !(UNDO && UNDO.g === g)) g.removing = !!RMV[g.id]; } catch {} try { const mg = await (await fetch(L8083 + '/store/mygames')).json(); MINE = mg.mine || []; SHARED = mg.shared || []; } catch {} try { WANTED = ((await (await fetch(L8083 + '/store/wanted')).json()).games || []); } catch {} try { storeSt = await (await fetch(L8083 + '/store/state')).json(); } catch { }
  draw(); }
async function refreshAll() { await loadList(); await refreshStore(); }
// (pre: a list already in hand, the last good one kept below; without it the launcher's /menu is asked, and a good answer is kept)
async function loadList(pre) { let m = pre || {games: [], wifi: {}}; if (!pre) try { m = await (await fetch(L8082 + '/menu' + (SHELF ? '?shelf=' + encodeURIComponent(SHELF) : ''))).json(); keepList(m); } catch {}
  const BR = m.browser === false ? [] : BROWSER;
  net = {wifi: m.wifi === null ? null : m.wifi || {}, live: (m.games || []).reduce((a, g) => a + (+g.live || 0), 0)};
  const old = new Map(ALL.map(g => [g.id, g])); CFG.clear();
  const list = (m.games || []).filter(g => !['ultra-settings', '_home', 'store', 'connect'].includes(g.id)).concat(BR).map(g => {
    const isNew = !SHELF && (globalThis.ultraNewGames ? ultraNewGames.isNew(g.id) : !!seenIds && !seenIds.includes(g.id)), o = old.get(g.id), name = title(g.name);
    const updated = !SHELF && globalThis.ultraNewGames && ultraNewGames.updated ? ultraNewGames.updated()[g.id] || null : null;
    return prepGame(o ? Object.assign(o, g, {name, isNew, updated, builtin: '', setAside: ''}) : Object.assign({}, g, {name, isNew, updated})); });
  if (!SHELF) store('seen', (m.games || []).map(g => g.id).concat(BR.map(g => g.id)));
  for (const g of list) if (g.id === 'together' || g.id === 'studio') Object.assign(g, {sys: true, cats: []});
  // games from the account's library still on their way (library_sync.mjs): a tile at once, "Downloading", playable when it lands
  const pend = (SHELF || !globalThis.ultraLibrary ? [] : ultraLibrary.pending()).concat(SHELF ? [] : WANTED.map(w => ({tile: w.id, name: w.name, phase: 'waiting', wanted: true}))).concat(Q.get('syncdemo') ? (() => { try { return JSON.parse(Q.get('syncdemo')); } catch { return []; } })() : []); libSig = libSigOf(pend);
  const dl = pend.filter(p => !list.some(g => g.id === p.tile)).map(p => prepGame(Object.assign(old.get(p.tile) || {}, {id: p.tile, name: p.name || p.tile, mine: !!p.mine,
    tagline: p.wanted ? '' : p.phase === 'waiting' ? tr('Downloads when you stop playing') : p.phase === 'full' ? tr('No room on the card') : p.phase === 'error' ? tr('Could not install. It tries again soon') : p.mine ? tr('Installing from My games') : tr('Downloading from your library'), noplay: true, isNew: true, where: p.where, sync: p.phase === 'downloading' ? 'syncing' : p.phase === 'full' ? 'full' : p.phase === 'error' ? 'failed' : 'waiting', pct: p.pct ?? null, need: p.need || 0, wanted: !!p.wanted, downloading: dlText(p)})));
  const games = list.filter(g => !g.sys); ALL = (SHELF || !one || Q.get('onetile') === '0' ? games : one.oneTile(games, cfgOf, one.notes(STATEDIR()))).concat(dl, list.filter(g => g.sys)); }
let net = {wifi: {}, live: 0}, libSig = '', WANTED = [], MINE = [], RMV = {}, SHARED = [], INV = null, CABLE = '';
// THE LAST GOOD LIST (0.3.6): the menu draws its tiles at once from the list the launcher gave last time (covers come from the files on
// the card, pack/ and each game's art, so nothing else is needed), then asks /menu, the battery and the store and updates in place.
// The first start on a new card has none and waits for /menu as before. ?nocache=1 for tests of that path.
const keepList = m => { if (SHELF || !m || !Array.isArray(m.games) || !m.games.length) return; const k = {games: m.games, browser: m.browser, connect: m.connect};
  try { if (JSON.stringify(k) !== JSON.stringify(store('menu'))) store('menu', k); } catch {} };
const lastList = () => { if (SHELF || Q.get('nocache')) return null; const m = store('menu'); return m && Array.isArray(m.games) && m.games.length ? m : null; };
const dlText = p => p.phase === 'downloading' && p.pct != null ? p.pct + '%' : tr('Syncing'), libSigOf = l => l.map(p => p.tile + p.phase + dlText(p)).join();
// the list, the battery and the store asked after a start drawn from the last list; the tiles change in place (focus kept by build)
async function freshen() { await loadList();  await refreshStore(); draw();
  console.log('[home] list asked again: ' + ALL.length + ' games'); }   // i18n-ok
async function start() { const T0 = now(); let N = 0; bootOpen(); const Tk = bootTrack; kick(); const keptL = lastList();
  if (keptL) await Tk(loadList(keptL));   /* (the last good list: drawn now, asked again once the menu is up, freshen below) */
  else { await Tk(loadList()); await Tk(Promise.race([refreshStore(), new Promise(r => setTimeout(r, 250))])); }
  const was = store('where') || {}, from = back ? back.id : null, at = from && (key(byId(was.id) || {}) === from || was.id === from) ? was : {}; place = placesFor(KID).includes(Q.get('place') || at.place) ? Q.get('place') || at.place : 'games'; if (['account', 'settings'].includes(place)) place = 'games'; stack = [ROOT[place]]; if (VIEWS[place]) enterMedia(VIEWS[place]);
  ready = true; const demo = !!(globalThis.ultraDemo && ultraDemo.on && ultraDemo.on()), first = FIRSTRUN && !demo; if (FIRSTRUN && demo) holdJobs(false); const g0 = from && byId(from);
  // (made, not shown: the page's pictures are asked for now, and it comes up whole when they are here, or after half a second without)
  if (!HIDE) { const here = firstPics(5); ui.show({...shown(), focus: 'content'}); logoOff = true; if (first) welcome(+(Q.get('wstep') || store('firstrun') || 0)); else show({fresh: true, focus: 'content', row: g0 ? at.row || 'g:' + g0.id : null}); ui.now(); N = PICS.size; await Tk(here(keptL ? 700 : 500)); ui.redraw(); veil(true); }
  requestAnimationFrame(() => { globalThis.ultraMenuUp = true; console.log('[home] ready ' + Math.round(now()) + ' ms after the program started, ' + ALL.length + tr(' games, ') + Math.round(now() - T0) + ' ms of it for the list' + (keptL ? ' (the last list; asked again now)' : '') + ', ' + N + ' pictures');   // i18n-ok
    console.log('[home] places: ' + kitPlaces().map(p => p.id).join(' | '));   // i18n-ok
    if (keptL) freshen(); if (BOOT) { BOOT.out = now(); kick(); }
    if (back) { const g = byId(back.id); if (g) fetch(L8082 + '/running').then(r => r.json()).catch(() => ({})).then(j => { const l = (j && j.left) || j || {}; if (l.code && l.game === g.id && mode === 'home') { bootEnd(); crashCard(g, back.secs, l.memory); } else showLeft(g, back.secs, l.saved); }); }
    // (for tests and pictures: ?place= a place, ?detail=ID a game's page, ?media=, ?q= words to search for, ?problem= a card, ?remove=, ?row= the chosen row's id)
    setTimeout(async () => { const gq = id => byId(id) || gamesHere().find(g => g.id === id), Z = k => Q.get(k); if (Z('q')) { q = Z('q'); draw(); } if (['account', 'settings'].includes(Z('place'))) { bootEnd(); openPlace(Z('place'), !!Z('side')); } if (Z('detail') || Z('publish')) { await refreshStore(); const g = gq(Z('detail') || Z('publish')); if (g) { open(gamePage(g)); if (Z('publish')) open(publishPage(g)); } } if (Z('media')) { if (Z('media') === 'external') openMedia('external'); else openPlace(Z('media')); } if (Z('remove') && gq(Z('remove'))) removeLater(gq(Z('remove'))); if (Z('row')) show({row: Z('row')}); if (PROBLEMS[Z('problem')]) { bootEnd(); problemCard(Z('problem'), gq(Z('game')) || ALL[0]); } else setTimeout(checkDrive, 700); if (BENCH) bench(); }, 520); });
  setInterval(async () => { try { const m2 = await (await fetch(L8082 + '/menu')).json(); net = {wifi: m2.wifi === null ? null : m2.wifi || {}, live: 0}; } catch {} if (drawable()) ui.show({}); if (nowLine) pollNow(); }, 20000);   /* (the clock) */
  setInterval(() => { if (mode === 'home' && !go) refreshStore(); }, 120000);
  // an update over the USB cable (the USB update tool (ultra-usb-arrived.sh) writes the state on the device): progress, then the result
  let usbSeen = '', usbOn = null, usbT0 = 0;
  setInterval(async () => { try { const u = await (await fetch(L8082 + '/usb')).json(), d = u.update || {}, k = JSON.stringify(d);
      if (usbOn !== null && usbOn !== !!u.online) { await refreshNet(); say(u.online ? tr('Online via USB') : tr('USB cable out: offline')); }
      usbOn = !!u.online; if (k === usbSeen || !d.state) return; usbSeen = k;
      let t = {updating: tr('Updating… ') + d.pct + '%', waiting: tr('Update waiting for the game to close'), updated: tr('Updated to ') + d.version, uptodate: tr('Up to date (') + d.version + ')', rolledback: tr('Update failed: nothing changed'), failed: tr('Update stopped: nothing changed')}[d.state];
      if (d.state === 'updating' && !usbT0) usbT0 = Date.now() - 5000;
      if ((d.state === 'updated' || d.state === 'uptodate') && globalThis.ultraNewGames) { ultraNewGames.scan('usb'); const n = ultraNewGames.since(usbT0 || Date.now() - 9e5); usbT0 = 0;
        t = n ? (d.state === 'updated' ? tr('Updated to ') + d.version + ' · ' : '') + n + (n === 1 ? tr(' new game added') : tr(' new games added')) : tr('Up to date (') + d.version + ')'; refreshAll(); }
      if (t) say(t); } catch {} }, 2000);
  wake(); }
// NEW GAMES: a game that arrives while the menu is open gets its tile now; NEW follows the record (ultraNewGames)
if (globalThis.ultraNewGames) ultraNewGames.redraw = () => { if (ready) kick(); };
let ngBusy = false;
// YOUR OWN GAMES, copied from the drive beside the menu's start (home.sh, FAST START 16 Dec 2026): when the copy added or took off a game
// it writes /run/r36-games-changed, and the list is read again here
setInterval(async () => { if (!ready || SHELF || ngBusy || !fsMod) return; try { if (!fsMod.existsSync('/run/r36-games-changed')) return; fsMod.unlinkSync('/run/r36-games-changed'); } catch { return; }
  ngBusy = true; try { await refreshAll(); } catch {} ngBusy = false; }, 1000);
setInterval(async () => { if (!ready || SHELF || ngBusy || !globalThis.ultraNewGames) return; ngBusy = true;
  try { const f = ultraNewGames.fresh(), up = ultraNewGames.updated ? ultraNewGames.updated() : {}; let ch = false; for (const g of ALL) { const n = !g.sys && !!f[g.id], u = !g.sys && up[g.id] || null; if (!!g.isNew !== n) { g.isNew = n; ch = true; } if ((g.updated && g.updated.at) !== (u && u.at)) { g.updated = u; ch = true; } }
    if (Object.keys(f).some(id => !byId(id))) { await loadList(); ch = true; }
    if (globalThis.ultraLibrary) { const p = ultraLibrary.pending(); if (libSigOf(p) !== libSig) { await loadList(); ch = true; } }
    if (ch) draw(); } catch {} ngBusy = false; }, 3000);
globalThis.ultraMenuShows = () => mode === 'photo' || mode === 'movie';   /* (ultra_menu_dark.mjs: the screen stays on) */
globalThis.ultraFrame = () => { if (ready) kick(); };   /* (a layer over the still menu changed: the same picture once more, for the runtime to put it over) */
const status = () => { if (drawable() && ui.shown && mode === 'home') ui.show({}); else if (embed && setg() && setg().open) setg().status(); kick(); };   // (the page again only when the clock, the battery or Wi-Fi reads differently: logoKey)
globalThis.ultraSystemRedraw = globalThis.ultraStatusChanged = () => { if (ready) status(); };
// ---------- ?bench=1: a person browsing, by real key events: single steps, a held run down and up, a page opened and closed, rests ----------
const BENCH = Q.get('bench') ? {frames: [], keys: []} : null;
async function bench() { const wait = ms => new Promise(r => setTimeout(r, ms)), ev = (type, k) => dispatchEvent(new KeyboardEvent(type, {key: k})), one1 = k => { ev('keydown', k); ev('keyup', k); }, parts = {}; bootEnd(); let last = 0, on = true; const loop = t => { if (last) BENCH.frames.push(t - last); last = t; if (on) requestAnimationFrame(loop); };
  const part = async (name, f) => { const a = BENCH.frames.length, d = ui.draws; await f(); parts[name] = [a, BENCH.frames.length, ui.draws - d]; }, R = 'ArrowRight', L = 'ArrowLeft', D = 'PageDown', U = 'PageUp', walk = [D, D, R, D, L, D, R, U, L, U, U, U]; requestAnimationFrame(loop); await wait(300);   // i18n-ok
  await part('steps', async () => { for (const k of [...walk, ...walk]) { one1(k); await wait(200); } }); await part('run', async () => { ev('keydown', D); await wait(2600); ev('keyup', D); await wait(300); ev('keydown', U); await wait(2600); ev('keyup', U); }); await part('rest', () => wait(3000)); await part('page', async () => { for (const [k, ms] of [['s', 900], [D, 400], [' ', 500], [L, 300], [L, 300], [D, 500], [D, 500], [U, 500]]) { one1(k); await wait(ms); } }); on = false;
  const st = f => { const s = f.slice().sort((a, b) => a - b), n = s.length; return n ? {frames: n, fps: +(1000 / (s.reduce((a, b) => a + b, 0) / n)).toFixed(1), p50: +s[n >> 1].toFixed(1), p99: +s[Math.min(n - 1, Math.floor(n * .99))].toFixed(1), worst: +s[n - 1].toFixed(1)} : null; }, k = BENCH.keys; let rss = 0; try { rss = Math.round(process.memoryUsage().rss / 1e6); } catch {}
  console.log('[home] BENCH ' + JSON.stringify({games: ALL.length, rss, pics: PICS.size, keyAvg: +(k.reduce((a, b) => a + b, 0) / k.length).toFixed(1), keyMax: +Math.max(...k).toFixed(1), keys: k.length, all: st(BENCH.frames), ...Object.fromEntries(Object.entries(parts).map(([n, [a, b, d]]) => [n, {...st(BENCH.frames.slice(a, b)), draws: d}]))})); }   // i18n-ok
// THE WAY BACK (tools/bootspeed/launcher_keep_home_patch.py, ultra_leave.mjs). The menu waits behind the game, stopped. Leaving the game wakes
// it while the game's window still covers it: it draws the game's own last picture full screen, says so (SHOWN), and when the game's window has
// gone (GONE) the picture shrinks into the game's cover. A game that ended any other way left no picture: the menu is simply there.
const PARKDIR = (() => { try { return process.env.ULTRA_PARK_DIR || '/run'; } catch { return '/run'; } })();
const showLeft = (g, secs, saved) => { const t = [saved ? tr('Saved') : '', secs >= 60 ? dur(secs) + tr(' played') : ''].filter(Boolean).join('  ·  '); if (t) say(t); };
function lastPicture(id) { if (!fsMod) return null; try { const f = PARKDIR + '/ultra-last.rgba'; if (Date.now() - fsMod.statSync(f).mtimeMs > 8000) return null; const b = fsMod.readFileSync(f), w = b.readUInt16LE(4), h = b.readUInt16LE(6);
  if (b.toString('latin1', 0, 4) !== 'R36S' || w !== cv.width || h !== cv.height || b.length !== 64 + w * h * 4 || (id && b.toString('utf8', 8, 64).split('\0')[0] !== id)) return null; return texRaw(w, h, new Uint8Array(b.buffer, b.byteOffset + 64, w * h * 4)); } catch { return null; } }
const isGone = () => { try { const p = fsMod.readFileSync(PARKDIR + '/ultra-gone', 'utf8'); return !!p && !fsMod.existsSync('/proc/' + p); } catch { return false; } };   // (the game's program has ended, and its window with it)
const drawNow = () => { frame(now()); if (globalThis.ultraPresent) ultraPresent(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); };   // (on the screen before the next line runs)
globalThis.ultraOnPark = () => { if (!go || go.back) return false; go.at = now() - 1e4; go.texAt = now() - 1e4; frame(now()); return true; };   /* (the starting picture, whole) */
globalThis.ultraOnSettle = () => { clearTimeout(goTimer); if (mode === 'going') mode = 'home'; goEnd(); if (ready) { if (ui.shown) ui.now(); frame(now()); } };   /* (behind the game: the menu itself is what its window holds) */
globalThis.ultraOnResume = () => { if (!ready) return; clearTimeout(goTimer); const was = takeRun(), tex = lastPicture(was && was.id) || (was && byId(was.id) ? lastPicture(byId(was.id).id) : null); if (mode === 'going') mode = 'home'; goEnd();
  if (tex) { veil(true); const g = (was && byId(was.id)) || {}, im = g.id ? gamePic(g) : null, mine = go = {back: true, hold: true, g, at: now(), r: tileBox(), tex, ...(im ? {im: texOf(im), iw: im.width, ih: im.height} : {})}, t0 = now(); drawNow(); try { fsMod.writeFileSync(PARKDIR + '/ultra-home-shown', ''); } catch {}
    const wait = () => { if (go !== mine) return; if (!isGone() && now() - t0 < 2600) return setTimeout(wait, 6); go.hold = false; go.at = now(); play(SND.close); console.log('[home] the way back starts ' + Math.round(now() - t0) + ' ms after the menu woke, at ' + Date.now()); kick(); }; wait(); }
  else { drawNow(); try { fsMod.writeFileSync(PARKDIR + '/ultra-home-shown', ''); } catch {} kick(); }   /* (drawn, with no picture to shrink: the program above need not wait) */
  fetch(L8082 + '/running').then(r => r.json()).catch(() => ({})).then(j => { const l = (j && j.left) || {}, g = was && byId(was.id); if (g && l.code && l.game === g.id && mode === 'home') crashCard(g, was.secs, l.memory); else if (g) setTimeout(() => showLeft(g, was.secs, l.saved), GROW + 150); });
  setTimeout(() => refreshAll().then(draw).catch(() => {}), 1500); };
if (globalThis.ultraOnLanguage) globalThis.ultraOnLanguage(() => { if (ready) draw(); });
start();
