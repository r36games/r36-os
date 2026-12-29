// Checked-against: layouts.json (14 Dec 2026: one layout per game type), ultra_pad.mjs (the console's full pad) and the web
// player's pad (the same standard gamepad shape), kit/shell createInput (menus only), feel-bible.md section 6 (buffer 0.1-0.15 s,
// coyote 0.1 s, tap under 0.37 s, a menu's press never drives the game).
//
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
//     (a slow frame is not a pause: a press made during one counts once when it ends, even if it is already let go, and what is held carries on. After a real break,
//      a menu, the page hidden, the console asleep, a pad that dropped out, nothing fires until it is let go and pressed again)
//     C.down('fire')  C.took('jump')  C.held('aim') seconds  C.let('throw') on letting go  C.tap('swap') / C.long('swap')
//     C.jump(onGround)         true once: remembers an early press 0.12 s and forgives a late one 0.1 s
//     C.pull(targets)          gentle aim help for guns: [{yaw, pitch}] offsets from the crosshair in radians
//   C.intro.start() when real play first starts, then  if (C.intro.frame(dt)) return;  before the game's step: the controls picture,
//     a few seconds, any button closes it and does nothing else. createShell({kit: C}) does both by itself.
//   sticks: {move, look, dpad, select}: the words for the sticks, the D-pad (when it has a job of its own) and SELECT. A select word makes
//     the role `info`: read it with C.took('info').
//   mouse: true when the game reads a desk mouse (click is A, right click is L1, moving or dragging looks); touchLook: true when dragging
//     the picture on a phone looks. They only add those rows to the picture in a browser.
//   C.label('fire') -> what is on that button of the pad in the hand (hand.mjs face)     C.card() -> [['A or R1', 'Shoot'], ...] in one order for every game (the shell draws it)
//   probe() for the gate's measurement (tools/controls-check), all optional but `roles`:
//     {yaw, pitch, speed, top, roles: {fire: shots, jump: jumps, ...}, target: {yaw, pitch}, hits, lane: {off, heading, half}}
//     roles: for each role a number that changes when the game has really done it. target: offset from the crosshair to the
//     nearest target in radians (right and up positive); aimWith: 'L' when the left stick aims, as in a flying game. lane: metres right of the middle, radians right of the road, half width.
// THE FOUR FACE BUTTONS: A, B, X, Y in this file and in layouts.json are jobs, by place: A the bottom one, B the right, X the left, Y the top. What is printed on them comes from hand.mjs face(), never from a letter typed here.
// A role a game has no use for is left out of `words`; its button then does nothing and is not on the card.
import {WORDS} from './words.mjs';
import TABLE from './layouts.mjs';
import {drawDevice, deviceOf, createIntro} from './card.mjs';
import {face, hand, handIs} from './hand.mjs';   // (what the person is using, the same answer for this and for the shell's menus)
const tr = (id, v) => globalThis.ultraT ? globalThis.ultraT(id, v) : WORDS.en[id] ?? id;   // (lang/<language>.mjs through kit/shell/strings.mjs; tr: t is the clock here)
// (a role's words: the game's own, else this type's in the player's language, else the table's English)
const roleWords = (type, r, T) => { const id = 'ui.role.' + type + '.' + r, w = tr(id); return w !== id ? w : (T.alias || {})[r] || r; };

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
export function ownCard({title, rows, held}) { const win = typeof window === 'undefined' ? null : window, down = new Set(); 
  if (win && win.addEventListener) { win.addEventListener('keydown', e => { if (!e.repeat) down.add(e.key); }); win.addEventListener('keyup', e => down.delete(e.key)); }
  const pads = () => (typeof navigator !== 'undefined' && navigator.getGamepads) ? [...navigator.getGamepads()].filter(Boolean) : [], any = () => { const now = heldOn(pads()); for (const k of down) now.add('key ' + k); return {now, fresh: false}; };
  const cfg = () => { try { return (win && win.ultraSettings && win.ultraSettings.get('controls')) || {}; } catch (e) { return {}; } }, K = {get source() { return hand(); }, cardRows: () => rows, flush() {}};   // (hand(): on a phone the buttons on the glass, not a keyboard's keys)
  K.intro = createIntro(K, {title}, {win, cfg, held: held || any}); K.draw = (x, at = {}) => drawDevice(x, {rows, device: deviceOf(win), source: K.source, ...at}); return K; }

/** every pad button that is down now, each pad's own: 'pad 0 3' */
const heldOn = list => { const now = new Set(); [...(list || [])].forEach((p, i) => p && p.buttons && p.buttons.forEach((b, k) => { if (b && b.pressed) now.add('pad ' + i + ' ' + k); })); return now; };
export function createControls(o = {}) {
  const T = TABLE.types[o.type]; if (!T) throw new Error('controls: no layout called ' + o.type);
  const F = {...TABLE.feel, ...(o.feel || {})}, words = o.words || null, win = typeof window === 'undefined' ? null : window, onPad = !!(win && win.ULTRA);
  const pads = o.pads || (() => (typeof navigator !== 'undefined' && navigator.getGamepads) ? navigator.getGamepads() : []);
  const cfg = o.settings || (() => { try { return (win && win.ultraSettings && win.ultraSettings.get('controls')) || (win && JSON.parse(win.localStorage.getItem('ultra-controls') || '{}')) || {}; } catch (e) { return {}; } });
  // roles in use and the buttons behind each; a game's written exceptions replace a role's buttons
  const roles = {}; for (const [r, b] of Object.entries(T.roles)) if (!words || words[r]) roles[r] = (o.exceptions && o.exceptions[r]) || b;
  if (o.sticks && o.sticks.select) roles.info = ['SELECT'];
  for (const r of T.required) if (!roles[r]) throw new Error('controls: a ' + o.type + ' game must say what ' + r + ' does');
  const now = {}, was = {}, keys = {}, pulse = {}, locked = new Set(), R = {}, again = {}, kept = {}, quiet = {}; let counts = {n: []}, carrying = '', flushed = -1, t = 0, seen = -1, ground = -9, steerD = 0, lookT = 0, lx = 0, ly = 0, mx = 0, my = 0, frames = 0, aimed = false, source = onPad ? 'pad' : (win && win.matchMedia && win.matchMedia('(pointer: coarse)').matches) ? 'touch' : 'keys';
  const coarse = source === 'touch', padSource = p => coarse && /R36 Games pad/.test((p && p.id) || '') ? 'touch' : 'pad';
  for (const r in roles) R[r] = {at: -9, held: 0, up: false, upHeld: 0, used: true, longed: false};
  const nk = e => e.key.length === 1 ? e.key.toLowerCase() : e.key;
  // desk: a game's own keys at a computer, {w: 'A'} (W is the gas); say their printed names with setCaps (card.mjs). The page's on-screen pad keeps the house keys
  const KM = onPad ? KEYS_PAD : {...KEYS_DESK, ...(o.desk || {})}, KB = e => (e.__r36 && !onPad ? KEYS_DESK : KM)[nk(e)];
  if (win && win.addEventListener && o.keys !== false) {
    // (a menu may call flush() from inside the very key event that closes it, before this listener has had that event: made before the flush, it is the menu's)
    const pressed = (b, e) => { keys[b] = true; if (e.timeStamp > 0 && e.timeStamp <= flushed) locked.add(b); else pulse[b] = true; };
    win.addEventListener('keydown', e => { const b = KB(e); if (!b) return; if (!e.repeat) { pressed(b, e); if (!onPad) source = e.isTrusted !== false && !e.__r36 ? 'keys' : hand(); } });   // (a web page's on-screen pad also sends keys: those say nothing about the player)
    win.addEventListener('keyup', e => { const b = KB(e); if (b) keys[b] = false; });
    win.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
    if (!onPad) {   // a mouse: left button is A, right is L1, moving it looks once the page holds the pointer
      win.addEventListener('mousedown', e => { if (!win.document.pointerLockElement) return; const b = e.button === 0 ? 'A' : e.button === 2 ? 'L1' : 0; if (b) pressed(b, e); });
      win.addEventListener('mouseup', e => { const b = e.button === 0 ? 'A' : e.button === 2 ? 'L1' : 0; if (b) keys[b] = false; });
      win.addEventListener('mousemove', e => { if (win.document.pointerLockElement) { mx += e.movementX || 0; my += e.movementY || 0; } }); } }
  // which buttons (by job name) act as button b after the player's own changes (the console applies them before the game sees the pad)
  const physical = b => { const c = cfg() || {}, map = c.map || {}; if (!/^([ABXY]|[LR][12]|SELECT|START)$/.test(b)) return [b]; const to = p => { let q = map[p] || p; if (c.swapAB) q = q === 'A' ? 'B' : q === 'B' ? 'A' : q; if (c.swapXY) q = q === 'X' ? 'Y' : q === 'Y' ? 'X' : q; return q; }; return ['A', 'B', 'X', 'Y', 'L1', 'R1', 'L2', 'R2', 'SELECT', 'START'].filter(p => to(p) === b); };
  // A SLOW FRAME OR A REAL BREAK (20 Dec 2026). Both look the same from here: a long time since frame() was last called. Until now over 250 ms was a break, and a press made in it was
  // ignored until let go, so on a busy machine a door or a jump did nothing (Pocket Wilds, 23 presses in one play). What tells them apart: in a menu or a cutscene the page goes on
  // ticking without the game asking for its controls; in a slow frame nothing ticks at all. So the page's own frames are counted between two calls: 200 ms of them is a break. One
  // frame counts for 100 ms at most, however long it took. The counting stops there, so it never keeps an idle page awake.
  const clockNow = () => typeof performance !== 'undefined' ? performance.now() : 0, raf = win && typeof win.requestAnimationFrame === 'function' ? f => win.requestAnimationFrame(f) : null; let broke = false, alive = 0, tickAt = 0, waiting = false, wallAt = 0;
  const tick = () => { waiting = false; const n = clockNow(); alive += Math.min(100, Math.max(0, n - tickAt)); tickAt = n; if (alive >= 200) broke = true; else watch(); }, watch = () => { if (raf && !waiting) { waiting = true; raf(tick); } }, left = () => { broke = true; };
  if (win && win.addEventListener) { win.addEventListener('pagehide', left); win.addEventListener('ultraresume', left);   // (ultraresume: the console's runtime, after its own sheet or a stop)
    if (win.document && win.document.addEventListener) win.document.addEventListener('visibilitychange', left); }
  // A game on the shared shell may ask for its controls in menus as well, so there its signal says it: #ultra-playing is shown in play and hidden in a title, a pause or a menu. As it comes
  // on, all that is down belongs to the menu (the A that chose Play), however long the first frame of play takes.
  let sig = null, sigLook = 0, said = null; const entered = () => { if (!sig && sigLook-- <= 0) { sigLook = 30; try { sig = win && win.document && win.document.getElementById ? win.document.getElementById('ultra-playing') : null; } catch (e) {} } const was = said; said = sig ? !sig.hidden : null; return said === true && was === false; };
  // each pad's own press counts. One that dropped out and came back starts from what it says then: its old count against nothing looked like every button pressed at once
  const known = new Map(); let turn = 0;
  // FLUSH (20 Dec 2026, Quoll: the press that closes a menu arrived in play as a fresh one). It knew only what frame() had read, so a press since then, or one made in a menu that never
  // asks for its controls, went through. It now looks at the pad and the keys as they are: what is down waits until let go, and what was pressed and not read yet is forgotten.
  const forget = () => { const list = [...(pads() || [])].filter(p => p && p.connected !== false);
    for (const b in PAD) { if (keys[b] || now[b] || list.some(p => p.buttons[PAD[b]] && p.buttons[PAD[b]].pressed)) locked.add(b); pulse[b] = false; }
    for (const p of list) { const id = (p.index || 0) + ':' + p.id, k = known.get(id); if (!k) known.set(id, {turn, n: [...(p.presses || [])]}); else k.n = [...(p.presses || [])]; const ry = -((p.axes && p.axes[3]) || 0); if (ry > .35) locked.add('RSUP'); if (ry < -.35) locked.add('RSDOWN'); }
    for (const r in R) { R[r].used = true; R[r].on = false; R[r].up = false; } mx = my = 0; };
  // a role the game reads but gave no word for has no button at all: said once, so it is not found by a player
  const told = new Set(), has = r => { if (!R[r] && words && !told.has(r)) { told.add(r); console.warn(`[controls] the game reads "${r}" but ` + (T.roles[r] ? `its words do not say what it does, so no button does it: add words: {${r}: '...'}` : `a ${o.type} game has no such role`)); } return R[r]; };
  const C = {type: o.type, name: T.name, roles, feel: F, move: {x: 0, y: 0, mag: 0}, view: {x: 0, y: 0, mag: 0}, look: {x: 0, y: 0}, rate: {x: 0, y: 0}, steer: 0, climb: 0, get source() { return onPad || source === 'pad' ? source : source = hand(); }, probe: o.probe || null, dpad: {x: 0, y: 0}, pad: null, camera: !(o.sticks && o.sticks.camera === false), keepsHeld: false, upIsUp: false,   // (upIsUp: kit/shell sets it while Easy is on. In anything that flies, up on the stick is then up in the air, whatever the Climb setting says)
    /** call once a frame while the game is being played (not in menus). After a real break, such as a pause, nothing fires until it is let go. */
    frame(dt, clock = t + dt) {
      dt = clamp(dt || 0, 0, .1); const real = clockNow(), wall = Date.now(), since = frames ? real - seen : 0;
      // (over 5 s is nobody's slow frame, and a wall clock that ran on while the page's stood still is a machine that slept)
      const gap = !!(o.gap ? o.gap() : frames && (broke || (!o.pads && (since > 5000 || Math.abs(wall - wallAt - since) > 1500)))), long = !gap && since > 250; seen = real; wallAt = wall; broke = false; alive = 0; tickAt = real; watch(); t = clock; frames++; turn++;
      const list = pads() || [], pad = [...list].filter(p => p && p.connected !== false).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))[0] || null; C.pad = pad;
      const fresh = entered(); let back = false; for (const p of list) if (p && p.connected !== false) { const id = (p.index || 0) + ':' + p.id; let k = known.get(id); const gone = k && k.turn !== turn - 1; if (!k) known.set(id, k = {turn, n: []}); k.turn = turn; k.fresh = !!gone; if (p === pad) { back = k.fresh; counts = k; } }
      for (const b in PAD) { const i = PAD[b], p = !!(pad && pad.buttons[i] && pad.buttons[i].pressed), n = pad && pad.presses ? pad.presses[i] : 0, seenN = pad ? counts.n[i] : undefined, tapped = !!pulse[b], quick = !!pad && !back && n > (seenN === undefined ? (frames === 1 ? n : 0) : seenN); if (pad) counts.n[i] = n;
        if (p && !onPad) { source = padSource(pad); handIs(source); } was[b] = !!now[b];
        if (locked.has(b) && (quick || tapped) && !gap && !fresh && !back && frames > 1) { locked.delete(b); was[b] = false; }   // (pressed anew since it was locked, so it was let go in between, even inside one slow frame)
        now[b] = p || !!keys[b] || (!gap && !fresh && (quick || tapped)); pulse[b] = false;
        // after a break a button pressed in it waits until let go; one held right through, such as the gas, carries on (14 Dec: a 250 ms freeze cut the throttle)
        if (fresh) { if (now[b]) locked.add(b); }
        else if (gap || frames === 1) { if (now[b] && (frames === 1 || !was[b] || quick || tapped)) { locked.add(b); was[b] = false; } } else if (back && p && !was[b]) locked.add(b);
        again[b] = long && !fresh && was[b] && (quick || tapped);   // (let go and pressed again inside one slow frame: a press of its own)
        if (!p && !keys[b] && locked.has(b)) { locked.delete(b); now[b] = false; } if (carrying === b) { carrying = ''; locked.delete(b); was[b] = false; now[b] = true; } if (locked.has(b) && now[b] && C.keepsHeld && !fresh && !gap && (kept[b] = (kept[b] || 0) + dt) > .4) { locked.delete(b); quiet[b] = true; } if (!locked.has(b)) kept[b] = 0; if (locked.has(b)) now[b] = false; }   // (keepsHeld, 26 Dec: a small child who keeps the button down right through a card is still holding it in the game: a hold, never a press)
      { const ry = -((pad && pad.axes && pad.axes[3]) || 0); now.RSUP = ry > .35; now.RSDOWN = ry < -.35; for (const b of ['RSUP', 'RSDOWN']) if (locked.has(b)) { if (now[b]) now[b] = false; else locked.delete(b); } }   // 15 Dec (drive, stick grip): the right stick's up and down as buttons; C.view.y keeps the analogue amount
      for (const r in roles) { const s = R[r], on = roles[r].some(b => now[b]), old = s.on; s.up = false;
        if (on && (!old || (!gap && roles[r].some(b => again[b] && now[b])))) { s.at = t; s.used = s.longed = s.quiet = roles[r].some(b => quiet[b] && now[b]); s.held = 0; } else if (on) s.held += dt; else if (old) { s.up = true; s.upHeld = s.held; s.held = 0; } s.on = on; }
      for (const b in quiet) quiet[b] = false;
      if (gap || fresh) { for (const r in R) { R[r].used = true; R[r].up = false; } } if (gap && !C.move.mag && !C.view.mag) { lx = ly = steerD = lookT = 0; ground = -9; }
      const c = cfg() || {}, dz = Math.max(F.deadzone, (c.deadzone || 0) / 100, Math.min(.22, (pad && pad.slack || 0) + .03)), ax = pad ? pad.axes : [];
      const L = radial(ax[0] || 0, -(ax[1] || 0), dz, F.move.curve), V = radial(ax[2] || 0, -(ax[3] || 0), dz, 1);
      const dx = (now.DRIGHT ? 1 : 0) - (now.DLEFT ? 1 : 0), dy = (now.DUP ? 1 : 0) - (now.DDOWN ? 1 : 0); C.dpad.x = dx; C.dpad.y = dy;
      if (L.mag || o.dpadMoves === false) Object.assign(C.move, L); else { const m = Math.hypot(dx, dy) || 1; C.move.x = dx / m; C.move.y = dy / m; C.move.mag = dx || dy ? 1 : 0; }
      C.climb = C.move.y * (c.invertY || C.upIsUp ? 1 : -1); Object.assign(C.view, V);
      const E = F.steer; steerD += clamp(dx - steerD, -dt / (dx ? E.digitalRise : E.digitalFall), dt / (dx ? E.digitalRise : E.digitalFall));   // (a tap is a nudge, a hold is full lock)
      const sx = L.mag ? Math.abs(L.x) > 0 ? L.x : 0 : 0; C.steer = L.mag ? sx * (1 - E.expo + E.expo * sx * sx) : steerD;
      const K = F.look, aim = aimed = !!(R.aim && R.aim.on), sens = (c.sens || 100) / 100, g = V.mag ? Math.pow(V.mag, K.curve - 1) : 0; lookT = V.mag > .95 && !aim ? lookT + dt : 0;
      const ramp = 1 + (K.rampTo - 1) * clamp((lookT - K.rampAfter) / K.rampTime, 0, 1), k = sens * (aim ? K.aimScale : 1) * ramp * Math.PI / 180, e = 1 - Math.exp(-dt / K.smooth);
      const wx = V.x * g * K.yaw * k, wy = V.y * g * K.pitch * k * (c.invertY && o.type !== 'flight' ? -1 : 1);
      lx = V.mag ? lx + (wx - lx) * e : 0; ly = V.mag ? ly + (wy - ly) * e : 0;                          // (letting go stops at once: no drift past the target)
      C.rate.x = lx; C.rate.y = ly;
      C.look.x = lx * dt + mx * .0022 * sens; C.look.y = ly * dt - my * .0022 * sens * (c.invertY ? -1 : 1); mx = my = 0;
    },
    down: r => !!(has(r) && R[r].on),
    /** true once for a press; early: also a press up to that many seconds old that nothing has used yet */
    took(r, early = 0) { const s = has(r); if (!s || s.used || t - s.at > early + 1e-6) return false; s.used = true; return true; },
    held: r => has(r) && R[r].on ? R[r].held : 0,
    let: r => !!(has(r) && R[r].up),
    /** one button, two jobs: tap() on letting go quickly, long() once when held past 0.37 s */
    tap: r => !!(has(r) && R[r].up && !R[r].quiet && R[r].upHeld < F.hold),
    long(r) { const s = has(r); if (!s || !s.on || s.longed || s.held < F.hold) return false; s.longed = true; return true; },
    jump(onGround, r = 'jump') { if (onGround) ground = t; if (t - ground > F.coyote + 1e-6 || !C.took(r, F.buffer)) return false; ground = -9; return true; },
    /** aim help: slows the turn over a target and leans towards it while the player is aiming or turning; never turns by itself */
    pull(list, strength = 1) { const A = F.assist, cone = A.cone * Math.PI / 180; let best = null, bd = cone;
      for (const q of list) { const d = Math.hypot(q.yaw, q.pitch); if (d < bd) { bd = d; best = q; } } if (!best || !strength) return null;
      const near = 1 - bd / cone, slow = 1 - (1 - A.slow) * near * strength, busy = Math.max(C.view.mag, C.move.mag * .5, aimed ? .4 : 0); C.look.x *= slow; C.look.y *= slow;
      const lean = A.pull * near * strength * busy * .06; C.look.x += best.yaw * lean; C.look.y += best.pitch * lean; return best; },
    /** menus and cutscenes: forget everything pressed, read or not, until it is let go and pressed again. Call it as play begins, in the same frame as the press that closed the menu or later */
    /** the press that chose Play is the first press in the game too: at the next frame b is down, as pressed just now, and stays down for as long as it is held (kit/shell asks for it while Easy is on) */
    carry(b = 'A') { carrying = b; },
    flush() { flushed = clockNow(); forget(); const at = turn; if (typeof queueMicrotask === 'function') queueMicrotask(() => { if (turn === at) forget(); }); },   // (again when this event is over: a pad may send its key first and count the press just after)
    label: r => face(C.buttons(r)[0] || '?'),
    /** the buttons that do this now, by their job names (face() says what is on them): after Swap A and B and Change buttons */
    buttons: r => (roles[r] || []).flatMap(b => physical(b)),
    /** the control card, one shape for every game: {hand: 'L' | 'R', b: buttons, text}; the shell draws it, card() is the words alone */
    cardRows() { const s = o.sticks || {}, c = cfg() || {}, out = [], row = (b, text) => b.length && out.push({hand: /^L|^D|^SEL/.test(b[0]) ? 'L' : 'R', b, text}), flip = c.invertY ? tr('ui.ctl.flippedTail') : '';
      row(['LS'], (s.move || tr(o.type === 'drive' ? 'ui.ctl.steer' : 'ui.ctl.move')) + (o.type === 'flight' && !s.move ? tr(c.invertY || C.upIsUp ? 'ui.ctl.pushTail' : 'ui.ctl.pullTail') : '')); if (s.dpad) row(['DPAD'], s.dpad);
      for (const r in roles) if (!roles[r].includes('LS')) row(C.buttons(r), r === 'info' ? s.select : (words && words[r]) || roleWords(o.type, r, T));
      if (s.look !== false && o.type !== 'kids' && o.type !== 'pinball') row(['RS'], (s.look || tr('ui.ctl.lookShort')) + (o.type === 'flight' ? '' : flip)); row(['START'], tr('ui.ctl.pause'));
      const at = b => ['LS', 'DPAD', 'DLEFT', 'DUP', 'DDOWN', 'L1', 'L2', 'SELECT', 'A', 'R1', 'B', 'X', 'Y', 'R2', 'RS', 'RSUP', 'RSDOWN', 'START'].indexOf(b[0]); return out.sort((a, b) => at(a.b) - at(b.b)); },
    card(raw = false) { const name = {LS: tr('ui.cap.ls'), RS: tr('ui.cap.rs'), DPAD: tr('D-pad'), DLEFT: tr('ui.cap.dleft'), DUP: tr('D-pad up'), DDOWN: tr('D-pad down'), RSUP: tr('Right stick up'), RSDOWN: tr('Right stick down')}; return C.cardRows().map(r => [r.b.map(b => name[b] || (raw ? b : face(b))).join(tr('ui.or')), r.text]); },
    /** the controls picture on any 2D canvas (the player's device, this game's buttons lit and labelled): card.mjs drawDevice */
    draw(x, at = {}) { drawDevice(x, {rows: C.cardRows(), device: deviceOf(win), source: C.source, kid: o.type === 'kids', mouse: !!o.mouse, drag: !!o.touchLook, ...at}); },
  };
  C.intro = createIntro(C, o, {win, cfg, held: () => { const now = heldOn(pads()); let fresh = false; for (const b in keys) if (keys[b]) now.add('key ' + b); for (const b in pulse) { if (pulse[b]) fresh = true; pulse[b] = false; } return {now, fresh}; }});
  if (win) win.ultraControls = C;   // (the runtime's pilot, kit/controls/pilot.mjs, measures through this)
  return C;
}
