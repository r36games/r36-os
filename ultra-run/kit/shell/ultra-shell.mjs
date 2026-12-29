// Checked-against: kit/FOR-AI-BUILDERS.md (pad keys Enter/' '/s/r/c/Escape/x/arrows/PageUp/PageDown, sticks via
// getGamepads axes[0] and buttons[7]/[6] with a 0.1 dead zone, keys on window with e.key, no repeats; 2D canvas layers
// marked data-ultra-layer placed by inline style; Web Audio buffer sources, gains and one compressor only; quit with
// location.href = '/'), kit/MAKING-A-GAME.md "The player's settings" (window.ultraSettings get/open/isOpen, controls
// deadzone, volumes already applied by the runtime), references/ship-checklist.md sections 2-4 and 6 (title, pause,
// saves versioned with a backup, credits from credits/CREDITS.md, any screen size), and factory/qa/uf_soak.py
// (save fresh/kill/corrupt/truncated, chaos mash and pause spam, readability bar 2.0 mm at PX_PER_MM 720/71.8 and
// 640/71.1, licence scan of CREDITS.md). 12 Dec 2026.
//
// THE SHARED GAME SHELL for ultra-run games. Every factory game imports it instead of writing its own menus, saves,
// pause, settings, audio mixer, credits, pad input and loading screen (audit 12 Dec: 7 of 7 games wrote all of these
// themselves, and LAMPWRIGHT was shelved on a menu crash in exactly this code). Install: bash kit/shell/install.sh <game>
// copies this file to <game>/shell/ultra-shell.mjs; import it as ./shell/ultra-shell.mjs (API: the comments below).
//
//   const shell = createShell({id, title, version, save: {key, version, defaults, migrate}, settings, controls,
//     credits: 'credits/CREDITS.md', tips, logo: 'art/logo.png', theme, picture: 'art/cover.webp' (behind the menu; left out: what the game shows itself), places: [...], onNew, onContinue, hasContinue, onQuit, onPause, onResume,
//     player, progress});   (13 Dec, standard v4: player = createPlayer() from ./player.mjs sets the language and scales every
//     text size by the console's Text size; progress = createProgress() from ./progress.mjs adds an Awards tile to pause)
//   kit: createControls({...}) from ./kit/controls/index.mjs: the shared button card and its settings in pause (14 Dec)
//   every frame:  if (shell.frame(dt)) { render the menu scene or nothing; return; }   else play, reading shell.input
//
// What it guarantees, by construction (each was a gate fault in some game):
//  - a menu action may open, replace or close menus: navigation never reads a menu after its action ran (lampwright);
//  - saves: versioned key + backup of the last good save, any unparsable or wrong-typed value falls back to the backup,
//    then to the defaults field by field; storage full or read-only never throws into the game;
//  - text is never under 2.1 mm on the device (shell.font clamps every size: 21 px at 720, 19 px at 640x480);
//  - sound: at most MAX_VOICES at once (oldest effect stolen), no stacked copies of one sound inside 35 ms;
//  - START pauses and resumes, the screen going off pauses and saves, quit saves first.

// 25 Dec 2026: ONE MENU FOR EVERY GAME. A game says WHAT its menus hold (the same calls as before: titleMenu, pauseItems, settings, sh.open({title, items}));
// how they look and move is shell/one-look.mjs, the same screens as BLACKLINE, the console's own menu and Android TV. The title has the places Play, Online (a game
// that plays online), the game's own (places: [{id, icon, label, menu: sh => ({title, items})}]) and Settings, at the left, along the bottom on an upright phone, over the
// game's own picture (what it shows at the title, or picture: 'art/cover.webp'). Everything over a paused game is a form. A chooses, B goes back, START pauses.
// Drawn only when something on it changed. A menu with its own draw(x, m, sh) still draws itself on the same layer. Words: strings.mjs.
import {drawPillBar} from './brand/splash.mjs';
import {t, setLanguage} from './strings.mjs';
import {drawBadge, rr} from './menu-icons.mjs';
import {createLook, FONT as LOOK_FONT} from './one-look.mjs';
import {replaysPlace} from './replay-screen.mjs';   // (the one design: every menu below is drawn with it)
import {familyOf, glyph as glyphFor} from './input.mjs';
import {faceKeys, hand, handIs, handSig, padSpots, clear as clearOf} from './hand.mjs';   // (what the person is using, and where a page's on-screen buttons stand)
import {createOnline} from './online.mjs';
import {createPlayer} from './player.mjs';
import {createEasy, hasSave} from './easy.mjs';
import {cardTurns, turn, inTurns} from './turns.mjs';
cardTurns();   // (the loading card gets its turn between two files: turns.mjs)
import {SHELL} from './brand/tokens.mjs';
export {t};

const MAX_VOICES = 24;
const KEYS = {A: ['Enter'], B: [' '], X: ['s'], Y: ['r'], SELECT: ['c'], START: ['Escape'], L: ['x'],   // i18n-ok
  UP: ['PageUp', 'ArrowUp', 'w'], DOWN: ['PageDown', 'ArrowDown'], LEFT: ['ArrowLeft', 'a'], RIGHT: ['ArrowRight', 'd']};   // i18n-ok
// the purple theme (design tokens, tools/design-tokens/design-tokens.json "shell"): text and muted on ink, gold highlights; a game's own theme still wins
const DEF_THEME = {font: '"DejaVu Sans", Verdana, sans-serif', ...SHELL};   // i18n-ok

// ---------------------------------------------------------------- readable text
// The phase-3 readability check's bar is 2.0 mm; 2.1 keeps a margin. Ultra 720 px over 71.8 mm, R36S 640 over 71.1 mm.
export function minTextPx(W = window.innerWidth, H = window.innerHeight) {
  if (W <= 640 && H <= 480) return 19;
  return Math.max(21, Math.round(21 * Math.min(W, H) / 720));
}

// ---------------------------------------------------------------- saves
function sameShape(def, v) {
  if (def === null || def === undefined) return v;
  if (Array.isArray(def)) return Array.isArray(v) ? v : def;
  if (typeof def === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return def;
    const out = {...v};
    for (const k of Object.keys(def)) out[k] = sameShape(def[k], v[k]);
    return out;
  }
  if (typeof def === 'number') return typeof v === 'number' && Number.isFinite(v) ? v : def;
  return typeof v === typeof def ? v : def;
}

// flat: true, for a game that had a save of its own under this key before it had the shell (25 Dec 2026): it is written back the way the game always wrote it, its own fields at the top, with ours in one more
// (_r36), so the version that is out can still open it. Without it the shell's own shape: {v, at, data}.
export function createSave({key, version = 1, defaults = () => ({}), migrate = {}, flat = false}) {
  const read = k => {
    try {
      const raw = localStorage.getItem(k); if (!raw) return null;
      const w = JSON.parse(raw); if (!w || typeof w !== 'object') return null;
      const own = w._r36; delete w._r36;   // (a flat save: the game's own fields as they are, a v or a data of its own too)
      const wv = own ? own.v : w.v; let v = Number.isInteger(+wv) && +wv > 0 ? +wv : 1, d = !own && w.data && typeof w.data === 'object' && !(flat && !('at' in w)) ? w.data : w;   // an older unwrapped save is its own data; a damaged version counts as 1 (v: -1e200 hung the loop below)
      while (v < version) { const f = migrate[v]; if (f) d = f(d) || d; v++; }
      return d;
    } catch (e) { return null; }
  };
  let data = null, from = 'defaults';
  for (const k of [key, key + '-bak']) { const d = read(k); if (d) { data = d; from = k; break; } }
  data = sameShape(defaults(), data || {});
  // nobody has played here yet: only what a new save holds, a setting or a volume at most
  const bare = d => JSON.stringify({...d, settings: 0, mix: 0});
  const S = {
    data, from, ok: true,
    get blank() { try { return bare(S.data) === bare(sameShape(defaults(), {})); } catch (e) { return false; } },
    write() {
      try {
        const prev = localStorage.getItem(key);
        if (prev) { try { const p = JSON.parse(prev); let was = p.data; if (p._r36) { delete p._r36; was = p; } if (JSON.stringify(was) !== JSON.stringify(S.data)) localStorage.setItem(key + '-bak', prev); } catch (e) { /* never back up a broken save */ } }   // (the same again is no copy: it would push out the last one that was different)
        localStorage.setItem(key, JSON.stringify(flat ? {...S.data, _r36: {v: version, at: Date.now()}} : {v: version, at: Date.now(), data: S.data}));
        S.ok = true;
      } catch (e) { S.ok = false; }       // storage full or read-only: play on, say so in the pause menu
      return S.ok;
    },
    reset() { S.data = defaults(); S.write(); return S.data; }, key,
  };
  return S;
}

// cloud saves (16 Dec 2026, every game on the shell, no game code): the account's copy of this game's save through
// kit/modules/r36state cloud (window.r36cloud) or, without that module, the runtime's door (window.ultraCloud, ultra_account.mjs
// cloudApi) directly. ask(): the account's copy is asked for as the game starts to load. title(): it is taken when it is newer than this console's (the runtime keeps the versions), only while the title is up, never in play; it goes through
// createSave again, so an older save version migrates. title(), pause() and quit then send what changed, and the batched stats.
// WHAT A PERSON PLAYED IS NEVER REPLACED (26 Dec 2026: two sessions begun before the copy was here were only left in '-bak'). The save as it was last sent or taken is remembered by its sum in '<key>-synced', over a power off too. A save that is not
// that one goes up, on the version from before, so the site sees a clash and keeps both; one that is takes the newer copy and sends nothing. What a game changes by itself before its first title does not count.
// A SAVE NOBODY HAS PLAYED ON IS NOT SENT (28 Dec 2026: a console's first start without Wi-Fi, one setting changed, and its empty save won over the account's). Settings and volumes alone are no progress; once this console was in step, starting again counts like anything else.
// No door, no token, offline: nothing changes, nothing waits, nothing throws.
export function createCloudSync({save, key = save.key, id, saveOpts = {}, win = typeof window === 'undefined' ? globalThis : window, onAdopt = () => {}, screen = () => 'title'}) {
  const door = () => { try { if (win.r36cloud && win.r36cloud.flush) return win.r36cloud; const u = win.ultraCloud; if (!u || typeof u.save !== 'function') return null;
    return {friends: {list: () => Promise.resolve(u.friends && u.friends()).catch(() => null), invite: (f, g, r) => Promise.resolve(u.invite && u.invite(f, g, r)).catch(() => ({local: 'error'})), rooms: () => Promise.resolve(u.rooms && u.rooms()).catch(() => null), clear: i => Promise.resolve(u.clearRoom && u.clearRoom(i)).catch(() => false)},
      load: g => Promise.resolve(u.load(g)).catch(() => null), save: (g, d) => u.save(g, d), playing: g => u.playing && u.playing(g), flush: () => Promise.resolve(u.flush && u.flush()).catch(() => 0)}; } catch (e) { return null; } };
  // the save that was taken goes into the very objects the game holds, a part it keeps by its own name (its options, its garage) too
  const pour = (a, b) => { if (Array.isArray(a)) { a.length = 0; for (const v of b) a.push(v); return; } for (const k of Object.keys(a)) if (!(k in b)) delete a[k]; for (const k of Object.keys(b)) { const x = a[k], y = b[k]; if (x && y && typeof x === 'object' && typeof y === 'object' && Array.isArray(x) === Array.isArray(y)) pour(x, y); else a[k] = y; } };
  const MARK = key + '-synced', get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, sum = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0; return s.length + '-' + h.toString(16); };
  // a save's own part and its time, in both shapes: the shell's {v, at, data}, and a flat one (createSave flat: the game's fields at the top, v and at in _r36)
  const core = w => { if (w._r36) { const {_r36, ...d} = w; return {d, at: +_r36.at || 0}; } return {d: w.data && typeof w.data === 'object' ? w.data : w, at: +w.at || 0}; };
  const now = () => JSON.stringify(save.data), same = s => { still = s; own = 'no'; try { localStorage.setItem(MARK, sum(s)); } catch (e) {} };
  // own: does the save here hold something of the person's that the account was never given? yes, no, or '?' (from before this was written down: the answer about the copy says)
  let own = 'no', wroteAt = 0, still = null, asked = null, missed = false, over = false, stepped = false; try { stepped = win.ultraCloud.version(id) > 0; } catch (e) {}
  try { const w = JSON.parse(get(key) || 'null'), m = get(MARK); if (w && typeof w === 'object') { const c = core(w), had = JSON.stringify(c.d); wroteAt = c.at; own = m ? (m === sum(had) ? 'no' : 'yes') : had === JSON.stringify(sameShape(saveOpts.defaults ? saveOpts.defaults() : {}, {})) ? 'no' : '?'; if (own !== 'no' && save.blank && !stepped) own = 'no'; } } catch (e) {}
  const changed = () => own === 'yes' || (still !== null && now() !== still);
  const C = {
    playing(g) { try { const d = door(); return d && d.playing ? d.playing(g) : null; } catch (e) { return null; } },
    /** what changed goes to the account. all: also when nothing did. A promise when the answer is still to come, else null */
    push(all = false) { try { const d = door(); if (!d) return null; const s = now(); if (!all && own === 'no' && s === still) { d.flush(); return null; }
      save.write(); if (save.blank && !stepped) { d.flush(); return null; } stepped = true; const raw = get(key), r = raw ? d.save(id, raw) : null, ok = x => { if (x && x.queued) same(s); return x; }; d.flush(); const p = r && (r.told || (r.then && r)); if (p) return Promise.resolve(p).then(ok).catch(() => null); ok(r); return r; } catch (e) { return null; } },
    ask() { try { const d = door(); if (d && !asked && !changed()) asked = Promise.resolve(d.load(id)).catch(() => null); } catch (e) {} return asked; },
    title() { try { const d = door(); if (!d) return Promise.resolve(false); C.playing(null);
      if (still === null) { still = now(); if (own === 'no') same(still); }
      if (changed() || over) { C.push(); return Promise.resolve(false); }
      if (missed) { missed = false; asked = null; }
      return C.ask().then(r => { if (over) return false; if (screen() !== 'title') { missed = true; d.flush(); return false; } over = true;
        let w = null; try { w = JSON.parse(r.data); } catch (e) {} if (!w || typeof w !== 'object' || !(w._r36 || w.data && typeof w.data === 'object') || changed()) { C.push(); return false; }
        if (own === '?' && (r.last === 0 || wroteAt > core(w).at)) { C.push(); return false; }
        const prev = get(key); if (prev) localStorage.setItem(key + '-bak', prev); localStorage.setItem(key, r.data);
        const fresh = createSave(Object.assign({}, saveOpts, {key})).data; pour(save.data, fresh);
        stepped = true; same(now()); C.push(true); try { onAdopt(r); } catch (e) {} return true; }).catch(() => false); } catch (e) { return Promise.resolve(false); } } };
  C.friends = () => { const d = door(); return d && d.friends ? d.friends : null; };
  /** invites waiting for this console (title only): [{id, from, game, room, url}]; [] with no door */
  C.invites = () => { try { const f = C.friends(); return f ? Promise.resolve(f.rooms()).then(r => r || []).catch(() => []) : Promise.resolve([]); } catch (e) { return Promise.resolve([]); } };
  C.id = id;
  return C;
}

// ---------------------------------------------------------------- pad input
export function createInput() {
  let fam = window.ULTRA ? 'ultra' : 'keyboard'; hand();   // it listens from here on, so the very first key or finger counts
  const held = Object.create(null), pressed = Object.create(null);
  const norm = k => k.length === 1 ? k.toLowerCase() : k;
  const listeners = [];
  window.addEventListener('keydown', e => {
    const k = norm(e.key);
    if (k.startsWith('Arrow') || k === ' ' || k.startsWith('Page')) e.preventDefault?.();   // i18n-ok
    if (e.repeat) { if (I.menu && /^(Arrow|Page)/.test(k)) pressed[k] = true; return; }   // (held: on through a long list)
    held[k] = true; pressed[k] = true; if (!window.ULTRA) I.family = e.isTrusted === false || e.__r36 ? (hand() === 'touch' ? 'touch' : I.family) : 'keyboard';   /* (a key a page made up is its own on-screen button, not somebody at a keyboard) */
    for (const f of listeners) f(k);
  });
  window.addEventListener('keyup', e => { held[norm(e.key)] = false; });
  // in a browser a pad's buttons become the same presses (A 0, B 1, START 9, D-pad 12-15, left stick); the console's
  // runtime already turns its pad into keys, so this stays off there
  const padPrev = {}; let stickPrev = '', stickAt = 0;
  const press = k => { pressed[k] = true; for (const f of listeners) f(k); };
  const I = {
    held, keys: KEYS, menu: false,
    // whose names the hints use: what was pressed last. A finger on the glass counts without any button, so a laptop with a touch screen changes to A with the first touch and back to Enter with the next key
    get family() { return hand() === 'touch' ? 'touch' : fam === 'touch' ? 'keyboard' : fam; }, set family(v) { fam = v; },
    poll() {
      if (window.ULTRA) {   // (a game on kit/controls has the full pad: the left stick moves through menus too, with a repeat)
        const p = navigator.getGamepads && navigator.getGamepads()[0]; if (!p || !p.full) return;
        const x = p.axes[0] || 0, y = p.axes[1] || 0, ax = Math.abs(x), ay = Math.abs(y), on = stickPrev ? 0.35 : 0.55, d = Math.max(ax, ay) < on ? '' : ax > ay ? (x > 0 ? 'ArrowRight' : 'ArrowLeft') : (y > 0 ? 'ArrowDown' : 'ArrowUp'), n = performance.now();   // i18n-ok
        if (d && (d !== stickPrev || n > stickAt)) { stickAt = n + (d !== stickPrev ? 380 : 140); if (I.menu) press(d); } stickPrev = d; return; }
      if (!navigator.getGamepads) return;
      for (const pad of navigator.getGamepads()) { if (!pad) continue;
        const map = {0: 'Enter', 1: ' ', 9: 'Escape', 8: 'c', 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight'};   // i18n-ok
        for (const [b, k] of Object.entries(map)) { const on = !!(pad.buttons[b] && pad.buttons[b].pressed), id = pad.index + ':' + b;
          if (on && !padPrev[id]) { press(k); I.family = familyOf(pad.id); if (!/R36 Games pad/.test(pad.id)) handIs('pad'); } padPrev[id] = on; }
        const x = pad.axes[0] || 0, y = pad.axes[1] || 0, dir = Math.abs(x) > 0.6 ? (x > 0 ? 'ArrowRight' : 'ArrowLeft') : Math.abs(y) > 0.6 ? (y > 0 ? 'ArrowDown' : 'ArrowUp') : '';   // i18n-ok
        if (dir && dir !== stickPrev) { press(dir); I.family = familyOf(pad.id); if (!/R36 Games pad/.test(pad.id)) handIs('pad'); } stickPrev = dir; } },
    press, onKey(f) { listeners.push(f); },
    /** a button by pad name (A B X Y L SELECT START UP DOWN LEFT RIGHT) or a raw key: true once per press */
    took(b) { let v = false; for (const k of KEYS[b] || [b]) if (pressed[k]) { pressed[k] = false; v = true; } return v; },
    down(b) { return (KEYS[b] || [b]).some(k => held[k]); },
    clear() { for (const k in pressed) pressed[k] = false; },
    /** left stick (and D-pad) x, right stick or up/down y: -1..1, up positive. Dead zone from the runtime's Settings. */
    stick() {
      let x = (I.down('RIGHT') ? 1 : 0) - (I.down('LEFT') ? 1 : 0), y = (I.down('UP') ? 1 : 0) - (I.down('DOWN') ? 1 : 0);
      let dz = 0.1; try { const c = window.ultraSettings?.get('controls'); if (c && c.deadzone != null) dz = Math.max(0.02, Math.min(0.5, c.deadzone > 1 ? c.deadzone / 100 : c.deadzone)); } catch (e) {}
      const pads = navigator.getGamepads ? navigator.getGamepads() : null, pad = pads && (pads[0] || pads[1]);
      if (pad) {
        const sx = pad.axes[0] || 0, sy = (window.ULTRA ? (pad.buttons[7] ? pad.buttons[7].value : 0) - (pad.buttons[6] ? pad.buttons[6].value : 0) : 0) - (pad.axes[1] || 0);   // (7 and 6 are up and down on a console only; on a pad at a computer they are the triggers, 26 Dec)
        if (Math.abs(sx) > dz) x = Math.max(-1, Math.min(1, sx / 0.9));
        if (Math.abs(sy) > dz) y = Math.max(-1, Math.min(1, sy / 0.9));
      }
      return {x, y};
    },
  };
  return I;
}

// ---------------------------------------------------------------- audio mixer
// Buses: music, amb, sfx, voice into one master and one compressor. The runtime already applies the player's master,
// music and effects volumes to every source; these are the game's own mix, shown in the game's Settings > Sound.
export function createMixer(sounds = {}, vol = {}) {
  const M = {ctx: null, buf: {}, bytes: {}, last: {}, loops: {}, want: {}, live: [], sounds,
    vol: Object.assign({music: 0.8, amb: 0.8, sfx: 1, voice: 1}, vol), bus: {}, ducked: false};
  /** The sound made ready while the game loads (browsers only), and shown to nobody until the first press: M.ctx and M.bus stay empty, as games test them to know that sound has begun.
      20 Dec 2026: made at the press, it held the first Play for 33 to 62 ms, and now and then for 240 to 275. Tried in Edge on a PC, at PC and phone size; real phones and Safari are untested.
      If it cannot be made early, M.start makes it at the press, as it always did. */
  let ready = null, freed = false;
  const build = () => {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    const c = new AC(), bus = {}, comp = c.createDynamicsCompressor(); comp.connect(c.destination);
    const master = c.createGain(); master.gain.value = 0.9; master.connect(comp);
    for (const b of ['music', 'amb', 'sfx', 'voice']) { const g = bus[b] = c.createGain(); g.connect(master); }
    return {c, bus, comp, master};
  };
  M.make = () => {
    if (ready || M.ctx) return;
    try { ready = build(); } catch (e) { ready = null; }
    if (!ready) return;
    // a browser that lets this page play at once would run it all through the title: held until the first press
    // (marked: the site's player neither wakes a sound held like this nor asks for a tap on its account)
    const c = ready.c; c.r36Held = true; const hold = () => { if (!M.ctx && c.state === 'running') { const p = c.suspend(); if (p && p.catch) p.catch(() => {}); } };
    if (c.addEventListener) c.addEventListener('statechange', hold); hold();
  };
  /** started, but the browser has not let it play yet */
  M.waiting = () => !!M.ctx && !freed;
  /** At a press. Asked again at the next one until it has played once, then left alone: a page that mutes a game holds its sound itself. */
  M.start = () => {
    if (!M.ctx) {
      if (ready && ready.c.state === 'closed') ready = null;
      const early = !!ready, r = ready || build(); ready = null; if (!r) return;
      r.c.r36Held = false; M.ctx = r.c; M.bus = r.bus; M.comp = r.comp; M.master = r.master;
      for (const b in M.bus) M.bus[b].gain.value = M.vol[b];
      const c = M.ctx, see = () => { if (c.state === 'running') freed = true; };
      // (held by us a moment ago, it can still say running)
      if (c.addEventListener) c.addEventListener('statechange', see); if (!early) see();
      for (const k in M.bytes) M.decode(k);
      // asked for before this press: begun now if it is unpacked already, else by M.decode the moment it is
      for (const s in M.want) { const w = M.want[s]; if (w && M.buf[w.name]) M.loop(s, w.name, w.bus, w.fade); }
    }
    const c = M.ctx; if (!freed && c.resume) { const p = c.resume(); if (p && p.then) p.then(() => { if (c.state === 'running') freed = true; }, () => {}); }
  };
  /** give the mixer a sound's bytes (an ArrayBuffer of a WAV); decoded once the context exists */
  M.add = (name, bytes) => { if (!bytes) return; M.bytes[name] = bytes; if (M.ctx) M.decode(name); };
  M.decode = k => {
    const b = M.bytes[k]; if (!b || M.buf[k]) return;
    const done = d => { if (M.buf[k]) return; M.buf[k] = d; for (const s in M.want) if (M.want[s] && M.want[s].name === k) { const w = M.want[s]; M.want[s] = null; M.loop(s, k, w.bus, w.fade); } };
    try { const p = M.ctx.decodeAudioData(b.slice(0), done, () => {}); if (p && p.then) p.then(done).catch(() => {}); } catch (e) { /* a bad file stays silent */ }
  };
  M.level = name => (M.sounds[name] && M.sounds[name][1]) ?? 1;
  M.play = (name, rate = 1, vol = 1, bus = 'sfx') => {
    const c = M.ctx, b = M.buf[name]; if (!c || !b) return null;
    const t = c.currentTime;
    if (M.last[name] && t - M.last[name] < 0.035) return null;
    M.last[name] = t;
    M.live = M.live.filter(v => v.end > t);
    if (M.live.length >= MAX_VOICES) { const old = M.live.shift(); try { old.s.stop(); } catch (e) {} }
    const s = c.createBufferSource(); s.buffer = b; s.playbackRate.value = rate;
    const g = c.createGain(); g.gain.value = M.level(name) * vol;
    s.connect(g); g.connect(M.bus[bus] || M.bus.sfx); s.start();
    M.live.push({s, end: t + b.duration / rate});
    return s;
  };
  /** Asked for before the first press, it is remembered (the last word for a slot counts, and no name takes it back) and M.start begins it.
      24 Dec 2026: it was dropped, so a title that asked once stayed silent until something asked again. */
  M.loop = (slot, name, bus = 'music', fade = 1.2) => {
    const c = M.ctx; if (!c) { M.want[slot] = name ? {name, bus, fade} : null; return; }
    const cur = M.loops[slot];
    if (cur && cur.name === name) return;
    M.want[slot] = name && !M.buf[name] ? {name, bus, fade} : null;
    const t = c.currentTime;
    if (cur) { cur.g.gain.cancelScheduledValues?.(t); cur.g.gain.setValueAtTime(cur.g.gain.value, t); cur.g.gain.linearRampToValueAtTime(0, t + fade); const s = cur.s; setTimeout(() => { try { s.stop(); } catch (e) {} }, fade * 1000 + 100); M.loops[slot] = null; }
    if (!name || !M.buf[name]) return;
    const s = c.createBufferSource(); s.buffer = M.buf[name]; s.loop = true;
    const g = c.createGain(); g.gain.value = 0; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(M.level(name), t + fade);
    s.connect(g); g.connect(M.bus[bus] || M.bus.music); s.start();
    M.loops[slot] = {name, s, g};
  };
  M.music = (name, fade = 1.6) => M.loop('music', name, 'music', fade);
  M.ambience = (name, fade = 1.6) => M.loop('amb', name, 'amb', fade);
  M.setVol = (bus, v) => { M.vol[bus] = v; M.apply(); };
  M.apply = () => {
    const c = M.ctx; if (!c) return; const t = c.currentTime;
    for (const b in M.bus) { const g = M.bus[b], v = M.vol[b] * (M.ducked && b !== 'voice' ? 0.3 : 1); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(v, t + 0.25); }
  };
  M.duck = on => { if (M.ducked === !!on) return; M.ducked = !!on; M.apply(); };
  return M;
}

// ---------------------------------------------------------------- credits from credits/CREDITS.md
// Tables become one line per licence with the authors under it (the full list stays in the file); headings and
// paragraphs come through as written.
export function creditsFromMarkdown(md, title) {
  const out = title ? [title] : [], byLic = new Map();
  let cols = null;
  const flush = () => { for (const [lic, who] of byLic) { out.push({h: 'Assets (' + lic + ')'}); out.push([...who].join(', ')); } byLic.clear(); };
  for (const line of String(md).split('\n')) {
    const l = line.trim();
    if (l.startsWith('|')) {
      const cells = l.slice(1, l.endsWith('|') ? -1 : undefined).split('|').map(c => c.trim());
      if (cells.every(c => /^:?-+:?$/.test(c))) continue;
      if (!cols) { cols = cells.map(c => c.toLowerCase()); continue; }
      const get = n => { const i = cols.findIndex(c => c.startsWith(n)); return i >= 0 ? cells[i] : ''; };
      const lic = (get('licen') || 'see file').replace(/`/g, ''), who = (get('author') || get('made by') || get('asset')).replace(/`/g, '');
      if (!byLic.has(lic)) byLic.set(lic, new Set());
      // own work is credited to the game, never to a person's name (no private names in a shipped game)
      if (who && !/^own/i.test(lic)) byLic.get(lic).add(who); else if (/^own/i.test(lic)) byLic.get(lic).add(t('ui.credits.own'));
      continue;
    }
    cols = null;
    if (!l) continue;
    if (l.startsWith('#')) { flush(); const h = l.replace(/^#+\s*/, ''); if (!/^credits$/i.test(h)) out.push({h}); continue; }
    flush(); out.push(l.replace(/[*_`]/g, ''));
  }
  flush();
  out.push(t('ui.credits.where'));
  return out;
}

// ---------------------------------------------------------------- the shell
// (a game has no update code: the console looks, loads and asks, at its own menu. 25 Dec 2026)

// warm-start (15 Dec, standard item warm-start: no frame over 50 ms in the first 5 s of play). Behind the loading card:
// upload every texture, compile every program, then draw the scene once offscreen (a small render target when THREE is
// given, else the canvas under the card) so first-use buffer and texture uploads are done before play. L: the shared
// loader (its prewarm counts in the load bar). Returns {ms, textures}.
// 24 Dec 2026: three builds one set of programs for the screen and another for a picture a game draws into. The hidden drawing asked only for the second, so the
// screen's own was never drawn before play. It is drawn first now (three's isXRRenderTarget marks a picture as the screen's kind, as kit/place does). screenOnly:
// the game draws into no picture of its own, so the second set is not built at all; the shell cannot see that by itself, so a game says it: three: {..., screenOnly: true}.
export async function warmScene(r, scene, cam, {loader: L = null, THREE = null, size = 64, screenOnly = false} = {}) {
  const t = performance.now(); let n = 0;
  if (!r || !scene) return {ms: 0, textures: 0};
  if (L && L.prewarm) await L.prewarm(r, scene, cam);
  else {
    try { if (r.initTexture) scene.traverse(ob => { for (const m of ob.material ? [].concat(ob.material) : []) for (const k in m) { const v = m[k]; if (v && v.isTexture && !v.__ultraUp) { v.__ultraUp = 1; r.initTexture(v); n++; } } }); } catch (e) {}
    try { if (r.compileAsync) await r.compileAsync(scene, cam); else if (r.compile) r.compile(scene, cam); } catch (e) { try { r.compile && r.compile(scene, cam); } catch (e2) {} }
  }
  if (cam && r.render) {
    const prev = r.getRenderTarget ? r.getRenderTarget() : null, RT = THREE && THREE.WebGLRenderTarget;
    if (RT && r.setRenderTarget) for (const screen of screenOnly ? [true] : [true, false]) {
      const rt = new RT(size, size); if (screen) { rt.isXRRenderTarget = true; if (rt.texture) rt.texture.colorSpace = r.outputColorSpace; }
      try { r.setRenderTarget(rt); r.render(scene, cam); } catch (e) {}
      try { r.setRenderTarget(prev); } catch (e) {} rt.dispose();
    } else try { r.render(scene, cam); } catch (e) {}
  }
  return {ms: Math.round(performance.now() - t), textures: n};
}

export function createShell(o) {
  const T = Object.assign({}, DEF_THEME, o.theme || {});
  const input = o.input || createInput();
  const save = createSave(Object.assign({key: (o.id || 'game') + '-save'}, o.save || {}));
  const CS = createCloudSync({save, onAdopt: () => { const m = save.data.mix; if (m && audio.setVol) for (const b in m) audio.setVol(b, m[b]); }, id: String((globalThis.location && location.pathname) || '').split('/').filter(Boolean)[0] || o.id || 'game', saveOpts: o.save || {}, screen: () => sh.screen}); CS.ask();   // (cloud saves: title and pause, below)
  const audio = o.audio || createMixer(o.sounds || {}, save.data.mix || {});
  if (save.data.mix) Object.assign(audio.vol, save.data.mix);
  input.onKey(() => audio.start());
  // in a browser the sound is made while the game still loads; on the console, where it opens the sound card, at the first press as before
  if (!window.ULTRA && audio.make) {
    setTimeout(() => audio.make(), 0);
    // a finger going down is not leave to play sound, lifting it is
    for (const n of ['pointerup', 'touchend', 'click']) window.addEventListener(n, () => { if (audio.waiting()) audio.start(); }, {capture: true, passive: true});
  }
  const ULTRA = !!window.ULTRA;
  // the player's settings (kid mode, language, text size, colour vision, motion) come with the shell: every game reads them from
  // sh.player, in the languages of `langs`. A game that made its own player with no languages gets them too (25 Dec 2026: createPlayer() beside langs: ['en', 'es'] stayed English)
  const PL = o.player || createPlayer({langs: o.langs || ['en'], first: o.lang || ''}); try { window.ultraPlayer = PL; } catch (e) {}
  if (o.player && o.langs && PL.speaks) PL.speaks(o.langs, o.lang || '');
  if (PL && PL.lang) setLanguage(PL.lang);
  if (PL && PL.on) PL.on(p => { setLanguage(p.lang); sh.refresh(); });
  // the game's own old "motion" row is gone (motion: true) and somebody had set it to less: that choice goes over to the one switch, never back to full by itself
  const carryMotion = () => { const v = (save.data.settings || {}).motion; if (!o.motion || !PL || !PL.carryCalm || (o.settings || []).some(r => r.id === 'motion')) return;
    if (v === false || typeof v === 'number' && v < 1 || /^(reduced|less|low|off|none)$/i.test(v)) PL.carryCalm(() => { if (save.data.settings) delete save.data.settings.motion; save.write(); }); };
  carryMotion();
  // A game of the kids type (made for small children) starts with Easy on, old save or new: nobody is hurt by it there, and an Easy run is on no list (25 Dec 2026).
  // THE EASY WAY (kit/easy, 25 Dec 2026): createShell({easy: true}) or easy: {help, saves: [the keys of a save the game keeps itself]}. One for every game: on for a new save, off for an old one,
  // one row on the title, and the game reads shell.easy.on. It asks nothing about who plays or on what: not the Kids switch (which only hides), not the model of the console.
  const EZ = o.easy ? createEasy({id: o.id || 'game', who: () => PL && PL.easy, ...(o.easy === true ? {} : o.easy), fresh: o.easy.fresh ?? (() => !!(o.kit && o.kit.type === 'kids') || save.from === 'defaults' && !hasSave(o.easy.saves || []))}) : null;
  if (EZ && PL && PL.on) PL.on(() => EZ.refresh());   // (the player's own default, chosen on their page in Settings, may change while the game is open)
  // An Easy run is on no board, whatever the game sends (25 Dec 2026: "Score 0 Best 0"). Awards stay the player's
  if (EZ && o.progress && typeof o.progress.submit === 'function') { const send = o.progress.submit.bind(o.progress); o.progress.submit = (...x) => EZ.on ? null : send(...x); }
  if (EZ && o.kit) { const up = () => { o.kit.upIsUp = o.kit.keepsHeld = EZ.on; }; up(); EZ.onChange(up); }
  const sh = {
    T, input, save, audio, player: PL, easy: EZ, shake: v => PL && PL.shake ? PL.shake(v) : v, progress: o.progress || null, menu: null, stack: [], screen: 'loading', u: 1, W: 0, H: 0, minPx: 21,
    get data() { return save.data; },
    turn: () => turn(), inTurns: w => inTurns(w),   // (in the game's own loading, between two pieces of work: the loading card gets a picture when one is due. turns.mjs)
  };
  sh.cloud = () => CS;

  // ---- layers ----
  sh.layer = (id, hidden = true) => {
    const c = document.createElement('canvas'); c.id = id; c.setAttribute('data-ultra-layer', id);
    document.body.appendChild(c); c.hidden = hidden; return c;
  };
  sh.place = (c, w, h, css) => { c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); c.setAttribute('style', 'position:fixed;' + css + `width:${c.width}px;height:${c.height}px;pointer-events:none;`); };
  // where the website's own Back stands over the game on a phone held level (its page is ours, so it can be asked), in this window's points. Hidden or beside the picture: null
  const siteBack = () => { if (ULTRA) return null; try { const P = window.parent; if (!P || P === window) return null; const b = P.document.querySelector('#pad .b[data-b=BACK]'), f = window.frameElement; if (!b || !f) return null; const q = b.getBoundingClientRect(), r = f.getBoundingClientRect(), k = window.innerWidth / (r.width || 1), y = (q.top - r.top) * k; return q.width > 0 && y < window.innerHeight ? {x: (q.left - r.left) * k, y, w: q.width * k, h: q.height * k} : null; } catch (e) { return null; } };
  let backWas = '', looks = 0; const around = () => { if (ULTRA || !sh.menu || looks++ % 6) return; if (ownSize && (window.innerWidth !== sh.W || window.innerHeight !== sh.H)) return sh.resize(); const b = JSON.stringify(siteBack()); if (b !== backWas) { backWas = b; if (UI.shown) UI.redraw(); } };   // (Back comes a moment after the menu does; and a size told late is read here)
  // the shared screens; their page is the layer #shell-menu, which the console's sticks and the website look for. Hidden, a layer keeps no screen-sized picture
  const SND = {move: () => audio.play('tick', 1.2, 0.5) || audio.play('ui-move'), act: () => audio.play('click', 1) || audio.play('ui-ok')};
  const UI = createLook({id: 'shell-menu', keys: false, back: o.picture || 'scene', family: () => input.family, text: () => (PL && PL.text) || 1, calm: () => !!PL && PL.motion === false, sound: k => { if (SND[k]) SND[k](); },
    screen: () => [sh.W, sh.H], room: () => { const r = sh.room(); return r.w < sh.W || r.h < sh.H ? r : null; }, list: 620, taken: siteBack});
  sh.look = UI; const L = UI.canvas, hideL = () => { if (paneled) { paneled = false; UI.panel(null); } UI.hide(); if (!L.hidden) { L.hidden = true; L.width = L.height = 1; } sig = drawn = ''; cur = null; };
  let ownSize = true; sh.resize = (W0, H0) => { const W = W0 ?? window.innerWidth, H = H0 ?? window.innerHeight; ownSize = W0 === undefined;
    sh.W = W; sh.H = H; sh.u = Math.min(W, H) / 720; sh.minPx = minTextPx(W, H);
    sig = drawn = ''; stirred = performance.now(); if (UI.shown) UI.redraw();
  };
  /** a canvas font at `px` (written for a 720-high screen), never under the readable floor */
  sh.font = (px, weight = 700) => `${weight} ${sh.px(px)}px ${T.font}`;
  sh.px = px => Math.max(sh.minPx, Math.round(px * sh.u * ((PL && PL.text) || 1)));
  sh.round = (x, X, Y, w, h, r) => { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); };
  sh.wrap = (x, text, maxW) => {
    const out = [];
    for (const part of String(text).split('\n')) { let line = '';   // (a new line in the words is a new line on the screen)
      for (const w of part.split(' ')) { const t = line ? line + ' ' + w : w; if (x.measureText(t).width > maxW && line) { out.push(line.trimEnd()); line = w; } else line = t; }
      if (line) out.push(line); }
    return out;
  };
  window.addEventListener('resize', () => sh.resize());

  // ---- menus: a stack; open() pushes, replace() swaps the top, back() pops, close() clears ----
  // m: {kind: 'list' (default) | 'loading' | custom, title, sub, body: [str | {h} | {kv: [a, b]} | {t, c}],
  //     items: [{label, sub, right, disabled, act}], sel, back: fn | false, footer, draw(x, m, shell), keys(m, shell)}
  // on the title a menu is a page beside the places; form: true (a question, a refusal) lays it over the page. Over a game every menu is a form
  let sig = '', gen = 0, drawn = '', cur = null, at = -1, chose = null, opening = '', fresh = 0;
  // (20 Dec, found by Quoll: opened during play, a menu starts with no presses waiting, as pause() does: an old B closed it, an old A took its first item)
  sh.open = m => { if (sh.menu) sh.stack.push(sh.menu); else { input.clear(); o.kit?.flush?.(); } if (opening && !m.place) m.place = opening; opening = ''; sh.menu = sh.norm(m); gen++; sig = ''; return sh.menu; };
  // A GAME THAT CANNOT START (26 Dec 2026): one card for every game, and B, A and START leave it. The error goes to the log only. sh.failed(error) from the game's own catch; a game that still writes its own card
  // while it loads (sh.replace with words and nothing to press: "Could not launch" and the raw error, where no button did anything) gets this one
  sh.failed = e => { console.error('could not start: ' + (e && (e.stack || e.message) || e)); const leave = () => { if (window.ultraLeave) window.ultraLeave(); else if (ULTRA) location.href = '/'; else sh.quit(); };
    playSig(false); sh.screen = 'failed'; sh.stack.length = 0; input.clear(); sh.menu = failMenu = sh.norm({title: t('noStart'), back: leave, items: [{icon: 'back', label: t('back'), act: leave}]}); gen++; sig = ''; draw();
    const beat = () => { if (sh.menu !== failMenu) return; sh.frame(1 / 30); if (sh.menu === failMenu) sh.draw(); requestAnimationFrame(beat); }; requestAnimationFrame(beat); return sh.menu; };   // (its own beat: a game's loop asks for no buttons before it has loaded)
  let failMenu = null;
  sh.replace = m => { if (sh.screen === 'loading' && m !== loadMenu && !(m.items || []).length && m.back === undefined) return sh.failed([m.title, ...(m.body || [])].map(l => l && l.t || l).join(': ')); sh.menu = sh.norm(m); gen++; sig = ''; return sh.menu; };
  sh.close = () => { sh.menu = null; sh.stack.length = 0; gen++; sig = ''; hideL(); };
  sh.back = () => {
    const m = sh.menu; if (!m) return;
    if (typeof m.back === 'function') { m.back(); return; }
    if (m.back === false) return;
    sh.menu = sh.stack.pop() || null; gen++; sig = '';
    if (!sh.menu) { hideL(); if (sh.screen === 'pause') sh.resume(); }
  };
  sh.norm = m => { m.sel = Math.max(0, Math.min((m.items || []).length - 1, m.sel || 0)); if (m.items && m.items[m.sel]?.disabled) { const i = m.items.findIndex(i => !i.disabled); if (i >= 0) m.sel = i; } return m; };
  sh.refresh = () => { sig = ''; fresh++; };

  // ---- a menu with its own drawing keeps the plain way through its items; the shared screens move by themselves ----
  const ownDraw = m => m.kind === 'loading' || !!m.draw;
  // The website's player looks at the shell to know when its touch buttons must step aside, and presses a row itself when a finger is on it. The shared screens take
  // fingers and swipes themselves, so it is given a stand-in: every item stands where it stands, and each look is a new menu, which is how the player knows that its own
  // press is too late (else a finger counts twice). A menu that draws itself is shown as it is. (25 Dec 2026, found by Wakeburn: the stick lay over "Player" on a phone)
  if (!ULTRA) { const FAR = [-1e6, -1e6, 0, 0]; window.__R36sh = new Proxy(sh, {get(s, k) { const m = s[k]; if (k !== 'menu' || !m || ownDraw(m)) return m;
    const at = UI.spots, l = m.items && m.items.length ? m.items : [{label: m.title || o.title || 'R36'}]; return {title: m.title, kind: 'list', back: m.back, home: m.home, place: m.place, items: l, _rows: l.map((it, i) => at['i' + i] || FAR), get sel() { return m.sel; }, set sel(i) { m.sel = i; }}; }}); }   // i18n-ok
  function menuKeys() {
    const m = sh.menu; if (!m) return;
    const g = gen, items = m.items || [], n = items.length;
    if (m.keys && m.keys(m, sh) === true) return;
    if (gen !== g || sh.menu !== m) return;                      // its own keys changed the menu: done this frame
    if (!ownDraw(m)) { lookKeys(m, g); return; }
    const up = input.took('UP'), down = input.took('DOWN');
    if (n && (up || down)) { let i = m.sel; for (let k = 0; k < n; k++) { i = (i + (up ? n - 1 : 1)) % n; if (!items[i].disabled || m.kind === 'pick') break; } m.sel = i; SND.move(); }
    if (input.took('A')) { if (n) press(m.sel, true); return; }    // the action may have changed or closed the menu
    if (input.took('B') || (input.took('START') && m === pauseMenu && sh.stack.length === 0)) { sh.back(); return; }
    input.took('START');                                          // START does nothing else inside a menu
  }

  /** the largest part of the screen that no button of the page covers (20 Dec 2026: on a phone the page's buttons may stand over the game). Anywhere else this is the whole screen */
  sh.room = () => { const q = input.family === 'touch' || hand() === 'touch' ? padSpots(sh.W, sh.H) : null; return q ? clearOf(sh.W, sh.H, q) : {x: 0, y: 0, w: sh.W, h: sh.H}; };

  // ---- the menus on the shared screens: what m holds becomes rows ----
  const home = () => { const r = sh.stack[0] || sh.menu; return sh.screen === 'title' && r && r.home ? r : null; };
  const placeOf = () => { for (const m of [sh.menu, ...sh.stack.slice().reverse()]) if (m && m.place) return m.place; return 'play'; };
  const has = (h, id) => h.items.some(i => i.place === id), words = v => typeof v === 'function' ? v() : v;
  // REPLAYS: a game hands over {shelf, play, line} (replay-screen.mjs) and has the place every game has it at, after its own places and before Settings
  const theirs = [...(o.places || []), ...(o.replays ? [replaysPlace(sh, o.replays)] : [])];
  // six places are the most a phone's bottom bar takes: Play, Online, Settings and Player, and two of the game's (Replays is one of them). A seventh is not shown on a phone, and the maker is told when the game starts, so the check stops it
  if (theirs.length > 2) console.error('[shell] ' + (4 + theirs.length) + ' places, six are the most: ' + theirs.slice(2).map(p => p.id).join(', ') + ' cannot stand on a phone. Put it inside another place.');
  const placesOf = h => [{id: 'play', icon: 'play', label: t('play')}, ...(has(h, 'online') ? [{id: 'online', icon: 'online', label: t('online'), dot: invites.length > 0}] : []),
    ...theirs.slice(0, sh.H > sh.W && !ULTRA ? 2 : 9).map(p => ({id: p.id, icon: p.icon || p.id, label: words(p.label)})), ...(has(h, 'settings') ? [{id: 'settings', icon: 'settings', label: t('settings')}] : []), ...(has(h, 'player') ? [{id: 'player', icon: 'account', label: t('player')}] : [])];
  /** another place: everything open is left its own way first (a room is left, settings are kept) */
  sh.goPlace = id => goPlace(id);
  function goPlace(id) { const h = home(); if (!h) return; for (let i = 0; i < 24 && sh.menu !== h && sh.menu; i++) sh.back(); if (sh.menu !== h) { sig = drawn = ''; return; }
    side = UI.focus === 'places'; const own = theirs.find(p => p.id === id), l = h.items.filter(i => i.place === id);
    if (own) sh.open(Object.defineProperties({place: id}, Object.getOwnPropertyDescriptors(own.menu(sh)))); /* (as it is, with its getters: a list that changes while it is open, 26 Dec) */ else if (l.length === 1) { opening = id; l[0].act(l[0]); opening = ''; } else if (l.length) sh.open({title: t(id), place: id, get items() { return h.items.filter(i => i.place === id); }});
    sig = drawn = ''; }
  const TITLEWORD = /^(title|title screen|título|pantalla de título)$/i;   // i18n-ok (one word for the way back everywhere, whatever a game calls it: Main menu)
  /** item i of the open menu is pressed */
  function press(i, loud) { const m = sh.menu, it = m && m.items && m.items[i]; if (!it) return; m.sel = at = i; audio.start();
    if (it.disabled) { if (m.pick) m.pick(it); else audio.play('block', 1.4, 0.5); return; } if (!it.act) { if (m.pick) m.pick(it); return; } if (loud) SND.act(); it.act(it); }
  const turn = (i, d) => { const m = sh.menu, it = m && m.items && m.items[i]; if (!it || it.disabled) return; m.sel = at = i; audio.start(); if (it.turn) it.turn(d); else it.act?.(it); };
  // a picture an item draws itself (a friend's face, a wave), made once
  const made = new Map(); const picOf = it => { const k = [it.label, it.color, sh.u].join('|'); let c = made.get(k); if (!c) { if (made.size > 60) made.clear(); c = document.createElement('canvas'); c.width = 320; c.height = 200; const x = c.getContext('2d'); x.fillStyle = it.color || '#36245c'; x.fillRect(0, 0, 320, 200); try { it.draw(x, 160, 100, 170, sh); } catch (e) {} made.set(k, c); } return c; };
  const GO = /^(play|resume|go|start)$/;
  function rowsOf(m, page) { const rows = [], body = [], said = (m.items || []).some(i => i.sub || i.right != null); const told = (m.body || []).some(p => p && p.kv); let main = (m.items || []).some(i => i.main) ? null : false, n = 0;   // (told: a result, its choices are buttons. said: one row says more than its name: then all of them stand as rows, in one line down the left)
    // a pause and a result (a form over the game that holds the way back to the main menu): all their choices are buttons with the words in the middle, and the first one, what most people press next, is the purple one
    const plain = i => !i.turn && !i.choices && !i.dots && !i.image && !i.draw && i.right == null && i.pct == null, step = !page && !sh.stack.length && !m.form && (m.items || []).some(i => i.icon === 'home' || TITLEWORD.test(i.label) || i.label === t('mainMenu')) && m.items.every(plain);
    const line = (l, s) => l.push({kind: 'text', id: 't' + n++, label: s});
    for (const p of m.body || []) { if (p && p.h) body.push({kind: 'head', id: 't' + n++, label: p.h}); else if (p && p.kv) body.push({id: 't' + n++, label: p.kv[0], right: p.kv[1], info: true, rightColour: p.c}); else if (p) line(body, typeof p === 'string' ? p : p.t); }
    if (page && m.sub) line(rows, m.sub); if (!m.after) rows.push(...body);   // (after: the choices first, what there is to read under them, the way back last)
    (m.items || []).forEach((it, i) => { if (m.after && it.icon === 'back') rows.push(...body.splice(0)); if ((m.home && (it.place || it.aside)) || (it.icon === 'quit' && !leaves)) return; const act = () => press(i), r = {id: 'i' + i, label: TITLEWORD.test(it.label) ? t('mainMenu') : it.label, does: it.does, off: (it.disabled && m.kind !== 'pick') || undefined};
      if (it.dots) rows.push({...r, value: it.right ?? '', dots: it.dots, dot: it.dot, grid: it.grid, bare: it.bare, turn: d => turn(i, d), pick: (n, now) => { m.sel = at = i; audio.start(); it.pick?.(n, now); }, act});   // (colours: {dots: [0xrrggbb], dot: the chosen one, pick: (i, now) => {}, turn: d => {}})
      else if (it.choices || it.turn) rows.push({...r, sub: it.sub, value: it.right ?? '', turn: d => turn(i, d), ...(it.turn && it.act && it.act !== it.turn ? {act} : {})});   // (a row that turns and also starts something: left and right turn it, A does it. 26 Dec: "2 players")
      else if (it.flat && (it.image || it.draw)) rows.push({...r, sub: it.sub, image: it.image || picOf(it), act});   // (flat: a line of the list with its picture at the left)
      else if (it.image || it.draw) rows.push({...r, kind: 'tile', sub: it.sub, image: it.image || picOf(it), act});
      else if (!main && !it.disabled && (step || it.sub == null) && (it.main ?? (main === false && (step || (m.kind === 'tiles' && GO.test(it.icon || '')))))) { main = true; rows.push({...r, kind: 'main', sub: it.sub, act}); }
      else if (step || ((m.kind === 'tiles' || told) && !page && !said)) rows.push({...r, kind: 'button', sub: it.sub, act});
      else rows.push({...r, sub: it.sub, icon: it.mark, pct: it.pct, grey: it.grey, right: it.right, rightColour: it.rightColor, button: it.button, lock: it.disabled || undefined, act}); });
    if (m.after) rows.push(...body); if (m.footer) line(rows, m.footer); return rows; }
  const leaves = ULTRA || window.parent !== window;   // (a game open by itself in a browser has nowhere to quit to)
  // the game's name over the places: one line, or two smaller ones
  const nameOf = () => { const h = home(); return String((h && h.title) || o.title || ''); };
  const logo = (x, S) => { const w = S.side - 32, face = px => { x.font = `700 ${px}px ${LOOK_FONT}`; }, name = nameOf(); let px = S.kind === 'wide' ? 30 : 27; face(px); while (px > 21 && x.measureText(name).width > w) face(--px); x.fillStyle = '#faf8ff'; x.textAlign = 'left'; x.textBaseline = 'middle';
    let l = [name]; if (x.measureText(name).width > w) { px = 20; face(px); const q = sh.wrap(x, name, w); l = q.length > 2 ? [q[0], q.slice(1).join(' ')] : q; } l.forEach((s, i) => { let c = s; while (c.length > 1 && x.measureText(c).width > w) c = c.slice(0, -1); x.fillText(c === s ? s : c.slice(0, -1).trimEnd() + '\u2026', 18, S.titleY + (i - (l.length - 1) / 2) * px * 1.15); }); };
  // the pictures an online screen draws over its rows (the code, who is here): drawn as before, in the box it has now
  const headIn = (m, x, w, u) => { const W = sh.W; sh.W = w; try { return m.head(x, 0, sh) || 0; } finally { sh.W = W; } };
  let side = false, wasPlaces = '', paneled = false, scratch = null, draws = 0, sent = 0;
  function put(m) { const h = home(), page = !!h && !m.form, news = m !== cur, P = h ? placesOf(h) : [], pl = h ? placeOf() : '', ps = JSON.stringify(P);
    if (!UI.shown || ps !== wasPlaces || (h && UI.place !== pl)) { wasPlaces = ps; UI.show({places: P, place: pl, logo, logoKey: nameOf, onPlace: goPlace, onBack: () => { if (home() && placeOf() !== 'play') { goPlace('play'); draw(); } }, ...(h ? {} : {page: {rows: []}})}); drawn = ''; }
    const S = UI.size, p = {title: m.home ? (S.bar ? nameOf() : t('play')) : m.title || '', rows: rowsOf(m, page), text: page ? '' : m.sub || ''};
    if (m.head) { scratch = scratch || document.createElement('canvas').getContext('2d'); const w = (page ? S.cw : Math.min(S.kind === 'handheld' ? 480 : 440, S.W - 32) - 40) * S.u, tall = headIn(m, scratch, w); if (tall > 1) { p.hole = tall / S.u + 8; p.artKey = (m.sig ? m.sig() : '') + '|' + fresh; p.art = (x, b, S1) => { x.save(); x.translate(b.x, b.y + 4); x.scale(1 / S1.u, 1 / S1.u); headIn(m, x, b.w * S1.u); x.restore(); }; } }
    for (const k of ['hole', 'over', 'art', 'artKey', 'foot', 'roomy', 'button', 'tabs', 'tab', 'onTab', 'search', 'wide']) if (m[k] !== undefined && p[k] === undefined) p[k] = m[k];   // (what else a page of the shared screens can hold)
    const key = JSON.stringify([page, m.back !== false, p], (k, v) => v && v.getContext ? '#' + k : v), want = 'i' + m.sel, row = (news || m.sel !== at) && p.rows.some(r => r.id === want && !r.off) ? want : undefined;
    if (key !== drawn || row !== undefined || news) { drawn = key; at = m.sel; cur = m;
      if (m.back !== false && !m.home && !(page && m.place && sh.stack.length === 1)) p.onBack = () => sh.back();
      if (page) { if (paneled) UI.panel(null); paneled = false; UI.page(p, {row, fresh: news, focus: news && !side ? 'content' : undefined}); side = false; } else { paneled = true; UI.panel(p, {row, fresh: news}); }
      chose = UI.chosen; if (o.titleLow && m.home) { const f = UI.free; if (f) sh.titleAt = {from: f.y, to: f.y + f.h, foot: f.y + f.h, mid: f.x + f.w / 2}; } } }
  // the row the shared screens have chosen is the menu's own sel (games, tests and behaviour QA read it there)
  const follow = m => { const c = UI.chosen; if (c === chose) return; chose = c; if (c && /^i\d+$/.test(c)) m.sel = at = +c.slice(1); };
  const PRESS = [['UP', 'up'], ['DOWN', 'down'], ['LEFT', 'left'], ['RIGHT', 'right'], ['A', 'a'], ['B', 'b'], ['L', 'l']];   // i18n-ok
  function lookKeys(m, g) { if (m !== cur || m.sel !== at || !UI.shown) put(m); follow(m);
    for (const [b, k] of PRESS) { if (!input.took(b)) continue;
      if (k === 'a' && UI.focus === 'content' && UI.chosen !== 'i' + m.sel && (m.items || [])[m.sel] && m.home) press(m.sel, true);   // (chosen by the game or a test, and it stands in another place)
      else { UI.key(k); if (sh.menu === m) follow(m); }
      if (gen !== g || sh.menu !== m) return; }                   // the press may have changed or closed the menu
    if (input.took('START')) { if (m === failMenu) sh.back(); else if (m === pauseMenu && sh.screen === 'pause' && !sh.stack.length) sh.resume(); else if (!ULTRA && input.family === 'keyboard') { UI.key('b'); if (sh.menu === m) follow(m); } } }   // (Esc on a keyboard is START in play and, as the line at the foot says, Back in a menu)

  // the prompt bar of a menu that draws itself: what A and B do here, with the player's own pad's labels
  const badgeR = () => Math.max(sh.px(20) * 0.75, (sh.minPx + 1) / 1.1);   // (a badge's letter is 1.1 r tall: never under the readable floor)
  function drawPrompts(x, m) {
    if (m.prompts === false || m.kind === 'loading') return; const u = sh.u, W = sh.W, H = sh.H, f = input.family === 'touch' ? 'ultra' : input.family, r = badgeR();
    const parts = [['A', m.aWord || t('choose')]]; if (m.back !== false) parts.push(['B', t('back')]);
    x.font = sh.font(20); let w = 0; const ws = parts.map(([b, word]) => { const lab = glyphFor(b, f); const bw = lab.length > 2 ? r * (0.9 + lab.length * 0.42) : 2 * r; const tw2 = x.measureText(word).width; w += bw + 10 * u + tw2 + 30 * u; return [lab, bw, word, tw2]; });
    let px = (W - w + 30 * u) / 2; const y = H - 34 * u;
    x.fillStyle = 'rgba(0,0,0,0.45)'; rr(x, px - 16 * u, y - r - 8 * u, w + 2 * u, 2 * r + 16 * u, r + 8 * u); x.fill();
    m._prompts = []; const marks = parts.map(q => q[0]); let pi = 0;   // (where each one is drawn, so a finger can press it)
    for (const [lab, bw, word, tw2] of ws) { m._prompts.push([marks[pi++], px - 15 * u, y - 34 * u, bw + 10 * u + tw2 + 30 * u, 68 * u]); drawBadge(x, lab, px + bw / 2, y, r, f, T.font); px += bw + 10 * u;
      x.fillStyle = '#ffffff'; x.font = sh.font(20); x.textAlign = 'left'; x.textBaseline = 'middle'; x.fillText(word, px, y); px += tw2 + 30 * u; }
  }

  function drawLoading(x, m) {
    if (globalThis.__ultraCard) { globalThis.__ultraCard(x, L.width, L.height, {title: o.title || '', tip: m.tip || '', shown: Math.min(1, m.progress || 0), sec: performance.now() / 1000}); return; }   // (the runtime draws the one loading card: ultra_loader.mjs)
    const u = sh.u, W = L.width, H = L.height;
    const g = x.createRadialGradient(W / 2, H * 0.42, 10, W / 2, H * 0.42, W * 0.7); g.addColorStop(0, T.loadGlow || T.bg); g.addColorStop(1, T.bg);
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    if (sh.logo) { const lw = Math.min(W * 0.8, 520 * u), lh = lw * sh.logo.height / sh.logo.width; x.drawImage(sh.logo, (W - lw) / 2, H * 0.3 - lh / 2, lw, lh); }
    else { x.font = sh.font(52); x.fillStyle = T.title; x.fillText(o.title || '', W / 2, H * 0.3); }
    const bw = Math.min(W * 0.6, 380 * u), bx = (W - bw) / 2, by = H * 0.6;
    drawPillBar(x, W / 2 - 122 * u, by, 244 * u, m.progress || 0);   // (the one loader: the pills, 18 Dec 2026)
    x.font = sh.font(20, 400); x.fillStyle = T.dim;
    sh.wrap(x, m.tip || '', Math.min(W - 40 * u, 560 * u)).forEach((l, i) => x.fillText(l, W / 2, by + 44 * u + i * sh.px(17) * 1.3));
  }

  function draw() {
    const m = sh.menu;
    if (!m) { hideL(); return; }
    // looked at again twice a second, so words a menu works out itself (a count, a time) stay right; the picture is sent only when they changed
    const now = performance.now(), own = ownDraw(m), s = [gen, m.sel, m.scroll || 0, (m.progress || 0).toFixed(2), Math.floor(now / 500), own && m.animate ? Math.floor(now / 50) : 0, input.family + handSig(), m.sig ? m.sig() : ''].join('|');
    if (own) { drawOwn(m, s); return; }
    if (s !== sig) { sig = s; if (wasOwn) { wasOwn = false; hideL(); sig = s; } put(m); }
    if (UI.waiting) UI.now();
    if (UI.draws !== draws) { draws = UI.draws; sent = stirred = now; } else if (ULTRA && now - sent > 4500) UI.again();   // (a still menu on a console: one small picture now and then, or its watch takes the quiet for a fault)
  }
  let wasOwn = false; sh.ownLayer = () => L;
  function drawOwn(m, s) { if (!wasOwn) { hideL(); wasOwn = true; } if (s === sig) return; sig = s; if (m.bare && m.bare()) { if (!L.hidden) { L.hidden = true; L.width = L.height = 1; } return; }   // (a replay with nothing over it: no layer at all)
    if (L.hidden || L.width !== Math.max(1, Math.round(sh.W)) || L.height !== Math.max(1, Math.round(sh.H))) sh.place(L, sh.W, sh.H, 'left:0px;top:0px;z-index:40;');
    L.hidden = false; const x = L.getContext('2d'); x.setTransform?.(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, L.width, L.height); x.textBaseline = 'middle';
    if (m.kind === 'loading') drawLoading(x, m); else m.draw(x, m, sh);
    drawPrompts(x, m);
    if (toastMsg && performance.now() < toastUntil) { x.font = sh.font(22); x.textAlign = 'center'; x.fillStyle = T.ink; x.fillText(toastMsg, L.width / 2, L.height - sh.px(70)); }
  }
  // a short note on whatever menu is up; during play nothing shows
  let toastMsg = '', toastUntil = 0;
  sh.toast = (msg, ms = 2500) => { toastMsg = msg; toastUntil = performance.now() + ms; if (sh.menu) UI.say(msg, ms); sig = ''; setTimeout(() => { sig = ''; }, ms + 50); };

  // ---- a menu that draws itself: a finger on a picture, or on the A or B words along the bottom, presses it (the shared screens take a finger and the mouse themselves) ----
  if (!ULTRA) { let on = null;
    const at = e => { const m = sh.menu; if (!m || m.ownTouch || !ownDraw(m) || L.hidden || (e.pointerType !== 'touch' && e.pointerType !== 'pen')) return null; const b = L.getBoundingClientRect(), side = document.documentElement.classList.contains('turned');   // (turned: the whole picture is drawn a quarter round)
      const px = (side ? (e.clientY - b.top) / b.height : (e.clientX - b.left) / b.width) * L.width, py = (side ? (b.right - e.clientX) / b.width : (e.clientY - b.top) / b.height) * L.height;
      const cell = (m._cells || []).findIndex(r => px >= r[0] && px < r[0] + r[2] && py >= r[1] && py < r[1] + r[3]); if (cell >= 0) return {m, k: 'A', sel: cell};
      if (m.draw && m.prompts === false) return {m, k: 'A'};   // (the big code: any tap closes it)
      const q = (m._prompts || []).find(r => (r[0] === 'B' || m.draw) && px >= r[1] && px <= r[1] + r[3] && py >= r[2] && py <= r[2] + r[4]); return q ? {m, k: q[0]} : null; };
    window.addEventListener('pointerdown', e => { on = at(e); }, true);
    window.addEventListener('pointerup', e => { const h = on && at(e); if (h && h.m === on.m && h.k === on.k && h.sel === on.sel) { if (h.sel >= 0) h.m.sel = h.sel; const k = KEYS[h.k]; input.press(Array.isArray(k) ? k[0] : k); } on = null; }, true);
    window.addEventListener('pointercancel', () => { on = null; }, true); }

  // ---- loading screen ----
  sh.logo = null;
  if (o.logo) { const img = new Image(); img.onload = () => { sh.logo = img; sig = ''; }; img.src = o.logo; }
  const tips = o.tips || [];
  const loadMenu = {kind: 'loading', progress: 0, tip: tips.length ? tips[Math.floor(Math.random() * tips.length)] : '', back: false};
  // standard v5: the shared loader (ultra-load.mjs, the game's entry) owns the load screen when it is there; this one is
  // the fallback for a game not yet lifted
  const LD = window.ultraLoader || null; sh.loader = LD;
  sh.loading = p => { if (sh.screen !== 'loading') return; if (LD) { LD.report(p); return; } loadMenu.progress = p; if (sh.menu !== loadMenu) { sh.menu = loadMenu; gen++; } draw(); };
  const playSig = on => { if (LD) { LD.done(); LD.playing(on); } try { window.ultraPower?.idle(!on); } catch (e) {} };   // (title and pause: the runtime drops the clocks to idle; play puts the game's power plan back)   // (title or play ends the load screen; play raises #ultra-playing)

  // ---- credits ----
  // the game's own list if it has one, then always the whole of credits/CREDITS.md (14 Dec: a game that forgot to name the file showed nothing)
  const own = Array.isArray(o.credits) ? o.credits : null, file = {credits: 'credits/CREDITS.md'};   // i18n-ok
  sh.credits = own || [o.title || ''];
  try { fetch(typeof o.credits === 'string' ? o.credits : file.credits).then(r => r.ok ? r.text() : '').then(t => { if (t) sh.credits = own ? [...own, ...creditsFromMarkdown(t)] : creditsFromMarkdown(t, o.title); }).catch(() => {}); } catch (e) {}

  // ---- standard screens ----
  const W2 = () => save.write();
  // ("Saved" is said when it is on the card: the console is asked, a browser has only its own word)
  const kept = () => { if (!W2()) return false; try { return !window.ultraSaveNow || window.ultraSaveNow() !== false; } catch (e) { return true; } };
  sh.saveNow = W2;
  sh.quit = () => { W2(); o.onQuit?.(); const p = CS.push(), go = () => { location.href = '/'; }; if (ULTRA) { if (p && p.then) Promise.race([p, new Promise(r => setTimeout(r, 800))]).then(go, go); else go(); } else if (window.parent !== window) { try { window.parent.postMessage({ultra: 'quit'}, '*'); } catch (e) {} sh.title(); } else sh.title(); };   // (in the web player's frame: the player closes the game)
  // warm-start: sh.warm(renderer, scene, camera) runs the game's own createShell({warm}) or warmScene, once, while the
  // loading card is up. A game that gives createShell({warm}) or ({three: {renderer, scene, camera, THREE}}) is warmed by the
  // shell itself before its first title; any game may await sh.warm(...) itself before title/play.
  // MENU FIRST (23 Dec 2026): warm only what the title shows here, and give the rest as createShell({behind: [step, step, ...]}): small functions the loader does behind the open menu
  // (ultra-load.mjs behind). Pressing Play before they are done brings the load card back for what is left. A first use in play is a stop of 50 to 280 ms on a console, so everything play needs is in one of the two.
  let warmed = null;
  sh.warm = (r, sc, cam) => warmed || (warmed = (async () => {
    const th = o.three || {}; r = r || th.renderer; sc = sc || th.scene; cam = cam || th.camera;
    const t = performance.now();
    try { if (o.warm) await o.warm(r, sc, cam, sh); else await warmScene(r, sc, cam, {loader: LD, THREE: th.THREE || window.THREE || null, screenOnly: !!th.screenOnly}); } catch (e) { console.error('[ultra-shell] warm', e); }
    const ms = Math.round(performance.now() - t); console.log('[ultra-shell] warm ' + ms + ' ms'); return ms;
  })());
  const giveBehind = () => { if (o.behind && !sh.behindGiven) { sh.behindGiven = true; const q = typeof o.behind === 'function' ? o.behind(sh) : o.behind; if (LD && LD.behind) LD.behind(q || []); else for (const f of q || []) try { while (f() === true); } catch (e) { console.error('[ultra-shell] behind', e); } } };   // (at the first title, or as play starts when there is no title: a game that stands in its first place already)
  // A game from before the places that wrote its whole title itself: its own Settings, Controls, Credits and Quit lines take their place in the shared menu, and what it left out is there all the same.
  const OLDWORD = {settings: ['settings', 'options', 'ajustes', 'opciones'], inside: ['controls', 'buttons', 'how to play', 'controles', 'botones', 'credits', 'made by', 'créditos', 'hecho por'], quit: ['quit', 'exit', 'salir']};   // i18n-ok (words looked for, never shown)
  function tidyHome(m, std) { const is = (i, k) => !i.place && !i.sub && OLDWORD[k].includes(String(i.label || '').trim().toLowerCase()), old = m.items.find(i => is(i, 'settings'));
    if (old && !m.items.some(i => i.place === 'settings')) old.place = 'settings'; for (const i of m.items) { if (is(i, 'settings') || is(i, 'inside')) i.aside = true; if (is(i, 'quit')) i.icon = 'quit'; }
    for (const i of std) if ((i.place || i.icon === 'quit') && !m.items.includes(i) && !(i.place ? m.items.some(q => q.place === i.place && !std.includes(q)) : m.items.some(q => q.icon === 'quit'))) m.items.push(i); }
  // A TITLE IS DRAWN ONLY WHEN ITS SCENE IS THERE (26 Dec 2026, a real console: a car's shadow without the car for 3 s): createShell({scene: a promise, or a function that says true when what the title shows is
  // there}). The loading card stays up until then, 20 s at most, and moves on
  let sceneThere = !o.scene, sceneAsked = null; const sceneWait = () => sceneAsked || (sceneAsked = (async () => { const end = performance.now() + 20000, up = typeof o.scene === 'function' ? null : Promise.resolve(o.scene).catch(e => console.error('[ultra-shell] scene', e));
    if (up) await Promise.race([up, new Promise(r => setTimeout(r, 20000))]); else for (;;) { let there = false; try { there = !!o.scene(); } catch (e) { console.error('[ultra-shell] scene', e); there = true; } if (there || performance.now() > end) break; await new Promise(r => setTimeout(r, 50)); } sceneThere = true; })());
  sh.title = () => {
    if (!sceneThere) { sceneWait().then(() => sh.title()); return; }
    if (!warmed && (o.warm || o.three)) { sh.warm().then(() => sh.title()); return; }   // (warm behind the card first)
    sh.close(); sh.screen = 'title'; audio.duck(false); playSig(false);
    const cont = o.hasContinue ? !!o.hasContinue() : false;
    // what the title offers: Play, the online choices when the game plays online, Settings, Quit. An item with a place stands on that place's own page, the rest on Play
    const kids = !!(PL && PL.kid), on = !kids && sh.online && sh.online.available();   // (Kids mode only hides: with it on there is no Online here, and nothing says why. 27 Dec 2026)
    const m = {kind: 'tiles', home: true, title: o.title || '', back: false, items: [
      {icon: 'play', label: t('play'), act: () => sh.play(() => cont ? o.onContinue?.() : o.onNew?.())},
      ...(on ? sh.online.tiles().map(i => Object.assign({place: 'online'}, i)) : []),   // (14 Dec: with an account the three friend tiles; without one Play now, Join a game, Start a game)
      {icon: 'settings', place: 'settings', label: t('settings'), act: () => sh.settings()},
      ...(ULTRA || on || o.progress ? [{icon: 'account', place: 'player', label: t('player'), act: () => sh.who()}] : []),
      {icon: 'quit', label: t('quit'), act: () => sh.leave()}]};
    if (invites.length && !kids && !(on && sh.online.servers)) m.items.splice(1, 0, {icon: 'friends', place: 'online', label: t('invites') + ' (' + invites.length + ')', act: () => sh.invites()});   // (friends' room invites, rooms.json)
    if (o.titleMenu) { const std = m.items.slice(); o.titleMenu(m, sh); tidyHome(m, std); }
    // the easy way: its one row, the last of the game's own (25 Dec 2026: it stood under Play, and a small child who pressed Down and A had turned it off). On at once; off asks once, On chosen. A game that placed the row itself (an item with easy: true) keeps its own
    if (EZ && !m.items.some(i => i.easy)) { const off = () => sh.open({title: t('easy'), form: true, items: [{icon: 'back', label: t('on'), act: () => sh.back()}, {icon: 'out', label: t('off'), act: () => { EZ.set(false); sh.back(); sh.refresh(); }}]}), flip = () => { if (EZ.on) return off(); EZ.set(true); sh.refresh(); };
      const q = m.items.findIndex(i => i.icon === 'quit' || i.place || i.aside); m.items.splice(q < 0 ? m.items.length : q, 0, {easy: true, label: t('easy'), get right() { return t(EZ.on ? 'on' : 'off'); }, choices: true, turn: flip, act: flip}); }
    sh.open(m); o.onTitle?.(); giveBehind();

    CS.title().then(took => { if (took) carryMotion(); if (took && sh.screen === 'title') { sh.toast?.(t('saved')); sh.title(); } });   // (cloud saves: a newer copy from another console, then this one up)
  };
  try { setInterval(() => { if (sh.screen === 'play') CS.playing(CS.id); }, 120e3).unref?.(); } catch (e) {}   // (friends: what this console is playing, every 2 minutes in play)
  // friends' invites (16 Dec, rooms.json): read on the title and every 60 s while it shows, never in play
  let invites = [], invSig = '';
  const pollInvites = () => { if (sh.screen !== 'title') return; CS.invites().then(r => { invites = r; const sg = r.map(x => x.id).join(); if (sg !== invSig && sh.screen === 'title' && !sh.stack.length) { invSig = sg; sh.title(); } else invSig = sg; }); };
  try { setInterval(pollInvites, 60e3).unref?.(); setTimeout(pollInvites, 1500); } catch (e) {}
  sh.invited = () => invites.length;
  sh.invites = () => sh.open({title: t('invites'), items: [...invites.map(v => ({label: ((v.from && v.from.name) || '?') + ': ' + v.game, act: () => sh.ask(((v.from && v.from.name) || '') + ': ' + v.game, v.room, () => {
      const f = CS.friends(); f && f.clear(v.id); invites = invites.filter(x => x !== v);
      if (v.game === CS.id && sh.online && sh.online.joinRoom) { sh.close(); sh.online.joinRoom(v.room); }
      else location.href = v.url || 'https://r36sgames.com/games/' + encodeURIComponent(v.game) + '/?room=' + v.room; }) })),
    ...(invites.length ? [{label: t('decline'), act: () => { const f = CS.friends(); for (const v of invites) f && f.clear(v.id); invites = []; sh.title(); }}] : []), {label: t('back'), act: () => sh.back()}]});
  /** a host with its 4-letter room code: pick a friend, send the invite; the site's refusal is shown once */
  sh.inviteFriend = async (code, game = CS.id) => { const f = CS.friends(); const list = f ? await f.list() : null; if (!list || !list.length) { sh.toast(t('noFriends')); return; }
    sh.open({title: t('invite'), items: [...list.map(p => ({label: p.name + (p.playing ? ' (' + p.playing + ')' : ''), act: async () => { const r = await f.invite(p.id, game, code); sh.back(); sh.toast(r && r.ok ? t('inviteSent') : (r && r.error) || t('offline')); }})), {label: t('back'), act: () => sh.back()}]}); };
  // menu first: what the game gave as createShell({behind}) and is not done yet is done now, behind the load card, before play starts
  sh.play = f => { giveBehind(); if (LD && LD.left && LD.left()) { if (sh.finishing) return; sh.finishing = true; sh.close(); sh.screen = 'loading'; input.clear(); LD.finish().then(() => { sh.finishing = false; start(f); }); return; } start(f); };
  const start = f => { CS.playing(CS.id); sh.close(); sh.screen = 'play'; audio.duck(false); input.clear(); playSig(true); f && f(); if (EZ && EZ.on && sh.screen === 'play' && o.kit && o.kit.carry) o.kit.carry('A'); };   // (Easy: a child who pressed Play has pressed once, and that is enough)
  sh.ask = (title, sub, yes) => sh.open({kind: 'tiles', form: true, title, sub, sel: 1, items: [{icon: 'yes', label: t('yes'), act: yes}, {icon: 'back', label: t('no'), act: () => sh.back()}]});
  // LEAVE THIS RUN? (25 Dec 2026): would something be lost now? The game says so itself (o.loses()), else a game that has nothing to continue from loses its run. The console's own home card asks it (ultra_system.mjs, window.__r36Loses)
  sh.loses = () => { if (sh.screen === 'title' || sh.screen === 'loading') return false; try { return o.loses ? !!o.loses() : !(o.hasContinue && o.hasContinue()); } catch (e) { return false; } };
  try { window.__r36Loses = () => sh.loses(); window.__r36Buttons = () => !o.kit ? o.controls || [] : o.kit.card ? o.kit.card(true).map(([b, what]) => [what, b]) : o.kit.cardRows().map(r => [r.text, r.b.join(' / ')]); } catch (e) {}   // (the game's buttons, for the console's home card)
  // Every pause leads back to the title, once (25 Dec 2026): Main menu, or the row the game or a server has for it (Title, Leave online, End patrol). Quit is another thing: out of the game altogether.
  // With a run that Continue brings back (hasContinue) it goes at once, else it asks once. mainMenu: false (no such row) | 'kept' (nothing is lost here: never asks)
  // (a row says it itself where a word would mislead: wayOut: true is the way back, wayOut: false is not one, such as "End the turn". 26 Dec 2026)
  const WAYOUT = /\b(title|menu|leave|abandon|end|finish|return|lobby)\b|men[uú]|t[ií]tulo|salir|dejar|terminar|abandonar/i;   // i18n-ok (words looked for, never shown)
  const isKept = () => { if (o.mainMenu === 'kept') return true; try { return o.loses ? !o.loses() : !!(o.hasContinue && o.hasContinue()); } catch (e) { return false; } };
  // LEAVING A GAME ALWAYS ASKS ONCE (25 Dec 2026: Quit stood two rows under Resume and left at once, so a small child who pressed Down and A was out of the game). The same question from the pause and from
  // the title, staying chosen: whoever only goes on pressing A stays. A game that leaves by a row of its own calls sh.leave() too; sh.quit() itself never asks
  sh.leave = () => { W2(); const paused = sh.screen === 'pause'; return sh.open({title: t('quit'), leave: true, form: true, sub: paused && !isKept() ? t('leaveRun') : '', items: [
    {icon: 'back', label: t(paused ? 'resume' : 'back'), act: () => { sh.back(); if (paused) sh.resume(); }}, {icon: 'out', label: t('quit'), act: () => { W2(); sh.quit(); }}]}); };
  const toTitle = () => { W2(); if (isKept()) return sh.title();
    sh.open({title: t('mainMenu'), form: true, sub: t('leaveRun'), items: [{icon: 'back', label: t('resume'), act: () => { sh.back(); sh.resume(); }}, {icon: 'home', label: t('mainMenu'), act: () => sh.title()}]}); };
  /** THE WORLD BEHIND A PAUSE IS A STILL PICTURE: true when nothing on the screen can have changed. The game leaves its drawing out then: if (!shell.still) renderer.render(scene, camera). The last picture stays
   *  under the menu, in a browser and on a console. False for the first half second of a pause, after every press (a setting may change the picture), and on a server, where the others go on */
  let stirred = 0; Object.defineProperty(sh, 'still', {get: () => sh.screen === 'pause' && !!sh.menu && !(sh.online && sh.online.servers && sh.online.servers.server) && performance.now() - stirred > 500});
  let pauseMenu = null;
  sh.pause = () => {
    if (sh.screen !== 'play') return;
    sh.screen = 'pause'; audio.duck(true); input.clear(); playSig(false); o.onPause?.();
    CS.push();   // (cloud saves and stats: the save and the batched counts go to the account, in the background)
    pauseMenu = {kind: 'tiles', title: t('pause'), sub: o.pauseSub ? o.pauseSub() : kept() ? t('saved') : t('noSave'), back: () => sh.resume(), items: [
      {icon: 'resume', label: t('resume'), act: () => sh.resume()},
      ...(sh.online && sh.online.pauseRows ? sh.online.pauseRows() : []), ...(o.pauseItems ? o.pauseItems(sh).map(i => Object.assign({icon: 'play'}, i)) : []), {icon: 'settings', label: t('settings'), act: () => sh.settings()},
      ...(o.kit ? [{icon: 'controls', label: t('controls'), act: () => sh.controls()}] : []),
      ...(o.progress ? [{icon: 'tick', label: t('awards'), act: () => sh.awards()}] : []),
      {icon: 'quit', label: t('quit'), act: () => sh.leave()}]};
    if (o.mainMenu !== false && !pauseMenu.items.some(i => i.icon !== 'quit' && (i.wayOut ?? WAYOUT.test(String(i.label || ''))))) pauseMenu.items.splice(-1, 0, {icon: 'home', label: t('mainMenu'), act: toTitle});
    if (!o.pauseSub && sh.online && sh.online.where) { const own = pauseMenu.sub; Object.defineProperty(pauseMenu, 'sub', {get: () => sh.online.where() || own}); }   // (who is on the server changes while this is open)
    stirred = performance.now(); sh.open(pauseMenu);
  };
  sh.resume = () => { if (sh.screen !== 'pause') return; sh.close(); sh.screen = 'play'; audio.duck(false); input.clear(); o.kit?.flush(); playSig(true); o.onResume?.(); };
  // WHO IS PLAYING (25 Dec 2026), a place of its own on the title: the picture and the name, the name other people see online, the awards. One console has one player (28 Dec 2026): no row leads to another. A child's page says so and offers nothing a
  // grown-up decides: who is a child is set in the console's settings behind the PIN, on the website in Family. A game that has none of these (no console, not online, no awards) has no such place.
  const FACES = ['#ff4d6d', '#c98a00', '#1f9d61', '#1c7ed6', '#7a3cff', '#b5488f'], faceOf = n => FACES[[...n].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % FACES.length];
  sh.who = () => { const kid = !!(PL && PL.kid), on = !kid && sh.online && sh.online.available() && sh.online.guest() ? sh.online : null; let m = null;   // (a child without an account goes on no server: no name there either)
    const name = () => { let n = ''; try { n = String((window.ultraSettings && window.ultraSettings.get('network.name')) || ''); } catch (e) {} return n || (sh.online && sh.online.state && sh.online.state.me && sh.online.state.me.profile && sh.online.state.me.profile.name) || (on ? on.name() : t('player')); };
    const other = () => { on.newName(); m.items = rows(); gen++; };
    const rows = () => { const n = name(), made = !!on && n === on.name(), c = o.progress ? o.progress.count() : null; return [
      {label: n, sub: kid ? t('childPlayer') : made ? t('nameOnlineSub') : ULTRA ? t('onConsole') : undefined, color: '#2b1c4c', flat: true, ...(made ? {act: other} : {}), draw: (x, cx, cy, s) => { x.fillStyle = faceOf(n); x.beginPath(); x.arc(cx, cy, s * .42, 0, 7); x.fill(); x.fillStyle = '#ffffff'; x.font = `700 ${Math.round(s * .44)}px Space, "Space Grotesk", "DejaVu Sans", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText([...n][0].toUpperCase(), cx, cy + s * .02); }},   // i18n-ok (a font)
      ...(on && !made ? [{label: t('nameOnline'), right: on.name(), turn: other, act: other}] : []),
      ...(c ? [{label: t('awards'), right: c.got + ' ' + t('of') + ' ' + c.of, act: () => sh.awards()}] : [])]; };
    const l = rows(); m = sh.open({title: t('player'), place: 'player', sel: l[0].act || l.length < 2 ? 0 : 1, items: l}); return m; };
  // Awards (kit/progress): every achievement, done or how far along; secret ones hidden until done; the best of each board
  sh.awards = () => { const P = o.progress, c = P.count();
    const body = [...P.list().map(a => ({kv: [a.name, a.got ? t('done') : a.goal > 1 ? a.n + ' / ' + a.goal : '-'], c: a.got ? T.title : T.dim})),
      ...(P.boards || []).map(b => { const top = P.top(b.id)[0]; return {kv: [b.name, top ? String(top.v) : '-']}; })];
    sh.open({title: t('awards'), sub: c.got + ' ' + t('of') + ' ' + c.of, body, compact: true, items: [{label: t('back'), act: () => sh.back()}]}); };
  // THE CONTROLS SCREEN. o.kit (kit/controls createControls()): one card for every game, the left hand's controls on the left and
  // the right hand's on the right, with Look, Turn speed and Change buttons under it, kept for this game by the console's Settings.
  // Without o.kit: the game's own list, as before.
  const ctlGet = () => { try { return (window.ultraSettings ? window.ultraSettings.get('controls') : JSON.parse(localStorage.getItem('ultra-controls') || '{}')) || {}; } catch (e) { return {}; } };
  const ctlSet = (k, v) => { try { if (window.ultraSettings?.setControl) window.ultraSettings.setControl(k, v); else localStorage.setItem('ultra-controls', JSON.stringify(Object.assign(ctlGet(), {[k]: v}))); } catch (e) {} };
  sh.controls = () => {
    const back = {icon: 'back', label: t('back'), act: () => sh.back()};
    if (!o.kit) { sh.open({title: t('controls'), after: true, body: (o.controls || []).map(([k, v]) => ({kv: [faceKeys(k), v]})), items: [back]}); return; }
    // (ownCard has no type: a game that keeps its own buttons, whose right stick may not be a camera, gets no Look or Turn speed rows)
    const look = !!o.kit.type && o.kit.cardRows().some(r => r.b[0] === 'RS') && o.kit.camera !== false, fly = o.kit.type === 'flight', SP = [60, 80, 100, 125, 150, 200];
    const list = () => o.kit.card ? o.kit.card().map(([b, what]) => ({kv: [what, b]})) : o.kit.cardRows().map(r => ({kv: [r.text, faceKeys(r.b.join(' / '))]}));
    const m = {title: t('controls'), after: true, items: []}, step = f => d => { f(d); fill(); gen++; };
    const fill = () => { const c = ctlGet(), i = Math.max(0, SP.findIndex(v => v >= (c.sens || 100))), flip = step(() => ctlSet('invertY', !c.invertY)), speed = step(d => ctlSet('sens', SP[Math.max(0, Math.min(SP.length - 1, i + d))])); m.body = list();
      m.items = [...(look || fly ? [{label: t(fly ? 'ui.ctl.climb' : 'ui.ctl.look'), right: t(fly ? (c.invertY ? 'ui.ctl.pushUp' : 'ui.ctl.pullBack') : c.invertY ? 'ui.ctl.flipped' : 'ui.speed.3'), turn: flip, act: () => flip(1)},
        {label: t('ui.ctl.turn'), right: t('ui.speed.' + (i + 1)), turn: speed, act: () => speed(1)}] : []),
        ...(window.ultraSettings ? [{label: t('ui.ctl.remap'), act: () => window.ultraSettings.open('remap')}] : []), back]; };
    fill(); sh.open(m); };
  sh.showCredits = () => sh.open({title: t('credits'), body: sh.credits.map(p => typeof p === 'string' ? {t: p} : p), items: [{label: t('back'), act: () => sh.back()}]});
  // Settings: the game's own rows (o.settings), the sound mix, and the console's Settings sheet.
  // A row: {id, label, sub, values: [...], names: [...]} stored in save.data.settings[id]; LEFT/RIGHT or A cycle it.
  sh.setting = id => (save.data.settings || {})[id];
  let keepT = 0;   // (a changed setting is kept a moment later, by itself: a game that ended while its Settings still stood there had lost it at the next start. Measured on an Ultra, 25 Dec 2026)
  sh.settings = () => {
    save.data.settings = save.data.settings || {};   // (a row: {id, label, sub, values, names, change; range: left and right stop at the ends; initial(): what it starts at where nothing is chosen yet})
    const S = save.data.settings, mix = save.data.mix = Object.assign({}, audio.vol, save.data.mix || {});
    // left and right change a row there and back; act (a press, a test) goes on to the next
    const row = (label, right, turn, sub) => { const f = (d, press) => { turn(d, press); rebuild(); clearTimeout(keepT); keepT = setTimeout(W2, 400); }; return {label, right, sub, choices: true, turn: f, act: () => f(1, true)}; };
    const onTitle = !!home() && !sh.stack.length;   // (a place of its own there: it needs no way out)
    const rows = () => [
      ...(o.settings || []).map(r => { const v = r.values, k = v.indexOf(S[r.id]), i = k >= 0 ? k : Math.max(0, v.indexOf(r.initial?.())); return row(r.label, (r.names || v.map(String))[i], (d, press) => { S[r.id] = v[r.range && !press ? Math.max(0, Math.min(v.length - 1, i + d)) : (i + d + v.length) % v.length]; r.change?.(S[r.id]); }, r.sub); }),
      ...['music', 'sfx', 'amb'].filter(b => !o.volumes || o.volumes.includes(b)).map(b => row({music: t('music'), sfx: t('effects'), amb: t('ambience')}[b], Math.round(mix[b] * 100) + '%', d => { mix[b] = Math.max(0, Math.min(1, Math.round(mix[b] * 10 + d) / 10)); audio.setVol(b, mix[b]); })),
      ...(o.motion && !window.ultraSettings && PL && PL.setMotion ? [row(t('motion'), t(PL.motion ? 'on' : 'off'), () => PL.setMotion(!PL.motion), t('motionSub'))] : []),   // (motion: true: the game shakes or flashes. On a console the same switch is the console's own, Settings > Accessibility: never two)
      ...(window.ultraSettings ? [{label: t('consoleSettings'), act: () => window.ultraSettings.open()}] : []),
      ...(window.r36Online && window.r36Online.open ? [{label: t('onlineHere'), sub: t('onlineHereSub'), act: () => { window.r36Online.close(); if (sh.online && sh.online.servers) sh.online.servers.leave(); rebuild(); }}] : []),   // (a grown-up's yes in this browser, r36-inner.js: closed again here, and off any server at once)
      {label: t('controls'), act: () => sh.controls()}, {label: t('credits'), act: () => sh.showCredits()},
      ...(sh.screen === 'title' && o.newOver !== false && o.hasContinue && o.hasContinue() ? [{label: t('newOver'), act: () => sh.ask(t('newOverAsk'), t('newOverGone'), () => sh.play(() => o.onNew?.()))}] : []),
      ...(onTitle ? [] : [{label: t('done'), act: () => { W2(); sh.back(); }}])];
    let m = null;
    const rebuild = () => { const sel = m ? m.sel : 0; m.items = rows(); m.sel = sel; gen++; };
    m = sh.open({title: t('settings'), ...(onTitle ? {place: 'settings'} : {}), items: rows(), back: () => { W2(); sh.menu = sh.stack.pop() || null; gen++; if (!sh.menu) hideL(); }});
  };

  // ---- movies (intros, cutscenes): sh.movie(url, {skip: true}) -> Promise<{ok, how, ms}> ----
  // On the console the runtime's window.ultraVideo plays it on the hardware H.264 decoder (software only where the device
  // has none); in a browser a <video> element over the page. While it shows, frame() returns true (hold play, draw nothing
  // new); A, B or START skips when skip is not false. Nothing able to play it: resolves {ok:false} at once and play goes on.
  let movieEnd = null, movieSkip = true;
  sh.movie = (url, mo = {}) => new Promise(done => {
    const was = sh.screen; movieSkip = mo.skip !== false; input.clear(); audio.duck(true);
    const fin = r => { if (movieEnd === null) return; movieEnd = null; sh.screen = was; input.clear(); audio.duck(false); done(r); };
    sh.screen = 'movie'; movieEnd = () => {};
    if (window.ultraVideo) { movieEnd = () => window.ultraVideo.stop(); window.ultraVideo.play(url, mo).then(fin, () => fin({ok: false, how: 'error', ms: 0})); return; }
    try {
      const v = document.createElement('video'); if (!v || typeof v.play !== 'function') throw 0;
      const t0 = performance.now(); v.src = url; v.setAttribute('style', 'position:fixed;left:0;top:0;width:100vw;height:100vh;background:#000;z-index:99;object-fit:contain;');
      const end = ok => { try { v.pause(); v.remove(); } catch (e) {} fin({ok, how: 'browser', ms: Math.round(performance.now() - t0)}); };
      movieEnd = () => end(true); v.onended = () => end(true); v.onerror = () => end(false);
      document.body.appendChild(v); const p = v.play(); p && p.catch && p.catch(() => end(false));
    } catch (e) { fin({ok: false, how: 'none', ms: 0}); }
  });
  // A GAME FOR SMALL CHILDREN STARTS BY ITSELF (26 Dec 2026: a menu of words over the driver's face, and nobody there to read it): its title, left alone for 8 s, presses its first row. Every game of the kids type;
  // another says createShell({selfStart: seconds}), and 0 turns it off. Any press begins the wait again. Not in a test (?qa), unless ?selfstart=1 asks for it
  const selfSecs = (() => { const s = o.selfStart ?? (o.kit && o.kit.type === 'kids' ? 8 : 0); try { const q = new URLSearchParams(location.search); if (q.has('qa') && q.get('selfstart') !== '1') return 0; } catch (e) {} return +s || 0; })(); let aloneAt = 0, aloneSig = '';
  const selfStart = () => { if (!selfSecs) return false; const m = sh.menu, t = performance.now(), home = sh.screen === 'title' && m && m.home && !sh.stack.length && (!UI.place || UI.place === 'play'), sig = home ? gen + '|' + m.sel + '|' + Object.values(input.held || {}).filter(Boolean).length : '';
    if (!home || sig !== aloneSig || document.hidden) { aloneSig = sig; aloneAt = t; return false; } if (t - aloneAt < selfSecs * 1000) return false; aloneAt = t; const it = m.items.find(i => !i.disabled && i.act); if (!it) return false; it.act(); return true; };
  let introAsked = false, introAt = 0, qaWas = '';
  // 14 Dec 2026 (factory-self qa/soft_lock, little-boots/last-chorus/lowtide): the shell's menus told behaviour QA nothing, so
  // a random bot moving the cursor on the title, results or pause menu for 30 s read as "inputs pressed, nothing happened".
  // Under ?uqa=1 (uqa.mjs sets window.uqa) one 'menu' event is logged when the screen, the open menu or its lit row REALLY
  // changes; a press that changes nothing logs nothing, so a menu that is truly stuck is still a soft-lock.
  const qaNote = () => {
    const q = window.uqa; if (!q || !q.on || typeof q.event !== 'function') return;
    const m = sh.menu, s = `${sh.screen}|${sh.stack.length}|${m ? (m.title || m.type || m.kind || '') : ''}|${m ? m.sel : ''}`;
    if (s === qaWas) return; qaWas = s;
    q.event('menu', {screen: sh.screen, menu: m ? String(m.title || m.type || m.kind || 'menu').slice(0, 40) : '', sel: m ? m.sel : -1, depth: sh.stack.length});
  };
  /** call every frame. Returns true while a menu has the screen (title, pause, any open menu): skip play input then. */
  sh.frame = (dt = 1 / 30) => { const r = frameOnce(dt); qaNote(); return r; };
  const frameOnce = (dt) => {
    input.menu = !!sh.menu; input.poll && input.poll(); around();
    if (sh.online) sh.online.frame();
    if (sh.screen === 'movie') { if (movieSkip && (input.took('A') || input.took('B') || input.took('START'))) movieEnd && movieEnd(); return true; }
    if (sh.screen === 'play' && !sh.menu) {
      // the controls picture when play first starts (kit/controls card.mjs): the game holds still under it, any button closes it
      if (o.kit && o.kit.intro && !window.ultraNet?.session) { if (!introAsked) { introAsked = true; o.kit.intro.start(EZ && EZ.on ? {small: true} : undefined); } if (o.kit.intro.up) { if (o.kit.intro.frame(Math.min(.1, Math.max(0, (performance.now() - introAt) / 1000 || 0)))) { introAt = performance.now(); return true; } if (!o.kit.intro.small) input.clear(); } introAt = performance.now(); }
      if (input.took('START')) { sh.pause(); draw(); return true; }
      draw(); return false;
    }
    if (window.ultraSettings?.isOpen?.()) return true;
    menuKeys(); if (selfStart()) return true; draw();
    return true;
  };
  sh.draw = draw;

  // ---- housekeeping: save on hide or quit, pause when the screen goes off, faults to the state folder ----
  window.addEventListener('pagehide', W2);
  window.addEventListener('beforeunload', W2);
  document.addEventListener?.('visibilitychange', () => { if (document.hidden) { W2(); if (sh.screen === 'play' && !sh.menu) sh.pause(); } });
  window.addEventListener('error', e => { try { localStorage.setItem((o.id || 'game') + '-fault', JSON.stringify({v: o.version, t: Date.now(), msg: String(e.message || e.error)})); } catch (x) {} });

  // online play (UX-STANDARD.md): o.online = {game, ver, maxPlayers, onStart({net, seat, isHost, players, room})}
  if (o.online) sh.online = createOnline(sh, o.online);

  sh.resize();
  sh.loading(0);
  return sh;
}
