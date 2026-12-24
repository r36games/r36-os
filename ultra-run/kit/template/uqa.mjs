// Checked-against: ultra-run.mjs (game console.log reaches its stdout; ?query from --query; window.ULTRA), kit/template
// starter-game.mjs (?qa test switch, seeded rand), factory/qa/uqa_detect.py (the fields it reads), 12 Dec 2026.
// uqa: the behaviour-QA recorder every factory game carries. Zero cost unless the page has ?uqa=1.
// With ?uqa=1 it writes one line a second to the console: "[uqa] {json}" holding every frame's world state, so the
// factory's detectors (uqa_detect.py) can find foot sliding, stuck cars, camera clipping, soft-locks and the rest.
//
//   import {uqa} from './uqa.mjs';
//   uqa.track('player', 'char', () => ({p:[x,y,z], v:[vx,vy,vz], yaw, anim:'walk', animSpeed:1.4, footGap:0.01, want:1.4}));
//   uqa.track('car7', 'car', () => car.uqaState());   // the shared parts (locomotion, traffic, camera) give this already
//   uqa.world({minY: -20});  uqa.frame(dt);  (once per frame, after the update)
//   uqa.event('goal', {id:'g1', reached:true});  uqa.event('action', {name:'jump', sound:true, rumble:true, vfx:true});
//   if (uqa.bot === 'goal') { ... the game's own autopilot drives the player to its next goal ... }
//
// The one-line way (14 Dec 2026), for a game with no recorder: one uqa.attach({...}) once the game is set up. It runs by
// itself every frame (no uqa.frame call) and reads only what the game really has:
//   uqa.attach({player: () => ({p: [me.x, 0, me.z], v: [me.vx, 0, me.vz]}), camera, state: () => mode, playing: ['play']});
//   player    () => fields of the real player (p in metres; v when the game has one), or null when there is none
//   camera    the three.js camera the game draws with (position, view direction, fov and "is the player on screen" are
//             worked out from its matrices), a function giving it when the game makes new ones, or () => fields
//   state     () => the game's own mode word; after a ':' it may carry the menu row ('title:2'), so menu moves count as change
//   shell     the shared shell, when the game uses it: while it is not on 'play' its screen and menu row are the state
//   playing   the mode words in which the player is in control (default ['play']): the player is logged only in those
//   paused    the mode words of a pause (default ['pause']): the world's hash is compared at its first and last frame
//   progress  () => the score, level or checkpoint: a number that goes up, or a word that changes, is a goal reached
//   entities  () => [{id, kind: 'car' | 'npc' | 'prop', p, ...}]  everyone else
//   stick     true when the stick alone moves the player (not a car with a throttle): adds want and wish from the pad
//   kind      'player' (default); minY: the height below which something has fallen out of the world
//   keep      the mode words of a bail, crash or respawn (default bail crash wreck respawn dead dying ko): the player is
//             not in control there but must still be in the picture, so with a camera the 'subject' entity is logged
//             in play AND in these (camera-keep, 15 Dec 2026): p, onScreen, scr ([x, y] on screen, -1..1), spd, mode
// A field that is not a real number is left out and named once in a 'recorder' event; nothing is ever filled in.
//
// Entity fields (all optional; give what applies): p, v, yaw (facing, rad), anim, animSpeed (ground speed the playing
// clip and rate stand for, m/s), pose ('bind' when a T-pose shows), footGap (m, + above ground, - below), bone (largest
// bone move this frame, m), pen (deepest penetration into walls/props, m), contact (what it touches: 'wall', id),
// want (speed its AI or input asks for, m/s), lane, laneW (m), wheels, nwheels, airborne (meant to be in the air),
// up (y of its up axis, 1 upright), radius (m), hit (a collision this frame), onScreen (player), camBlocked (camera),
// fov, pitch, teleport (moved on purpose this frame), cut (camera cut this frame).
// Events: goal {id, reached}, trigger-reg {id}, trigger {id}, input {key}, response {key}, button {name, effect},
// action {name, sound, rumble, vfx}, sound {name}, music {playing}, pause {hash}, resume {hash}, save {hash},
// load {hash}, state {name} ('play' marks first real play), fail {why}, lod {id, dist}, ui {w, h, rects:[[x,y,w,h,name]]}.
//
// JUICE (15 Dec 2026, standard item `juice`): the kit's juice module (kit/modules/juice) counts each role and event's
// responses in window.__juice = {role|event: {fx, snd, rum}}; each flushed line carries a copy as j, so the factory
// (uf_standard.py juice_feel) sees what the bot's play really drew, played and rumbled. MODULE USE: every kit module counts
// its creates and calls in window.__modules = {id: {created, calls}} (kit/modules/use-count.mjs); each line carries it as m
// (uf_modules.py runtime_use: a declared module with calls 0 in play fails module-use).
const Q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const ON = Q.get('uqa') === '1';
const tracked = new Map();
let frames = [], events = [], t0 = 0, t = 0, lastFlush = 0, worldInfo = null, n = 0;
const r3 = x => Math.round(x * 1000) / 1000;
const clean = o => { const r = {}; for (const k in o) { const v = o[k]; if (v === undefined || v === null) continue;
  r[k] = Array.isArray(v) ? v.map(x => typeof x === 'number' ? r3(x) : x) : typeof v === 'number' ? r3(v) : v; } return r; };
function flush() {
  if (!frames.length && !events.length) return;
  const j = globalThis.__juice && Object.keys(globalThis.__juice).length ? globalThis.__juice : undefined;
  const m = globalThis.__modules && Object.keys(globalThis.__modules).length ? globalThis.__modules : undefined;
  console.log('[uqa] ' + JSON.stringify({w: worldInfo, f: frames, ev: events, j, m}));
  frames = []; events = []; worldInfo = null;
}
export const uqa = {
  on: ON,
  bot: Q.get('bot') || '',            // 'random' (keys come from the runner) or 'goal' (the game's autopilot plays)
  seed: +(Q.get('seed') || 7),        // games seed their own random numbers from this so a run can be replayed for clips
  maxEntities: 48,
  track(id, kind, get) { if (ON) tracked.set(id, {kind, get}); },
  untrack(id) { tracked.delete(id); },
  world(info) { if (ON) worldInfo = {...(worldInfo || {}), ...info}; },
  event(name, data = {}) { if (ON) events.push({t: r3(t), n: name, ...clean(data)}); },
  frame(dt) {
    if (!ON) return;
    if (!t0) t0 = performance.now();
    t = (performance.now() - t0) / 1000; n++;
    const e = {};
    let k = 0;
    for (const [id, x] of tracked) { if (k++ >= this.maxEntities) break; try { const s = x.get(); if (s) e[id] = {k: x.kind, ...clean(s)}; } catch (err) { e[id] = {k: x.kind, err: String(err).slice(0, 80)}; } }
    frames.push({t: r3(t), dt: r3(dt), e});
    if (t - lastFlush >= 1) { lastFlush = t; flush(); }
  },
  flush,
  attach(o) { if (ON) attach(o); },
};

// ---- uqa.attach: the recorder for a game that has none (14 Dec 2026; see the top of this file) ----
function attach({player, camera, state, shell, playing = ['play'], paused = ['pause'], progress, entities, stick, kind = 'player', minY,
                 keep = ['bail', 'crash', 'wreck', 'respawn', 'dead', 'dying', 'ko']}) {
  const told = new Set(), others = new Set(), held = {};
  let mode, word = '', quiet = 0, seen = false, prog, hash, last = 0, at = null;
  const bad = (id, why) => { if (!told.has(id)) { told.add(id); uqa.event('recorder', {id, why: String(why).slice(0, 120)}); } };
  const read = (id, f) => { try { return f(); } catch (e) { bad(id, e); return null; } };
  const real = (id, s) => {   // the entity with every field that is not a real number taken out; null without a real place
    if (!s) return null;
    const r = {...s};
    for (const k of ['p', 'v']) if (r[k] !== undefined && !(Array.isArray(r[k]) && r[k].length === 3 && r[k].every(Number.isFinite))) { bad(id + '.' + k, 'not three real numbers: ' + JSON.stringify(r[k])); delete r[k]; }
    for (const k in r) if (typeof r[k] === 'number' && !Number.isFinite(r[k])) { bad(id + '.' + k, 'not a real number'); delete r[k]; }
    return r.p ? r : null; };
  if (minY !== undefined) uqa.world({minY});
  if (stick && typeof stick !== 'function') for (const [n, v] of [['keydown', 1], ['keyup', 0]]) window.addEventListener(n, e => { held[e.key] = v; }, true);
  // [right, up] the player is asking for. The recorder never reads the pad itself (remap only works through shell.input, standard
  // item settings_console): give stick: () => [x, y] from the game's own input read; stick: true uses the arrow keys, which is what
  // ultra-run turns the console pad into.
  const push = () => {
    if (typeof stick === 'function') { const v = read('stick', stick); return Array.isArray(v) ? [+v[0] || 0, +v[1] || 0] : [0, 0]; }
    return [(held.ArrowRight || 0) - (held.ArrowLeft || 0), (held.ArrowUp || 0) - (held.ArrowDown || 0)]; };
  const cam = () => typeof camera === 'function' ? read('camera', camera) : camera;
  const eye = () => {
    const camera = cam(); if (!camera) return null; if (camera.p) return real('camera', camera);
    const m = camera.matrixWorld && camera.matrixWorld.elements; if (!m) { bad('camera', 'no matrixWorld'); return null; }
    const at = camera.position; if (at && !m[12] && !m[13] && !m[14] && m[0] === 1 && m[5] === 1 && (at.x || at.y || at.z)) return null;   // nothing drawn yet: the matrix is not worked out
    const z = Math.hypot(m[8], m[9], m[10]) || 1, d = [-m[8] / z, -m[9] / z, -m[10] / z];
    return real('camera', {p: [m[12], m[13], m[14]], yaw: Math.atan2(d[0], d[2]), pitch: Math.asin(Math.max(-1, Math.min(1, d[1]))), fov: camera.fov}); };
  const shot = p => {   // where this point is in the picture: {on, scr: [x, y] -1..1}; on undefined when the camera sits on it (first person)
    const camera = cam(); if (!camera) return {};
    const m = camera.matrixWorld && camera.matrixWorld.elements, q = camera.projectionMatrix && camera.projectionMatrix.elements; if (!m || !q) return {};
    const d = [p[0] - m[12], p[1] - m[13], p[2] - m[14]], on = i => (d[0] * m[i] + d[1] * m[i + 1] + d[2] * m[i + 2]) / (m[i] ** 2 + m[i + 1] ** 2 + m[i + 2] ** 2);
    const x = on(0), y = on(4), z = on(8), w = q[11] * z + q[15];
    if (Math.hypot(...d) < 1) return {};
    const sx = (q[0] * x + q[8] * z + q[12]) / w, sy = (q[5] * y + q[9] * z + q[13]) / w;
    return {on: w > 0 && Math.abs(sx) <= 1.05 && Math.abs(sy) <= 1.05, scr: w > 0 && Number.isFinite(sx + sy) ? [sx, sy] : undefined}; };
  const inView = p => shot(p).on;
  if (player) uqa.track('player', kind, () => {
    if (!playing.includes(word)) { seen = false; return null; }
    const s = real('player', read('player', player)); if (!s) { seen = false; return null; }
    if (!seen) s.teleport = seen = true;   // back in play: where it was before is not where it came from
    if (camera && s.onScreen === undefined) s.onScreen = inView(s.p);
    if (stick && s.want === undefined) { const [x, y] = push(), w = Math.hypot(x, y); s.want = w > 0.3 ? 1 : 0; if (s.want) s.wish = Math.atan2(x, y); }
    return s; });
  if (player && camera) uqa.track('subject', 'subject', () => {   // camera-keep: in play and through a bail, crash or respawn
    if (!playing.includes(word) && !keep.includes(word)) return null;
    const s = real('player', read('player', player)); if (!s) return null;
    const v = shot(s.p), o = {p: s.p, mode: word, onScreen: s.onScreen ?? v.on, scr: v.scr};
    if (s.v) o.spd = Math.hypot(s.v[0], s.v[2]); else if (Number.isFinite(s.speed)) o.spd = Math.abs(s.speed);
    return o; });
  if (camera) uqa.track('camera', 'camera', () => { const s = eye(); if (s && quiet > 0) s.cut = true; return s; });
  const sample = now => {
    requestAnimationFrame(sample);
    // 18 Dec 2026 (factory-self qa/pos_snap, volt-rush): a results or game-over card the shell opens OVER play (screen still 'play',
    // shell.menu set) takes the pad from the player, and its Retry starts the run at the start line with no screen change. Logged
    // as play, the restart read as a 170 m pop; as 'menu' the player is not logged under it and comes back with teleport: true.
    const sm = shell && shell.menu, over = shell && shell.screen === 'play' && sm;
    const m = shell && (shell.screen !== 'play' || over) ? `${over ? 'menu' : shell.screen}:${sm ? (sm.title || '') + '/' + (sm.sel ?? '') : ''}`
      : state ? String(read('state', state) ?? '') : playing[0];
    if (m !== mode) {
      const was = word; mode = m; word = m.split(':')[0];
      uqa.event('state', {name: playing.includes(word) ? 'play' : word, mode: m});
      if (was !== word) quiet = 4;   // a new screen may move the camera at once
      if (paused.includes(was) && !paused.includes(word) && hash !== undefined) uqa.event('resume', {hash});
      if (!paused.includes(was) && paused.includes(word)) at = null;
    }
    if (paused.includes(word) && player) {
      hash = JSON.stringify([(read('player', player) || {}).p, progress ? read('progress', progress) : null]);
      if (at === null) { at = hash; uqa.event('pause', {hash}); }
    }
    if (progress && playing.includes(word)) { const v = read('progress', progress); if (prog !== undefined && v != null && (typeof v === 'number' ? v > prog : v !== prog)) uqa.event('goal', {id: 'progress-' + v, reached: true}); prog = v; }
    if (entities) {
      const list = playing.includes(word) && read('entities', entities) || [], on = new Set();
      for (const {id, kind: k = 'npc', ...s} of list) { const r = real(id, s); if (r) { on.add(id); if (!others.has(id)) r.teleport = true; tracked.set(id, {kind: k, get: () => r}); } }
      for (const id of others) if (!on.has(id)) tracked.delete(id);
      others.clear(); for (const id of on) others.add(id);
    }
    uqa.frame(last ? (now - last) / 1000 : 0); last = now; if (quiet) quiet--;
  };
  requestAnimationFrame(sample);
}
if (ON && typeof window !== 'undefined') {
  window.uqa = uqa;
  window.addEventListener?.('error', ev => { uqa.event('crash', {why: String(ev.message || ev).slice(0, 200)}); flush(); });
  window.addEventListener?.('keydown', ev => uqa.event('input', {key: ev.key}), true);
}
