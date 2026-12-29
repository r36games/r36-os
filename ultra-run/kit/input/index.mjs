// Checked-against: kit/shell/ultra-shell.mjs createInput() (keys plus pad 0/1 left stick and triggers 6/7, one dead zone,
// no wheels, no pedals, no button-glyph family) and kit/vehicle (takes steer/throttle/brake numbers, not devices).
// 12 Dec 2026. THE INPUT KIT: every pad, wheel and pedal set through the Gamepad API, mapped to one shape every game
// reads, plus the button family for on-screen prompts and the device detail tier for fair cross-play.
//
//   const inp = createDrive(); every frame: const c = inp.read()  -> {steer -1..1, throttle 0..1, brake 0..1, clutch 0..1,
//      handbrake 0..1, shiftUp, shiftDown (true once), a, b, start (true once), device: {kind, family, id}}
//   glyph('A', inp.family) -> the label the player's own pad shows ('A', the cross as a sign, 'B' on Nintendo...). For words on the screen use kit/controls/hand.mjs face()
//   tier() -> {name, scale, shadows, particles, drawDist}: drawing only; physics, tick and rules never change by tier.
//   rumble(strength 0..1, ms) / pulse('hit') -> a short buzz on impacts, landings, collisions, strikes (see RUMBLE below).
//
// Wheels: recognised by id (Logitech G29/G920/G923/G27/Driving Force, Thrustmaster T150/T300/TMX/T248/T-GT, Fanatec,
// Moza, Simagic, generic "wheel") or by shape (non-standard mapping with 3+ axes and no right stick). Pedals that arrive
// as separate devices (Fanatec CSL pedals, Heusinkveld, Thrustmaster T-LCM) are merged: the strongest source wins.
// Pedal axes come at rest as +1 (most wheels) or -1 or 0: each axis is calibrated from its first value and the travel seen.

export const WHEEL_IDS = /wheel|g29|g920|g923|g27|g25|driving force|thrustmaster|t150|t300|t248|tmx|t-gt|fanatec|csl|moza|simagic|simucube|logitech.*racing/i;
export const PEDAL_IDS = /pedal|t-lcm|heusinkveld|lc pedals|t3pa|csl pedals/i;

export function familyOf(id = '') {
  if (/045e|xbox|xinput|x-box/i.test(id)) return 'xbox';
  if (/054c|playstation|dualsense|dualshock|wireless controller/i.test(id)) return 'playstation';
  if (/057e|nintendo|pro controller|joy-con/i.test(id)) return 'nintendo';
  if (/retrogame|r36|ultra|gamepad.*rk/i.test(id)) return 'ultra';
  if (WHEEL_IDS.test(id)) return 'wheel';
  return id ? 'xbox' : 'keyboard';
}

// What each family prints on its buttons, by the shell's job names (A = choose, the bottom one; B = back, the right one; X the left, Y the top; START = pause). ultra: our consoles say it themselves (window.ultraPad), an older system has the jobs on the printed letters
const GLYPHS = {
  xbox: {A: 'A', B: 'B', X: 'X', Y: 'Y', START: 'Menu', SELECT: 'View', L: 'LB', R: 'RB'},
  playstation: {A: '\u2715', B: '\u25CB', X: '\u25A1', Y: '\u25B3', START: 'Options', SELECT: 'Share', L: 'L1', R: 'R1'},
  nintendo: {A: 'B', B: 'A', X: 'Y', Y: 'X', START: '+', SELECT: '-', L: 'L', R: 'R'},
  ultra: {A: 'A', B: 'B', X: 'X', Y: 'Y', START: 'START', SELECT: 'SELECT', L: 'L1', R: 'R1'},
  wheel: {A: 'A', B: 'B', X: 'X', Y: 'Y', START: 'Menu', SELECT: 'View', L: 'Left paddle', R: 'Right paddle'},
  keyboard: {A: 'Enter', B: 'Space', X: 'S', Y: 'R', START: 'Esc', SELECT: 'C', L: 'X', R: 'E'},   // (the shell's keys: kit/shell KEYS)
};
// Shapes for the prompt badge: PlayStation uses symbols, everything else a letter in a circle
export const SYMBOL = {playstation: {A: 'x', B: 'o', X: 'square', Y: 'triangle'}};
export const glyph = (b, family = 'xbox') => ((family === 'ultra' || family === 'keyboard') && globalThis.ultraPad && (globalThis.ultraPad.faces || {})[b]) || (GLYPHS[family] || GLYPHS.xbox)[b] || b;

function axisCal() {   // a pedal or trigger axis: rest value learnt, then 0 at rest, 1 fully pressed
  let rest = null, far = null;
  return v => { if (rest === null) rest = v; if (far === null || Math.abs(v - rest) > Math.abs(far - rest)) far = v;
    const span = far - rest; if (Math.abs(span) < 0.2) return 0; return Math.max(0, Math.min(1, (v - rest) / span)); };
}

export function createDrive({deadzone = 0.06, nav = navigator, keys = null} = {}) {
  const cal = new Map(), prev = new Map(), held = Object.create(null), once = Object.create(null); let last = {kind: 'keyboard', family: 'keyboard', id: ''};
  if (keys !== false && typeof window !== 'undefined') {
    window.addEventListener('keydown', e => { if (!e.repeat) { held[e.key] = true; once[e.key] = true; last = {kind: 'keyboard', family: 'keyboard', id: ''}; } });
    window.addEventListener('keyup', e => { held[e.key] = false; }); }
  const ax = (pad, i) => { const k = pad.index + ':' + i; if (!cal.has(k)) cal.set(k, axisCal()); return cal.get(k)(pad.axes[i] || 0); };
  const edge = (pad, i) => { const k = pad.index + ':b' + i, v = !!(pad.buttons[i] && pad.buttons[i].pressed), w = prev.get(k); prev.set(k, v); return v && !w; };
  const dz = v => Math.abs(v) < deadzone ? 0 : Math.sign(v) * (Math.abs(v) - deadzone) / (1 - deadzone);
  const take = k => { const v = !!once[k]; once[k] = false; return v; };
  const api = {
    get family() { return last.family; }, get device() { return last; },
    pads() { return [...(nav.getGamepads ? nav.getGamepads() : [])].filter(Boolean); },
    read() {
      const c = {steer: 0, throttle: 0, brake: 0, clutch: 0, handbrake: 0, shiftUp: false, shiftDown: false, a: false, b: false, start: false, device: last};
      // keyboard and the console's pad keys (ultra-run turns the pad into keys)
      c.steer = (held.ArrowRight || held.d ? 1 : 0) - (held.ArrowLeft || held.a ? 1 : 0);
      c.throttle = held.ArrowUp || held.w || held.PageUp ? 1 : 0; c.brake = held.ArrowDown || held.s || held.PageDown ? 1 : 0; c.handbrake = held[' '] ? 1 : 0;
      c.a = take('Enter'); c.b = take('Escape') || take('Backspace'); c.start = take('p');
      c.shiftUp = take('e'); c.shiftDown = take('q');
      for (const pad of api.pads()) {
        const id = pad.id || '', wheel = WHEEL_IDS.test(id) || (pad.mapping !== 'standard' && pad.axes.length >= 3 && !PEDAL_IDS.test(id)), pedals = PEDAL_IDS.test(id);
        const any = pad.buttons.some(b => b && b.pressed) || pad.axes.some((v, i) => Math.abs(v - (cal.get(pad.index + ':' + i)?.rest ?? 0)) > 0.3);
        if (pedals) {   // a separate pedal box: axes 0 throttle, 1 brake, 2 clutch (most boxes); strongest source wins
          c.throttle = Math.max(c.throttle, ax(pad, 0)); c.brake = Math.max(c.brake, ax(pad, 1)); if (pad.axes.length > 2) c.clutch = Math.max(c.clutch, ax(pad, 2)); continue; }
        if (wheel) {
          if (any) last = {kind: 'wheel', family: 'wheel', id};
          const s = pad.axes[0] || 0; if (Math.abs(s) > 0.01) c.steer = s;   // wheels: no dead zone, 1:1
          // G29/G920 style: axis 1 throttle, 2 brake (or 5), 3 clutch; at rest +1
          c.throttle = Math.max(c.throttle, ax(pad, pad.axes.length > 5 ? 2 : 1)); c.brake = Math.max(c.brake, ax(pad, pad.axes.length > 5 ? 5 : 2));
          if (pad.axes.length > 3) c.clutch = Math.max(c.clutch, ax(pad, pad.axes.length > 5 ? 1 : 3));
          c.shiftUp = c.shiftUp || edge(pad, 4); c.shiftDown = c.shiftDown || edge(pad, 5);
          c.a = c.a || edge(pad, 0); c.b = c.b || edge(pad, 1); c.start = c.start || edge(pad, 9); continue; }
        // a standard pad: left stick steers, right trigger throttle, left trigger brake, A handbrake on X
        if (any) last = {kind: 'pad', family: familyOf(id), id};
        const s = dz(pad.axes[0] || 0); if (s) c.steer = s;
        const rt = pad.buttons[7] ? pad.buttons[7].value : 0, lt = pad.buttons[6] ? pad.buttons[6].value : 0;
        c.throttle = Math.max(c.throttle, rt); c.brake = Math.max(c.brake, lt);
        if (pad.buttons[2] && pad.buttons[2].pressed) c.handbrake = 1;
        c.shiftUp = c.shiftUp || edge(pad, 5); c.shiftDown = c.shiftDown || edge(pad, 4);
        c.a = c.a || edge(pad, 0); c.b = c.b || edge(pad, 1); c.start = c.start || edge(pad, 9);
      }
      c.device = last; return c; } };
  return api;
}

// ---- detail tiers: the same game, fair on every device. Only drawing changes. ----
export const TIERS = {
  r36s: {name: 'r36s', scale: 0.75, shadows: false, particles: 0.3, drawDist: 0.6, maxFps: 30},
  ultra: {name: 'ultra', scale: 1, shadows: false, particles: 0.5, drawDist: 0.8, maxFps: 60},
  'pc-low': {name: 'pc-low', scale: 1, shadows: true, particles: 0.7, drawDist: 1, maxFps: 60},
  'pc-high': {name: 'pc-high', scale: 1, shadows: true, particles: 1, drawDist: 1.5, maxFps: 144},
};
export const FAIR = {simHz: 60, maxFovDeg: 75, fogInBattles: true};   // never changed by a tier
export function tier({W = globalThis.innerWidth || 720, H = globalThis.innerHeight || 720, ultra = !!globalThis.ULTRA, gl = null, cores = globalThis.navigator?.hardwareConcurrency || 4} = {}) {
  if (ultra) return W <= 640 && H <= 480 ? TIERS.r36s : TIERS.ultra;
  let r = ''; try { const c = gl || document.createElement('canvas').getContext('webgl'); const ext = c && c.getExtension('WEBGL_debug_renderer_info'); r = ext ? c.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ''; } catch {}
  if (/mali|adreno [1-5]\d\d|powervr|swiftshader|llvmpipe/i.test(r) || cores <= 4) return TIERS['pc-low'];
  return TIERS['pc-high'];
}

// ---- rumble: short pulses only, the player's Settings obeyed, a quiet no-op where there is no motor ----
// Checked-against: ultra-run/ultra_rumble.mjs (window.ultraRumble(strength, ms) scales by Settings > Controls itself and
// returns false on a pad with no FF_RUMBLE, the R36S) and the Gamepad vibrationActuator.playEffect('dual-rumble').
// Inside ultra-run the call goes to window.ultraRumble (it applies Settings). In a browser it goes to each pad's
// vibrationActuator, scaled by globalThis.ultraSettings.get('controls') {rumble, rumbleStrength} when present.
// A pulse is capped at RUMBLE.maxMs and a new one within RUMBLE.gapMs is dropped unless it is clearly stronger:
// called every frame it still buzzes in short taps, never a continuous hum.
export const RUMBLE = {on: true, strength: 1, maxMs: 250, gapMs: 70};
export const PULSES = {tap: [0.3, 40], bump: [0.5, 70], land: [0.65, 90], hit: [0.8, 120], strike: [0.7, 60], crash: [1, 200]};
let lastAt = -1e9, lastK = 0;
function playerSetting() {
  try { const c = globalThis.ultraSettings?.get?.('controls'); if (c) return {on: c.rumble !== false, k: (c.rumbleStrength ?? 100) / 100}; } catch {}
  return {on: true, k: 1};
}
export function rumble(strength = 1, ms = 80, {nav = globalThis.navigator, now = globalThis.performance?.now?.() ?? Date.now()} = {}) {
  const k = Math.max(0, Math.min(1, +strength || 0)) * RUMBLE.strength; ms = Math.max(0, Math.min(RUMBLE.maxMs, +ms || 0));
  if (!RUMBLE.on || k <= 0.02 || !ms) return false;
  if (now - lastAt < RUMBLE.gapMs && k < lastK + 0.2) return false;
  let ok = false;
  try {
    if (typeof globalThis.ultraRumble === 'function') ok = !!globalThis.ultraRumble(k, ms);   // the console: Settings applied there
    else { const st = playerSetting(), m = k * st.k; if (st.on && m > 0.02)
      for (const p of (nav?.getGamepads ? [...nav.getGamepads()] : [])) { const a = p && p.vibrationActuator; if (!a || !a.playEffect) continue;
        try { const r = a.playEffect('dual-rumble', {duration: ms, strongMagnitude: m, weakMagnitude: m}); r && r.catch && r.catch(() => {}); ok = true; } catch {} } }
  } catch { ok = false; }
  if (ok) { lastAt = now; lastK = k; }
  return ok;
}
export const pulse = (kind = 'tap', scale = 1, opts) => { const p = PULSES[kind] || PULSES.tap; return rumble(p[0] * scale, p[1], opts); };
export function stopRumble({nav = globalThis.navigator} = {}) {
  try { globalThis.ultraRumble?.stop?.(); for (const p of (nav?.getGamepads ? [...nav.getGamepads()] : [])) p?.vibrationActuator?.reset?.()?.catch?.(() => {}); } catch {}
  lastAt = -1e9; lastK = 0;
}
