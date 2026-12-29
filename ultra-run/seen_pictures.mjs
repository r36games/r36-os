// Checked-against: ultra-run.mjs (native = require('ultra_native.node'); every picture reaches the screen by native.swap, with --gfxthread=0 in this thread). 27 Dec 2026.
// For tests: NODE_OPTIONS=--import=<this file> SEEN_DIR=<folder> SEEN_SIZE=640x480. Every picture as it goes to the screen, from the first moment of a game's window (--shot begins at the game's own first picture, which is too late for a start).
// Kept when it differs from the one before it: SEEN_DIR/<ms since the program began>.rgba, the lowest row first.
import Module from 'node:module'; import fs from 'node:fs'; import path from 'node:path'; import {isMainThread} from 'node:worker_threads';
if (isMainThread && process.env.SEEN_DIR && /ultra-run\.mjs$/.test(process.argv[1] || '')) { const was = Module._extensions['.node'], D = process.env.SEEN_DIR, [W, H] = process.env.SEEN_SIZE.split('x').map(Number); let n = 0, last = null;
  Module._extensions['.node'] = function (m, f) { was.call(this, m, f); if (!/ultra_native\.node$/.test(f)) return; const N = m.exports, swap = N.swap;
    N.swap = function (...a) { try { const b = new Uint8Array(W * H * 4); N.gl.bindFramebuffer(0x8CA8, 0); N.gl.readPixels(0, 0, W, H, 0x1908, 0x1401, b); let d = last ? 0 : 99; if (last) for (let i = 0; i < b.length; i += 28) if (Math.abs(b[i] - last[i]) > 6) d++;
      if (d > 3) { last = b; if (n++ < 80) fs.writeFileSync(path.join(D, String(Math.round(process.uptime() * 1000)).padStart(6, '0') + '.rgba'), b); } } catch (e) { fs.appendFileSync(path.join(D, 'fault'), e.stack + '\n'); } return swap.apply(this, a); }; }; }
