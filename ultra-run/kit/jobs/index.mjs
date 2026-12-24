// Checked-against: ultra_worker.mjs (a bare Worker), kit/stream (which place to load, on the game's thread), dev/cores/core-bench (its one-off hand-over). 20 Dec 2026.
// WORK SHARED WITH OTHER CORES. A job is a plain function over a share of a list: the same function runs on a worker or on the game's thread, so the answers are the same with workers, without them, and in any browser.
//   far.mjs:   export const jobs = {smoke(mem, from, to, args) { for (let i = from; i < to; i++) mem.pos[i] += args[0]; }};
//   game:      const J = await createJobs({module: new URL('./far.mjs', import.meta.url), memory: {pos: [Float32Array, 9000]}});
//              const r = J.start('smoke', 9000, {share: 1000, args: [dt]});  ... other work ...  r.finish();  use J.mem.pos
// WHAT MAY BE LATE, the whole rule: call finish() before you read what this picture needs: this thread does the shares nobody has taken, then waits for those under way. For what may come a picture later
// (scenery, far traffic) pass {late: true}, look at r.done each picture, and go on showing the last finished copy until it is true. The player's own car is never late: work it out where it is.
// A job may touch only its own from..to, must ask for nothing random, and must not read what another share writes. Make a share 0.5 ms or more on a console: waking a worker costs the game's thread about 6 us on a Pi 5.
// With no Worker or no shared memory every job runs on this thread, inside finish() or the first look at done.
const SLOTS = 16, HEAD = 4, SLOT = 8, ARGS = 8;   // ints a slot: turn and next share, shares left, job, count, share, late, failed
export const LAYOUT = {SLOTS, HEAD, SLOT, ARGS, bytes: (HEAD + SLOTS * SLOT) * 4 + SLOTS * ARGS * 8};
export const viewsOf = (ctl, mem, shape) => { const M = {}; for (const [k, T, at, n] of shape) M[k] = new globalThis[T](mem, at, n); return {C: new Int32Array(ctl, 0, HEAD + SLOTS * SLOT), A: new Float64Array(ctl, (HEAD + SLOTS * SLOT) * 4, SLOTS * ARGS), M}; };
/** one share of slot s if there is one to take: true when it did one. The turn is in the same number as the share, so a slot given to a new job meanwhile is never mistaken for the old one */
export function takeOne(V, fns, s) { const {C, A, M} = V, o = HEAD + s * SLOT;
  for (;;) { const was = Atomics.load(C, o), n = was & 0xFFFF, job = C[o + 2], count = C[o + 3], share = C[o + 4]; if (Atomics.load(C, o + 1) <= 0 || share <= 0 || n * share >= count) return false;
    const args = A.slice(s * ARGS, (s + 1) * ARGS); if (Atomics.compareExchange(C, o, was, was + 1) !== was) continue;
    try { fns[job](M, n * share, Math.min(count, (n + 1) * share), args); } catch (e) { Atomics.store(C, o + 6, 1); Atomics.sub(C, o + 1, 1); throw e; } Atomics.sub(C, o + 1, 1); return true; } }
export async function createJobs({module, memory = {}, workers = 1, startMs = 5000, stuckMs = 1000, log = console.warn}) {
  const far = await import(String(module)), names = Object.keys(far.jobs), fns = names.map(n => far.jobs[n]), shape = []; let at = 0;
  for (const k in memory) { const [T, n] = memory[k]; at = Math.ceil(at / 8) * 8; shape.push([k, T.name, at, n]); at += n * T.BYTES_PER_ELEMENT; }
  const can = workers > 0 && typeof Worker !== 'undefined' && typeof SharedArrayBuffer !== 'undefined' && globalThis.crossOriginIsolated === true, Mem = can ? SharedArrayBuffer : ArrayBuffer, ctl = new Mem(LAYOUT.bytes), mem = new Mem(Math.max(8, at)), V = viewsOf(ctl, mem, shape), {C, A} = V, busy = new Array(SLOTS).fill(null), stats = {jobs: 0, sharesHere: 0, noRoom: 0, waitedMs: 0};
  let live = []; const stop = why => { if (why) log('[jobs] workers off, work goes on here: ' + why); for (const w of live) w.terminate(); live = []; };
  if (can) await Promise.all(Array.from({length: workers}, (_, i) => new Promise(go => { let w; const t = setTimeout(() => { if (w) w.terminate(); log('[jobs] a worker did not start in time'); go(); }, startMs);
    try { w = new Worker(new URL('./far.mjs', import.meta.url), {type: 'module', name: 'job ' + i}); } catch (e) { clearTimeout(t); log('[jobs] ' + e.message); go(); return; }
    w.onmessage = e => { clearTimeout(t); if (e.data === 'ready') live.push(w); else stop(String(e.data && e.data.error || e.data)); go(); }; w.onerror = e => { clearTimeout(t); if (e.preventDefault) e.preventDefault(); stop(e.message); go(); }; w.postMessage({ctl, mem, shape, module: String(module)}); })));
  const start = (name, count, {share = 0, args = [], late = false} = {}) => { const job = names.indexOf(name); if (job < 0) throw new Error('no such job: ' + name); if (args.length > ARGS) throw new RangeError('a job takes ' + ARGS + ' numbers at most'); share = Math.max(1, Math.ceil(share || count / ((live.length + 1) * 2)), Math.ceil(count / 60000)); const shares = Math.ceil(count / share); stats.jobs++;
    const s = busy.indexOf(null); if (s < 0 || !shares) { if (shares) { stats.noRoom++; fns[job](V.M, 0, count, Float64Array.from({length: ARGS}, (_, i) => args[i] || 0)); } return {get done() { return true; }, finish() {}}; }
    const o = HEAD + s * SLOT; C[o + 2] = job; C[o + 3] = count; C[o + 4] = share; C[o + 5] = late ? 1 : 0; C[o + 6] = 0; for (let i = 0; i < ARGS; i++) A[s * ARGS + i] = args[i] || 0;
    Atomics.store(C, o, (Atomics.load(C, o) & 0x7FFF0000) + 0x10000 & 0x7FFF0000); Atomics.store(C, o + 1, shares); if (live.length) { Atomics.add(C, 0, 1); Atomics.notify(C, 0); }
    let over = false; const close = () => { over = true; busy[s] = null; if (C[o + 6]) throw new Error('job failed: ' + name); };
    const r = {get done() { if (over) return true; if (!live.length) { r.finish(); return true; } if (Atomics.load(C, o + 1) > 0) return false; close(); return true; },
      finish() { if (over) return; for (;;) { let did; try { did = takeOne(V, fns, s); } catch { did = true; } if (!did) break; stats.sharesHere++; }   // (one that failed is marked in its slot: the rest are still done, then it is thrown)
       
        if (Atomics.load(C, o + 1) > 0) { const t = performance.now(); while (Atomics.load(C, o + 1) > 0) if (performance.now() - t > stuckMs) { over = true; stop('"' + name + '" did not end in ' + stuckMs + ' ms'); throw new Error('job stuck: ' + name); } stats.waitedMs += performance.now() - t; } close(); }}; busy[s] = r; return r; };
  return {mem: V.M, start, stats, get workers() { return live.length; }, end: () => stop()};
}
