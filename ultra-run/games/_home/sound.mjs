// Checked-against: games/_home/home.mjs and games/store/store-app.mjs (both use it), ultra_audio.mjs (no oscillators in the runtime). 14 Dec 2026.
// The menu's sounds, one set for every screen of the console. on(): are menu sounds switched on.
export function menuSound(on = () => true) {
// ---------- sound: short notes made once into buffers (the runtime has no oscillators) ----------
let AC = null; try { AC = new AudioContext(); } catch {}
const tone = (notes, wave = 'tri') => { if (!AC) return null; const sr = AC.sampleRate, len = Math.ceil(sr * Math.max(...notes.map(n => n[1] + n[2])) + sr * .02), b = AC.createBuffer(1, len, sr), d = b.getChannelData(0);
  for (const [semi, at, dur, vol] of notes) { const f = 523.25 * Math.pow(2, semi / 12), s0 = Math.floor(at * sr), n = Math.floor(dur * sr);
    for (let i = 0; i < n; i++) { const t = i / sr, ph = (f * t) % 1, w = wave === 'sine' ? Math.sin(2 * Math.PI * ph) : 1 - 4 * Math.abs(ph - .5), env = Math.min(1, i / (.006 * sr), (n - i) / (.008 * sr)) * Math.exp(-5 * t / dur);   // (25 Dec: the last 8 ms go down to nothing; it was cut off at 0.7 %)
      d[s0 + i] += w * env * vol; } }
  return b; };
// (13 Dec: a running AudioContext renders silence nonstop, ~6% of a core while the menu sits idle: it runs only for 3 s around a sound.
// A press resumes it first and the sound starts once it runs, so the first press is heard; the runtime's volume stages follow the system volume)
let acIdle = 0; const acWake = () => { if (!AC) return Promise.resolve(); clearTimeout(acIdle); acIdle = setTimeout(() => { try { AC.suspend().catch(() => {}); } catch {} }, 3000);
  try { return AC.state === 'running' ? Promise.resolve() : Promise.resolve(AC.resume()).catch(() => {}); } catch { return Promise.resolve(); } };
if (AC) try { AC.suspend().catch(() => {}); } catch {}
const play = b => { if (!b || !on() || !AC) return; const go = () => { try { const s = AC.createBufferSource(), g = AC.createGain(); g.gain.value = 1; s.buffer = b; s.connect(g); g.connect(AC.destination); s.start(); } catch {} };
  if (AC.state === 'running') { acWake(); go(); } else acWake().then(go); };
// THE MENU SOUNDS: the R36S menu's own beeps (12 Dec card), made once into buffers at load: a soft tick on move (a step of the
// scale per tile), confirm, back, launch and an error buzz. Levels peak near half scale; the runtime's volume stages follow the
// system volume and its mute (so quiet hours are whatever the system says: nothing extra here).
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24], SND = {move: SCALE.map(s => tone([[s - 12, 0, .05, .3]])), edge: tone([[-24, 0, .12, .42], [-25, .06, .1, .32]], 'sine'),
  open: tone([[0, 0, .08, .34], [7, .05, .1, .3]]), close: tone([[7, 0, .07, .34], [0, .05, .09, .3]]), go: tone([[0, 0, .1, .32], [4, .06, .1, .32], [7, .12, .1, .32], [12, .18, .22, .36]])};
SND.confirm = SND.open; SND.back = SND.close; SND.launch = SND.go; SND.error = SND.edge; SND.tick = SND.move;
return {SND, play}; }
