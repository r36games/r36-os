// Checked-against: ultra_gpucounters.mjs createSampler (the per-frame record: frameMs, jsMs, drawMs, swapMs, bound, <resource>Ms),
// ultra-run.mjs tick() and both pacers (the render scale through window.__r, sharpen()), kit/governor/index.mjs tierOf (quality.json tiers).
// THE FRAME GOVERNOR (R36 Games OS 0.3.8, devkit item 13, design in our notes section 5). It holds the
// game's ONE LOCKED RATE by changing WHAT IS DRAWN, never the rate and never a CPU or GPU clock (standing rules): this module
// has no file, sysfs or pacer access at all; it only returns numbers that the runtime and the game apply.
//  - GPU-bound (fragment, memory): the render scale first (window.__r, the pacers' own sharpen path; 0.05 steps down to the
//    tier floor, 0.65 at most), then the kit's effect caps. Vertex/tiler: the kit's LOD bias, then the draw distance.
//  - CPU-bound (our code): kit-side cuts only: far characters' animation every 2nd then 3rd frame, far objects' updates every
//    Nth frame, then effects (particle simulation). Never the render scale, which does not help the CPU.
//  - Hand-off (the swap): no content change; counted as a runtime/compositor issue.
// It judges on p95 over a 60-frame window in play (menus, loading and the first 8 s of play are not judged), steps down at
// once on a spike, and gives a step back only after 10 s in a row of clean windows (at most 1 frame in 60 over, as the pacer
// counts a held rate) with the bounding resource under 75 % of the budget at p95. A step given back and lost again within 30 s rests 2 min before it is tried again, doubling to 10 min.
// Without counters (normal play) the record still has JS, draw and swap: a frame over budget while our code fits is GPU-bound.

export const AXES = Object.freeze({res: [1, .65], effects: [0, 3], lodBias: [0, 3], drawDistance: [1, .6], animEvery: [1, 3], farUpdateEvery: [1, 4]});
const ladder = (axis, from, to, step) => { const out = []; for (let v = from; step > 0 ? v <= to + 1e-9 : v >= to - 1e-9; v = Math.round((v + step) * 100) / 100) out.push({axis, value: v}); return out; };
export const LADDERS = Object.freeze({
  fragment: [...ladder('res', .95, .65, -.05), ...ladder('effects', 1, 3, 1)],
  memory: [...ladder('res', .95, .65, -.05), ...ladder('lodBias', 1, 2, 1), ...ladder('effects', 1, 3, 1)],
  vertex: [...ladder('lodBias', 1, 3, 1), {axis: 'drawDistance', value: .85}, {axis: 'drawDistance', value: .7}, {axis: 'drawDistance', value: .6}, ...ladder('effects', 1, 3, 1)],
  cpu: [...ladder('animEvery', 2, 3, 1), ...ladder('farUpdateEvery', 2, 4, 1), ...ladder('effects', 1, 3, 1)],
  handoff: [],
});
export const P = Object.freeze({window: 60, settleMs: 8000, slowAt: 1.25,   /* (a frame counts as over only past a quarter of the budget: a missed refresh, not timer jitter; 36 ms frames at a held 30 cut detail on the PC) */  upMs: 10000, upShare: .75, cleanShare: .02, spikeAt: 1.5, spikeOf: 6, spikeN: 3, quietMs: 1000, giveBackMs: 30000, restMs: 120000, restMax: 600000});

const pct = (a, p) => { if (!a.length) return 0; const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
const lower = (axis, a, b) => (AXES[axis][1] < AXES[axis][0] ? a < b : a > b);   /* (is a further down the axis than b) */

// which resource held a frame up, and how much of the budget it used
export function classify(rec, budgetMs) {
  const cpu = (rec.jsMs || 0) + (rec.drawMs || 0), swap = rec.swapMs || 0;
  if (rec.fragmentMs != null && rec.bound) return {bound: rec.bound, demand: rec[rec.bound + 'Ms'] ?? cpu};
  if (cpu > budgetMs * .85) return {bound: 'cpu', demand: cpu};
  if (swap > budgetMs * .5 && swap >= cpu) return {bound: 'handoff', demand: swap};
  return {bound: 'fragment', demand: cpu + swap};   /* (over budget while our code fits: the GPU; the turn is what it can measure) */
}

// createFrameGovernor({budgetMs, floors, now}): frame(rec, playing) after each shown frame; values() what to apply.
// floors: quality.json tiers.<tier>.govern, the least each axis may go to ({res: .75, effects: 2, ...}).
export function createFrameGovernor({budgetMs = 1000 / 30, floors = {}, now = () => performance.now(), params = {}} = {}) {
  const p = {...P, ...params}, v = {res: 1, effects: 0, lodBias: 0, drawDistance: 1, animEvery: 1, farUpdateEvery: 1};
  const stack = [], steps = [], rest = new Map(), win = [], recent = [];
  let budget = budgetMs, playT = 0, goodSince = 0, quiet = 0, handoff = 0, changed = false, upAt = new Map();
  const allowed = r => { const f = floors[r.axis]; return f == null || !lower(r.axis, r.value, f); };
  const log = (t, dir, why, r) => { changed = true; if (steps.length < 200) steps.push([+((t - playT) / 1000).toFixed(1), dir, why, r.axis, r.value]); };
  const down = (bound, t, why) => {
    const L = LADDERS[bound] || []; if (!L.length) { handoff++; return false; }
    for (const r of L) { if (!allowed(r) || !lower(r.axis, r.value, v[r.axis])) continue;
      const key = r.axis + r.value; if (upAt.has(key) && t - upAt.get(key) < p.giveBackMs) { const w = Math.min(p.restMax, (rest.get(key)?.wait || p.restMs / 2) * 2); rest.set(key, {wait: w, until: t + w}); }
      stack.push({...r, was: v[r.axis]}); v[r.axis] = r.value; log(t, 'down', why + ':' + bound, r); quiet = t + p.quietMs; goodSince = 0; win.length = 0; recent.length = 0; return true; }
    return false; };
  const up = t => { const top = stack[stack.length - 1]; if (!top) return false; const key = top.axis + top.value, r = rest.get(key);
    if (r && t < r.until) return false; stack.pop(); v[top.axis] = top.was; upAt.set(key, t); log(t, 'up', 'clean', {axis: top.axis, value: top.was}); goodSince = t; win.length = 0; return true; };
  const frame = (rec, playing = true) => {
    const t = now();
    if (!playing) { playT = 0; win.length = 0; recent.length = 0; goodSince = 0; return null; }
    if (!playT) playT = t; if (t - playT < p.settleMs || t < quiet) return null;
    const c = classify(rec, budget), f = {frameMs: rec.frameMs || 0, slow: (rec.frameMs || 0) > budget * p.slowAt, ...c};
    recent.push(f); if (recent.length > p.spikeOf) recent.shift();
    if (f.frameMs > budget * 2 && recent.filter(x => x.frameMs > budget * p.spikeAt).length >= p.spikeN) { down(f.bound, t, 'spike'); return f; }
    win.push(f); if (win.length < p.window) return f;
    const w = win.splice(0), p95 = pct(w.map(x => x.frameMs), .95), slow = w.filter(x => x.slow);
    if (p95 > budget * p.slowAt && slow.length) { const by = {}; for (const x of slow) by[x.bound] = (by[x.bound] || 0) + 1;
      const worst = Object.entries(by).sort((a, b) => b[1] - a[1])[0][0]; goodSince = 0; down(worst, t, 'p95'); return f; }
    const dem = pct(w.map(x => x.demand), .95);
    if (slow.length <= w.length * p.cleanShare && dem <= budget * p.upShare) { if (!goodSince) goodSince = t; if (stack.length && t - goodSince >= p.upMs) up(t); } else goodSince = 0;
    return f; };
  return {frame, values: () => ({...v}), changed: () => { const c = changed; changed = false; return c; }, setBudget: ms => { budget = ms; },
    level: () => stack.length, report: () => ({level: stack.length, values: {...v}, steps: steps.slice(), handoffSlow: handoff})};
}

// The runtime's door: on only on a real console (r36s, r36ultra, and the system says so: an R36 Games OS card or a Rockchip board;
// a PC run at the Ultra's 720x720 is told r36ultra by its screen) or when asked (--govern=1, tests); --govern=0 is off. Off on PC.
export function governOn(deviceId, arg, onConsole = true) { if (arg === '0') return false; if (arg === '1') return true; return !!onConsole && (deviceId === 'r36s' || deviceId === 'r36ultra'); }
// read a recorded trace (one JSON frame record a line: ultra-run --frames=FILE, or the devkit's frame lines)
export function readTrace(text) { return String(text).split('\n').filter(l => l.trim()).map(l => JSON.parse(l)); }
