// Checked-against: an earlier game's core/governor.mjs (b7d86db: 2 s windows, a window with over 10% of frames past
// 20 ms sheds one step, 10 s of good windows step back one, off on PC, no per-frame allocation), ultra-run.mjs's
// steady pacer (rest doubling after a quick fall back), kit/lod README (30 draws, 69,000 triangles a frame) and
// factory/qa/uqa.mjs (uqa.event(name, data)), 12 Dec 2026.
// Frame-budget governor. The game reports each frame's own work in ms; every window (2 s) that runs late sheds one
// detail step, in the order the game gives (default: effects, crowd, draw distance, LOD bias). Good windows for
// recoverMs step back one; a step that is shed again soon after it came back waits twice as long next time (no
// flapping). Off on PC: every step stays at full detail. Nothing allocates per frame.
export const GOVERNOR_BUDGET = Object.freeze({draws: 0, triangles: 0, msPerFrame: 0.005, consoleMs: 0.1})   /* msPerFrame: on the build box's runtime; the console is 13 to 18.5 times slower */
export const DEFAULT_STEPS = Object.freeze([
  Object.freeze({name: 'effects', levels: 2}), Object.freeze({name: 'crowd', levels: 3}),
  Object.freeze({name: 'distance', levels: 3}), Object.freeze({name: 'lod', levels: 2})])
const BUCKETS = 128

/** The game's power profile (factory/power.json, measured on the console visit and shipped beside the game) to a plan.
 *  15 Dec 2026, feel first:
 *  - FAST_TYPES (layout.type drive, gun, action, sport, stunt, flight; platform too, a jump game) are never capped to
 *    30 fps. Their plan lowers the CPU, and the GPU where the visit held its frame rate, to the lowest clock that still
 *    holds the visit's frame time: clock x p99 x 1.15 (headroom) / bar (20 ms at 60 fps), only when that is under the
 *    visit's clock. The runtime rounds up to the device's next step and never goes above the boot cap (never 1512 MHz).
 *  - A 30 fps cap only for SLOW_TYPES, and only when the visit also measured a 30-capped run (p.cap30) that is no worse:
 *    it holds 30 (fps 29.5 or more, p99 within 33 ms) and every feel figure (lower is better) is within 5 % of uncapped.
 *    Without that run, or with a worse one, no cap. An unknown type is treated as fast.
 *  - idle: every game downclocks to the lowest step in menus and pause (the shell tells the runtime, window.ultraPower). */
export const FAST_TYPES = Object.freeze(['drive', 'gun', 'action', 'sport', 'stunt', 'flight', 'platform'])
export const SLOW_TYPES = Object.freeze(['puzzle', 'kids', 'adventure', 'roll', 'pinball'])
const HEADROOM = 1.15
export function cap30NoWorse(c, p) {
  if (!c || !p || !(c.fps >= 29.5) || !(c.p99 > 0 && c.p99 <= 33.4)) return false
  const f = p.feel, g = c.feel
  if (!f || !g || typeof f !== 'object') return false
  const keys = Object.keys(f).filter(k => typeof f[k] === 'number')
  return keys.length > 0 && keys.every(k => typeof g[k] === 'number' && g[k] <= f[k] * 1.05 + 1e-9)
}
/** ONE locked rate per game and console (coordinator ruling 16 Dec 2026, BLACKLINE: 60 is not steady for 3D on the RK3326,
 *  and a rate that hops is felt more than a lower one that holds). quality.json tiers.<tier>.fps = 60 counts only with a
 *  measured p99 under 16.6 ms on that console tier (tiers.<tier>.p99, or tiers.<tier>.measured.p99, in ms); anything else is
 *  a locked 30. device: ultraDevice.id (r36ultra, r36s) or a tier key (ultra, r36s, pc). Never changes during play. */
export const P99_60_MS = 16.6
export function tierOf(quality, device) {
  const key = device === 'r36ultra' ? 'ultra' : device === 'r36s' ? 'r36s' : device === 'ultra' ? 'ultra' : 'pc'
  const q = quality && typeof quality === 'object' ? quality : {}, tiers = q.tiers && typeof q.tiers === 'object' ? q.tiers : {}, devs = q.devices || {}
  const name = devs[key] || (key === 'pc' ? devs.ultra : null) || (tiers[key] ? key : null)
  return name && tiers[name] ? {name, tier: tiers[name]} : {name: null, tier: null}
}
export function measuredP99(t) { const v = t && (t.p99 != null ? t.p99 : t.measured && t.measured.p99); return typeof v === 'number' && v > 0 ? v : null }
export function lockedRate(quality, device) {
  const {tier} = tierOf(quality, device), p99 = measuredP99(tier)
  return tier && tier.fps === 60 && p99 != null && p99 < P99_60_MS ? 60 : 30
}
export function powerPlan(p, type = p && p.type, locked = 0) {
  const plan = {fpsCap: 60, cpuMHz: null, gpuMHz: null, idle: true, targetMs: 20, type: type || null}
  if (!p || typeof p !== 'object') return {...plan, fpsCap: locked || 60, targetMs: locked === 30 ? 33 : 20, why: 'no profile'}
  // locked (lockedRate): the rate the pacer holds decides the cap; without it the 15 Dec slow-type rule (kept for old callers)
  const slow = SLOW_TYPES.includes(type), cap = locked ? locked === 30 : slow && cap30NoWorse(p.cap30, p)
  if (cap) { plan.fpsCap = 30; plan.targetMs = 33 }
  const has30 = cap && p.cap30 && typeof p.cap30 === 'object', run = has30 ? p.cap30 : p, bar = has30 ? 1000 / 30 : 20   /* (locked 30 without a capped run: the uncapped run against 20 ms, never lower clocks than that holds) */
  const scale = run.p99 > 0 ? run.p99 * HEADROOM / bar : null
  const why = [locked ? `locked ${locked}` : cap ? '30 cap no worse' : slow ? (p.cap30 ? '30 cap worse: no cap' : 'no 30 cap run: no cap') : 'fast type: never capped']
  if (scale != null && scale < 1) {
    if (p.cpuMHz > 0) plan.cpuMHz = Math.ceil(p.cpuMHz * scale)
    if (p.gpuMHz > 0 && run.fps >= plan.fpsCap * 0.97) plan.gpuMHz = Math.ceil(p.gpuMHz * scale)
    why.push(`p99 ${run.p99} ms of ${+bar.toFixed(1)}`)
  } else why.push(scale == null ? 'no frame time: device clocks' : `p99 ${run.p99} ms: no headroom`)
  return {...plan, why: why.join(', ')}
}
/** The runtime's clock control (ultra-run.mjs). fs: {read(path) -> string, write(path, text)}; cpu: a cpufreq policy
 *  folder; gpu: a devfreq folder or null. Only ever lowers scaling_max_freq / max_freq to an available step, never above
 *  what it found at start and never to 1512 MHz or over (that step freezes the Ultra); restore() puts back what it found. */
export const CPU_NEVER_KHZ = 1512000
export function createClocks({plan, fs, cpu, gpu = null}) {
  const num = t => String(t || '').trim().split(/\s+/).map(Number).filter(n => n > 0).sort((a, b) => a - b)
  const rd = f => { try { return fs.read(f) } catch { return '' } }
  const wr = (f, v) => { try { fs.write(f, String(v)); return true } catch { return false } }
  const side = (dir, maxF, availF, unit, never) => {
    if (!dir) return null
    const orig = +rd(`${dir}/${maxF}`) || 0; if (!orig) return null
    const steps = num(rd(`${dir}/${availF}`)).filter(f => f <= orig && f < never)
    return steps.length ? {dir, maxF, orig, steps, unit, now: orig} : null
  }
  const C = side(cpu, 'scaling_max_freq', 'scaling_available_frequencies', 1000, CPU_NEVER_KHZ)
  const Gp = side(gpu, 'max_freq', 'available_frequencies', 1e6, Infinity)
  const pick = (s, mhz) => mhz ? (s.steps.find(f => f >= mhz * s.unit) || s.orig) : s.orig
  const set = (s, f) => { if (s && s.now !== f && wr(`${s.dir}/${s.maxF}`, f)) s.now = f }
  let idle = false
  const c = {
    cpu: C, gpu: Gp,
    apply() { idle = false; if (plan) { if (C) set(C, pick(C, plan.cpuMHz)); if (Gp) set(Gp, pick(Gp, plan.gpuMHz)) } return c.state() },
    idle(on) { on = !!on; if (on === idle || !plan || !plan.idle) return c.state(); if (!on) return c.apply()
      idle = true; if (C) set(C, C.steps[0]); if (Gp) set(Gp, Gp.steps[0]); return c.state() },
    restore() { idle = false; if (C) set(C, C.orig); if (Gp) set(Gp, Gp.orig) },
    state() { return {idle, cpuKHz: C ? C.now : null, gpuHz: Gp ? Gp.now : null} },
  }
  return c
}
/** fetch the shipped power.json (beside the game's index.html); a missing file is no profile */
export async function loadPowerProfile(url = './power.json') {
  try { const r = await fetch(url); return r.ok ? await r.json() : null } catch { return null }
}

/** THE DRAWING BUDGET (20 Dec 2026). A frame over the console's limit for half a second takes a fifth off the view at once, and from the second cut the detail group too. Until now neither
 *  ever came back, so one heavy moment (a new world drawn whole behind its loading pills) left a game short-sighted for good. Now both return by themselves:
 *  - the view eases back, about a second and a half for each cut, once there has been room (under 85 % of the limit) for 3 seconds, and waits where it is while the frame is nearly full;
 *  - the detail group returns last, once the view is whole, with more room to spare (under 70 %), because it comes all at once;
 *  - a cut soon after something came back makes the next wait twice as long, up to a minute, so the two never flicker.
 *  Frames that do not count (a loading screen, a menu) neither cut nor give back. fps: frames a second. Returns {view: 0.41 to 1, detail, cuts}, the same object each time. */
export const VIEW_CUT = 0.8, VIEW_CUTS = 4
export function createBudget({tris, draws, fps = 30}) {
  const b = {view: 1, detail: true, cuts: 0}, least = Math.pow(VIEW_CUT, VIEW_CUTS)
  let over = 0, room = 0, wait = 3, since = 1e9
  b.note = (t, d, counts = true) => {
    if (!counts) { over = 0; room = 0; return b }
    const dt = 1 / fps, full = Math.max(t / tris, d / draws); since += dt
    over = full > 1 ? over + 1 : 0; room = full < 0.85 ? room + dt : 0
    if (over > fps / 2 && (b.view > least + 1e-6 || b.detail)) {
      over = 0; room = 0; wait = since < 20 ? Math.min(60, wait * 2) : 3; since = 1e9
      b.view = Math.max(least, b.view * VIEW_CUT); b.cuts = Math.min(VIEW_CUTS, Math.round(Math.log(b.view) / Math.log(VIEW_CUT))); if (b.cuts >= 2) b.detail = false
      return b
    }
    if (room < wait) return b
    if (b.view < 1) { b.view = Math.min(1, b.view + (1 - VIEW_CUT) * dt / 1.5); since = 0; b.cuts = Math.ceil(Math.log(b.view) / Math.log(VIEW_CUT) - 1e-6) }
    else if (!b.detail && full < 0.7) { b.detail = true; since = 0 }
    return b
  }
  return b
}

export function createGovernor({tier = 'console', power = undefined, targetMs = power ? powerPlan(power).targetMs : 20, windowMs = 2000, recoverMs = 10000, lateShare = 0.1,
  steps = DEFAULT_STEPS, qa = null, onChange = null} = {}) {
  if (!(targetMs >= 8 && targetMs <= 50)) throw new RangeError('governor targetMs must be 8 to 50 ms')
  if (!(windowMs >= 250 && windowMs <= 10000) || !(recoverMs >= windowMs && recoverMs <= 120000)) throw new RangeError('governor window 250 to 10000 ms, recover window to 120000 ms')
  if (!(lateShare > 0 && lateShare < 1)) throw new RangeError('governor lateShare must be between 0 and 1')
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > 8) throw new RangeError('governor takes 1 to 8 steps')
  const names = [], levels = [], seen = new Set()
  for (const s of steps) {
    if (!s || typeof s.name !== 'string' || seen.has(s.name) || !Number.isInteger(s.levels) || s.levels < 1 || s.levels > 4) throw new RangeError('each step needs a unique name and 1 to 4 levels')
    seen.add(s.name); names.push(s.name); levels.push(s.levels)
  }
  const plan = power ? powerPlan(power) : null   /* g.plan: fpsCap for the game's frame pacer, cpuMHz for the runtime */
  const on = tier !== 'pc', top = levels.reduce((a, b) => a + b, 0)
  const shed = Object.create(null); for (const n of names) shed[n] = 0
  let level = 0, win = 0, late = 0, frames = 0, good = 0, wait = recoverMs, backAt = -1e9, clock = 0
  const hist = new Uint32Array(BUCKETS)
  const t = {frames: 0, windows: 0, lateWindows: 0, sheds: 0, recovers: 0, maxLevel: 0, worst: 0, over50: 0, costMs: 0, costMax: 0}
  const now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now()
  function apply() {        // walk the steps in order, filling each before the next
    let left = level
    for (let i = 0; i < names.length; i++) { const k = left < levels[i] ? left : levels[i]; shed[names[i]] = k; left -= k }
  }
  function change(dir, ms) {
    apply(); if (level > t.maxLevel) t.maxLevel = level
    if (qa) qa.event('kit.governor', {dir, level, of: top, ms: +ms.toFixed(2)})
    if (onChange) onChange(shed, level, dir)
  }
  const g = {
    on, steps: names, top, shed, plan: on ? plan : null,
    get level() { return level },
    /** 0 at full detail, 1 at the step's last level: the share to take off this knob */
    share(name) { const i = names.indexOf(name); return i < 0 ? 0 : shed[name] / levels[i] },
    /** a value between full detail and the least detail the game allows, by how far this step is shed */
    pick(name, full, least) { const s = g.share(name); return full + (least - full) * s },
    /** one frame: workMs is the frame's own work (update and draw submission), dt its length in seconds */
    note(workMs, dt) {
      const c0 = now()
      t.frames++; const b = workMs < 0 ? 0 : workMs >= BUCKETS - 1 ? BUCKETS - 1 : workMs | 0; hist[b]++
      if (workMs > t.worst) t.worst = workMs; if (workMs > 50) t.over50++
      if (!on) return shed
      clock += dt * 1000; win += dt * 1000; frames++; if (workMs > targetMs) late++
      if (win >= windowMs) {
        t.windows++
        const avg = win / frames
        if (late / frames > lateShare) {
          t.lateWindows++; good = 0
          if (clock - backAt < 30000) wait = Math.min(120000, wait * 2)   /* shed again soon after a recovery: rest longer */
          if (level < top) { level++; t.sheds++; change('shed', avg) }
        } else {
          good += win
          if (good >= wait && level > 0) { level--; t.recovers++; good = 0; backAt = clock; change('recover', avg) }
          if (good >= 60000) wait = recoverMs
        }
        win = 0; late = 0; frames = 0
      }
      const c = now() - c0; t.costMs += c; if (c > t.costMax) t.costMax = c
      return shed
    },
    /** timing report for the factory: frame-work percentiles from a fixed histogram, sheds, recoveries, own cost */
    timing() {
      const q = p => { let n = 0, want = Math.ceil(t.frames * p); for (let i = 0; i < BUCKETS; i++) { n += hist[i]; if (n >= want) return i } return BUCKETS - 1 }
      return {module: 'governor', on, frames: t.frames, p50: q(.5), p99: q(.99), worst: +t.worst.toFixed(1), over50: t.over50,
        level, maxLevel: t.maxLevel, of: top, windows: t.windows, lateWindows: t.lateWindows, sheds: t.sheds, recovers: t.recovers,
        msPerFrame: t.frames ? +(t.costMs / t.frames).toFixed(4) : 0, budgetMs: GOVERNOR_BUDGET.msPerFrame}
    },
    /** throws when the governor's own cost per frame went over its budget (the factory's budget check) */
    checkBudget() {
      const r = g.timing()
      if (r.frames >= 600 && r.msPerFrame > GOVERNOR_BUDGET.msPerFrame) throw new RangeError(`governor costs ${r.msPerFrame} ms a frame, budget ${GOVERNOR_BUDGET.msPerFrame}`)
      return r
    },
    reset() { level = 0; win = late = frames = good = 0; wait = recoverMs; apply() },
  }
  return g
}

// THE RUNTIME FRAME GOVERNOR'S DOOR (0.3.8, ultra-run/ultra_framegov.mjs). On a console the runtime holds the ladder and calls
// window.ultraGovern({lodBias, drawDistance, effects, animEvery, farUpdateEvery}); the kit applies it here, so a game made from
// the kit needs no code of its own: lod.detail() moves its near/far lines, particles scale to the effect cap, the crowd uploads
// its moved instances every animEvery frames. A game that has its own knobs subscribes with onGovern(fn) or reads governed.
// (The render scale is the runtime's, through window.__r. Nothing here ever touches a clock or the frame rate.)
export const governed = {lodBias: 0, drawDistance: 1, effects: 0, animEvery: 1, farUpdateEvery: 1}
export const EFFECT_SHARE = Object.freeze([1, 0.6, 0.35, 0.15])
const govFns = new Set()
export function onGovern(fn) { govFns.add(fn); return () => govFns.delete(fn) }
export function applyGovern(v = {}) {
  for (const k of Object.keys(governed)) if (typeof v[k] === 'number' && Number.isFinite(v[k])) governed[k] = v[k]
  for (const fn of govFns) { try { fn(governed) } catch (e) { /* (a game's own handler failing must not stop the others) */ } }
  return governed
}
/** far objects: update this one this frame? (every farUpdateEvery-th frame beyond the game's near radius) */
export function farTurn(frame, index = 0) { const n = governed.farUpdateEvery | 0; return n <= 1 || (frame + index) % n === 0 }
export function installGovern(win = globalThis) { if (win && typeof win.ultraGovern !== 'function') win.ultraGovern = applyGovern; return applyGovern }
installGovern()
