// Checked-against: a driving game's sound files, exhaust-v102.mjs and game.mjs drive a browser AudioContext; nothing in the tools
// folder plays their sound without a browser. This is the part of Web Audio they call (recordings as looped or one-shot
// sources with a gliding pitch, gain stages with booked ramps, the safety compressor), handed to the mixer in
// native/ultra_audio.c. The rest of Web Audio is NOT mixed, and it never stops a game (14 Dec 2026, a menu died on one
// createPeriodicWave): shipped sound is recorded WAV, so made-up tones (oscillators, periodic waves, constant sources,
// script and worklet processors) are SILENT, and a recording sent through a wave shaper, an analyser or a splitter
// or merger is heard unchanged. Each is named once in the log, and `ultra-run check` lists it.
// ECHOES (0.3.7, 17 Dec 2026): DelayNode (with feedback through a gain back into it) and ConvolverNode (reverb, with Web Audio's
// normalize) are mixed, in native/ultra_fx.h. A node may connect to several others (a dry and a wet send), and disconnect(node)
// takes one away. LEFT AND RIGHT (24 Dec 2026): with headphones in, StereoPannerNode, PannerNode (its direction; not its distance or
// cones, said once) and recordings with two channels play on their sides; the console's one speaker gets one channel, as always (setStereo,
// and why in native/ultra_audio.c). An echo is one channel, so a stereo response is folded to one at the same loudness. Differences from a browser, all small: the shortest delay is one mixer block (64 frames, 2.7 ms at 24 kHz);
// a convolver's sound comes 64 frames late; a response longer than the exact part (REVERB_TAPS frames) gets the rest from a
// feedback delay network fitted to its decay, top-band decay and level (a long hall then costs what a small room does).
// The player's volumes (Settings > Sound): every source gets a gain stage of its own, set from master x music for a long
// looped recording (15 s or more: a tune) and master x effects for anything else; the game's own graph is untouched.
// REVERB_TAPS: how much of a convolver's response is convolved exactly (frames), at 24 kHz and at 48 kHz (the R36S's rate);
// ULTRA_REVERB_TAPS overrides both. Measured on the console: native/fx-bench.c and native/audio-fx.test.mjs.
export const REVERB_TAPS = 2048, REVERB_TAPS_48K = 2048;
export function makeAudio(native) {
  const live = new Map(), own = new Map();   // own: a source's id -> its volume stage (freed when the source ends)
  const vol = {master: 1, music: 1, effects: 1}; let opened = false; const open = new Set();   // open: the contexts a game has not closed

  let silent = false, low = 1; const level = s => silent ? 0 : low * vol.master * (s.loop && s.buffer && s.buffer.duration >= 15 ? vol.music : vol.effects);   // playing sources by native id (kept until they end, so their onended can fire)
  const freeLater = new FinalizationRegistry(id => native.aFree(id));
  // (12 Dec, on the R36S: golf's 22,050 Hz recordings were stretched to the 48 kHz output by the mixer's straight-line step
  // between samples, which leaves mirror images of the sound above 11 kHz: a fizzy edge on every hit, the same fault the R36 Ultra
  // had when ALSA stretched 24 kHz the same way. A buffer at half the output rate or less is now doubled ONCE, when it is decoded,
  // by a half-band filter (windowed sinc, 16 taps, every other sample a straight copy), until it is within 1.05x of the output;
  // the mixer's straight-line step then only bridges 44.1 to 48 kHz, whose images lie near 44 kHz where that step is silent.
  // Measured: images above 11.5 kHz -30.8 dB (straight line) -> under -55 dB; about 8 ms per second of sound on the R36S.)
  let outSR = 0; const HB = (() => { const K = 8, h = new Float32Array(K); for (let k = 0; k < K; k++) { const x = k + .5, w = .42 + .5 * Math.cos(Math.PI * x / (K + .5)) + .08 * Math.cos(2 * Math.PI * x / (K + .5)); h[k] = w * Math.sin(Math.PI * x / 2) / (Math.PI * x / 2) * .5; }
    let sum = 0; for (const v of h) sum += 2 * v; for (let k = 0; k < K; k++) h[k] /= sum; return h; })();
  // (24 Dec 2026: no longer once and at loading, but in the mixer while it plays, sample for sample the same: native/ultra_audio.c, expand().
  // Doubling a whole song took a second or more of one picture, and the doubled copy four times the memory.)
  if (native.aHalf) native.aHalf(HB);
  // (0.3.7) a convolver's response, made ready once when its buffer is set: Web Audio's normalize (Chromium's
  // CalculateNormalizationScale: 1 / RMS over every channel, the 44.1 kHz calibration, half for four channels), the
  // mixer's rate, one channel at the loudness of each of the response's own, then split into the exact head and the
  // measured tail (frames, energy, decay time overall and in the top band) that the network stands in for.
  const reverbTaps = () => +process.env.ULTRA_REVERB_TAPS || (outSR > 32000 ? REVERB_TAPS_48K : REVERB_TAPS);
  function prepResponse(b, normalize, sr, taps) {
    const ch = b.numberOfChannels, n0 = b.length, chans = []; for (let c = 0; c < ch; c++) chans.push(b.getChannelData(c));
    let scale = 1;
    if (normalize) { let p = 0; for (const d of chans) for (let i = 0; i < n0; i++) p += d[i] * d[i];
      p = Math.sqrt(p / (ch * n0)); if (!isFinite(p) || p < 0.000125) p = 0.000125; scale = 1 / p * Math.pow(10, 0.00125 * 0.05) * 44100 / b.sampleRate; if (ch === 4) scale *= 0.5; }
    let h = new Float32Array(n0), each = 0; for (const d of chans) for (let i = 0; i < n0; i++) { h[i] += d[i] / ch; each += d[i] * d[i] / ch; }
    let mono = 0; for (let i = 0; i < n0; i++) mono += h[i] * h[i]; if (ch > 1 && mono > 0) scale *= Math.sqrt(each / mono);
    if (sr !== b.sampleRate) { const n1 = Math.max(1, Math.round(n0 * sr / b.sampleRate)), r = new Float32Array(n1), k = b.sampleRate / sr;
      for (let i = 0; i < n1; i++) { const x = i * k, j = Math.floor(x), f = x - j; r[i] = (h[j] || 0) + ((h[j + 1] || 0) - (h[j] || 0)) * f; } h = r; }
    for (let i = 0; i < h.length; i++) h[i] *= scale;
    const L = h.length; if (L <= taps) return {head: h, tail: []};
    const head = h.slice(0, taps), F = 64; for (let i = 0; i < F; i++) head[taps - F + i] *= 0.5 + 0.5 * Math.cos(Math.PI * (i + 1) / F);
    let e = 0; for (let i = taps; i < L; i++) e += h[i] * h[i];
    return {head, tail: [L - taps, e, decayTime(h, taps, sr, false), decayTime(h, taps, sr, true)]}; }
  // the time the response's tail takes to fall 60 dB: Schroeder's backward-summed energy from `from`, a straight line fitted
  // to it in dB from its start down to -25 dB (or to 90 % of its length); `top`: the same on the sample-to-sample difference
  function decayTime(h, from, sr, top) { const L = h.length, edc = new Float64Array(L - from + 1);
    for (let i = L - 1; i >= from; i--) { const v = top ? h[i] - (h[i - 1] || 0) : h[i]; edc[i - from] = edc[i - from + 1] + v * v; }
    const e0 = edc[0]; if (!(e0 > 0)) return 0.5; const stop = Math.floor((L - from) * 0.9); let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0;
    for (let i = 0; i < stop; i += 16) { const db = 10 * Math.log10(edc[i] / e0 + 1e-30); if (db < -25) break; const t = i / sr; sx += t; sy += db; sxx += t * t; sxy += t * db; m++; }
    if (m < 4) return Math.max(0.05, (L - from) / sr); const slope = (m * sxy - sx * sy) / (m * sxx - sx * sx); return slope < -1 ? Math.min(30, -60 / slope) : 30; }
  class AudioParam {
    constructor(id, v) { this._id = id; this._v = v; if (id > 0 && v !== 1) native.aParam(id, 0, v, 0, 0); }
    get value() { return this._v; } set value(v) { this._v = +v; if (this._id > 0) native.aParam(this._id, 0, +v, 0, 0); }
    setValueAtTime(v, t) { this._v = +v; if (this._id > 0) native.aParam(this._id, 1, +v, +t, 0); return this; }
    linearRampToValueAtTime(v, t) { this._v = +v; if (this._id > 0) native.aParam(this._id, 2, +v, +t, 0); return this; }
    exponentialRampToValueAtTime(v, t) { this._v = +v; if (this._id > 0) native.aParam(this._id, 3, +v, +t, 0); return this; }
    setTargetAtTime(v, t, tc) { this._v = +v; if (this._id > 0) native.aParam(this._id, 4, +v, +t, +tc); return this; }
    cancelScheduledValues(t) { if (this._id > 0) native.aParam(this._id, 5, 0, +t, 0); return this; }
    cancelAndHoldAtTime(t) { return this.cancelScheduledValues(t); }
    setValueCurveAtTime(c, t, d) { const n = c.length; this.setValueAtTime(c[0], t); for (let i = 1, m = Math.min(n - 1, 32); i <= m; i++) this.linearRampToValueAtTime(c[Math.round(i * (n - 1) / m)], t + d * i / m); return this; }
  }
  class AudioNode {
    constructor(ctx, type) { this.context = ctx; this._id = type < 0 ? 0 : native.aNode(type); this._outs = new Set(); if (this._id > 0 && type !== 2) freeLater.register(this, this._id); }
    connect(to) { if (to instanceof AudioNode && !to._mute) { this._outs.add(to); native.aConnect(this._id, to._id); } return to; }
    disconnect(to) { if (to instanceof AudioNode) { this._outs.delete(to); if (this._id > 0) native.aDisconnect(this._id, to._id); } else { this._outs.clear(); if (this._id > 0) native.aDisconnect(this._id, -1); } }
    addEventListener(t, f) { if (t === 'ended') this.onended = f; } removeEventListener(t, f) { if (t === 'ended' && this.onended === f) this.onended = null; }
  }
  const said = new Set(), missing = (what, how) => { if (said.has(what)) return; said.add(what); console.log('[ultra-run] Web Audio: ' + what + ' is not mixed here: ' + how + ' (use a recorded WAV; said once)'); };
  // a node the mixer does not have and cannot pass on: it takes connections and makes no sound. A sound also sent somewhere
  // the mixer has keeps that way (a node has one way out here, so a silent one never takes it over).
  class SilentNode extends AudioNode {
    constructor(ctx, what, params = {}) { super(ctx, -1); this._mute = true; missing(what, 'silent'); for (const k in params) this[k] = new AudioParam(0, params[k]); }
    connect(to) { return to; } disconnect() {}
  }
  // (it ends when it was told to stop, so a game that counts or cleans up its tones still does)
  class SilentSource extends SilentNode { constructor(ctx, what, params) { super(ctx, what, params); this.onended = null; this.type = 'sine'; }
    start() {} setPeriodicWave() { this.type = 'custom'; } stop(when = 0) { if (this._t) clearTimeout(this._t); this._t = setTimeout(() => { if (this.onended) this.onended({target: this}); }, Math.max(0, (+when || 0) - native.aTime()) * 1000); if (this._t.unref) this._t.unref(); } }
  class GainNode extends AudioNode { constructor(ctx) { super(ctx, 1); this.gain = new AudioParam(this._id, 1); } }
  class DynamicsCompressorNode extends AudioNode { constructor(ctx) { super(ctx, 3); for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) this[k] = new AudioParam(0, 0); this.reduction = 0; } }
  // a filter: low-pass and high-pass are mixed (two-pole, Q fixed at .707). Any other type (lowshelf, peaking, notch...) is passed
  // through: its frequency is held at the top of the band and the game's own frequency writes go nowhere. (16 Dec 2026: other types
  // were mixed AS a low-pass at their own frequency; BLACKLINE's 170 Hz lowshelf, gain 0, muffled its whole engine on the Ultra.)
  class BiquadFilterNode extends AudioNode { constructor(ctx) { super(ctx, 5); this._type = 'lowpass'; this.frequency = new AudioParam(this._id, 350); this.Q = new AudioParam(0, 1); this.gain = new AudioParam(0, 0); this.detune = new AudioParam(0, 0); }
    get type() { return this._type; }
    set type(v) { this._type = String(v); const mixed = this._type === 'lowpass' || this._type === 'highpass', f = this.frequency.value;
      native.aSrc(this._id, -1, this._type === 'highpass' ? 1 : 0);
      if (!mixed) { this.frequency = new AudioParam(0, f); native.aParam(this._id, 0, 1e6, 0, 0); }
      else if (this.frequency._id !== this._id) this.frequency = new AudioParam(this._id, f); } }
  // (0.3.7) echoes, mixed in native/ultra_fx.h (see the top of this file)
  class DelayNode extends AudioNode { constructor(ctx, o = {}) { super(ctx, 6); const max = Math.min(180, Math.max(1e-3, +(o.maxDelayTime ?? 1) || 1));
      native.aDelay(this._id, max); this.delayTime = new AudioParam(this._id, 0); Object.defineProperty(this.delayTime, 'maxValue', {value: max}); if (o.delayTime) this.delayTime.value = o.delayTime; } }
  class ConvolverNode extends AudioNode { constructor(ctx, o = {}) { super(ctx, 7); this.normalize = o.disableNormalization ? false : true; this._buf = null; if (o.buffer) this.buffer = o.buffer; }
    get buffer() { return this._buf; }
    set buffer(b) { this._buf = b || null; if (!b) { native.aConv(this._id, null, []); return; } const r = prepResponse(b, this.normalize, outSR || b.sampleRate, reverbTaps()); native.aConv(this._id, r.head, r.tail); } }
  // a node the mixer does not have whose sound is worth hearing without it: passed on at full level
  const passNode = (ctx, what, params = {}) => { missing(what, 'the sound passes through unchanged'); const n = new AudioNode(ctx, 1); for (const k in params) n[k] = new AudioParam(0, params[k]); return n; };
  class StereoPannerNode extends AudioNode { constructor(ctx, o = {}) { super(ctx, 8); this.pan = new AudioParam(this._id, 0); if (o.pan) this.pan.value = o.pan; } }
  // 3D: where the place lies from the listener, as Web Audio's equal power works it out (behind counts as beside). Worked out once a frame (poll), only with two sides
  const spots = new Set(), P3 = ['positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ'];
  class PannerNode extends AudioNode { constructor(ctx, o = {}) { super(ctx, 8); for (const k of P3) this[k] = new AudioParam(0, +(o[k] ?? (k === 'orientationX' ? 1 : 0)));
      Object.assign(this, {panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 1, maxDistance: 1e4, rolloffFactor: 1, coneInnerAngle: 360, coneOuterAngle: 360, coneOuterGain: 0}); for (const k in o) if (k in this && !P3.includes(k)) this[k] = o[k];
      missing('how far off a 3D sound is', 'its direction is heard in headphones, its distance is not'); native.aParam(this._id, 0, 0, 0, 0); this._at = null; listenerOf = ctx; spots.add(new WeakRef(this)); }
    setPosition(x, y, z) { this.positionX.value = x; this.positionY.value = y; this.positionZ.value = z; } setOrientation(x, y, z) { this.orientationX.value = x; this.orientationY.value = y; this.orientationZ.value = z; }
    _turn(l) { let x = this.positionX._v - l.positionX._v, y = this.positionY._v - l.positionY._v, z = this.positionZ._v - l.positionZ._v; const fx = l.forwardX._v, fy = l.forwardY._v, fz = l.forwardZ._v, ux = l.upX._v, uy = l.upY._v, uz = l.upZ._v;
      let rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux; const rl = Math.hypot(rx, ry, rz), fl = Math.hypot(fx, fy, fz); let p = 0;
      if (rl > 1e-6 && fl > 1e-6 && x * x + y * y + z * z > 1e-9) { let a = Math.atan2((x * rx + y * ry + z * rz) / rl, (x * fx + y * fy + z * fz) / fl); if (a > Math.PI / 2) a = Math.PI - a; else if (a < -Math.PI / 2) a = -Math.PI - a; p = a / (Math.PI / 2); }
      if (this._at === null || Math.abs(p - this._at) > .002) { if (this._at === null) native.aParam(this._id, 0, p, 0, 0); else native.aParam(this._id, 4, p, native.aTime(), .02); this._at = p; } } }
  // RECORDINGS (24 Dec 2026). The mixer keeps the one copy, as it came; this object keeps its number. When the game lets go of the object the
  // recording is given back, once nothing plays it (before, never: after 256 every new one was silent, without a word). All places taken:
  // the one unused for longest comes back into the script and gives its place, and the log says so once.
  const held = new Map(), givenBack = new FinalizationRegistry(id => { held.delete(id); native.aDrop(id); }); let turn = 0;   // held: number -> WeakRef of its AudioBuffer
  function makeRoom() { const busy = new Set(); for (const s of live.values()) if (s.buffer) busy.add(s.buffer); let old = null;
    for (const w of held.values()) { const b = w.deref(); if (b && !busy.has(b) && (!old || b._at < old._at)) old = b; }
    if (!said.has('places')) { said.add('places'); console.log('[ultra-run] sound: all ' + native.aHeld()[2] + ' places for recordings are taken' + (old ? '; the one unused for longest makes room (said once)' : ' and all of them are playing: a new one is silent (said once)')); }
    if (old) old.getChannelData(0); return !!old; }
  const place = f => { let id = f(); if (id === -1 && makeRoom()) id = f(); return id; };
  class AudioBuffer {
    constructor(ch, frames, sr) { this.numberOfChannels = ch; this.length = frames; this.sampleRate = sr; this.duration = frames / sr; this._chans = this._weak = null; this._nid = -1; this._at = 0; }
    getChannelData(c) { if (!this._chans) { const was = this._weak; this._chans = Array.from({length: this.numberOfChannels}, (_, k) => { let a = was && was[k].deref(); if (!a) { a = new Float32Array(this.length); if (this._nid >= 0) native.aRead(this._nid, k, a); } return a; }); this._weak = null; }
      if (this._nid >= 0) { const id = this._nid; this._nid = -1; held.delete(id); givenBack.unregister(this); native.aDrop(id); } return this._chans[c]; }   // (the caller may write into it: it is handed to the mixer again at the next start)
    _native() { this._at = ++turn; if (this._nid >= 0) return this._nid; const d = this._chans || Array.from({length: this.numberOfChannels}, () => new Float32Array(this.length));
      const id = place(() => native.aStore(d, this.length, this.sampleRate, outSR)); if (id >= 0) { this._keep(id); this._weak = d.map(a => new WeakRef(a)); this._chans = null; } return id; }   // (the arrays are the game's from here on: the script holds no second copy)
    _keep(id) { this._nid = id; this._at = ++turn; held.set(id, new WeakRef(this)); givenBack.register(this, id, this); return this; }
  }
  AudioBuffer.prototype.copyToChannel = function (from, c, at = 0) { this.getChannelData(c).set(from.subarray(0, Math.max(0, this.length - at)), at); };
  AudioBuffer.prototype.copyFromChannel = function (to, c, at = 0) { to.set(this.getChannelData(c).subarray(at, at + to.length)); };
  class AudioBufferSourceNode extends AudioNode {
    constructor(ctx) { super(ctx, 2); this.buffer = null; this.loop = false; this.loopStart = 0; this.loopEnd = 0; this.onended = null; this.playbackRate = new AudioParam(this._id, 1); this.detune = new AudioParam(0, 0); }
    connect(to) { if (!(to instanceof AudioNode) || to._mute || this._dead) return to; if (this._vol === undefined) { const g = native.aNode(1); this._vol = g > 0 ? g : 0; if (g > 0) { own.set(this._id, g); native.aConnect(this._id, g); native.aParam(g, 0, level(this), 0, 0); } }
      this._outs.add(to); native.aConnect(this._vol || this._id, to._id); return to; }
    disconnect(to) { if (this._dead) { this._outs.clear(); return; } const id = this._vol || this._id; if (to instanceof AudioNode) { this._outs.delete(to); native.aDisconnect(id, to._id); } else { this._outs.clear(); if (this._vol) native.aDisconnect(this._vol, -1); } }
    start(when = 0, offset = 0, duration = 0) { if (!this.buffer || this._dead) return; if (this._vol) native.aParam(this._vol, 0, level(this), 0, 0); native.aSrc(this._id, this.buffer._native(), this.loop ? 1 : 0); native.aStart(this._id, Math.max(+when || 0, native.aTime()), +offset || 0, +duration || 0); live.set(this._id, this); }
    stop(when = 0) { if (this._dead) return; native.aStop(this._id, Math.max(+when || 0, native.aTime())); if (!live.has(this._id)) { this._dead = true; native.aFree(this._id); if (this._vol) { own.delete(this._id); native.aFree(this._vol); this._vol = 0; } } }
  }
  const woven = (ch, n, sr, d) => { const b = new AudioBuffer(ch, n, sr); for (let c = 0; c < ch; c++) { const a = b.getChannelData(c); for (let i = 0; i < n; i++) a[i] = d[i * ch + c]; } return b; };
  const wav = buf => { const v = new DataView(buf), tag = o => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
    if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV recording');
    let fmt = null, at = 12, data = null;
    while (at + 8 <= v.byteLength) { const id = tag(at), n = v.getUint32(at + 4, true);
      if (id === 'fmt ') fmt = {code: v.getUint16(at + 8, true), ch: v.getUint16(at + 10, true), sr: v.getUint32(at + 12, true), bits: v.getUint16(at + 22, true)};
      else if (id === 'data') { data = {at: at + 8, n: Math.min(n, v.byteLength - at - 8)}; break; }
      at += 8 + n + (n & 1); }
    if (!fmt || !data) throw new Error('WAV recording without sound in it');
    if (fmt.bits === 16 && fmt.code !== 3 && fmt.ch > 0) { const n = Math.floor(data.n / 2 / fmt.ch), id = place(() => native.aStore16(buf, data.at, fmt.ch, n, fmt.sr, outSR)); if (id >= 0) return new AudioBuffer(fmt.ch, n, fmt.sr)._keep(id); }   // (out of the file for the few ms till the mixer has its copy)
    const bytes = fmt.bits / 8, count = Math.floor(data.n / bytes), out = new Float32Array(count), float = fmt.code === 3;
    for (let i = 0, o = data.at; i < count; i++, o += bytes) out[i] = float ? v.getFloat32(o, true) : bytes === 2 ? v.getInt16(o, true) / 32768 : bytes === 3 ? ((v.getUint8(o) | v.getUint8(o + 1) << 8 | v.getInt8(o + 2) << 16)) / 8388608 : bytes === 4 ? v.getInt32(o, true) / 2147483648 : (v.getUint8(o) - 128) / 128;
    return woven(fmt.ch, Math.floor(count / fmt.ch), fmt.sr, out); };
  // MP3: an ID3 tag or an MPEG frame sync at the start; decoded natively by minimp3 (CC0, native/minimp3.h)
  const bytesOf = b => b instanceof Uint8Array ? b : ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b);
  const isMp3 = b => { const u = bytesOf(b); return u.length > 3 && ((u[0] === 0x49 && u[1] === 0x44 && u[2] === 0x33) || (u[0] === 0xFF && (u[1] & 0xE0) === 0xE0)); };
  const mp3 = b => { if (native.aMp3Go) { const p = place(() => native.aMp3Go(bytesOf(b), outSR)); if (p !== -1) return p.then(r => { if (!r) throw new Error('MP3 recording could not be decoded'); return new AudioBuffer(r[0], r[2], r[1])._keep(r[3]); }); }   // (on a thread of its own)
    if (typeof native.aMp3 !== 'function') throw new Error('MP3 recording: this build of ultra-run has no MP3 decoder');
    const r = native.aMp3(bytesOf(b)); if (!r) throw new Error('MP3 recording could not be decoded'); return woven(r[0], Math.floor(r[2].length / r[0]), r[1], r[2]); };
  class AudioContext {
    // for games: ctx.ultraAnyRate is true where a recording may be handed over at its own rate, however long, without a stop: the mixer
    // stretches it while it plays (24 Dec 2026). A game that stretches its songs itself, in slices, for an older console can leave that out here.
    get ultraAnyRate() { return !!native.aStore; }
    constructor(opt = {}) { const want = opt.sampleRate || +process.env.ULTRA_AUDIO_RATE || 24000; this.sampleRate = native.aOpen(want) || want; outSR = this.sampleRate;   /* (ULTRA_AUDIO_RATE: the card's own rate, e.g. 48000 on the R36S, where ALSA's plug otherwise resamples 24 kHz up with its plain linear converter) */ opened = true; open.add(this); this.state = 'running'; this.destination = new AudioNode(this, -1); this.baseLatency = 512 / this.sampleRate; this.outputLatency = 0; this.onstatechange = null; }
    get currentTime() { return native.aTime(); }
    resume() { native.aPause(0); this.state = 'running'; return Promise.resolve(); }
    suspend() { native.aPause(1); this.state = 'suspended'; return Promise.resolve(); }
    close() { if (this.state === 'closed') return Promise.resolve(); this.state = 'closed';   // (what it played ends here; the card is let go with the last one open)
      for (const s of [...live.values()]) if (s.context === this) over(s);
      open.delete(this); if (!open.size) native.aClose(); return Promise.resolve(); }
    createGain() { return new GainNode(this); }
    createBufferSource() { return new AudioBufferSourceNode(this); }
    createDynamicsCompressor() { return new DynamicsCompressorNode(this); }
    createBiquadFilter() { return new BiquadFilterNode(this); }
    createBuffer(ch, frames, sr) { return new AudioBuffer(ch, frames, sr); }
    decodeAudioData(data, ok, bad) { let p; try { p = Promise.resolve(isMp3(data) ? mp3(data) : wav(data)).then(b => { try { if (outSR) b._native(); } catch {} return b; }); }   /* (handed to the mixer now, never at the first play) */ catch (e) { p = Promise.reject(e); } if (ok || bad) p.then(ok, bad); return p; }
    addEventListener() {} removeEventListener() {}
    // ---- not mixed (see the top of this file) ----
    createOscillator() { return new SilentSource(this, 'an oscillator', {frequency: 440, detune: 0}); }
    createConstantSource() { return new SilentSource(this, 'a constant source', {offset: 1}); }
    createPeriodicWave() { missing('a periodic wave', 'silent'); return {}; }
    createDelay(max = 1) { return new DelayNode(this, {maxDelayTime: max}); }
    createConvolver() { return new ConvolverNode(this); }
    createScriptProcessor() { const n = new SilentNode(this, 'a script processor'); n.onaudioprocess = null; return n; }
    createMediaElementSource() { return new SilentNode(this, 'an <audio> or <video> element as a source'); }
    createMediaStreamSource() { return new SilentNode(this, 'a microphone or stream source'); }
    createStereoPanner() { return new StereoPannerNode(this); }
    createPanner() { return new PannerNode(this); }
    createWaveShaper() { const n = passNode(this, 'a wave shaper'); n.curve = null; n.oversample = 'none'; return n; }
    createIIRFilter() { return passNode(this, 'an IIR filter'); }
    createChannelSplitter() { return passNode(this, 'a channel splitter'); } createChannelMerger() { return passNode(this, 'a channel merger'); }
    createAnalyser() { const n = passNode(this, 'an analyser (it reads silence)'); Object.assign(n, {fftSize: 2048, minDecibels: -100, maxDecibels: -30, smoothingTimeConstant: .8, getByteFrequencyData: a => a.fill(0), getByteTimeDomainData: a => a.fill(128), getFloatFrequencyData: a => a.fill(-100), getFloatTimeDomainData: a => a.fill(0)});
      Object.defineProperty(n, 'frequencyBinCount', {get() { return this.fftSize / 2; }}); return n; }
    get listener() { return this._listener || (this._listener = Object.assign({setPosition(x, y, z) { this.positionX.value = x; this.positionY.value = y; this.positionZ.value = z; }, setOrientation(x, y, z, a, b, c) { this.forwardX.value = x; this.forwardY.value = y; this.forwardZ.value = z; this.upX.value = a; this.upY.value = b; this.upZ.value = c; }}, Object.fromEntries(['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ'].map(k => [k, new AudioParam(0, k === 'upY' ? 1 : k === 'forwardZ' ? -1 : 0)])))); }
    get audioWorklet() { return {addModule: () => { missing('an audio worklet', 'not loaded'); return Promise.reject(new Error('ultra-run has no audio worklets')); }}; }
  }
  // LEFT AND RIGHT: headphones in (r36-keys.py says so in a file, ultra-run.mjs reads it) and not turned off in Settings (Mono audio, for people who use one earphone)
  const hear = {headphones: false, mono: false}; let two = false, listenerOf = null;
  const setStereo = v => { Object.assign(hear, v); const on = !!hear.headphones && !hear.mono; if (on === two) return; two = on; if (native.aWide) native.aWide(on ? 1 : 0); };
  const face = () => { const l = listenerOf.listener; for (const r of spots) { const n = r.deref(); if (n) n._turn(l); else spots.delete(r); } };
  // a source is over: its places in the mixer go back, and nothing the game still does with it reaches the next one there
  const over = s => { live.delete(s._id); s._dead = true; s.playbackRate._id = 0; native.aFree(s._id); own.delete(s._id); if (s._vol) native.aFree(s._vol); s._vol = 0; };
  // called once a frame: sources that have finished tell the game (it disconnects their gain stage) and give their slot back
  const poll = () => { if (two && listenerOf && spots.size) face(); const ended = native.aEnded(); for (let i = 0; i < ended.length; i++) { const s = live.get(ended[i]); if (!s) continue; live.delete(ended[i]); try { if (s.onended) s.onended({target: s}); } finally { over(s); } } };
    const setVolumes = v => { Object.assign(vol, v); for (const s of live.values()) if (s._vol) native.aParam(s._vol, 0, level(s), 0, 0); };
  const mute = on => { silent = !!on; setVolumes({}); };   /* (a run nobody asked to watch, ultra_ai.mjs: the sources go on, unheard) */
  const duck = v => { if (v === low) return; low = v; setVolumes({}); };   /* (a fifth while a game stands for your AI's next version, its question or A Play: ultra_ai.mjs) */
  const pause = on => { if (opened) native.aPause(on ? 1 : 0); };   /* (the Settings sheet pauses the sound with the game) */
  // (park: the sound card is let go while the home menu waits behind a game, so the game can open it; unpark takes it back at the same rate)
  const park = () => { if (opened) native.aClose(); }, unpark = () => { if (opened) native.aOpen(outSR || 24000); };
  return {AudioContext, AudioParam, AudioNode, GainNode, AudioBuffer, AudioBufferSourceNode, DelayNode, ConvolverNode, StereoPannerNode, PannerNode, setStereo, stereo: () => ({...hear, two}), prepResponse, stats: () => native.aStats ? native.aStats() : null, poll, playing: () => live.size, held: () => native.aHeld ? native.aHeld() : null, setVolumes, pause, mute, duck, park, unpark, volumes: () => ({...vol}), stages: () => own.size};
}
