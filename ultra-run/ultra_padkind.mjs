// Checked-against: ultra-run.mjs host.pad (evdev in), ultra_pad.mjs (the full pad, players 2 to 4), ultra_settings.mjs (map, swaps, turbo, hold), R36-DEVICES-RULEBOOK "Pad", photographs of a blue Ultra and a purple R36S
// (printed: X top, Y left, A right, B bottom), pi-pad/ps3-pad.py (what a PS3 pad sends), Linux Documentation/input/gamepad.rst and xpad.c. 28 Dec 2026.
//
// THE FOUR FACE BUTTONS GO BY THEIR PLACE (our notes, "The four face buttons"). Everything inside this program knows four JOBS: A choose (0x131), B back (0x130), X the second action (0x133), Y the third (0x134).
// Here, and only here, a button of a real pad becomes its job: bottom is A, right is B, left is X, top is Y, whatever is printed on it. What is printed is said by FACES, for the words on the screen (kit/controls/hand.mjs).
const JOB = {bottom: 0x131, right: 0x130, left: 0x133, top: 0x134};
// what each kind of pad sends for bottom, right, left, top. r36ab: the R36S under EmuELEC's kernel, its A and B sent the other way round
const SENDS = {r36: [0x130, 0x131, 0x134, 0x133], r36ab: [0x131, 0x130, 0x134, 0x133], xbox: [0x130, 0x131, 0x133, 0x134]};
export const FACES = Object.freeze({r36: {A: 'B', B: 'A', X: 'Y', Y: 'X'}, nintendo: {A: 'B', B: 'A', X: 'Y', Y: 'X'}, playstation: {A: '\u2715', B: '\u25CB', X: '\u25A1', Y: '\u25B3'}, xbox: {A: 'A', B: 'B', X: 'X', Y: 'Y'}, pad: {A: 'A', B: 'B', X: 'X', Y: 'Y'}}); Object.values(FACES).forEach(Object.freeze);   // i18n-ok
/** what kind of pad it is, from its name and its maker's number (USB or Bluetooth) */
export function kindOf(name = '', vendor = '') { const s = vendor + ' ' + name;
  if (/retrogame|r36|odroidgo|rk\d{4}|adc-?joy|gpio.*(key|joy|pad)/i.test(name)) return 'r36';
  if (/045e|x-?box|xinput/i.test(s)) return 'xbox'; if (/054c|playstation|dualsense|dualshock|sony|^ ?wireless controller/i.test(s)) return 'playstation'; if (/057e|nintendo|pro controller|joy-?con/i.test(s)) return 'nintendo'; return 'pad'; }
/** no pad is on yet: whose buttons the words name (29 Dec 2026, a Raspberry Pi said "B Play, X Details", an R36's letters, to somebody with a PlayStation pad). own: the console has buttons of its own, and they are in the hand.
 *  Without any it is the pad it had last (kept), and before the first one ever the letters most pads print */
export const kindFirst = (own, kept) => own ? 'r36' : Object.hasOwn(FACES, String(kept)) ? kept : 'pad';
/** o: {name, vendor, kind, ab: true for EmuELEC's R36S, range: [low, high] of our own sticks when they are not -1800..1800, keys: BigInt of the buttons it has} */
export function padProfile(o = {}) { const kind = FACES[o.kind] ? o.kind : kindOf(o.name, o.vendor), from = SENDS[kind === 'r36' && o.ab ? 'r36ab' : kind] || SENDS.r36, map = {}; Object.values(JOB).forEach((job, i) => { map[from[i]] = job; });
  // our sticks: -1800..1800 or what the console says. PlayStation: a byte. Xbox and Nintendo: 16 bits. Any other pad: learned from where it rests
  const range = kind === 'r36' ? o.range || null : kind === 'playstation' ? [0, 255] : kind === 'pad' ? 'learn' : [-32768, 32767];
  return {kind, map, range, faces: FACES[kind], ownTriggers: o.keys === undefined ? kind !== 'xbox' : !!(o.keys >> 0x138n & 1n)}; }
/** a stick of a pad nobody told us about: the first value is the middle, how far it goes is guessed from it and widened by what is seen */
function learned() { let rest = null, far = 0; return v => { if (rest === null) { rest = v; const a = Math.abs(v); far = a > 1000 ? a : a > 60 ? 128 : 32767; } far = Math.max(far, Math.abs(v - rest)); return (v - rest) / far; }; }
/** read(type, code, value, out): one event of this pad in, out(type, code, value) for each event the program hears: jobs, sticks in -1800..1800, the cross and the triggers as buttons */
export function padReader(p) { const ax = {}, trig = {}, hat = {}; const press = (was, k, on, code, out) => { if (!!was[k] === on) return; was[k] = on; out(1, code, on ? 1 : 0); };
  const units = (code, v) => { if (p.range === 'learn') return Math.round((ax[code] || (ax[code] = learned()))(v) * 1800); return Math.round(Math.max(-1800, Math.min(1800, (v - (p.range[0] + p.range[1]) / 2) * 3600 / (p.range[1] - p.range[0])))); };
  return (type, code, v, out) => {
    if (type === 1) return out(1, p.map[code] || code, v);
    if (type !== 3) return out(type, code, v);
    if (p.kind === 'r36') return out(3, code, p.range && code < 6 ? units(code, v) : v);
    if (code === 0x10 || code === 0x11) { const [low, high] = code === 0x10 ? [0x222, 0x223] : [0x220, 0x221]; press(hat, low, v < 0, low, out); return press(hat, high, v > 0, high, out); }
    if (code === 2 || code === 5) { if (p.ownTriggers) return; trig['m' + code] = Math.max(trig['m' + code] || 255, v); const at = v / trig['m' + code], k = code === 2 ? 0x138 : 0x139; return press(trig, k, trig[k] ? at > .2 : at > .35, k, out); }   // (never a stick: the program took axis 2 for one)
    if (code < 5) out(3, code, units(code, v)); }; }

// A PERSON'S OWN LAYOUT, CARRIED OVER ONCE. It was kept by the printed letter; now it is kept by job, which is the place. Each finger finds what it chose; what nobody chose takes the new standard, so somebody who
// had swapped A and B has no swap any more: it is the standard now. Turbo and hold stay on the finger if its button was changed, else they go with the job they sped up. `by: 'place'` says it is done.
const PLACE = {A: 'B', B: 'A', X: 'Y', Y: 'X'};   // (the button printed A is the right one, and the right one's job is called B)
const does = (c, b) => { let t = (c.map || {})[b] || b; if (c.swapAB) t = {A: 'B', B: 'A'}[t] || t; if (c.swapXY) t = {X: 'Y', Y: 'X'}[t] || t; return t; };
const chosen = (c, b) => { const m = (c.map || {})[b]; return !!m && m !== b; };
function carry(c) { const out = {...c, map: {}, swapAB: false, swapXY: false}; for (const b of Object.keys(c.map || {})) if (chosen(c, b)) { const q = PLACE[b] || b, t = does(c, b); if (t !== q) out.map[q] = t; }
  for (const k of ['turbo', 'hold']) { out[k] = {}; for (const [b, on] of Object.entries(c[k] || {})) if (on) { const t = does(c, b); out[k][PLACE[b] ? chosen(c, b) || !PLACE[t] ? PLACE[b] : t : b] = true; } } return out; }
export function byPlace(controls) { const c = controls && typeof controls === 'object' ? controls : {}, g = c.global || {}, games = c.games || {}; if (c.by === 'place') return {...c, global: g, games};
  const keys = ['map', 'swapAB', 'swapXY', 'turbo', 'hold'], tidy = o => { for (const k of keys) if (o[k] === false || (o[k] && typeof o[k] === 'object' && !Object.keys(o[k]).length)) delete o[k]; return o; }, G = tidy(carry(g)), out = {};
  for (const [id, own] of Object.entries(games)) { if (!own || !keys.some(k => own[k] !== undefined)) { out[id] = own; continue; }
    // a game's own choices lie over everybody's: worked out as they were together, then only what differs from the new ones for all games is kept
    const both = {...g, ...own}; for (const k of ['map', 'turbo', 'hold']) both[k] = {...(g[k] || {}), ...(own[k] || {})}; const n = carry(both), o = {...own}; for (const k of keys) delete o[k];
    for (const k of ['map', 'turbo', 'hold']) { const d = {}, all = G[k] || {}; for (const b of new Set([...Object.keys(n[k]), ...Object.keys(all)])) { const std = k === 'map' ? b : false, v = n[k][b] ?? std; if (v !== (all[b] ?? std)) d[b] = v; } if (Object.keys(d).length) o[k] = d; } out[id] = o; }
  return {...c, global: G, games: out, by: 'place'}; }
