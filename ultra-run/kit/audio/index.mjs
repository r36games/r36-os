// Checked-against: ultra-run/ultra_audio.mjs (createGain, createBufferSource, createBiquadFilter,
// createDynamicsCompressor, decodeAudioData on RIFF/WAVE PCM; MP3 only where the build has a decoder, none on the build box's
// build; no OGG, oscillator or panner), kit/FOR-AI-BUILDERS.md "Sound" (gain and playbackRate only, set a value only
// when it moves a noticeable step), an earlier game's audio/engine.mjs (b7d86db: on-throttle and off-throttle
// rung ladders, two rungs either side of the rpm, equal-power crossfade, rate = rpm / rung, a rung changes only on
// the silent voice), the factory LESSONS (12 Dec: last-fare and lampwright shipped MP3/OGG that the console could not
// play) and factory/qa/uqa.mjs (uqa.event), 12 Dec 2026.
// Game sound on the console: one format (WAV, PCM 16-bit, 24000 Hz, mono), an engine by rpm and load, positional
// one-shots and loops (distance gain and doppler pitch; there is no panner on the console), and music that crossfades.
// Every gain and rate is set only when it moves a step, so a steady sound costs no native calls.
export const AUDIO_FORMAT = Object.freeze({container: 'WAV', codec: 'PCM s16le', rate: 24000, channels: 1})
export const AUDIO_BUDGET = Object.freeze({draws: 0, triangles: 0, msPerFrame: 0.03, consoleMs: 0.5, voices: 16, engineVoices: 4, setsPerFrame: 24, decodedBytes: 64 * 1024 * 1024})
const GAIN_STEP = 0.015, RATE_STEP = 0.006

/** True in a browser (the web build), false on the console (window.ULTRA) and in node. */
export function onWeb() { return typeof window !== 'undefined' && !window.ULTRA }
const bytesOf = data => data instanceof Uint8Array ? data : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data)
const isMp4 = u => u.length >= 12 && String.fromCharCode(u[4], u[5], u[6], u[7]) === 'ftyp'

/** Where a sound is fetched from. The web build (r36games-web-pack wp.py, tools/web_audio.py) carries every sound as AAC in an
 *  .m4a beside where its .wav was, and no .wav; the console always reads the .wav. */
export function soundFiles(path, {web = onWeb()} = {}) {
  return web && /\.wav$/i.test(path) ? [path.replace(/\.wav$/i, '.m4a'), path] : [path]
}

/** A sound's bytes: on the web the .m4a when there is one, else the file named; on the console the file named. */
export async function fetchSound(path, {web = onWeb(), fetchBytes = defaultFetch} = {}) {
  const files = soundFiles(path, {web}); let last
  for (const f of files) { try { return await fetchBytes(f) } catch (e) { last = e } }
  throw last
}
function defaultFetch(p) { return fetch(p).then(r => { if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.arrayBuffer() }) }

/** Reads a sound file's header. Throws RangeError for anything the console cannot play or the kit does not allow.
 *  On the web (not window.ULTRA) AAC in MP4 passes too: the web build's encoding of the same WAV, decoded by the browser. */
export function checkSound(name, data, {web = onWeb()} = {}) {
  const u = bytesOf(data)
  if (web && isMp4(u)) return {rate: null, channels: null, seconds: null, decodedBytes: null, container: 'MP4'}
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength), tag = o => String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3])
  if (u.length >= 4 && tag(0) === 'OggS') throw new RangeError(`${name}: OGG does not play on the console; convert it (uf-tool asset add does) to WAV 24 kHz mono 16-bit`)
  if (u.length >= 3 && ((u[0] === 0x49 && u[1] === 0x44 && u[2] === 0x33) || (u[0] === 0xFF && (u[1] & 0xE0) === 0xE0))) throw new RangeError(`${name}: MP3 does not play on every console build; convert it to WAV 24 kHz mono 16-bit`)
  if (u.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new RangeError(`${name}: not a WAV file`)
  let at = 12, fmt = null, frames = 0
  while (at + 8 <= u.length) {
    const id = tag(at), n = v.getUint32(at + 4, true)
    if (id === 'fmt ') fmt = {code: v.getUint16(at + 8, true), channels: v.getUint16(at + 10, true), rate: v.getUint32(at + 12, true), bits: v.getUint16(at + 22, true)}
    else if (id === 'data') { frames = fmt ? Math.floor(Math.min(n, u.length - at - 8) / (fmt.bits / 8 * fmt.channels)) : 0; break }
    at += 8 + n + (n & 1)
  }
  if (!fmt || !frames) throw new RangeError(`${name}: WAV without a format or sound`)
  if (fmt.code !== 1 || fmt.bits !== 16 || fmt.rate !== AUDIO_FORMAT.rate || fmt.channels !== AUDIO_FORMAT.channels)
    throw new RangeError(`${name}: WAV ${fmt.code === 1 ? 'PCM' : 'code ' + fmt.code} ${fmt.bits}-bit ${fmt.rate} Hz ${fmt.channels} ch; the kit format is PCM 16-bit 24000 Hz mono`)
  return {rate: fmt.rate, channels: fmt.channels, seconds: frames / fmt.rate, decodedBytes: frames * 4}
}

/** The mixer: master, music, sfx and engine buses; counts voices, decoded bytes, native sets and its own cost. */
export function createMixer(ctx, {maxVoices = 12, qa = null, decodedBytes = AUDIO_BUDGET.decodedBytes, web = onWeb()} = {}) {
  if (!ctx || typeof ctx.createGain !== 'function') throw new RangeError('createMixer needs an AudioContext')
  if (!Number.isInteger(maxVoices) || maxVoices < 1 || maxVoices > AUDIO_BUDGET.voices) throw new RangeError(`maxVoices 1 to ${AUDIO_BUDGET.voices}`)
  if (!(decodedBytes > 0 && decodedBytes <= AUDIO_BUDGET.decodedBytes)) throw new RangeError('decodedBytes over the kit budget')
  const bus = n => { const g = ctx.createGain(); g.gain.value = 1; g.connect(n); return g }
  const master = bus(ctx.destination), music = bus(master), sfx = bus(master), engine = bus(master)
  const now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now()
  const t = {frames: 0, sets: 0, setsFrame: 0, setsMax: 0, voices: 0, voicesMax: 0, refused: 0, costMs: 0, costMax: 0, bytes: 0, c0: 0}
  const m = {
    ctx, master, music, sfx, engine, qa, maxVoices, t, web,
    /** a decoded buffer the game keeps: counted against the decoded-bytes budget */
    keep(name, buffer) {
      const b = buffer.length * buffer.numberOfChannels * 4
      if (t.bytes + b > decodedBytes) throw new RangeError(`sound ${name}: decoded sound would reach ${t.bytes + b} bytes, budget ${decodedBytes}`)
      t.bytes += b; return buffer
    },
    /** check the file, then decode it (the runtime takes WAV; a browser also the web build's AAC) */
    async decode(name, data) { checkSound(name, data, {web}); const ab = data instanceof ArrayBuffer ? data.slice(0) : new Uint8Array(data).slice().buffer; return m.keep(name, await ctx.decodeAudioData(ab)) },
    voice(out) {    // a looping or one-shot voice: a source replaced whole, a gain set only on a step
      return {src: null, g: null, out, gain: 0, rate: 1, buf: null}
    },
    play(v, buf, {loop = true, rate = 1, offset = 0} = {}) {
      m.stop(v); if (!buf) return false
      if (t.voices >= maxVoices) { t.refused++; return false }
      if (!v.g) { v.g = ctx.createGain(); v.g.gain.value = v.gain; v.g.connect(v.out) }
      const s = ctx.createBufferSource(); s.buffer = buf; s.loop = loop; s.playbackRate.value = rate; v.rate = rate; s.connect(v.g)
      if (!loop) s.onended = () => { if (v.src === s) { v.src = null; v.buf = null; t.voices-- } }
      s.start(0, offset % (buf.duration || 1)); v.src = s; v.buf = buf; t.voices++; if (t.voices > t.voicesMax) t.voicesMax = t.voices
      return true
    },
    stop(v) { if (!v.src) return; const s = v.src; v.src = null; v.buf = null; s.onended = null; try { s.stop() } catch (e) {} s.disconnect(); t.voices-- },
    gain(v, g) { if (!v.g) { v.gain = g; return } if (Math.abs(g - v.gain) > GAIN_STEP || (g === 0 && v.gain !== 0)) { v.g.gain.value = g; v.gain = g; t.sets++; t.setsFrame++ } },
    rate(v, r) { if (!v.src) return; if (Math.abs(r - v.rate) / (v.rate || 1) > RATE_STEP) { v.src.playbackRate.value = r; v.rate = r; t.sets++; t.setsFrame++ } },
    begin() { t.c0 = now(); t.setsFrame = 0 },
    end() { t.frames++; const c = now() - t.c0; t.costMs += c; if (c > t.costMax) t.costMax = c; if (t.setsFrame > t.setsMax) t.setsMax = t.setsFrame },
    timing() {
      return {module: 'audio', frames: t.frames, voices: t.voices, voicesMax: t.voicesMax, maxVoices, refused: t.refused, sets: t.sets, setsMax: t.setsMax,
        decodedMB: +(t.bytes / 1048576).toFixed(1), msPerFrame: t.frames ? +(t.costMs / t.frames).toFixed(4) : 0, msMax: +t.costMax.toFixed(3), budgetMs: AUDIO_BUDGET.msPerFrame}
    },
    checkBudget() {
      const r = m.timing()
      if (r.frames >= 600 && r.msPerFrame > AUDIO_BUDGET.msPerFrame) throw new RangeError(`audio costs ${r.msPerFrame} ms a frame, budget ${AUDIO_BUDGET.msPerFrame}`)
      if (r.setsMax > AUDIO_BUDGET.setsPerFrame) throw new RangeError(`audio set ${r.setsMax} values in one frame, budget ${AUDIO_BUDGET.setsPerFrame}`)
      if (r.voicesMax > maxVoices) throw new RangeError(`audio played ${r.voicesMax} voices, budget ${maxVoices}`)
      return r
    },
  }
  return m
}

/** Engine by rpm and load. on and off are ladders [[rpm, buffer], ...] in rising rpm (recorded loops at those revs);
 *  off may be empty (the on ladder is used quieter). Four voices at most: two rungs on, two off. */
export function createEngine(mix, {on, off = [], idleRpm = 900, maxRpm = 7000, gain = 0.9, offGain = 0.55} = {}) {
  const ok = l => Array.isArray(l) && l.every((r, i) => r && r[0] > 0 && r[1] && (i === 0 || r[0] > l[i - 1][0]))
  if (!ok(on) || on.length < 1 || on.length > 8 || !ok(off) || off.length > 8) throw new RangeError('engine ladders: 1 to 8 rungs [rpm, buffer] in rising rpm')
  if (!(maxRpm > idleRpm && idleRpm > 0)) throw new RangeError('engine idleRpm and maxRpm')
  const pair = () => { const p = [mix.voice(mix.engine), mix.voice(mix.engine)]; p.rung = [-1, -1]; return p }
  const vOn = pair(), vOff = pair()
  let lastRpm = 0, running = false
  function ladder(p, lad, rpm, level) {
    let i = 0; while (i < lad.length - 2 && rpm > lad[i + 1][0]) i++
    const a = lad[i], b = lad[Math.min(i + 1, lad.length - 1)], j = Math.min(i + 1, lad.length - 1)
    let x = b[0] > a[0] ? (rpm - a[0]) / (b[0] - a[0]) : 0; x = x < 0 ? 0 : x > 1 ? 1 : x
    // keep the voice that already holds a wanted rung; only the other one (silent at the edge) takes a new clip
    let sa = p.rung[0] === i ? 0 : p.rung[1] === i ? 1 : -1, sb = p.rung[0] === j && sa !== 0 ? 0 : p.rung[1] === j && sa !== 1 ? 1 : -1
    if (sa < 0) { sa = sb === 0 ? 1 : 0; p.rung[sa] = mix.play(p[sa], a[1], {rate: rpm / a[0], offset: Math.random() * 4}) ? i : -1 }
    if (j !== i && sb < 0) { sb = sa === 0 ? 1 : 0; p.rung[sb] = mix.play(p[sb], b[1], {rate: rpm / b[0], offset: Math.random() * 4}) ? j : -1 }
    const ga = Math.cos(x * Math.PI / 2) * level, gb = j === i ? 0 : Math.sin(x * Math.PI / 2) * level
    const clampR = r => r < 0.35 ? 0.35 : r > 3 ? 3 : r
    mix.rate(p[sa], clampR(rpm / a[0])); mix.gain(p[sa], ga)
    if (sb >= 0) { mix.rate(p[sb], clampR(rpm / b[0])); mix.gain(p[sb], gb) }
    for (let k = 0; k < 2; k++) if (k !== sa && k !== sb) mix.gain(p[k], 0)
  }
  const e = {
    get rpm() { return lastRpm },
    /** per frame: rpm, load 0 (coasting) to 1 (full throttle) */
    update(rpm, load) {
      running = true; rpm = rpm < idleRpm ? idleRpm : rpm > maxRpm ? maxRpm : rpm; lastRpm = rpm
      const l = load < 0 ? 0 : load > 1 ? 1 : load
      if (off.length) { ladder(vOn, on, rpm, gain * Math.sqrt(l)); ladder(vOff, off, rpm, gain * offGain * Math.sqrt(1 - l)) }
      else ladder(vOn, on, rpm, gain * (offGain + (1 - offGain) * l))
    },
    stop() { running = false; for (const v of [vOn[0], vOn[1], vOff[0], vOff[1]]) mix.stop(v); vOn.rung = [-1, -1]; vOff.rung = [-1, -1] },
    get running() { return running },
  }
  return e
}

/** Positional sound: emitters at (x, z) heard from the listener; gain by distance (ref to max), doppler by closing
 *  speed, and the quietest gives its voice up when the mixer is full. update(listener) once a frame. */
export function createSpace(mix, {ref = 4, max = 60, doppler = 0.6, speedOfSound = 343} = {}) {
  if (!(ref > 0 && max > ref && max <= 500)) throw new RangeError('space: 0 < ref < max <= 500 m')
  const list = []
  const s = {
    emitters: list,
    add(buf, x, z, {loop = true, gain = 1, rate = 1} = {}) {
      if (list.length >= 32) throw new RangeError('space: at most 32 emitters (voices are capped by the mixer)')
      const em = {buf, x, z, vx: 0, vz: 0, loop, gain, rate, v: mix.voice(mix.sfx), heard: 0, done: false, started: false}
      list.push(em); return em
    },
    remove(em) { const i = list.indexOf(em); if (i >= 0) { mix.stop(em.v); list.splice(i, 1) } },
    update(lx, lz, lvx = 0, lvz = 0) {
      for (let i = 0; i < list.length; i++) {
        const em = list[i]; if (em.done) continue
        const dx = em.x - lx, dz = em.z - lz, d = Math.sqrt(dx * dx + dz * dz)
        em.heard = d >= max ? 0 : em.gain * (d <= ref ? 1 : ref / (ref + (d - ref))) * (1 - d / max)
        if (em.heard < 0.01) { if (em.v.src) mix.stop(em.v); if (!em.loop && em.started) em.done = true; continue }
        if (!em.v.src) {
          if (!em.loop && em.started) { em.done = true; continue }
          if (mix.t.voices >= mix.maxVoices) {   // take the quietest playing emitter's voice if this one is louder
            let q = null; for (const o of list) if (o.v.src && o.loop && (!q || o.heard < q.heard)) q = o
            if (!q || q.heard >= em.heard) continue; mix.stop(q.v)
          }
          if (!mix.play(em.v, em.buf, {loop: em.loop, rate: em.rate})) continue; em.started = true
        }
        const close = d > 0.01 ? ((em.vx - lvx) * dx + (em.vz - lvz) * dz) / d : 0   /* m/s apart (+) or closing (-) */
        mix.rate(em.v, em.rate * (1 - doppler * Math.max(-60, Math.min(60, close)) / speedOfSound))
        mix.gain(em.v, em.heard)
      }
      for (let i = list.length - 1; i >= 0; i--) if (list[i].done) list.splice(i, 1)
    },
  }
  return s
}

/** Music: one track playing, the next crossfades in over `fade` seconds (equal power), stepped in update(dt). */
export function createMusic(mix, {fade = 2, gain = 0.7} = {}) {
  if (!(fade >= 0.1 && fade <= 10)) throw new RangeError('music fade 0.1 to 10 s')
  const a = mix.voice(mix.music), b = mix.voice(mix.music)
  let cur = a, old = null, x = 1, current = null
  return {
    get track() { return current }, get fading() { return !!old },
    play(name, buf) {
      if (name === current) return
      if (old) mix.stop(old)
      old = cur.src ? cur : null; cur = cur === a ? b : a; x = old ? 0 : 1; current = name
      mix.play(cur, buf, {loop: true}); mix.gain(cur, old ? 0 : gain)
      if (mix.qa) mix.qa.event('kit.audio.music', {track: name})
    },
    update(dt) {
      if (!old) return
      x = Math.min(1, x + dt / fade)
      mix.gain(cur, gain * Math.sin(x * Math.PI / 2)); mix.gain(old, gain * Math.cos(x * Math.PI / 2))
      if (x >= 1) { mix.stop(old); mix.gain(old, 0); old = null }
    },
    stop() { mix.stop(a); mix.stop(b); old = null; current = null },
  }
}

/** Loads a game's declared sounds (the .m4a on the web when the web build made one, see fetchSound): ultra-game.json "sounds" {trigger: {file, class}} (the standard's audio-match item checks
 * the same map against the game library's tags). Returns {trigger: AudioBuffer}; `fetchBytes(path)` defaults to fetch. */
export async function loadSounds(mix, sounds, {fetchBytes = defaultFetch, onEach = null, web = mix.web} = {}) {
  if (!sounds || typeof sounds !== 'object') throw new RangeError('loadSounds needs the ultra-game.json "sounds" map')
  const out = {}
  await Promise.all(Object.entries(sounds).map(async ([trigger, s]) => {
    const file = typeof s === 'string' ? s : s && s.file
    if (!file) throw new RangeError(`sound ${trigger}: no file`)
    out[trigger] = await mix.decode(trigger, await fetchSound(file, {web, fetchBytes})); if (onEach) onEach(trigger)
  }))
  return out
}
