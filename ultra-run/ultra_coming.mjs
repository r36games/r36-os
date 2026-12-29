// Checked-against: ultra_store_client.mjs (installSigned writes .coming.json, /store/want moves a file to the front), ultra-run.mjs and ultra_worker_boot.mjs (the only two places a game's files are read). 25 Dec 2026.
// A GAME THAT IS STILL ARRIVING: it is played as soon as its first screen is here. A file it asks for that is on its way is waited for, as a page waits for a slow network, and comes next.
//   coming(dir, id) -> null when the game is whole (nothing to ask, nothing to pay), else here(file): true once it is there, false when it is not one of the game's files (404), or throws {away: true} when loading cannot go on (503)
// A file has its name only once it is whole and its checksum is right (the store renames it then), so a file that is there can be used.
import {setTimeout} from './ultra_realtime.mjs';
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http';
const nap = ms => new Promise(r => setTimeout(r, ms));
export function coming(dir, id, {log = () => {}, port = +(process.env.ULTRA_STORE_PORT || 8083), every = 100, patience = 30000, there = fs.existsSync} = {}) {
  const mark = path.join(dir, '.coming.json'), read = () => { try { return JSON.parse(fs.readFileSync(mark, 'utf8')); } catch { return null; } }, first = read(); if (!first) return null;
  const left = new Set(first.left || []), ask = rel => new Promise(r => { const q = http.get({host: '127.0.0.1', port, timeout: 3000, path: '/store/want?id=' + encodeURIComponent(id) + '&file=' + encodeURIComponent(rel)}, a => { a.resume(); r(a.statusCode); }); q.on('timeout', () => q.destroy()); q.on('error', () => r(0)); });
  return async file => { if (there(file)) return true; const rel = path.relative(dir, file).split(path.sep).join('/'); if (!left.has(rel)) return false;
    const from = Date.now(); let still = 0, asked = 0, last = from; log('waits for', rel);
    for (;;) { const now = Date.now(); if (there(file)) { log('here after', now - from, 'ms:', rel); return true; }
      if (now - asked > 5000 || !asked) { asked = now; await ask(rel); }   // (again now and then: a loading that had stopped goes on)
      const m = read(); if (!m) return there(file); still = m.stuck ? still + now - last : 0; last = now;
      if (still > patience) throw Object.assign(new Error('still on its way: ' + rel), {away: true}); await nap(every); } }; }   // i18n-ok
