// Checked-against: native/ultra_gpuc.c (the counters read and their order), ultra-run.mjs tick() (the frame's own JS time) and
// ultra_webgl2.mjs __present (the layer, draw and swap split), Mesa 26.0.4 src/panfrost/perf/G31.xml (what each counter counts).
// THE FRAME'S LIMIT (R36 Games OS 0.3.8): every frame's time split into our code (JS, then drawing), the GPU's vertex/tiler
// work, its fragment work, memory traffic, and the hand-off of the picture to the screen; the frame is put down to the one that
// was largest, and by how much it ran over the frame's budget. On only for tests and ?ultrastats (the counters are a root-only
// switch on the console, r36-gpu-counters). Replaces the triangle and draw-call guesses with measured shares.
//
// A counter source is {ok, why, dump(u32, frameMs, mhz) -> ns spent, close()}: realSource reads the Mali through the native
// addon; fakeSource makes counts from a profile, for tests and for runs with no Mali (the PC, qemu).

import {performance} from './ultra_realtime.mjs';
export const NAMES = ['gpuActive', 'js0', 'js1', 'tiler', 'frag', 'core', 'compute', 'rdBeats', 'wrBeats', 'rdStall', 'wrStall', 'tris', 'visible', 'quads', 'posShade', 'instr'];
const I = Object.fromEntries(NAMES.map((n, i) => [n, i]));
export const RESOURCES = ['cpu', 'vertex', 'fragment', 'memory', 'handoff'];
// The memory bus: a beat is the L2's external bus width (G31: 128 bits = 16 bytes; Mali L2_EXT_*_BEATS), peak is the RK3326's
// 32-bit DDR3/LPDDR3 at 1056 MT/s (4.2 GB/s); the share is measured traffic against that peak, so 80 % already means bound.
// (0.3.8, gpu-counters.md 7) the card's kernel has the PX30 DMC devfreq (ROCKNIX 026-px30-dmc-devfreq, simple_ondemand, OPPs 194
// to 528 MHz and up): the DDR clock moves with load, so peakGBs may be a function, read at each dump: ddrPeakGBs() below. 4.2 is the fallback.
export const MEM = {beatBytes: 16, peakGBs: 4.2};

export function realSource(native, opts = {}) {
  if (!native || typeof native.gpucOpen !== 'function') return {ok: false, why: 'the addon has no counters (built before 0.3.8)', dump: () => -1, close() {}};
  if (opts.enable) { try { opts.enable(); } catch (e) { return {ok: false, why: 'could not switch the counters on: ' + e.message, dump: () => -1, close() {}}; } }
  const r = native.gpucOpen();
  if (r[0] !== 0) { const why = {[-38]: 'the counters are off (panfrost unstable_ioctls; r36-gpu-counters on)', [-16]: 'another program holds the counters', [-13]: 'no access to the GPU render node', [-2]: 'no GPU render node', [-19]: 'the GPU is not a Mali on panfrost'}[r[0]] || 'error ' + r[0];
    if (opts.disable) try { opts.disable(); } catch {} return {ok: false, why, dump: () => -1, close() {}}; }
  return {ok: true, why: null, cores: r[1], l2: r[2], gpuId: r[3], dump: u32 => native.gpucDump(u32), close() { try { native.gpucClose(); } catch {} if (opts.disable) try { opts.disable(); } catch {} }};
}

// profile(frameIndex) -> busy shares of the frame for each unit, and memory: {frag, tiler, vertex, gpu, mem} (0..1; mem is a share of the
// bus peak over the frame) or bytes moved {rd, wr}
export function fakeSource(profile, opts = {}) {
  let n = 0; const costNs = opts.costNs ?? 20000;
  return {ok: true, why: null, fake: true, cores: 1, l2: 1, gpuId: 0x7093, close() {},
    dump(u32, frameMs, mhz) { const p = profile(n++) || {}, cyc = Math.max(0, frameMs) * mhz * 1000, c = s => Math.round(Math.min(1, Math.max(0, s || 0)) * cyc);
      u32.fill(0); u32[I.frag] = c(p.frag); u32[I.js0] = c(p.frag); u32[I.tiler] = c(p.tiler); u32[I.js1] = c(Math.max(p.vertex || 0, p.tiler || 0));
      u32[I.gpuActive] = c(p.gpu ?? Math.min(1, (p.frag || 0) + Math.max(p.vertex || 0, p.tiler || 0) * .5));
      const memB = (p.mem || 0) * MEM.peakGBs * 1e6 * Math.max(0, frameMs); u32[I.rdBeats] = Math.round(((p.rd || 0) + memB * .75) / MEM.beatBytes); u32[I.wrBeats] = Math.round(((p.wr || 0) + memB * .25) / MEM.beatBytes); return costNs; }};
}

const most = a => a.reduce((m, x) => (x > m ? x : m), 0);   /* (not Math.max(...a): a long run has more values than the stack holds) */
const pct = (a, p) => { if (!a.length) return 0; const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
const r2 = v => Math.round(v * 100) / 100, r4 = v => Math.round(v * 1e4) / 1e4;

// createSampler({source, mhz, budgetMs, now, keep}): frame({frameMs, jsMs, drawMs, swapMs}) after each frame's picture is handed
// over; window() is the averages since it was last asked (the live report), summary() the run's limits table.
const MORE = ['dumpNs', 'peakGBs', 'costMs'], COLS = ['frameMs', 'jsMs', 'drawMs', 'swapMs', 'memGBs', 'gpuPct', 'fragPct', 'tilerPct', 'vertexPct', 'memPct', 'memMB', 'tris', 'quads', 'mhz', 'bound', 'boundMs', 'over', 'slow', ...RESOURCES.map(k => k + 'Ms'), ...MORE];   /* (in the order a frame's record has them) */
export function createSampler({source, mhz = () => 520, budgetMs = 1000 / 30, now = () => performance.now(), keep = 36000, mem = MEM, stuckMs = 200, onStuck = () => {}} = {}) {
  // (26 Dec 2026) ONE STUCK READ SWITCHES THE READER OFF for the rest of the run, and the summary says so. A read takes about 1 ms (35 ms the longest seen in 30 games); with Reactor Raid 1.1.0 every read
  // waited a whole second, so the game showed 1 picture a second in every test run and 28 to 30 from Home. Why that game makes a read stick is not known.
  let stuck = null;
  const u32 = new Uint32Array(NAMES.length), win = []; let budget = budgetMs;
  // every frame is kept to the end of the run, as numbers in one block (about 110 bytes a frame, and only what is used takes memory). It was an object a frame, 1974 bytes:
  // 3 MB a minute on the console, which looked like a leak in the game (23 Dec 2026)
  const kept = new Float32Array(keep * COLS.length); let n = 0; const col = k => { const c = COLS.indexOf(k), v = []; for (let i = 0; i < n; i++) { const x = kept[i * COLS.length + c]; if (x === x) v.push(k === 'costMs' ? x : r2(x)); } return v; };
  const put = (f, more) => { for (let c = 0, at = n * COLS.length; c < COLS.length; c++) { const k = COLS[c], v = k === 'bound' ? RESOURCES.indexOf(f.bound) : k in more ? more[k] : f[k]; kept[at + c] = v == null ? NaN : +v; } n++; };
  const frameAt = i => { const f = {}; for (let c = 0; c < COLS.length; c++) { const k = COLS[c], v = kept[i * COLS.length + c]; if (MORE.includes(k)) continue; if (k === 'bound') f[k] = RESOURCES[v]; else if (k === 'slow') f[k] = v === 1; else if (v === v) f[k] = r2(v); else if (k.endsWith('Ms')) f[k] = null; } return f; };
  const peakOf = typeof mem.peakGBs === 'function' ? mem.peakGBs : () => mem.peakGBs;
  const frame = ({frameMs, jsMs = 0, drawMs = 0, swapMs = 0}) => {
    const a = now(), more = {dumpNs: null, peakGBs: null, costMs: null}; const f = {frameMs: r2(frameMs), jsMs: r2(jsMs), drawMs: r2(drawMs), swapMs: r2(swapMs)};
    const demand = {cpu: jsMs + drawMs, handoff: swapMs, vertex: null, fragment: null, memory: null};
    if (source && source.ok && frameMs > 0) { const m = mhz(), d0 = now(), ns = source.dump(u32, frameMs, m), took = now() - d0;
      if (took > stuckMs) { stuck = {readMs: Math.round(took), atFrame: n}; source.ok = false; source.why = 'a read took ' + stuck.readMs + ' ms at picture ' + n + ': off for the rest of the run'; try { source.close(); } catch {} onStuck(source.why); }
      if (ns >= 0) { const perMs = m * 1000; more.dumpNs = ns;
        demand.fragment = u32[I.frag] / perMs; demand.vertex = Math.max(u32[I.js1], u32[I.tiler]) / perMs;
        const gbs = peakOf(), bytes = (u32[I.rdBeats] + u32[I.wrBeats]) * mem.beatBytes; demand.memory = bytes / (gbs * 1e6); f.memGBs = r2(gbs); more.peakGBs = gbs;   /* (bytes a ms at this dump's DDR rate) */
        f.gpuPct = r2(100 * u32[I.gpuActive] / (perMs * frameMs)); f.fragPct = r2(100 * demand.fragment / frameMs); f.tilerPct = r2(100 * (u32[I.tiler] / perMs) / frameMs);
        f.vertexPct = r2(100 * demand.vertex / frameMs); f.memPct = r2(100 * demand.memory / frameMs); f.memMB = r2(bytes / 1048576); f.tris = u32[I.tris]; f.quads = u32[I.quads]; f.mhz = m; } }
    let bound = 'cpu', top = -1; for (const k of RESOURCES) if (demand[k] != null && demand[k] > top) { top = demand[k]; bound = k; }
    f.bound = bound; f.boundMs = r2(top); f.over = r2(top / budget); f.slow = frameMs > budget * 1.05;
    for (const k of RESOURCES) f[k + 'Ms'] = demand[k] == null ? null : r2(demand[k]);
    win.push(f); if (win.length > 1200) win.shift();
    more.costMs = now() - a; if (n < keep) put(f, more); return f; };
  const stat = (list, k) => { const v = list ? list.map(f => f[k]).filter(x => x != null) : col(k); return v.length ? {p50: r2(pct(v, .5)), p95: r2(pct(v, .95)), max: r2(most(v))} : null; };
  const window = (w = win.splice(0)) => { if (!w.length) return null; const o = {frames: w.length}; for (const k of RESOURCES) { const v = []; for (const f of w) if (f[k + 'Ms'] != null) v.push(f[k + 'Ms']); if (v.length) o[k] = r2(pct(v, .5)); }
    const slow = w.filter(f => f.slow); o.slow = slow.length; if (slow.length) { const c = {}; for (const f of slow) c[f.bound] = (c[f.bound] || 0) + 1; o.bound = Object.entries(c).sort((x, y) => y[1] - x[1])[0][0]; } return o; };
  const summary = () => {
    const isSlow = col('slow'), overs = col('over'), cost = col('costMs'), dumpNs = col('dumpNs'), peaks = col('peakGBs'), slow = col('bound').map((b, i) => ({bound: RESOURCES[b], over: overs[i], slow: isSlow[i]})).filter(f => f.slow), by = {}; for (const f of slow) by[f.bound] = (by[f.bound] || 0) + 1;
    const table = {}; for (const k of RESOURCES) { const s = stat(null, k + 'Ms'); if (s) table[k] = {...s, ofBudgetP95: r2(s.p95 / budget)}; }
    const shares = {}; for (const k of ['gpuPct', 'fragPct', 'vertexPct', 'tilerPct', 'memPct']) { const s = stat(null, k); if (s) shares[k] = s; }
    const worst = Object.entries(by).sort((x, y) => y[1] - x[1])[0];
    const over = worst ? r2(pct(slow.filter(f => f.bound === worst[0]).map(f => f.over), .5)) : 0;
    return {frames: n, budgetMs: r2(budget), counters: source ? (source.ok ? (source.fake ? 'fake' : 'mali') : 'off: ' + source.why) : 'off', memSource: typeof mem.peakGBs === 'function' ? mem.peakGBs.source || 'read' : 'fixed ' + mem.peakGBs + ' GB/s', table, shares,
      slowFrames: slow.length, slowBoundBy: by, limit: worst ? worst[0] : null, limitOver: over,
      verdict: worst ? `${slow.length} of ${n} frames over ${r2(budget)} ms; ${worst[1]} of them held up by ${worst[0]} (median ${over}x the budget)` : `no frame over ${r2(budget)} ms`,
      ...(stuck && {stuck}), samplerMs: {p50: r4(pct(cost, .5)), p95: r4(pct(cost, .95)), max: r4(most(cost))}, memPeakGBs: peaks.length ? {p50: r2(pct(peaks, .5)), min: r2(peaks.reduce((m, x) => (x < m ? x : m), Infinity)), max: r2(most(peaks))} : null, dumpUs: dumpNs.length ? {p50: r2(pct(dumpNs, .5) / 1000), max: r2(most(dumpNs) / 1000)} : null};
  };
  return {frame, window, /** a window's pictures, taken now and counted later: window(cut()) */ cut: () => win.splice(0), summary, frames: () => Array.from({length: n}, (_, i) => frameAt(i)), setBudget: ms => { budget = ms; }, close: () => { if (source && !stuck) source.close(); }};
}

// the GPU clock now, for turning busy cycles into time (devfreq; the runtime never sets it, standing rule). Read at EVERY dump
// (0.3.8, gpu-counters.md 7: simple_ondemand moves it inside the old 250 ms window and skewed the ms; one sysfs read, ~10 us).
// The file that answered is kept, so a dump costs one read; everyMs > 0 brings the old cached read back (tests, A/B).
export function gpuMHz(readFile, fallback = 520, {everyMs = 0, files = ['/sys/class/devfreq/ff400000.gpu/cur_freq', '/sys/class/devfreq/ff9a0000.gpu/cur_freq']} = {}) {
  let at = -Infinity, v = fallback, hit = null, missAt = -Infinity;   /* (no file answered: tried again once a second, not at every dump) */
  const read = f => { try { const hz = +String(readFile(f)).trim(); if (hz > 1e7) { v = hz / 1e6; return true; } } catch {} return false; };
  return () => { const t = performance.now(); if (everyMs > 0) { if (t - at < everyMs) return v; at = t; }
    if (hit && read(hit)) return v; if (!hit && t - missAt < 1000) return v; hit = null; for (const f of files) if (read(f)) { hit = f; break; } if (!hit) missAt = t; return v; };
}

// the DDR's peak now, GB/s: the memory controller's devfreq clock (the PX30 DMC: /sys/class/devfreq/dmc, or any devfreq whose name
// has dmc) x 2 transfers a clock (DDR) x 4 bytes (32-bit bus); 528 MHz is 4.22 GB/s. Read at each dump like the GPU clock; the
// runtime never sets it. No DMC devfreq (an older kernel, the PC): the fixed MEM.peakGBs, said in the summary's memSource.
export function ddrPeakGBs(readFile, listDir, fallback = MEM.peakGBs, {busBytes = 4, base = '/sys/class/devfreq'} = {}) {
  let file; try { const d = listDir(base).filter(n => /dmc/i.test(n)).sort(); file = d.length ? base + '/' + d[0] + '/cur_freq' : null; } catch { file = null; }
  let v = fallback;
  const fn = () => { if (!file) return v; try { const hz = +String(readFile(file)).trim(); if (hz > 1e7) v = hz * 2 * busBytes / 1e9; } catch {} return v; };
  fn.source = file || 'fixed ' + fallback + ' GB/s'; return fn;
}
