// Checked-against: kit/governor (sheds only, off on a PC), kit/input tier() (two groups by GPU name and cores: a laptop's built-in
// chip counts as high), kit/base/r36-base.mjs (one locked rate on a console), BLACKLINE 1.9.2's seat view on one laptop, 20 Dec
// 2026: 55 to 64 ms a picture on the built-in chip, 7 on its NVIDIA card, and the game could not tell.
// Autoscale: the most picture this machine can hold smoothly, found by itself. The hardware's name gives a first guess; after that
// only what is measured counts. It goes up while there is room, down when there is not, and remembers the answer for this machine.
// Drawing only: physics, rules, view width and anything two players must share never follow it.
export const AUTOSCALE = Object.freeze({windowMs: 1000, rate: 60, slow: 0.88, poor: 0.6, room: 0.72, trial: 3, rest: 8, restMax: 240, hitchMs: 250, gain: 1.08})

/** What the browser says this machine is. {gpu, kind: 'strong' | 'middle' | 'weak' | 'software', cores, memory, touch, screen} */
export function machine({gl = null, nav = globalThis.navigator || {}, win = globalThis} = {}) {
  let gpu = ''
  try { const e = gl && gl.getExtension('WEBGL_debug_renderer_info'); gpu = String((e && gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) || (gl && gl.getParameter(gl.RENDERER)) || '') } catch {}
  return {gpu, kind: kindOf(gpu), cores: nav.hardwareConcurrency || 4, memory: nav.deviceMemory || 4, memoryKnown: nav.deviceMemory > 0, touch: (nav.maxTouchPoints || 0) > 0 && !!(win.matchMedia && win.matchMedia('(pointer: coarse)').matches),
    screen: [win.innerWidth || 0, win.innerHeight || 0, win.devicePixelRatio || 1]}
}
export function kindOf(gpu) {
  const g = String(gpu)
  if (/swiftshader|llvmpipe|basic render|software/i.test(g)) return 'software'
  if (/rtx|radeon rx|radeon pro|geforce gtx 1[06-9]|quadro|arc\(?(tm)?\)? ?(a|b)\d|apple m\d+ (pro|max|ultra)/i.test(g)) return 'strong'
  if (/geforce|apple|radeon|arc|adreno[^0-9]*(7[3-9]|8)\d|mali-g(7[1-9]|[67]1[05]|72)|immortalis|xclipse/i.test(g)) return 'middle'
  return 'weak'   // built-in Intel, small phone chips, and anything not known: start low, what is measured lifts it
}

/** The chip's own time for a picture, where the browser gives it (EXT_disjoint_timer_query_webgl2). begin() before drawing, end() after; ms is the latest, or 0. */
export function chipTimer(gl) {
  let ext = null; try { ext = gl && gl.createQuery && gl.getExtension('EXT_disjoint_timer_query_webgl2') } catch {}
  const t = {on: !!ext, ms: 0, begin() {}, end() {}}; if (!ext) return t
  const waiting = []; let open = null, n = 0
  t.begin = () => { if (open || n++ % 4 || waiting.length > 3) return; open = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, open) }
  t.end = () => {
    if (open) { gl.endQuery(ext.TIME_ELAPSED_EXT); waiting.push(open); open = null }
    const bad = waiting.length && gl.getParameter(ext.GPU_DISJOINT_EXT)
    while (waiting.length && gl.getQueryParameter(waiting[0], gl.QUERY_RESULT_AVAILABLE)) { const q = waiting.shift(), ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; if (!bad && ms > 0 && ms < 1000) t.ms = t.ms ? t.ms * 0.8 + ms * 0.2 : ms; gl.deleteQuery(q) }
  }
  return t
}

/**
 * levels: how many steps of picture the game has, 0 the least it allows, levels - 1 everything. apply(level) sets them, at once.
 * weight(level): roughly what a level costs against the top one (1). Used to jump near the right one; measuring settles it.
 * frame(ms, {work, chip, counts}) once a picture: ms since the last one, work the game's own time, chip the graphics chip's (chipTimer),
 * counts false while loading or in a menu. quiet(): call it at a cut, a menu, a loading screen: a change that was waiting is made there.
 * In play a better picture always waits for that; a lighter one waits too, at most patience seconds, unless play is badly slow. store: something like localStorage. key: the game and its version.
 */
export function createAutoscale({levels, apply, weight = null, rate = AUTOSCALE.rate, store = null, key = 'game', about = {gpu: '', kind: 'weak', screen: [0, 0, 1]}, fixed = null, patience = 6, onChange = null, log = null} = {}) {
  if (!Number.isInteger(levels) || levels < 2 || levels > 24) throw new RangeError('autoscale needs 2 to 24 levels')
  if (typeof apply !== 'function') throw new TypeError('autoscale needs apply(level)')
  const top = levels - 1, A = AUTOSCALE, w = weight || (l => 0.25 + 0.75 * l / top), id = `autoscale:${key}:${about.gpu}:${(about.screen || []).join('x')}`
  const clampL = l => Math.max(0, Math.min(top, Math.round(l)))
  let level, known = false
  const saved = (() => { try { const v = JSON.parse(store?.getItem(id) || 'null'); return v && Number.isInteger(v.level) && v.of === levels ? v : null } catch { return null } })()
  if (fixed != null) level = clampL(fixed)
  else if (saved) { level = clampL(saved.level); known = true }
  else level = clampL(top * (({strong: 0.8, middle: 0.5, weak: 0.25, software: 0})[about.kind] ?? 0.25))
  // ceiling: the lowest level that was tried and did not hold; asked again after a rest that doubles each time
  let ceiling = top + 1, rest = A.rest, sinceFail = 0, trial = 0, settle = 1, slow = 0, held = 0, best = 0, stuck = 0, fellFrom = null, lowest = 0
  let due = null, dueFor = 0, told = false   // a change that waits for a quiet moment
  let t = 0, n = 0, long = 0, work = 0, chip = 0, chipN = 0, fps = 0, changes = 0
  const s = {get level() { return level }, top, about, known, get fps() { return fps }, get refresh() { return best }, get changes() { return changes }, get stuck() { return stuck > 0 }, get waiting() { return due ? due.l : null }, frame, set, quiet, calibrate, calibrateSteps, choose, reset() { ceiling = top + 1; rest = A.rest; stuck = 0; try { store?.removeItem(id) } catch {} }}
  const save = () => { try { store?.setItem(id, JSON.stringify({level, of: levels, chosen: fixed != null || undefined})) } catch {} }
  // ask(): make the change now, or keep it for a quiet moment
  function ask(l, why, hurry) { l = clampL(l); if (l === level) { due = null; return } if (hurry) { set(l, why); return } if (!due || due.l !== l) { due = {l, why}; dueFor = 0 } }
  function quiet() { if (!due || fixed != null) return false; const d = due; due = null; if (d.l > level) trial = A.trial; return set(d.l, d.why) }
  /** the player's own choice from Options: a level, or null for automatic again */
  function choose(l) { if (l == null) { fixed = null; due = null; held = slow = 0; save(); return level } set(l, 'chosen'); fixed = level; due = null; save(); return level }
  function set(l, why = 'set') { l = clampL(l); if (l === level) return false; const from = level; due = null; level = l; changes++; settle = 1; held = slow = 0; t = n = long = work = chip = chipN = 0; apply(level); if (onChange) onChange({from, level, top, why, fps: Math.round(fps)}); return true }
  function frame(ms, {work: wk = 0, chip: ch = 0, counts = true} = {}) {
    if (fixed != null) return level
    if (!counts || !(ms > 0) || ms > 2000) { t = n = long = work = chip = chipN = 0; return level }
    if (ms > A.hitchMs) { long++; return level }   // one long stop (a save, another program) says nothing about the picture
    t += ms; n++; work += wk; if (ch > 0) { chip += ch; chipN++ }
    if (t < A.windowMs) return level
    fps = n * 1000 / t; const cost = Math.max(work / n, chipN ? chip / chipN : 0), timed = chipN > 0; t = n = long = work = chip = chipN = 0
    if (settle > 0) { settle--; return level }     // the first second after a change is the change itself
    if (fps > best) best = fps
    // a screen slower than the rate asked for (30, 48, 50): hold what it can show
    const want = Math.min(rate, best < rate * A.slow && stuck ? best : rate), budget = 1000 / want
    sinceFail++
    if (due && due.l < level && ++dueFor >= patience && fps < want * A.slow) { const d = due; set(d.l, d.why); save(); return level }
    if (due && due.l < level && fps >= want * A.slow) due = null   // it passed by itself
    if (fps < want * A.slow) {
      held = 0; if (++slow < 2 && fps >= want * A.poor) return level
      if (trial > 0) { trial = 0; ceiling = level; sinceFail = 0; rest = Math.min(A.restMax, Math.max(60, rest * 2)); dueFor = 0; ask(level - 1, 'no room', fps < want * A.poor); if (due) dueFor = Math.max(dueFor, patience - 2); save(); return level }
      if (fellFrom && fellFrom.level - level >= 2 && fps < fellFrom.fps * A.gain) {   // two steps of picture given up and nothing gained: it is not the picture
        stuck = 1; best = fps; const back = fellFrom.level; fellFrom = null; set(back, 'not the picture'); save(); return level }
      if (level === 0) { if (!told && ++lowest >= 10) { told = true; const m = `AUTOSCALE at its lowest level and still ${Math.round(fps)} fps of ${Math.round(want)}: this game is too heavy for ${about.gpu || 'this machine'}`; if (log) log(m); else if (globalThis.console) console.warn(m) } return level }
      if (!fellFrom) fellFrom = {level, fps}
      ceiling = Math.min(ceiling, level); sinceFail = 0
      // far too slow: go straight to about where it should hold, by what the levels cost; otherwise one step
      let to = level - 1; if (fps < want * A.poor) while (to > 0 && w(to) / w(level) > fps / want * 1.05) to--
      ask(to, 'slow', fps < want * A.poor); save(); return level
    }
    slow = 0; held++; fellFrom = null
    if (trial > 0 && --trial === 0) { if (level >= ceiling) { ceiling = top + 1; rest = A.rest } save() }
    if (level === top || trial > 0) return level
    if (sinceFail >= rest && level + 1 >= ceiling) ceiling = level + 2   // rested: ask again
    if (level + 1 >= ceiling || held < 2) return level
    // room by the chip's own time when there is one; without it a screen that waits hides the room, so it has to be tried
    if (timed) { const next = cost * w(level + 1) / w(level); if (next > budget * A.room && !(held >= 6 && next < budget * 1.15)) return level;   // (near the edge: after six steady seconds it is tried, not guessed)
      let to = level + 1; while (to < top && to + 1 < ceiling && cost * w(to + 1) / w(level) < budget * 0.5) to++; ask(to, 'room', false) }
    else if (held >= 3) ask(level + 1, 'try', false)
    return level
  }
  /** Behind the loading screen: draw() draws the game's heaviest usual view once; it is timed at a few levels, finished picture and all, and the
   *  best that fits is chosen. The same machine gives the same answer. gl: to wait for the chip. Takes at most budgetMs, less on a strong machine.
   *  share: how much of a frame the picture may use (the rest is the game's own work). Returns {level, ms, tried}. */
  async function calibrate(o = {}) { const run = calibrateSteps(o), pause = o.rest || (() => new Promise(r => setTimeout(r, 0))); let v = run.next(); while (!v.done) { await pause(); v = run.next() } return v.value }
  function* calibrateSteps({draw, gl = null, share = 0.95, budgetMs = 2500, pictures = 5, now = () => performance.now()} = {}) {
    if (fixed != null || typeof draw !== 'function') return {level, ms: 0, tried: []}
    const px = new Uint8Array(4), tried = [], t0 = now(), limit = 1000 / rate * share
    const time = l => { apply(l); const m = []; for (let i = 0; i < pictures + 1; i++) { const a = now(); draw(); if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (i) m.push(now() - a); else if (now() - a > 400) { m.push(now() - a); break } }
      m.sort((a, b) => a - b); const ms = m[m.length >> 1]; tried.push([l, +ms.toFixed(1)]); return ms }
    let lo = -1, hi = top + 1, l = known ? level : top >> 1, ms = 0   // the most that fits is at or above lo and under hi
    while (hi - lo > 1 && now() - t0 < budgetMs) { ms = time(l); yield l; if (ms <= limit) lo = l; else hi = l; if (lo < 0 && hi === 0) break; l = lo < 0 ? Math.max(0, Math.min(hi - 1, Math.floor(hi / 2))) : hi > top ? Math.min(top, ms < limit * 0.4 ? top : l + Math.max(1, (top - l) >> 1)) : (lo + hi) >> 1 }
    const was = level; level = Math.max(0, lo); held = slow = 0; due = null; ceiling = hi <= top ? Math.max(hi, level + 1) : top + 1; apply(level); known = true; save()
    if (onChange && was !== level) onChange({from: was, level, top, why: 'measured', fps: 0}); return {level, ms, tried}
  }
  if (saved && saved.chosen) fixed = level
  apply(level); return s
}
