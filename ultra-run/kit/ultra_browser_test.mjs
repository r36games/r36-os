// Checked-against: ultra_pc_test.mjs (plays a game in ultra-run, not in a browser) and the game-oneshot skill's
// game-proof.cjs (needs a game already served at an address and a test door object named in the game). Neither
// proves the other half of the kit's promise: that the very same folder also runs in an ordinary desktop browser.
// ultra_browser_test.mjs serves a game folder on this PC only, opens it in headless Chromium, presses the same
// scripted keys ultra-run takes, saves a picture, and fails on any page error.
//
//   PLAYWRIGHT_CORE=/path/to/playwright-core CHROME_BIN=/path/to/chrome \
//   node kit/ultra_browser_test.mjs <game folder> [--prekeys="wait:2 ENTER"] [--keys="LEFT:2 RIGHT:2"] [--seconds=20]
//        [--query="a=1"] [--out=DIR] [--size=720x720] [--shot=6]
//        [--surfaces=fail] [--first-uses=fail]
// The page is given only the graphics calls the console has (chip/console-lacks.json), so a game that calls another one stops here as it would there. For a game on three.js (its renderer announces itself, or window.__r = renderer) it also prints what the
// picture costs the graphics chip, in ms for each kind of surface (chip/surface.mjs), and the shaders and pictures first made in play, each a stop on a console. =fail makes either one fail the test.
// Keys use ultra-run's wording: NAME:seconds held, + joins keys held together, wait:seconds.
// (The browser draws with software here, so its speed says nothing; this test is about faults and the picture.)
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {readFileSync, writeFileSync, existsSync, mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {judge, line} from './chip/surface.mjs';

const ARG = {}, POS = [];
for (const a of process.argv.slice(2)) { const m = /^--([a-z-]+)(?:=(.*))?$/s.exec(a); if (m) ARG[m[1]] = m[2] === undefined ? '1' : m[2]; else POS.push(a); }
if (!POS[0] || !process.env.PLAYWRIGHT_CORE || !process.env.CHROME_BIN) { console.error('usage: PLAYWRIGHT_CORE=... CHROME_BIN=... node kit/ultra_browser_test.mjs <game folder> [--prekeys=...] [--keys=...] [--seconds=20]'); process.exit(2); }
const DIR = path.resolve(POS[0]), GAME = path.basename(DIR), SITE = path.dirname(DIR), OUT = path.resolve(ARG.out || path.join('ultra-pc-test', GAME)); mkdirSync(OUT, {recursive: true});
const cfgAt = path.join(DIR, 'ultra-game.json'), cfg = existsSync(cfgAt) ? JSON.parse(readFileSync(cfgAt, 'utf8')) : {}, T = cfg.test || {};
const [VW, VH] = String(ARG.size || '720x720').split('x').map(Number);

const HERE = path.dirname(fileURLToPath(import.meta.url)), LACKS = JSON.parse(readFileSync(path.join(HERE, 'chip/console-lacks.json'), 'utf8')).lacks, COSTS = JSON.parse(readFileSync(path.join(HERE, 'chip/surface-costs.json'), 'utf8'));
const TYPES = {'.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.wav': 'audio/wav', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.css': 'text/css'};
const server = http.createServer(async (rq, rs) => {
  let p = decodeURIComponent(new URL(rq.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  if (p === '/favicon.ico') { rs.writeHead(204); return rs.end(); }      /* (a browser asks for this by itself; a game need not have one) */
  const f = p.startsWith('/__kit/') ? path.join(HERE, p.slice(7)) : path.join(SITE, p);
  if (!f.startsWith(SITE) && !f.startsWith(HERE)) { rs.writeHead(403); return rs.end(); }
  try { const b = await readFile(f); rs.writeHead(200, {'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store'}); rs.end(b); } catch { rs.writeHead(404); rs.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + server.address().port + '/' + GAME + '/?' + (ARG.query ?? cfg.query ?? '');

const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE);
const browser = await chromium.launch({executablePath: process.env.CHROME_BIN, headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required']});
const page = await browser.newPage({viewport: {width: VW, height: VH}});
const errors = [];
page.on('pageerror', e => errors.push(String(e && e.message || e)));
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
page.on('response', r => { if (r.status() >= 400) errors.push('file not found (' + r.status() + '): ' + new URL(r.url()).pathname); });
page.on('requestfailed', r => errors.push('failed to load: ' + r.url()));
await page.addInitScript(() => { const d = window.__THREE_DEVTOOLS__ = new EventTarget(); d.addEventListener('observe', e => { if (e.detail && e.detail.isWebGLRenderer !== false && typeof e.detail.getContext === 'function') window.__r3 = e.detail; }); });   // (three.js tells a listener of this name of every renderer it makes)
await page.addInitScript(lacks => { const P = WebGL2RenderingContext.prototype, isEnabled = P.isEnabled; for (const k of lacks) try { delete P[k]; } catch {}
  const F = window.__first = {play: false, programs: 0, pictures: 0, big: 0, writes: 0, written: 0, frames: 0, passes: 0, reads: 0}, raf = () => { if (F.play) F.frames++; requestAnimationFrame(raf); }; requestAnimationFrame(raf);
  const S = window.Storage && Storage.prototype, si = S && S.setItem; if (si) S.setItem = function (k, v) { if (F.play) { F.writes++; F.written += String(v).length; } return si.call(this, k, v); };
  // (a full pass: six corners or fewer, no depth test, over a target of at least a quarter of the screen; reads: the pictures its shader names)
  const pass = (gl, c) => { if (!F.play || c > 6 || gl.isEnabled$.call(gl, gl.DEPTH_TEST)) return; const v = gl.getParameter(gl.VIEWPORT); if (v[2] * v[3] < innerWidth * innerHeight / 4) return; const p = gl.getParameter(gl.CURRENT_PROGRAM); if (!p) return; if (p.reads === undefined) { p.reads = 0; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const u = gl.getActiveUniform(p, i); if (u.type === gl.SAMPLER_2D || u.type === gl.SAMPLER_CUBE) p.reads += u.size; } } F.passes++; F.reads += p.reads; };
  P.isEnabled$ = isEnabled; const da = P.drawArrays, de = P.drawElements; P.drawArrays = function (m, f, c) { pass(this, c); return da.call(this, m, f, c); }; P.drawElements = function (m, c, t, o) { pass(this, c); return de.call(this, m, c, t, o); }; const l = P.linkProgram, t = P.texImage2D, s = P.texStorage2D; P.linkProgram = function (p) { if (F.play) F.programs++; return l.call(this, p); };
  P.texImage2D = function (...a) { if (F.play) { F.pictures++; const o = a[a.length - 1], w = a.length > 6 ? a[3] : o && o.width, h = a.length > 6 ? a[4] : o && o.height; if (w * h > 262144) F.big++; } return t.apply(this, a); }; P.texStorage2D = function (...a) { if (F.play) { F.pictures++; if (a[3] * a[4] > 262144) F.big++; } return s.apply(this, a); }; }, LACKS);
await page.goto(url, {waitUntil: 'load'});

const NAME = {ENTER: 'Enter', LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', SPACE: ' ', ESC: 'Escape', PGUP: 'PageUp', PGDN: 'PageDown', PAGEUP: 'PageUp', PAGEDOWN: 'PageDown',
  PAD_A: 'Enter', PAD_B: ' ', PAD_X: 's', PAD_Y: 'r', PAD_L1: 'x', PAD_R1: 'e', PAD_L2: 'q', PAD_R2: 'f', PAD_SELECT: 'c', PAD_START: 'Escape', PAD_DUP: 'PageUp', PAD_DDOWN: 'PageDown', PAD_DLEFT: 'ArrowLeft', PAD_DRIGHT: 'ArrowRight'};
// (a stick, LS(x,y) or RS(x,y), as the arrow keys nearest to it: a browser has no pad here)
const stick = k => { const m = /^[LR]S\(([-.\d]+),([-.\d]+)\)$/.exec(k); return m ? [+m[1] > .3 ? 'ArrowRight' : +m[1] < -.3 ? 'ArrowLeft' : '', +m[2] > .3 ? 'ArrowUp' : +m[2] < -.3 ? 'ArrowDown' : ''].filter(Boolean) : null; };
const sleep = s => new Promise(r => setTimeout(r, s * 1000));
async function press(spec) {
  for (const step of String(spec || '').split(/\s+/).filter(Boolean)) {
    const [what, secs] = step.split(':'); if (what === 'wait') { await sleep(+secs); continue; }
    const ks = what.split('+').flatMap(k => stick(k) || [NAME[k] || NAME[k.toUpperCase()] || (k.length > 1 && /^[A-Z][a-z]/.test(k) ? k : k.toLowerCase())]);
    for (const k of ks) await page.keyboard.down(k); await sleep(+secs || 0.1); for (const k of ks) await page.keyboard.up(k);
  }
}
const began = Date.now(), shotAt = +(ARG.shot || 8), seconds = +(ARG.seconds ?? 0);
const shot = (async () => { await sleep(shotAt); await page.screenshot({path: path.join(OUT, 'browser.png')}); })();
await press(ARG.prekeys ?? T.prekeys);
await page.evaluate(() => { __first.play = true; }).catch(() => {});
await press(ARG.keys ?? T.keys);
const first = await page.evaluate(() => { __first.play = false; return __first; }).catch(() => null);
if (seconds) await sleep(Math.max(0, seconds - (Date.now() - began) / 1000));
await shot;
await page.screenshot({path: path.join(OUT, 'browser-end.png')});
const seen = await page.evaluate(async () => { const R = window.__r || window.__r3; if (!R || !R.render || !R.info) return null; const {measure} = await import('/__kit/chip/surface.mjs'), at = performance.getEntriesByType('resource').map(e => e.name).find(n => /three\.module(\.min)?\.js/.test(n)), T = await import('three').catch(() => at ? import(at) : null).catch(() => null); if (!T) return null;
  const pick = await new Promise(res => { const own = Object.prototype.hasOwnProperty.call(R, 'render'), was = R.render; let best = null; R.render = function (s, c) { const b = R.info.render.calls; const r = was.call(R, s, c); if (s && s.isScene && c && c.isPerspectiveCamera) { const n = R.info.render.calls - (R.info.autoReset ? 0 : b); if (!best || n > best.n) best = {s, c, n}; } return r; }; setTimeout(() => { if (own) R.render = was; else delete R.render; res(best); }, 1500); });
  return pick && measure(R, pick.s, pick.c, T); }).catch(e => ({error: String(e).slice(0, 200)}));
const qj = existsSync(path.join(DIR, 'quality.json')) ? JSON.parse(readFileSync(path.join(DIR, 'quality.json'), 'utf8')) : {}, dev = VW > 640 ? 'ultra' : 'r36s', rate = +(qj.tiers?.[dev]?.fps ?? qj.tiers?.[dev === 'r36s' ? 'rk3326' : 'h700']?.fps ?? 30), chip = seen && seen.share ? judge(seen, COSTS, {device: dev, rate}) : null;
if (chip && chip.over.length && ARG.surfaces === 'fail') errors.push('over the graphics budget: ' + chip.over.join(', '));
if (first && (first.programs || first.big) && ARG['first-uses'] === 'fail') errors.push('first made in play: ' + first.programs + ' shaders, ' + first.big + ' large pictures');
const state = await page.evaluate(() => { for (const k of Object.keys(window)) if (/QA$/.test(k) && window[k] && typeof window[k].read === 'function') return window[k].read(); return null; }).catch(() => null);
await browser.close(); server.close();
const result = {game: GAME, url: url.replace(/:\d+\//, ':<port>/'), seconds: +((Date.now() - began) / 1000).toFixed(1), errors, state, chip, first};
writeFileSync(path.join(OUT, 'browser.json'), JSON.stringify(result, null, 1));
console.log('ultra-run browser test: ' + (cfg.name || GAME) + '   played ' + result.seconds + ' s in Chromium at ' + VW + 'x' + VH);
if (state) console.log('state at the end: ' + JSON.stringify(state));
console.log('pictures: ' + path.join(OUT, 'browser.png') + ', ' + path.join(OUT, 'browser-end.png'));
console.log(chip ? line(chip) : 'graphics chip: not worked out (' + (seen && seen.error || 'the game has no three.js renderer, or draws no 3D scene') + ')');
if (first) console.log('first made in play: ' + first.programs + ' shaders, ' + first.pictures + ' pictures (' + first.big + ' large): each is a stop on a console; make them behind the menu (createShell behind) or the load card (warm)\nin play: ' + (first.passes / Math.max(1, first.frames)).toFixed(1) + ' full passes a picture, reading ' + (first.reads / Math.max(1, first.frames)).toFixed(1) + ' pictures; ' + first.writes + ' saves written, ' + Math.round(first.written / 1024) + ' KB (each write is a wait on a console: save when a race ends or on pause)');
console.log('errors ' + JSON.stringify(errors));
process.exit(errors.length ? 1 : 0);
