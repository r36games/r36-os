// CONTROLS: a game says its type and asks for roles, never for buttons, so every game of a type feels the same.
//   ultra-game.json  "layout": {"type": "gun"}                 turns the console's full pad on for this game
//   import {createControls} from './kit/controls/index.mjs';
//   const C = createControls({type: 'gun', words: {fire: 'Shoot', use: 'Reload'}});   words: what each role does here
//   once a frame while playing, before the game's steps:  C.frame(dt);
//     C.move      {x, y, mag}  left stick or D-pad, up is +y, round dead zone, full tilt is exactly 1
//     C.steer     -1..1        for wheels: gentle near the middle, the D-pad ramps instead of snapping
//     C.climb     -1..1        for anything that flies: nose up is +, pulling the left stick (or the D-pad) back; the Climb setting flips it
//     C.look      {x, y}       radians to turn this frame (right positive, up positive), speed-up at full tilt, slower while aiming
//     C.rate      {x, y}       the same turn as radians a second, for a game that steps more than once a frame
//     C.view      {x, y}       the right stick itself, -1..1, for looking around a car or aiming a twin-stick gun
//     C.down('fire')  C.took('jump')  C.held('aim') seconds  C.let('throw') on letting go  C.tap('swap') / C.long('swap')
//     C.jump(onGround)         true once: remembers an early press 0.12 s and forgives a late one 0.1 s
//     C.pull(targets)          gentle aim help for guns: [{yaw, pitch}] offsets from the crosshair in radians
//   C.intro.start() when real play first starts, then  if (C.intro.frame(dt)) return;  before the game's step: the controls picture,
//     a few seconds, any button closes it and does nothing else. createShell({kit: C}) does both by itself.
//   sticks: {move, look, dpad, select}: the words for the sticks, the D-pad (when it has a job of its own) and SELECT. A select word makes
//     the role `info`: read it with C.took('info').
//   mouse: true when the game reads a desk mouse (click is A, right click is L1, moving or dragging looks); touchLook: true when dragging
//     the picture on a phone looks. They only add those rows to the picture in a browser.
//   C.label('fire') -> 'A'     C.card() -> [['A or R1', 'Shoot'], ...] in one order for every game (the shell draws it)
//   probe() for the gate's measurement (tools/controls-check), all optional but `roles`:
//     {yaw, pitch, speed, top, roles: {fire: shots, jump: jumps, ...}, target: {yaw, pitch}, hits, lane: {off, heading, half}}
//     roles: for each role a number that changes when the game has really done it. target: offset from the crosshair to the
//     nearest target in radians (right and up positive); aimWith: 'L' when the left stick aims, as in a flying game. lane: metres right of the middle, radians right of the road, half width.
// A role a game has no use for is left out of `words`; its button then does nothing and is not on the card.
import TABLE from './layouts.mjs';
import {drawDevice, deviceOf, createIntro} from './card.mjs';

export const LAYOUTS = TABLE;
const PAD = {A: 0, B: 1, X: 2, Y: 3, L1: 4, R1: 5, L2: 6, R2: 7, SELECT: 8, START: 9, DUP: 12, DDOWN: 13, DLEFT: 14, DRIGHT: 15};
// keys: what the console's own pad sends (so a scripted test reaches the roles too), and a desk keyboard in a browser
const KEYS_PAD = {Enter: 'A', ' ': 'B', s: 'X', r: 'Y', x: 'L1', e: 'R1', q: 'L2', f: 'R2', c: 'SELECT', PageUp: 'DUP', PageDown: 'DDOWN', ArrowUp: 'DUP', ArrowDown: 'DDOWN', ArrowLeft: 'DLEFT', ArrowRight: 'DRIGHT'};
const KEYS_DESK = {Enter: 'A', j: 'A', ' ': 'B', r: 'X', e: 'X', q: 'Y', Shift: 'L1', g: 'R2', Control: 'L2', Tab: 'SELECT', w: 'DUP', s: 'DDOWN', a: 'DLEFT', d: 'DRIGHT', ArrowUp: 'DUP', ArrowDown: 'DDOWN', ArrowLeft: 'DLEFT', ArrowRight: 'DRIGHT'};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

/** A round dead zone: nothing inside dz, full at 1, smooth between, the same in every direction. curve 1 is straight. */
export function radial(x, y, dz, curve = 1) {
  const m = Math.hypot(x, y); if (m <= dz) return {x: 0, y: 0, mag: 0};
  const k = Math.pow(Math.min(1, (m - dz) / (1 - dz)), curve); return {x: x / m * k, y: y / m * k, mag: k};
}

/** The controls picture for a game that keeps its own buttons (layouts.json own_scheme). It reads nothing and changes nothing: rows are
 *  [{b: ['R2'], text: 'Gas'}, ...] with b from LS RS DPAD A B X Y L1 L2 R1 R2 SELECT START. The same start() and frame(dt) as C.intro, and
 *  draw(ctx, at) for its pause menu. held: () => true while any button is down, when the game's pad is not the standard one. */
export function ownCard({title, rows, held}) { const win = typeof window === 'undefined' ? null : window, down = new Set(); let source = win && win.ULTRA ? 'pad' : 'keys';
  if (win && win.addEventListener) { win.addEventListener('keydown', e => { if (!e.repeat) down.add(e.key); }); win.addEventListener('keyup', e => down.delete(e.key)); }
  const pads = () => (typeof navigator !== 'undefined' && navigator.getGamepads) ? [...navigator.getGamepads()].filter(Boolean) : [], any = () => down.size > 0 || pads().some(p => p.buttons.some(b => b && b.pressed));
  const cfg = () => { try { return (win && win.ultraSettings && win.ultraSettings.get('controls')) || {}; } catch (e) { return {}; } }, K = {get source() { return source; }, cardRows: () => rows, flush() {}};
  K.intro = createIntro(K, {title}, {win, cfg, held: held || any}); K.draw = (x, at = {}) => drawDevice(x, {rows, device: deviceOf(win), source, ...at}); return K; }

export function createControls(o = {}) {
  const T = TABLE.types[o.type]; if (!T) throw new Error('controls: no layout called ' + o.type);
  const F = {...TABLE.feel, ...(o.feel || {})}, words = o.words || null, win = typeof window === 'undefined' ? null : window, onPad = !!(win && win.ULTRA);
  const pads = o.pads || (() => (typeof navigator !== 'undefined' && navigator.getGamepads) ? navigator.getGamepads() : []);
  const cfg = o.settings || (() => { try { return (win && win.ultraSettings && win.ultraSettings.get('controls')) || (win && JSON.parse(win.localStorage.getItem('ultra-controls') || '{}')) || {}; } catch (e) { return {}; } });
  // roles in use and the buttons behind each; a game's written exceptions replace a role's buttons
  const roles = {}; for (const [r, b] of Object.entries(T.roles)) if (!words || words[r]) roles[r] = (o.exceptions && o.exceptions[r]) || b;
  if (o.sticks && o.sticks.select) roles.info = ['SELECT'];
  for (const r of T.required) if (!roles[r]) throw new Error('controls: a ' + o.type + ' game must say what ' + r + ' does');
  const now = {}, was = {}, keys = {}, pulse = {}, locked = new Set(), R = {}, counts = []; let t = 0, seen = -1, ground = -9, steerD = 0, lookT = 0, lx = 0, ly = 0, mx = 0, my = 0, frames = 0, aimed = false, source = onPad ? 'pad' : (win && win.matchMedia && win.matchMedia('(pointer: coarse)').matches) ? 'touch' : 'keys';
  const coarse = source === 'touch', padSource = p => coarse && /R36 Games pad/.test((p && p.id) || '') ? 'touch' : 'pad';
  for (const r in roles) R[r] = {at: -9, held: 0, up: false, upHeld: 0, used: true, longed: false};
  const KM = onPad ? KEYS_PAD : KEYS_DESK;
  if (win && win.addEventListener && o.keys !== false) {
    const nk = e => e.key.length === 1 ? e.key.toLowerCase() : e.key;
    win.addEventListener('keydown', e => { const b = KM[nk(e)]; if (!b) return; if (!e.repeat) { keys[b] = true; pulse[b] = true; if (!onPad && e.isTrusted !== false && !e.__r36) source = 'keys'; } });   // (a web page's on-screen pad also sends keys: those say nothing about the player)
    win.addEventListener('keyup', e => { const b = KM[nk(e)]; if (b) keys[b] = false; });
    win.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
    if (!onPad) {   // a mouse: left button is A, right is L1, moving it looks once the page holds the pointer
      win.addEventListener('mousedown', e => { if (!win.document.pointerLockElement) return; const b = e.button === 0 ? 'A' : e.button === 2 ? 'L1' : 0; if (b) { keys[b] = true; pulse[b] = true; } });
      win.addEventListener('mouseup', e => { const b = e.button === 0 ? 'A' : e.button === 2 ? 'L1' : 0; if (b) keys[b] = false; });
      win.addEventListener('mousemove', e => { if (win.document.pointerLockElement) { mx += e.movementX || 0; my += e.movementY || 0; } }); } }
  // which printed buttons act as button b after the player's own changes (the console applies them before the game sees the pad)
  const physical = b => { const c = cfg() || {}, map = c.map || {}; if (!/^([ABXY]|[LR][12]|SELECT|START)$/.test(b)) return [b]; const to = p => { let q = map[p] || p; if (c.swapAB) q = q === 'A' ? 'B' : q === 'B' ? 'A' : q; if (c.swapXY) q = q === 'X' ? 'Y' : q === 'Y' ? 'X' : q; return q; }; return ['A', 'B', 'X', 'Y', 'L1', 'R1', 'L2', 'R2', 'SELECT', 'START'].filter(p => to(p) === b); };
  const C = {type: o.type, name: T.name, roles, feel: F, move: {x: 0, y: 0, mag: 0}, view: {x: 0, y: 0, mag: 0}, look: {x: 0, y: 0}, rate: {x: 0, y: 0}, steer: 0, climb: 0, get source() { return source; }, probe: o.probe || null, dpad: {x: 0, y: 0}, pad: null,
    /** call once a frame while the game is being played (not in menus). A gap, such as a pause, lets go of everything. */
    frame(dt, clock = t + dt) {
      dt = clamp(dt || 0, 0, .1); const real = typeof performance !== 'undefined' ? performance.now() : 0, gap = !!(o.gap ? o.gap() : !o.pads && frames && real - seen > 250); seen = real; t = clock; frames++;
      const list = pads() || [], pad = [...list].filter(p => p && p.connected !== false).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))[0] || null; C.pad = pad;
      for (const b in PAD) { const i = PAD[b], p = !!(pad && pad.buttons[i] && pad.buttons[i].pressed), n = pad && pad.presses ? pad.presses[i] : 0, quick = counts[i] !== undefined && n > counts[i]; counts[i] = n;
        if (p && !onPad) source = padSource(pad); was[b] = !!now[b]; now[b] = p || !!keys[b] || (!gap && (quick || !!pulse[b])); pulse[b] = false;
        // after a gap (a menu, or the console freezing for a moment): a button pressed in it waits until let go; one held right through, such
        // as the gas, carries on (14 Dec: a 250 ms freeze cut the throttle)
        if (gap || frames === 1) { if (now[b] && (frames === 1 || !was[b] || quick)) { locked.add(b); was[b] = false; } }
        if (!p && !keys[b] && locked.has(b)) { locked.delete(b); now[b] = false; } if (locked.has(b)) now[b] = false; }
      for (const r in roles) { const s = R[r], on = roles[r].some(b => now[b]), old = s.on; s.up = false;
        if (on && !old) { s.at = t; s.used = false; s.held = 0; s.longed = false; } else if (on) s.held += dt; else if (old) { s.up = true; s.upHeld = s.held; s.held = 0; } s.on = on; }
      if (gap) { for (const r in R) { R[r].used = true; R[r].up = false; } } if (gap && !C.move.mag && !C.view.mag) { lx = ly = steerD = lookT = 0; ground = -9; }
      const c = cfg() || {}, dz = Math.max(F.deadzone, (c.deadzone || 0) / 100, Math.min(.22, (pad && pad.slack || 0) + .03)), ax = pad ? pad.axes : [];
      const L = radial(ax[0] || 0, -(ax[1] || 0), dz, F.move.curve), V = radial(ax[2] || 0, -(ax[3] || 0), dz, 1);
      const dx = (now.DRIGHT ? 1 : 0) - (now.DLEFT ? 1 : 0), dy = (now.DUP ? 1 : 0) - (now.DDOWN ? 1 : 0); C.dpad.x = dx; C.dpad.y = dy;
      if (L.mag || o.dpadMoves === false) Object.assign(C.move, L); else { const m = Math.hypot(dx, dy) || 1; C.move.x = dx / m; C.move.y = dy / m; C.move.mag = dx || dy ? 1 : 0; }
      C.climb = C.move.y * (c.invertY ? 1 : -1); Object.assign(C.view, V);
      const E = F.steer; steerD += clamp(dx - steerD, -dt / (dx ? E.digitalRise : E.digitalFall), dt / (dx ? E.digitalRise : E.digitalFall));   // (a tap is a nudge, a hold is full lock)
      const sx = L.mag ? Math.abs(L.x) > 0 ? L.x : 0 : 0; C.steer = L.mag ? sx * (1 - E.expo + E.expo * sx * sx) : steerD;
      const K = F.look, aim = aimed = !!(R.aim && R.aim.on), sens = (c.sens || 100) / 100, g = V.mag ? Math.pow(V.mag, K.curve - 1) : 0; lookT = V.mag > .95 && !aim ? lookT + dt : 0;
      const ramp = 1 + (K.rampTo - 1) * clamp((lookT - K.rampAfter) / K.rampTime, 0, 1), k = sens * (aim ? K.aimScale : 1) * ramp * Math.PI / 180, e = 1 - Math.exp(-dt / K.smooth);
      const wx = V.x * g * K.yaw * k, wy = V.y * g * K.pitch * k * (c.invertY && o.type !== 'flight' ? -1 : 1);
      lx = V.mag ? lx + (wx - lx) * e : 0; ly = V.mag ? ly + (wy - ly) * e : 0;                          // (letting go stops at once: no drift past the target)
      C.rate.x = lx; C.rate.y = ly;
      C.look.x = lx * dt + mx * .0022 * sens; C.look.y = ly * dt - my * .0022 * sens * (c.invertY ? -1 : 1); mx = my = 0;
    },
    down: r => !!(R[r] && R[r].on),
    /** true once for a press; early: also a press up to that many seconds old that nothing has used yet */
    took(r, early = 0) { const s = R[r]; if (!s || s.used || t - s.at > early + 1e-6) return false; s.used = true; return true; },
    held: r => R[r] && R[r].on ? R[r].held : 0,
    let: r => !!(R[r] && R[r].up),
    /** one button, two jobs: tap() on letting go quickly, long() once when held past 0.37 s */
    tap: r => !!(R[r] && R[r].up && R[r].upHeld < F.hold),
    long(r) { const s = R[r]; if (!s || !s.on || s.longed || s.held < F.hold) return false; s.longed = true; return true; },
    jump(onGround, r = 'jump') { if (onGround) ground = t; if (t - ground > F.coyote + 1e-6 || !C.took(r, F.buffer)) return false; ground = -9; return true; },
    /** aim help: slows the turn over a target and leans towards it while the player is aiming or turning; never turns by itself */
    pull(list, strength = 1) { const A = F.assist, cone = A.cone * Math.PI / 180; let best = null, bd = cone;
      for (const q of list) { const d = Math.hypot(q.yaw, q.pitch); if (d < bd) { bd = d; best = q; } } if (!best || !strength) return null;
      const near = 1 - bd / cone, slow = 1 - (1 - A.slow) * near * strength, busy = Math.max(C.view.mag, C.move.mag * .5, aimed ? .4 : 0); C.look.x *= slow; C.look.y *= slow;
      const lean = A.pull * near * strength * busy * .06; C.look.x += best.yaw * lean; C.look.y += best.pitch * lean; return best; },
    /** menus and cutscenes: forget everything pressed until it is let go and pressed again */
    flush() { for (const b in now) if (now[b]) locked.add(b); for (const r in R) { R[r].used = true; R[r].on = false; R[r].up = false; } },
    label: r => (C.buttons(r))[0] || '?',
    /** the buttons that do this now, as printed on the player's own pad: after Swap A and B and Change buttons */
    buttons: r => (roles[r] || []).flatMap(b => physical(b)),
    /** the control card, one shape for every game: {hand: 'L' | 'R', b: buttons, text}; the shell draws it, card() is the words alone */
    cardRows() { const s = o.sticks || {}, c = cfg() || {}, out = [], row = (b, text) => b.length && out.push({hand: /^L|^D|^SEL/.test(b[0]) ? 'L' : 'R', b, text}), flip = c.invertY ? ', flipped' : '';
      row(['LS'], (s.move || (o.type === 'drive' ? 'Steer' : 'Move')) + (o.type === 'flight' && !s.move ? (c.invertY ? ', push to climb' : ', pull to climb') : '')); if (s.dpad) row(['DPAD'], s.dpad);
      for (const r in roles) if (!roles[r].includes('LS')) row(C.buttons(r), r === 'info' ? s.select : (words && words[r]) || (T.alias || {})[r] || r);
      if (s.look !== false && o.type !== 'kids' && o.type !== 'pinball') row(['RS'], (s.look || 'Look') + (o.type === 'flight' ? '' : flip)); row(['START'], 'Pause');
      const at = b => ['LS', 'DPAD', 'DLEFT', 'L1', 'L2', 'SELECT', 'A', 'R1', 'B', 'X', 'Y', 'R2', 'RS', 'START'].indexOf(b[0]); return out.sort((a, b) => at(a.b) - at(b.b)); },
    card() { const name = {LS: 'Left stick', RS: 'Right stick', DPAD: 'D-pad', DLEFT: 'D-pad left'}; return C.cardRows().map(r => [r.b.map(b => name[b] || b).join(' or '), r.text]); },
    /** the controls picture on any 2D canvas (the player's device, this game's buttons lit and labelled): card.mjs drawDevice */
    draw(x, at = {}) { drawDevice(x, {rows: C.cardRows(), device: deviceOf(win), source: C.source, kid: o.type === 'kids', mouse: !!o.mouse, drag: !!o.touchLook, ...at}); },
  };
  C.intro = createIntro(C, o, {win, cfg, held: () => { const list = pads() || [], p = [...list].some(p => p && p.buttons && p.buttons.some(b => b && b.pressed)), k = Object.values(keys).some(Boolean) || Object.values(pulse).some(Boolean); for (const b in pulse) pulse[b] = false; return p || k; }});
  if (win) win.ultraControls = C;   // (the runtime's pilot, kit/controls/pilot.mjs, measures through this)
  return C;
}
