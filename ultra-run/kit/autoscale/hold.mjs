// Checked-against: index.mjs (createAutoscale finds the picture by time, after everything is loaded: it cannot stop a machine running
// out of memory while loading), kit/governor (sheds work on a console, by time), kit/input tier() (two groups by name). None looks at
// how much a machine can HOLD. 21 Dec 2026, after BLACKLINE 1.9.14 on a Sony TV (Mali-T860, 1.6 GB, said to be 2): loaded as a desktop
// PC, the program grew to 930 MB, pressing Back ended it with EGL_BAD_ALLOC.
// Hold: how much this machine can keep in memory, decided BEFORE anything is loaded, and remembered when it was too much.
// The same rule for a PC, a phone, a TV and a console. It chooses how big the stored pictures are, whether edges are smoothed by the
// chip, the largest shadow and the most dots to draw at the start. Never what is in the game: every car, road, mode and sound stays.
// createAutoscale then finds the sharpest level inside it by time. A run that ends badly lowers the hold one step for this machine.
export const HOLD = Object.freeze({share: 0.25, steps: ['least', 'small', 'medium', 'full'], atMB: [0, 384, 768, 1536],
  texture: [512, 1024, 2048, 4096], shadow: [1024, 1024, 2048, 4096], dots: [1280 * 720, 1600 * 900, 2560 * 1440, 3840 * 2160], keep: 12, againDays: 14})
// With no memory figure (Safari, Firefox) nothing says the machine is small, so it keeps the picture it had before hold existed:
// a computer its full one, a touch screen the phone one. Only a weak chip steps down one, and no chip at all two. (Every iPhone and
// iPad reads as "Apple GPU" with no memory figure, and so does a Mac in Safari: none of them is a small machine.) Time and a run
// that ends badly do the rest.
const GUESS_STEP = {strong: 3, middle: 3, weak: 2, software: 1}

/**
 * about: machine({gl}) from index.mjs. memoryMB: the real figure when the program knows it (a console, an app shell); else the browser's.
 * maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE). store: something like localStorage. key: the game. chosen: the player's own step, or null.
 * Returns {step 0..3, name, budgetMB, textureMax, smooth, shadowMax, dotsMax, lowered, why[]}. smooth false: ask for no chip smoothing (antialias).
 */
export function hold({about = {}, memoryMB = null, maxTexture = 4096, store = null, key = 'game', chosen = null} = {}) {
  const H = HOLD, why = [], kind = about.kind || 'weak'
  let total = memoryMB > 0 ? memoryMB : about.memoryKnown === false || !(about.memory > 0) ? 0 : about.memory * 1024
  let budget, step = 0
  if (total) { budget = total * H.share; why.push(`${Math.round(total)} MB of memory`); for (let i = 0; i < H.atMB.length; i++) if (budget >= H.atMB[i]) step = i }
  else { step = Math.min(GUESS_STEP[kind] ?? 2, about.touch ? 2 : 3); budget = H.atMB[step]; why.push(`memory not told, a ${kind} chip${about.touch ? ' on a touch screen' : ''}`) }
  if (kind === 'software') { step = Math.min(step, 1); why.push('drawn without a graphics chip') }
  const mem = runMemory(store, key, about), lowered = mem.lowered
  if (lowered) { step = Math.max(0, step - lowered); why.push(`lowered ${lowered} after a run that ended badly`) }
  if (Number.isInteger(chosen)) { step = Math.max(0, Math.min(H.steps.length - 1, chosen)); why.push('chosen by the player') }
  // the chip's own edge smoothing costs four times the picture in memory: it follows the step, not the chip's name, so a laptop that had
  // smooth edges keeps them (time, not hold, is what takes them from a slow chip)
  const smooth = step >= 2 && kind !== 'software'
  return {step, name: H.steps[step], budgetMB: Math.round(budget), textureMax: Math.min(H.texture[step], maxTexture || 4096), smooth, shadowMax: H.shadow[step], dotsMax: H.dots[step], lowered, why}
}

/**
 * What happened on this machine before, and a note of this run. begin('load') when loading starts, phase('play') when the player can play,
 * hidden(true|false) from visibilitychange, lost() on webglcontextlost, end({...figures}) on pagehide or a clean exit.
 * A run counts as ended badly when the graphics were lost, when it stopped while loading, or twice running while playing in view.
 * (A phone that closes a hidden program is not a bad end.) report(): the last runs, for a test page or a report home.
 */
export function runMemory(store, key = 'game', about = {}, now = () => Date.now()) {
  const id = `hold:${key}:${about.gpu || ''}`, read = () => { try { return JSON.parse(store?.getItem(id) || 'null') || {} } catch { return {} } }
  const write = v => { try { store?.setItem(id, JSON.stringify(v)) } catch {} }
  const m = {lowered: 0, bad: 0, runs: [], open: null, at: 0, ...read()}
  const lower = () => { m.lowered = Math.min(3, m.lowered + 1); m.bad = 0; m.at = now() }
  // settle the run that was open when this one started: it never reached end()
  if (m.open) { const o = m.open; m.open = null; const bad = o.lost || o.phase === 'load' && !o.hidden ? 2 : o.phase === 'play' && !o.hidden ? 1 : 0
    m.bad = bad ? m.bad + bad : 0; if (m.bad >= 2) lower()
    m.runs = [...m.runs, {...o, clean: false}].slice(-HOLD.keep); write(m) }
  // a lowered step is tried one higher again after a fortnight (a driver update, a new version, a freer machine); if it ends badly again it comes straight back down
  if (m.lowered && m.at && now() - m.at > HOLD.againDays * 864e5) { m.lowered--; m.at = now(); write(m) }
  let cur = null; const put = () => { m.open = cur; write(m) }
  return {get lowered() { return m.lowered }, get runs() { return m.runs },
    begin(phase = 'load', note = {}) { cur = {phase, hidden: false, lost: false, at: now(), ...note}; put() },
    phase(p, note = {}) { if (cur) { Object.assign(cur, note, {phase: p}); put() } },
    hidden(h) { if (cur && cur.hidden !== !!h) { cur.hidden = !!h; put() } },
    lost() { if (cur) { cur.lost = true; put() } },
    end(note = {}) { if (!cur) return; const lost = cur.lost; m.runs = [...m.runs, {...cur, ...note, clean: !lost, ms: now() - cur.at}].slice(-HOLD.keep); m.open = null
      if (lost) lower(); else m.bad = 0; cur = null; write(m) },
    /** the player chose Automatic again, or a new version: forget what went wrong */
    forget() { m.lowered = m.bad = 0; write(m) },
    report() { return {key, about, lowered: m.lowered, runs: m.runs} }}
}

/** A stored picture's size inside the hold: [w, h] no side over textureMax, shape kept, never enlarged. */
export function fitPicture(w, h, textureMax) { const k = Math.min(1, textureMax / Math.max(w, h, 1)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))] }
/** The sharpness (pixel ratio) that keeps the drawn dots inside the hold on this screen; never above the screen's own. */
export function fitSharpness(cssW, cssH, dpr, dotsMax) { return Math.min(dpr, Math.sqrt(dotsMax / Math.max(1, cssW * cssH))) }
