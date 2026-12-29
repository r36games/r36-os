// Checked-against: our notes section 4.5 ("nothing placed (all)"), kit/audio/index.mjs createSpace (the same fall of loudness with distance; it has no left and right),
// ultra-run/ultra_audio.mjs (24 Dec 2026: StereoPannerNode is mixed; with headphones in a sound plays on its side, the console's one speaker gets one channel, as always;
// setTargetAtTime is a booked glide), kit/shell/ultra-shell.mjs createMixer (M.ctx and M.bus are empty until the first press; M.buf holds the unpacked sounds; M.level), the plans of
// duskwing ("two gains worked out from the camera"), lantern-league ("heard from the player, not the camera") and transbrake ("the rival fades but is never left or right"). 25 Dec 2026.
//
// PLACED SOUND: a sound has a place. How loud it is and which side it is on are worked out from the camera every few frames. No imports: one file.
//
//   import {createPlaced} from './shell/placed.mjs';
//   const placed = createPlaced({mixer: shell.audio});              // the shared shell's mixer. Or {ctx, out}: an AudioContext (or a function that gives it once it exists) and the node to play into
//   placed.camera(camera);                                          // every frame: a three.js camera. Or placed.listen({x, y, z, rx, rz}): where the ears are and which way is their right
//   const horn = placed.play('horn', {x, y, z});                    // once, from there. A name the mixer knows, or an AudioBuffer
//   const sea = placed.play('sea', {x, y, z, loop: true, gain: .8}); sea.x = ...; sea.stop();      // a loop moves with its thing and is stopped by the game
//   placed.play('pond', {x, y, z, loop: true, bus: 'amb'});         // a fire, a pond, a crowd: it follows the player's Ambience row, not Sounds
// A camera that stands far off (a court, a table): set ref to about its own distance from the play, or everything is nearly silent.
//
// ref: the distance at which it is at full loudness (4 m); max: where it is silent (60 m); every: worked out again each `every` frames (3); voices: at most so many at once (8).
// On a console it is the fade only through the speaker, and left and right with headphones in: the console decides that itself. A console too old for sides: the fade only.
// A sound out of earshot is not started (a loop starts when the ears come near), and when all voices are taken the quietest gives way to a louder one.
// hear(ears, place, {ref, max, width}) is the sum alone, {gain, pan}, for a game that keeps its own gains.

const GAIN_STEP = 0.015, PAN_STEP = 0.03, GLIDE = 0.06;

/** how loud (0 to 1) and which side (-1 left to 1 right) a place is, heard from the ears */
export function hear(L, P, {ref = 4, max = 60, width = 0.8} = {}) {
  const dx = P.x - L.x, dy = (P.y || 0) - (L.y || 0), dz = (P.z || 0) - (L.z || 0), d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (!(d < max)) return {gain: 0, pan: 0};
  const flat = Math.sqrt(dx * dx + dz * dz), side = flat > 1e-6 ? (dx * (L.rx ?? 1) + dz * (L.rz ?? 0)) / flat : 0;   // (straight above or below: in the middle)
  return {gain: (d <= ref ? 1 : ref / d) * (1 - d / max), pan: Math.max(-1, Math.min(1, side * width * Math.min(1, flat / ref)))};   // (close by it comes to the middle: nothing jumps from ear to ear as it passes)
}

export function createPlaced({mixer = null, ctx = null, out = null, buf = null, ref = 4, max = 60, every = 3, voices = 8, width = 0.8, mono = false} = {}) {
  if (!(ref > 0 && max > ref)) throw new RangeError('placed: 0 < ref < max');
  if (!(Number.isInteger(voices) && voices >= 1 && voices <= 16)) throw new RangeError('placed: 1 to 16 voices');
  const C = () => mixer ? mixer.ctx : typeof ctx === 'function' ? ctx() : ctx, OUT = (c, b) => mixer ? (mixer.bus && (mixer.bus[b] || mixer.bus.sfx)) || c.destination : (typeof out === 'function' ? out() : out) || c.destination;
  const BUF = s => typeof s === 'string' ? (buf ? buf(s) : mixer && mixer.buf ? mixer.buf[s] : null) : s, LEVEL = s => typeof s === 'string' && mixer && mixer.level ? mixer.level(s) : 1;
  const ears = {x: 0, y: 0, z: 0, rx: 1, rz: 0}, list = [], T = {voices: 0, peak: 0, refused: 0, sets: 0, sums: 0}; let n = 0;
  const set = (p, v, c) => { T.sets++; if (p.setTargetAtTime) p.setTargetAtTime(v, c.currentTime || 0, GLIDE); else p.value = v; };
  const begin = (h, c, at) => {   // a voice: source, its own gain, a side where the machine has sides
    const b = BUF(h.sound); if (!b) return false;
    if (T.voices >= voices) { let q = null; for (const o of list) if (o.src && (!q || o.heard < q.heard)) q = o; if (!q || q.heard >= at.gain * h.gain) { T.refused++; return false; } end(q); if (!q.loop) q.done = true; }
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = h.loop; if (h.rate !== 1) s.playbackRate.value = h.rate;
    h.now = at.gain * h.gain * h.level; g.gain.value = h.now; s.connect(g);
    if (!mono && typeof c.createStereoPanner === 'function') { const p = c.createStereoPanner(); p.pan.value = h.side = at.pan; g.connect(p); p.connect(OUT(c, h.bus)); h.p = p; } else g.connect(OUT(c, h.bus));
    if (!h.loop) s.onended = () => { if (h.src === s) { h.src = null; h.done = true; T.voices--; } };
    s.start(); h.src = s; h.g = g; h.heard = at.gain * h.gain; T.voices++; if (T.voices > T.peak) T.peak = T.voices; return true;
  };
  const end = h => { const s = h.src; if (!s) return; h.src = null; s.onended = null; try { s.stop(); } catch (e) {} try { s.disconnect(); } catch (e) {} T.voices--; };
  const sum = () => { const c = C(); T.sums++;
    for (let i = list.length - 1; i >= 0; i--) { const h = list[i]; if (h.done) { list.splice(i, 1); continue; } if (!c) continue;
      const at = hear(ears, h, P); h.heard = at.gain * h.gain;
      if (!h.src) { if (h.loop && h.heard >= 0.01) begin(h, c, at); continue; }   // (a loop waits for the ears to come near, or for its sound to be unpacked)
      if (h.heard < 0.01 && h.loop) { end(h); continue; }                         // (out of earshot it gives its voice back)
      const v = h.heard < 0.01 ? 0 : h.heard * h.level; if (Math.abs(v - h.now) > GAIN_STEP || (v === 0 && h.now !== 0)) { set(h.g.gain, v, c); h.now = v; }   // (a sound played once runs to its end, silent if need be)
      if (h.p && Math.abs(at.pan - h.side) > PAN_STEP) { set(h.p.pan, at.pan, c); h.side = at.pan; } } };
  const P = {ref, max, width};
  const A = {
    ears, sounds: list,
    /** where the ears are and which way is their right (rx, rz: level with the ground, length 1). Call it every frame: the sums are done every few */
    listen(L) { ears.x = L.x; ears.y = L.y || 0; ears.z = L.z || 0; if (L.rx !== undefined) { const k = Math.hypot(L.rx, L.rz || 0) || 1; ears.rx = L.rx / k; ears.rz = (L.rz || 0) / k; } if (n++ % every === 0) sum(); return A; },
    /** the same from a three.js camera (its matrixWorld: where it is, and its own right) */
    camera(cam) { const e = cam.matrixWorld.elements; return A.listen({x: e[12], y: e[13], z: e[14], rx: e[0], rz: e[2]}); },
    /** a sound from a place. Returns its handle: move it with x, y, z; stop() ends it; playing says whether it is heard now. Never null: a sound nobody can hear, or one not unpacked yet, is a quiet handle */
    play(sound, {x = 0, y = 0, z = 0, loop = false, gain = 1, rate = 1, bus = 'sfx'} = {}) {
      const h = {sound, x, y, z, loop, gain, rate, bus, level: LEVEL(sound), src: null, g: null, p: null, now: 0, side: 0, heard: 0, done: false, get playing() { return !!h.src; }, stop() { end(h); h.done = true; }};
      const c = C(), at = hear(ears, h, P); h.heard = at.gain * gain;
      if (c && h.heard >= 0.01) begin(h, c, at);
      if (h.src || loop) list.push(h); else h.done = true;   // (a loop waits for the ears, or for the sound; a sound played once that could not start is over)
      return h;
    },
    stopAll() { for (const h of list) { end(h); h.done = true; } list.length = 0; },
    /** for a test and a budget: voices now, the most at once, refused, values sent, sums done */
    timing: () => ({...T}),
  };
  return A;
}
