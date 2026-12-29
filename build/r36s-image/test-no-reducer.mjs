// Checked-against: overlay/opt/r36/pack/launcher.mjs (--no-memory-reducer for games, 26 Dec 2026), Node 22.24 / V8 12.4 --memory-reducer. 26 Dec 2026.
// A GAME WITHOUT THE CLEARING BY THE CLOCK STILL CLEARS WHEN ROOM RUNS SHORT, and holds no less before it ends than it did with it. Four kinds of game, each with the flag and without:
//   old      objects that live a while and are let go, 40 MB alive at a time    buffers  big buffers, 96 MB of them alive at a time    short  the same under a heap of 96 MB    hoard  lets nothing go: how much it held at its end
import {spawnSync} from 'node:child_process'; import {fileURLToPath} from 'node:url';
const me = fileURLToPath(import.meta.url), kind = process.argv[2], rss = () => Math.round(process.memoryUsage().rss / 1048576), one = i => ({i, a: Array.from({length: 120}, (_, k) => k + i / 3)});   // about 1 KB
if (kind) { let peak = 0, held = 0; const keep = []; const see = () => { peak = Math.max(peak, rss()); };
  if (kind === 'old' || kind === 'short') for (let i = 0; i < 900000; i++) { keep[i % 40000] = one(i); if (i % 20000 === 0) see(); }
  if (kind === 'buffers') for (let i = 0; i < 1500; i++) { keep[i % 24] = new Uint8Array(4 << 20).fill(1); if (i % 10 === 0) { see(); await new Promise(r => setImmediate(r)); } }
  if (kind === 'hoard') for (let i = 0; ; i++) { keep.push(one(i)); if (i % 1000 === 0) process.stdout.write('held ' + i + '\n'); }
  console.log('peak', peak, 'kept', keep.length); process.exit(0); }
let bad = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); bad += !c; };
const run = (k, flag) => { const heap = k === 'short' || k === 'hoard' ? ['--max-old-space-size=96'] : [], r = spawnSync(process.execPath, ['--max-semi-space-size=16', '--trace-gc', ...heap, ...(flag ? ['--no-memory-reducer'] : []), me, k], {encoding: 'utf8', maxBuffer: 64 << 20, timeout: 120e3});
  const big = (r.stdout.match(/Mark-Compact/g) || []).length, peak = +(/peak (\d+)/.exec(r.stdout) || [])[1] || 0, held = +((r.stdout.match(/held \d+/g) || []).pop() || '0').replace(/\D/g, ''); return {code: r.status, big, peak, held}; };
for (const k of ['old', 'short', 'buffers']) { const a = run(k, false), b = run(k, true); ok(b.code === 0 && b.big > 0, `${k}: goes to its end and clears by itself (${b.big} big clearings, as today ${a.big})`); ok(b.peak <= a.peak * 1.2 + 8, `${k}: holds at most ${b.peak} MB (as today ${a.peak})`); }
{ const a = run('hoard', false), b = run('hoard', true); ok(a.code !== 0 && b.code !== 0 && b.held >= a.held * .95, `hoard: ends when it held ${b.held} things (as today ${a.held}), after ${b.big} big clearings (${a.big})`); }
console.log('NO REDUCER TEST', bad ? 'FAILED (' + bad + ')' : 'PASSED'); process.exit(bad ? 1 : 0);
