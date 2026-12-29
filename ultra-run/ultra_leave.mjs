// Checked-against: ultra-run.mjs (finish(): saves flushed, then native.close(); SIGUSR2 and SIGCONT park the menu), ultra_webgl2.mjs (__present,
// __setProbe: called with the whole picture drawn, before the swap), native/ultra_native.c (grab: the screen's picture, bottom row first),
// ultra_run_launcher.py with tools/bootspeed/launcher_keep_home_patch.py (/leaving wakes the parked menu, answers when it has drawn),
// games/_home/home.mjs (ultraOnResume reads LAST, shrinks it into the game's tile once GONE is written). 14 Dec 2026.
// LEAVING A GAME. The menu is awake and drawn under the game before the game's window goes, showing the game's own last picture, so the
// only thing on the screen is that picture shrinking into its tile: no starting picture, no loading screen, no black.
//   last picture -> LAST, /leaving -> the menu draws it and says so -> this window closes -> GONE -> the menu plays the way back
import {setTimeout, clearTimeout} from './ultra_realtime.mjs';
import {writeFileSync, renameSync} from 'node:fs'; import http from 'node:http';
export const DIR = process.env.ULTRA_PARK_DIR || '/run', LAST = DIR + '/ultra-last.rgba', GONE = DIR + '/ultra-gone';

/** the game's last picture, as the player saw it, to LAST: 64 bytes "R36S", width, height, game id, then RGBA rows from the top. over: layers the person goes on seeing but the picture must not have (your AI's line, ultra_stage.mjs) */
export function keepLast(gl, native, w, h, game, file = LAST, over = null) { if (!gl || !gl.__hasCopy || !gl.__hasCopy()) return false; let px = null; gl.__setProbe(grabs(native, w, h, over, p => { px = p; })); gl.__present(); return px ? keepPicture(px, w, h, game, file) : false; }
const grabs = (native, w, h, over, done) => (a, b, c, draw) => { const px = new Uint8Array(w * h * 4); native.grab(px); if (over) { const L = over(); if (L.length) draw(L, 0); } done(px); };
/** the same from a page that keeps no copy of its picture (the menu): from the next one it draws. done({w, h, data} or null) */
export function keepNext(gl, native, w, h, game, file, over, done) { gl.__setProbe(grabs(native, w, h, over, px => { let p = null; try { p = keepPicture(px, w, h, game, file); } catch {} done(p); })); }
function keepPicture(px, w, h, game, file) { const row = w * 4;
  const out = Buffer.alloc(64 + px.length); out.write('R36S'); out.writeUInt16LE(w, 4); out.writeUInt16LE(h, 6); out.write(String(game).slice(0, 54), 8);
  for (let y = 0; y < h; y++) out.set(px.subarray((h - 1 - y) * row, (h - y) * row), 64 + y * row); const a = new Uint8Array(out.buffer, out.byteOffset + 64, px.length); for (let i = 3; i < a.length; i += 4) a[i] = 255;
  writeFileSync(file + '.new', out); renameSync(file + '.new', file); return {w, h, data: a}; }

/** the pause card is open: the menu behind is made ready (its memory back from swap), so leaving is quick */
export const warmMenu = () => { http.get(`http://127.0.0.1:${process.env.ULTRA_RUN_PORT || 8082}/warm`, r => r.resume()).on('error', () => {}); };
/** asks the launcher to wake the menu under this window; resolves when it has drawn, or after ms, whichever is first */
export const wakeMenu = (saved, ms = 2200) => new Promise(done => { const t = setTimeout(done, ms, false), end = v => { clearTimeout(t); done(v); };
  const q = http.get(`http://127.0.0.1:${process.env.ULTRA_RUN_PORT || 8082}/leaving?pid=${process.pid}&saved=${saved ? 1 : 0}`, r => { let b = ''; r.on('data', d => { b += d; }); r.on('end', () => end(b === 'shown' || b === 'aside' ? b : false)); r.on('error', () => end(false)); }); q.on('error', () => end(false)); });
export const gone = () => { try { writeFileSync(GONE, String(process.pid)); } catch {} };
