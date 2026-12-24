// Checked-against: ultra-jsbench.html in the tools folder (the same six loops as a web page; it reports to the
// console's game server log from inside a browser and cannot run in node, on a PC, or inside the PC test).
// ultra_calib.mjs times how fast this machine runs plain game-style code in the runtime's own engine (node), so the
// PC test can compare a maker's PC with the PC the kit's ratios were measured on, and with the console itself.
//   node kit/ultra_calib.mjs            prints one JSON line: the six loop times in ms and their geometric mean
// On the console (about half a minute, with no game running and the chip cool):
//   /opt/ultra-run/node/bin/node kit/ultra_calib.mjs
// and paste the line into kit/ultra-ratios.json under "console_calib".
import {fileURLToPath} from 'node:url';

const LOOPS = {
  whole: () => { let s = 0; for (let i = 0; i < 2e7; i++) { s = (s + i * i) % 1000003; } return s; },
  decimal: () => { let s = 0; for (let i = 1; i < 6e6; i++) { s += Math.sqrt(i) * 1.0001 / (i + 0.5); } return s; },
  array: () => { const a = new Float32Array(5e5); let s = 0; for (let k = 0; k < 10; k++) for (let i = 0; i < a.length; i++) { a[i] = a[i] * 0.5 + i; s += a[i]; } return s; },
  object: () => { let o = {x: 1, y: 2, z: 3}, s = 0; for (let i = 0; i < 3e6; i++) { o = {x: o.y + 1, y: o.z + i, z: o.x}; s += o.x; } return s; },
  call: () => { const f = (a, b) => a * b + 1; let s = 0; for (let i = 0; i < 1e7; i++) s = f(s, 1.0000001) % 7; return s; },
  exp: () => { let s = 0; for (let i = 0; i < 2e6; i++) s += Math.exp(-i * 1e-6) + Math.sin(i * 1e-3); return s; },
};

// Each loop runs `passes` times; the fastest pass counts (the first warms the engine up, and a busy machine only
// ever makes a pass slower, never faster).
export function calibrate(passes = 4) {
  const ms = {};
  for (const name in LOOPS) {
    let best = Infinity;
    for (let p = 0; p < passes; p++) { const a = performance.now(); LOOPS[name](); best = Math.min(best, performance.now() - a); }
    ms[name] = +best.toFixed(1);
  }
  const vals = Object.values(ms);
  return {ms, mean: +Math.exp(vals.reduce((s, v) => s + Math.log(v), 0) / vals.length).toFixed(2), node: process.version, arch: process.arch};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify(calibrate()));
