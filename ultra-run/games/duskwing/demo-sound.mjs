// No game in the tree shows sound made inside that set
// with no sound files at all. This is the demo game's sound: every sound is worked out as numbers into a buffer once,
// when sound is first switched on, then only played. The same code plays in a desktop browser.
// Rules it follows for the console:
//  - no oscillator, panner or delay nodes (the runtime has none): tones are written into buffers instead;
//  - a buffer is filled once and never touched again (each getChannelData call after a play makes the runtime copy the
//    buffer again, and it holds at most 256 of them);
//  - a pitch or volume is sent only when it has moved, not every frame.

const RATE = 22050;
const NOTES = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99];   // A minor pentatonic, rising

export function makeSound() {
  let ctx = null, master = null, wind = null, windGain = null, music = null, on = true, lastRate = 0, lastVol = 0;
  const bank = {};

  const fill = (seconds, fn) => {
    const n = Math.floor(seconds * RATE), buf = ctx.createBuffer(1, n, RATE), d = buf.getChannelData(0);
    fn(d, n);
    return buf;
  };
  const seamless = (d, n, lap) => { for (let i = 0; i < lap; i++) { const k = i / lap; d[i] = d[i] * k + d[n - lap + i] * (1 - k); } };

  function build() {
    let seed = 12345; const noise = () => { seed = seed * 1664525 + 1013904223 >>> 0; return seed / 2147483648 - 1; };
    // wind: soft filtered noise, 2 seconds, looped; its pitch and volume follow the speed
    bank.wind = fill(2, (d, n) => { let a = 0, b = 0; for (let i = 0; i < n; i++) { a += (noise() - a) * 0.12; b += (a - b) * 0.3; d[i] = b * 2.2; } seamless(d, n, 2000); });
    // chimes: one note per step of the combo
    bank.chime = NOTES.map(f => fill(0.7, (d, n) => { for (let i = 0; i < n; i++) { const t = i / RATE, e = Math.exp(-t * 6); d[i] = (Math.sin(6.2832 * f * t) + 0.4 * Math.sin(6.2832 * f * 2.01 * t) * Math.exp(-t * 9) + 0.2 * Math.sin(6.2832 * f * 3 * t) * Math.exp(-t * 14)) * e * 0.32 * Math.min(1, i / 60); } }));
    // scrape: a low thump with grit
    bank.thump = fill(0.5, (d, n) => { let a = 0; for (let i = 0; i < n; i++) { const t = i / RATE; a += (noise() - a) * 0.2; d[i] = (Math.sin(6.2832 * (110 * t - 70 * t * t)) * 0.8 + a * 0.9) * Math.exp(-t * 9); } });
    // boost: a rising rush of air
    bank.rush = fill(0.9, (d, n) => { let a = 0; for (let i = 0; i < n; i++) { const t = i / n; a += (noise() - a) * (0.03 + 0.35 * t * t); d[i] = a * Math.sin(Math.PI * t) * 1.3; } });
    // miss: a short soft knock
    bank.miss = fill(0.18, (d, n) => { for (let i = 0; i < n; i++) { const t = i / RATE; d[i] = Math.sin(6.2832 * 150 * t) * Math.exp(-t * 30) * 0.4; } });
    // music: four chords, two seconds each, a soft pad with a plucked line over it; made once as one loop
    bank.music = fill(8, (d, n) => {
      const chords = [[110, 164.81, 220, 261.63], [87.31, 130.81, 174.61, 220], [130.81, 196, 261.63, 329.63], [98, 146.83, 196, 246.94]];
      const line = [0, 2, 3, 2, 1, 3, 2, 3];
      for (let i = 0; i < n; i++) {
        const t = i / RATE, bar = Math.floor(t / 2) % 4, tb = t - Math.floor(t / 2) * 2, ch = chords[bar];
        let s = 0;
        for (let k = 0; k < 4; k++) s += Math.sin(6.2832 * ch[k] * t + 0.6 * Math.sin(6.2832 * 0.31 * t + k));
        s *= 0.055 * Math.min(1, tb * 8) * Math.min(1, (2 - tb) * 8);
        const step = Math.floor(tb * 4), ts = tb * 4 - step, f = ch[line[step]] * 2;
        s += Math.sin(6.2832 * f * t) * Math.exp(-ts * 5) * 0.07 * Math.min(1, ts * 200);
        d[i] = s;
      }
    });
  }

  const loop = (buf, gain) => { const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buf; s.loop = true; g.gain.value = gain; s.connect(g); g.connect(master); s.start(); return {s, g}; };

  return {
    get on() { return on; },
    // Call from a key press: browsers only let sound start after one.
    start(enabled) {
      on = enabled;
      if (!on || ctx) { if (ctx && master) master.gain.value = on ? 0.9 : 0; return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;                                    /* (ultra-run started with --nosound) */
      ctx = new AC();
      const squash = ctx.createDynamicsCompressor();
      master = ctx.createGain(); master.gain.value = 0.9;
      master.connect(squash); squash.connect(ctx.destination);
      build();
      const w = loop(bank.wind, 0); wind = w.s; windGain = w.g;
      music = loop(bank.music, 0.5);
      if (ctx.state === 'suspended') ctx.resume();
    },
    play(name, index = 0, volume = 1) {
      if (!ctx || !on) return;
      const b = bank[name], buf = Array.isArray(b) ? b[Math.min(b.length - 1, index)] : b;
      const s = ctx.createBufferSource(), g = ctx.createGain();
      s.buffer = buf; g.gain.value = volume; s.connect(g); g.connect(master);
      s.onended = () => { g.disconnect(); };
      s.start();
    },
    // speed 0..1: sent on only when it has moved by more than two hundredths
    wind(speed, flying) {
      if (!ctx || !on) return;
      const rate = 0.7 + speed * 0.9, vol = flying ? 0.25 + speed * 0.5 : 0.08;
      if (Math.abs(rate - lastRate) > 0.02) { lastRate = rate; wind.playbackRate.value = rate; }
      if (Math.abs(vol - lastVol) > 0.02) { lastVol = vol; windGain.gain.value = vol; }
    },
  };
}
