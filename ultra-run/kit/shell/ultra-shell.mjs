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
//     credits: 'credits/CREDITS.md', tips, logo: 'art/logo.png', theme, onNew, onContinue, hasContinue, onQuit, onPause, onResume,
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

// 12 Dec 2026, UX-STANDARD.md: one menu grammar for every game. Title and pause are big icon tiles with one word
// (Play, Play with friends, Join a game, Start a game for friends, Settings, Quit); A chooses, B goes back, START pauses;
// a prompt bar shows the player's own pad's buttons; a pointing hand teaches the first three choices. Words: strings.mjs.
import {drawPillBar} from './brand/splash.mjs';
import {t, setLanguage} from './strings.mjs';
import {drawIcon, drawBadge, drawHand, ICON_COLOR, rr} from './menu-icons.mjs';
import {familyOf, glyph as glyphFor} from './input.mjs';
import {hand, handIs, handSig, padSpots, clear as clearOf} from './hand.mjs';   // (what the person is using, and where a page's on-screen buttons stand)
import {createOnline} from './online.mjs';
import {createPlayer} from './player.mjs';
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

export function createSave({key, version = 1, defaults = () => ({}), migrate = {}}) {
  const read = k => {
    try {
      const raw = localStorage.getItem(k); if (!raw) return null;
      const w = JSON.parse(raw); if (!w || typeof w !== 'object') return null;
      let v = Number.isInteger(+w.v) && +w.v > 0 ? +w.v : 1, d = w.data && typeof w.data === 'object' ? w.data : w;   // an older unwrapped save is its own data; a damaged version counts as 1 (v: -1e200 hung the loop below)
      while (v < version) { const f = migrate[v]; if (f) d = f(d) || d; v++; }
      return d;
    } catch (e) { return null; }
  };
  let data = null, from = 'defaults';
  for (const k of [key, key + '-bak']) { const d = read(k); if (d) { data = d; from = k; break; } }
  data = sameShape(defaults(), data || {});
  const S = {
    data, from, ok: true,
    write() {
      try {
        const prev = localStorage.getItem(key);
        if (prev) { try { JSON.parse(prev); localStorage.setItem(key + '-bak', prev); } catch (e) { /* never back up a broken save */ } }
        localStorage.setItem(key, JSON.stringify({v: version, at: Date.now(), data: S.data}));
        S.ok = true;
      } catch (e) { S.ok = false; }       // storage full or read-only: play on, say so in the pause menu
      return S.ok;
    },
    reset() { S.data = defaults(); S.write(); return S.data; },
  };
  return S;
}

// the same 32-bit FNV-1a as saveHash in ultra_store_client.mjs: the push names the exact save it wrote
export const saveHash = s => { let h = 0x811c9dc5; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16); };

// save sync: a game whose ultra-game.json says "saves": "sync" has its save backed up by the console's store client
// (ultra_store_client.mjs, 127.0.0.1:8083) on quit and after 5 idle minutes. The push names the save by its hash and the client
// sends it only once the runtime has that exact save on disk (else nothing). The cloud copy is taken BEFORE the page loads, by
// ultra-run.mjs (adoptNewer), so nothing here ever changes a save the game holds. Offline every call fails quietly.
// cloud saves (16 Dec 2026, every game on the shell, no game code): the account's copy of this game's save through
// kit/modules/r36state cloud (window.r36cloud) or, without that module, the runtime's door (window.ultraCloud, ultra_account.mjs
// cloudApi) directly. title(): the first time the title shows, the server copy is taken when its version is newer than this
// console's (the runtime keeps the versions), only while the title is up, never in play; it goes through createSave again, so
// an older save version migrates. title() and pause() then save to the cloud and send the batched stats. No door, no token,
// offline: nothing changes, nothing waits, nothing throws.
export function createCloudSync({save, key, id, saveOpts = {}, win = typeof window === 'undefined' ? globalThis : window, onAdopt = () => {}, screen = () => 'title'}) {
  const door = () => { try { if (win.r36cloud && win.r36cloud.flush) return win.r36cloud; const u = win.ultraCloud; if (!u || typeof u.save !== 'function') return null;
    return {friends: {list: () => Promise.resolve(u.friends && u.friends()).catch(() => null), invite: (f, g, r) => Promise.resolve(u.invite && u.invite(f, g, r)).catch(() => ({local: 'error'})), rooms: () => Promise.resolve(u.rooms && u.rooms()).catch(() => null), clear: i => Promise.resolve(u.clearRoom && u.clearRoom(i)).catch(() => false)},
      load: g => Promise.resolve(u.load(g)).catch(() => null), save: (g, d) => u.save(g, d), playing: g => u.playing && u.playing(g), flush: () => Promise.resolve(u.flush && u.flush()).catch(() => 0)}; } catch (e) { return null; } };
  let loaded = null;
  const C = {
    playing(g) { try { const d = door(); return d && d.playing ? d.playing(g) : null; } catch (e) { return null; } },
    push() { try { const d = door(); if (!d) return null; save.write(); const raw = localStorage.getItem(key); const r = raw ? d.save(id, raw) : null; d.flush(); return r; } catch (e) { return null; } },
    title() { try { const d = door(); if (!d) return Promise.resolve(false);
      if (!loaded) loaded = Promise.resolve(d.load(id)).then(r => {
        if (!r || typeof r.data !== 'string' || screen() !== 'title') return false;
        let w = null; try { w = JSON.parse(r.data); } catch (e) {} if (!w || typeof w !== 'object' || !w.data || typeof w.data !== 'object') return false;
        const prev = localStorage.getItem(key); if (prev) localStorage.setItem(key + '-bak', prev); localStorage.setItem(key, r.data);
        const fresh = createSave(Object.assign({}, saveOpts, {key})).data; for (const k of Object.keys(save.data)) delete save.data[k]; Object.assign(save.data, fresh);
        try { onAdopt(r); } catch (e) {} return true; }).catch(() => false);
      C.playing(null); return loaded.then(took => { C.push(); return took; }); } catch (e) { return Promise.resolve(false); } } };
  C.friends = () => { const d = door(); return d && d.friends ? d.friends : null; };
  /** invites waiting for this console (title only): [{id, from, game, room, url}]; [] with no door */
  C.invites = () => { try { const f = C.friends(); return f ? Promise.resolve(f.rooms()).then(r => r || []).catch(() => []) : Promise.resolve([]); } catch (e) { return Promise.resolve([]); } };
  C.id = id;
  return C;
}

export function createSaveSync({save, key, id, fetch: F = globalThis.fetch, base = 'http://127.0.0.1:8083', toast = () => {}, idleMs = 5 * 60e3, now = () => Date.now()}) {
  const q = (extra = '') => base + '/store/save-sync?id=' + encodeURIComponent(id) + '&key=' + encodeURIComponent(key) + extra;
  let last = JSON.stringify(save.data), active = now();
  const Y = {
    push() {            // write now; resolves once the client has the request (it then waits for the disk itself), false when nothing changed
      const d = JSON.stringify(save.data); if (d === last) return false; last = d;
      if (!save.write()) return false; let r = ''; try { r = localStorage.getItem(key) || ''; } catch (e) {}
      try { return F(q('&push=1&want=' + saveHash(r)), {signal: AbortSignal.timeout?.(1500)}).then(x => x.json()).then(j => { if (j && j.ok) toast(t('Save synced')); return true; }).catch(() => true); } catch (e) { return Promise.resolve(true); } },
    touch() { active = now(); },
    tick() { if (now() - active >= idleMs) { active = now(); return Y.push(); } return false; },
  };
  return Y;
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
    if (e.repeat) return;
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
        const sx = pad.axes[0] || 0, sy = (pad.buttons[7] ? pad.buttons[7].value : 0) - (pad.buttons[6] ? pad.buttons[6].value : 0) - (pad.axes[1] || 0);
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
// SELF-UPDATE (15 Dec): on the console, the store client (127.0.0.1:8083) says whether a newer signed version of this game
// is ready; the pause menu then shows one "Update ready" line. Nothing installs during play: it is queued to go on after
// quit, and picking the line saves, quits and has the game started again once the update is on.
export function selfUpdate(o, on = !!(typeof window !== 'undefined' && window.ULTRA), get = u => fetch(u).then(r => r.json())) {
  const S = 'http://127.0.0.1:8083/store/', id = encodeURIComponent(o.id || ''), su = {ready: false};
  su.check = () => (on && o.id ? get(S + 'mine?id=' + id).then(j => { su.ready = !!(j && j.update); if (su.ready) get(S + 'after-quit?id=' + id).catch(() => {}); }).catch(() => {}) : Promise.resolve());
  su.item = (label, save, quit) => su.ready ? [{icon: 'go', label, act: () => { save(); get(S + 'after-quit?id=' + id + '&relaunch=1').catch(() => {}).then(() => quit()); }}] : [];
  return su; }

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

// kid mode and the game's rating (18 Dec: 3 games failed standard/player-context on their rating alone, one cause): the
// console's one rule (games/_home/home.mjs kidSafe) decides, here in the shell, for every game. A game rated teen or mature,
// or marked "kidSafe": false, does not start in kid mode (a profile that is a kid, or Kid mode On); "kidSafe": true and
// everyone / everyone10 play. Read from ultra-game.json, or createShell({rating, kidSafe}).
export function kidLocked(meta) {
  const m = meta || {};
  if (m.kidSafe === true) return false;
  return m.kidSafe === false || /mature|teen/i.test(String(m.rating || ''));
}

export function createShell(o) {
  const T = Object.assign({}, DEF_THEME, o.theme || {});
  const input = o.input || createInput();
  const save = createSave(Object.assign({key: (o.id || 'game') + '-save'}, o.save || {}));
  const CS = createCloudSync({save, key: (o.id || 'game') + '-save', id: String((globalThis.location && location.pathname) || '').split('/').filter(Boolean)[0] || o.id || 'game', saveOpts: o.save || {}, screen: () => sh.screen});   // (cloud saves: title and pause, below)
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
  // sh.player. A game passes its own only for more languages: player: createPlayer({langs: [...]}). (14 Dec: 47 games had none)
  const PL = o.player || createPlayer({langs: o.langs || ['en'], first: o.lang || ''}); try { window.ultraPlayer = PL; } catch (e) {}
  if (PL && PL.lang) setLanguage(PL.lang);
  if (PL && PL.on) PL.on(p => { setLanguage(p.lang); sh.refresh(); });
  const sh = {
    T, input, save, audio, player: PL, shake: v => PL && PL.shake ? PL.shake(v) : v, progress: o.progress || null, menu: null, stack: [], screen: 'loading', u: 1, W: 0, H: 0, minPx: 21,
    get data() { return save.data; },
  };
  sh.cloud = () => CS;

  // ---- layers ----
  sh.layer = (id, hidden = true) => {
    const c = document.createElement('canvas'); c.id = id; c.setAttribute('data-ultra-layer', id);
    document.body.appendChild(c); c.hidden = hidden; return c;
  };
  sh.place = (c, w, h, css) => { c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); c.setAttribute('style', 'position:fixed;' + css + `width:${c.width}px;height:${c.height}px;pointer-events:none;`); };
  const L = sh.layer('shell-menu');
  // a hidden layer keeps no screen-sized picture (16 Dec: r36-gate overlay-canvas, and 2 MB a layer on a 1 GB R36S); it is placed again when shown
  const hideL = () => { L.hidden = true; if (L.width > 1 || L.height > 1) { L.width = L.height = 1; sig = ''; } };
  sh.resize = (W = window.innerWidth, H = window.innerHeight) => {
    sh.W = W; sh.H = H; sh.u = Math.min(W, H) / 720; sh.minPx = minTextPx(W, H);
    sh.place(L, W, H, 'left:0px;top:0px;'); sig = '';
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
  let sig = '', gen = 0;
  // the menu layer goes on top of the game's own layers whenever a menu opens (layers stack in DOM order)
  const raise = () => { try { if (document.body.lastChild !== L) document.body.appendChild(L); } catch (e) {} };
  // (20 Dec, found by Quoll: opened during play, a menu starts with no presses waiting, as pause() does: an old B closed it, an old A took its first item)
  sh.open = m => { if (sh.menu) sh.stack.push(sh.menu); else { raise(); input.clear(); o.kit?.flush?.(); } sh.menu = sh.norm(m); gen++; sig = ''; return sh.menu; };
  sh.replace = m => { sh.menu = sh.norm(m); gen++; sig = ''; return sh.menu; };
  sh.close = () => { sh.menu = null; sh.stack.length = 0; gen++; sig = ''; hideL(); };
  sh.back = () => {
    const m = sh.menu; if (!m) return;
    if (typeof m.back === 'function') { m.back(); return; }
    if (m.back === false) return;
    sh.menu = sh.stack.pop() || null; gen++; sig = '';
    if (!sh.menu) { hideL(); if (sh.screen === 'pause') sh.resume(); }
  };
  sh.norm = m => { m.sel = Math.max(0, Math.min((m.items || []).length - 1, m.sel || 0)); if (m.items && m.items[m.sel]?.disabled) { const i = m.items.findIndex(i => !i.disabled); if (i >= 0) m.sel = i; } return m; };
  sh.refresh = () => { sig = ''; };

  // ---- teaching: the pointing hand shows on the chosen tile until the player has chosen three times ----
  const TAUGHT = 'ultra-shell-taught'; let taught = 0; try { taught = +localStorage.getItem(TAUGHT) || 0; } catch (e) {}
  const learnt = () => { if (taught < 3) { taught++; try { localStorage.setItem(TAUGHT, String(taught)); } catch (e) {} } };
  sh.teaching = () => taught < 3;
  const cols = m => m.cols || (m.items.length <= 3 ? m.items.length : m.items.length === 4 ? 2 : 3);

  function menuKeys() {
    const m = sh.menu; if (!m) return;
    const g = gen, items = m.items || [], n = items.length;
    if (m.keys && m.keys(m, sh) === true) return;
    if (gen !== g || sh.menu !== m) return;                      // its own keys changed the menu: done this frame
    if (m.kind === 'tiles' && n) {                               // a grid: the D-pad moves in two directions
      const c = cols(m), mv = (dx, dy) => { let i = m.sel; const r = Math.floor(i / c), q = i % c;
        if (dx) i = r * c + Math.max(0, Math.min(c - 1, q + dx)); if (dy) i = Math.max(0, Math.min(n - 1, i + dy * c)); if (i >= n) i = n - 1;
        if (i !== m.sel) { m.sel = i; audio.play('tick', 1.2, 0.5) || audio.play('ui-move'); } };
      if (input.took('LEFT')) mv(-1, 0); if (input.took('RIGHT')) mv(1, 0); if (input.took('UP')) mv(0, -1); if (input.took('DOWN')) mv(0, 1); }
    const up = m.kind === 'tiles' ? false : input.took('UP'), down = m.kind === 'tiles' ? false : input.took('DOWN');
    if (n && (up || down)) {
      let i = m.sel; for (let k = 0; k < n; k++) { i = (i + (up ? n - 1 : 1)) % n; if (!items[i].disabled || m.kind === 'pick') break; }
      m.sel = i; audio.play('tick', 1.2, 0.5) || audio.play('ui-move');
    }
    const it = items[m.sel];
    if (it && it.choices && (input.took('LEFT') || input.took('RIGHT'))) { it.act?.(); return; }
    if (input.took('A')) {
      if (it && !it.disabled && it.act) { learnt(); audio.play('click', 1) || audio.play('ui-ok'); it.act(it); }
      else if (it && m.pick) { m.pick(it); }
      else if (it) audio.play('block', 1.4, 0.5);
      return;                                                     // the action may have changed or closed the menu
    }
    if (input.took('B') || (input.took('START') && sh.screen === 'pause' && sh.stack.length === 0)) {
      if (sh.screen === 'pause' && sh.stack.length === 0 && m === pauseMenu) { sh.resume(); return; }
      sh.back(); return;
    }
    input.took('START');                                          // START does nothing else inside a menu
  }

  // ON A PHONE THE PAGE'S BUTTONS STAND OVER THE GAME (20 Dec 2026): every list, tile and hint is drawn in the largest part of the screen that no button covers. Anywhere else this is the whole screen
  let BX = null; const whole = () => ({x: 0, y: 0, w: L.width, h: L.height}), room = () => BX || whole(); sh.room = () => { const q = input.family === 'touch' || hand() === 'touch' ? padSpots(L.width, L.height) : null; return q ? clearOf(L.width, L.height, q) : whole(); };
  function drawList(x, m) {
    const u = sh.u, {w: W, h: H} = room();
    if (m.shade !== false && !BX) { x.fillStyle = T.shade; x.fillRect(0, 0, W, H); }   // (in a part of the screen, the whole of it is shaded already)
    const pw = Math.min(W - 32 * u, 620 * u), px = (W - pw) / 2;
    let y = 64 * u;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    if (m.title) { x.font = sh.font(32); x.fillStyle = T.title; x.fillText(m.title, W / 2, y); y += sh.px(32) * 0.9 + 18 * u; }
    if (m.sub) { x.font = sh.font(18, 400); x.fillStyle = T.dim; for (const l of sh.wrap(x, m.sub, pw - 30 * u)) { x.fillText(l, W / 2, y); y += sh.px(18) * 1.25; } y += 8 * u; }
    const items = m.items || [], ih = Math.max(sh.px(20) * (m.compact ? 1.9 : 2.4), (m.compact ? 46 : 58) * u);
    // the rows end above the prompt bar, at the height the bar really has (24 Dec: 36 was left for it and it is up to 62 tall, so it lay over the last row; lists that came out a row short had hidden that)
    const foot = m.prompts === false ? 44 * u : 34 * u + badgeR() + 14 * u, bottom = H - foot - (m.footer ? sh.px(16) * 1.6 : 0), itemsTop = bottom + 8 * u - items.length * ih;
    if (m.body) {
      x.textAlign = 'left';
      const lh = sh.px(20) * 1.3, rows = [];   // (1.8.8: body text 17 to 20, read at arm's length on the console)
      for (const p of m.body) {
        if (p && p.h) { x.font = sh.font(22); for (const l of sh.wrap(x, p.h, pw - 40 * u)) rows.push({h: l, c: p.c}); }
        else if (p && p.kv) rows.push({kv: p.kv, c: p.c});
        else { x.font = sh.font(20, 400); for (const l of sh.wrap(x, typeof p === 'string' ? p : p.t, pw - 40 * u)) rows.push({t: l, c: p && p.c}); }
      }
      // long bodies (credits) scroll with up/down when the menu has a single item
      const fit = Math.max(1, Math.floor((itemsTop - y - 6 * u) / lh));
      m.scroll = Math.max(0, Math.min(m.scroll || 0, rows.length - fit));
      for (const r of rows.slice(m.scroll, m.scroll + fit)) {
        if (r.h) { x.font = sh.font(22); x.fillStyle = r.c || T.title; x.fillText(r.h, px + 20 * u, y); }
        else if (r.kv) { x.font = sh.font(20, 400); x.fillStyle = T.ink; x.fillText(r.kv[0], px + 20 * u, y); x.textAlign = 'right'; x.fillStyle = r.c || T.dim; x.fillText(r.kv[1], px + pw - 20 * u, y); x.textAlign = 'left'; }
        else { x.font = sh.font(20, 400); x.fillStyle = r.c || T.ink; x.fillText(r.t, px + 20 * u, y); }
        y += lh;
      }
      if (rows.length > fit) { x.textAlign = 'center'; x.font = sh.font(16, 600); x.fillStyle = T.dim; x.fillText((m.scroll + fit < rows.length ? '▼ ' : '') + (m.scroll ? '▲ ' : '') + 'more', W / 2, itemsTop - 12 * u); }
      m.maxScroll = Math.max(0, rows.length - fit);
    }
    const base = Math.max(y, itemsTop);
    // a long list (courses) shows the rows that fit and scrolls with the chosen one, arrows where there is more (1.8.8: rows ran under the prompt bar. The last row needs no gap under it: counted in, every list came out one row short, 24 Dec)
    const fitRows = Math.max(1, Math.floor((bottom + 8 * u - base) / ih + 0.001)), first = items.length <= fitRows ? 0 : Math.max(0, Math.min(items.length - fitRows, m.sel - Math.floor(fitRows / 2)));
    if (first > 0 || first + fitRows < items.length) { x.textAlign = 'center'; x.font = sh.font(16, 700); x.fillStyle = T.accent; if (first > 0) x.fillText('▲', W / 2, base - 10 * u); if (first + fitRows < items.length) x.fillText('▼', px + pw - 14 * u, H - 34 * u); }
    const top = base - first * ih;   // (rows above the window are skipped; the web pack's row hook reads iy as top + i * ih)
    const subFits = ih - 8 * u >= sh.px(21) * 1.05 + sh.px(15) * 1.05 + 6 * u;   // (two lines in the row only when both fit: they overlapped at 640x480)
    items.forEach((it, i) => {
      if (i < first || i >= first + fitRows) return;
      const iy = top + i * ih, on = i === m.sel, hh = ih - 8 * u;
      if (!subFits && it.sub) it = {...it, sub: null};
      x.fillStyle = on ? T.rowOn : T.row; sh.round(x, px, iy, pw, hh, 10 * u); x.fill();
      if (on) { x.globalAlpha = sh.beat ? 1 : 0.7; x.strokeStyle = T.accent; x.lineWidth = 2 * u; sh.round(x, px, iy, pw, hh, 10 * u); x.stroke(); x.globalAlpha = 1; }
      x.textAlign = 'left'; x.font = sh.font(21); x.fillStyle = it.disabled ? T.off : (on ? '#ffffff' : T.ink);
      // (a narrow row: the name gives way to the value beside it, never under it)
      let most = pw - 40 * u; if (it.right != null) { x.font = sh.font(19); most = Math.max(pw * .3, pw - 50 * u - x.measureText((it.choices ? '\u25C2 ' : '') + it.right + (it.choices ? ' \u25B8' : '')).width); x.font = sh.font(21); }
      if (x.measureText(it.label).width > most) x.fillText(it.label, px + 20 * u, iy + (it.sub && on ? hh * 0.34 : hh / 2), most); else x.fillText(it.label, px + 20 * u, iy + (it.sub && on ? hh * 0.34 : hh / 2));
      let rw = 0;
      if (it.right != null) { const rt = (it.choices ? '◂ ' : '') + it.right + (it.choices ? ' ▸' : ''); x.textAlign = 'right'; x.font = sh.font(19); x.fillStyle = it.rightColor || T.accent; x.fillText(rt, px + pw - 18 * u, iy + hh / 2); rw = x.measureText(rt).width + 16 * u; }
      if (it.sub && on) { x.textAlign = 'left'; x.font = sh.font(15, 400); x.fillStyle = T.dim; const w = pw - 40 * u - rw, l = sh.wrap(x, it.sub, w); x.fillText(l[0] + (l.length > 1 ? '…' : ''), px + 20 * u, iy + hh * 0.74); }
    });
    if (m.footer) { x.textAlign = 'center'; x.font = sh.font(16, 600); x.fillStyle = T.dim; x.fillText(m.footer, W / 2, m.prompts === false ? H - 26 * u : bottom + sh.px(16) * 0.9); }
  }

  // big icon tiles with one word each (title, pause, play with friends...): the standard look of every choice screen
  function drawTiles(x, m) {
    if (m.low) return drawLow(x, m);
    const u = sh.u, {w: W, h: H} = room(), items = m.items || [], n = items.length, c = cols(m), rows = Math.ceil(n / c);
    x.fillStyle = m.shade === false || BX ? 'rgba(0,0,0,0)' : T.shade; x.fillRect(0, 0, W, H);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    let top = 40 * u;
    if (m.title) { x.font = sh.font(m.titleSize || 36); x.fillStyle = T.title; x.fillText(m.title, W / 2, top + sh.px(36) / 2); top += sh.px(36) + 16 * u; }
    if (m.sub) { /* at most two lines, never past the edge (24 Dec: a score, a best and a game's own words were one line, cut at both sides) */ x.font = sh.font(20, 400); x.fillStyle = T.dim; const room2 = W - 40 * u, lh = sh.px(20) * 1.25;
      let ls = sh.wrap(x, m.sub, room2); if (ls.length > 2) ls = sh.wrap(x, String(m.sub).replace(/\n/g, '   '), room2); if (ls.length > 2) { let l = ls[1]; while (l && x.measureText(l + '\u2026').width > room2) l = l.slice(0, -1); ls = [ls[0], l.trimEnd() + '\u2026']; }
      ls.forEach((l, i) => x.fillText(l, W / 2, top + sh.px(20) / 2 + lh * i, room2)); top += sh.px(20) + lh * (ls.length - 1) + 14 * u; }
    if (m.head) top = m.head(x, top, sh) || top;
    const bottom = H - 70 * u, gap = 16 * u, tw = Math.min((W - 40 * u - gap * (c - 1)) / c, 260 * u), th = Math.max(40 * u, Math.min((bottom - top - gap * (rows - 1)) / rows, tw * 0.95));
    const x0 = (W - (tw * c + gap * (c - 1))) / 2; m._tiles = [];
    items.forEach((it, i) => {
      const tx = x0 + (i % c) * (tw + gap), ty = top + Math.floor(i / c) * (th + gap), on = i === m.sel;
      x.fillStyle = it.disabled ? 'rgba(255,255,255,0.06)' : (it.color || ICON_COLOR[it.icon] || '#5c636a'); x.globalAlpha = on ? 1 : 0.72; rr(x, tx, ty, tw, th, 18 * u); x.fill(); x.globalAlpha = 1;
      if (on) { x.lineWidth = 6 * u; x.strokeStyle = '#ffffff'; rr(x, tx - 3 * u, ty - 3 * u, tw + 6 * u, th + 6 * u, 20 * u); x.stroke(); }
      let fs = it.small ? 22 : 26; x.font = sh.font(fs);
      if (th < sh.px(fs) * 4.2) for (const min = fs * 0.68; fs > min && x.measureText(it.label).width > tw - 16 * u;) x.font = sh.font(--fs);   // (a low tile has no room for two lines and a picture: one smaller line)
      const word = sh.px(fs), lines = sh.wrap(x, it.label, tw - 16 * u).slice(0, 2), words = word * (lines.length * 1.1 + 0.2), iconS = Math.max(10, Math.min(tw * 0.55, (th - words) * 0.82));   // (the picture has the room the words leave, one line or two)
      const bare = lines.length > 1 && th - words < word * 0.9;   // (two lines on a low tile: the words alone, in the middle)
      if (bare) {} else if (it.draw) it.draw(x, tx + tw / 2, ty + (th - words) / 2, iconS, sh); else drawIcon(x, it.icon || 'play', tx + tw / 2, ty + (th - words) / 2, iconS);
      x.font = sh.font(fs); x.fillStyle = '#ffffff'; x.textAlign = 'center';
      lines.forEach((l, j) => x.fillText(l, tx + tw / 2, ty + th - word * (lines.length - j) * 1.1 + word * 0.1 - (bare ? (th - words) / 2 : 0)));
      m._tiles.push([tx, ty, tw, th]); });
    if (sh.teaching() && !window.ULTRA && m._tiles[m.sel] && !m.noHand) { const [tx, ty, tw, th] = m._tiles[m.sel]; drawHand(x, tx + tw * 0.7, ty + th * 0.6, 70 * u, (performance.now() % 1000) / 1000); }
  }
  // A TITLE THAT KEEPS OUT OF THE PICTURE (20 Dec 2026, createShell({titleLow: true})): the game's name at the top, and the choices as one low row along the bottom, the picture beside the word, so the first
  // thing anybody sees is the hero and the place. sh.titleAt says where the free part is (shares of the screen's height), for a game that frames its hero in it. Off unless a game asks; the same items and presses
  function drawLow(x, m) {
    const u = sh.u, {w: W, h: H, y: Y0} = room(), items = m.items || [], n = items.length, gap = 12 * u, c = n <= 4 ? n : 3, rows = Math.ceil(n / c), th = Math.max(sh.px(24) * 1.9, 60 * u), tw = Math.min((W - 28 * u - gap * (c - 1)) / c, 250 * u), x0 = (W - (tw * c + gap * (c - 1))) / 2, top = H - 72 * u - rows * th - (rows - 1) * gap;
    x.textAlign = 'center'; x.textBaseline = 'middle'; const ty = 18 * u + sh.px(38) / 2; if (m.title) { let fs = 38; x.font = sh.font(fs); while (fs > 22 && x.measureText(m.title).width > W - 30 * u) x.font = sh.font(--fs); x.lineJoin = 'round'; x.lineWidth = Math.max(4, sh.px(fs) / 4.5); x.strokeStyle = T.titleEdge || 'rgba(6,16,30,.72)'; x.strokeText(m.title, W / 2, ty); x.fillStyle = T.title; x.fillText(m.title, W / 2, ty); }
    if (m.sub) { /* a results screen: what happened, on a panel of its own so it reads over any picture */ x.font = sh.font(19, 600); const L2 = sh.wrap(x, m.sub, Math.min(W - 60 * u, 620 * u)).slice(0, 3), lh = sh.px(19) * 1.3, pw = Math.max(...L2.map(l => x.measureText(l).width)) + 36 * u, py = ty + sh.px(38) * 0.75; x.fillStyle = 'rgba(8,20,36,.78)'; rr(x, W / 2 - pw / 2, py, pw, L2.length * lh + 16 * u, 14 * u); x.fill(); x.fillStyle = '#ffffff'; L2.forEach((l, i) => x.fillText(l, W / 2, py + 8 * u + lh * (i + 0.5))); }
    sh.titleAt = {from: ((BX ? BX.y : 0) + ty + sh.px(38) * 0.6) / L.height, to: ((BX ? BX.y : 0) + top) / L.height, foot: ((BX ? BX.y : 0) + H - 72 * u) / L.height, mid: ((BX ? BX.x : 0) + W / 2) / L.width}; void Y0; m._tiles = [];
    items.forEach((it, i) => { const tx = x0 + (i % c) * (tw + gap), y = top + Math.floor(i / c) * (th + gap), on = i === m.sel; x.fillStyle = it.disabled ? 'rgba(60,60,70,.7)' : (it.color || ICON_COLOR[it.icon] || '#5c636a'); x.globalAlpha = on ? 1 : 0.88; rr(x, tx, y, tw, th, th * 0.32); x.fill(); x.globalAlpha = 1; if (on) { x.lineWidth = 5 * u; x.strokeStyle = '#ffffff'; rr(x, tx - 2 * u, y - 2 * u, tw + 4 * u, th + 4 * u, th * 0.34); x.stroke(); }
      let fs = 24; const ic = th * 0.56; x.font = sh.font(fs); while (fs > 13 && x.measureText(it.label).width > tw - ic - 34 * u) x.font = sh.font(--fs); const w = x.measureText(it.label).width, icon = tw - w > ic + 22 * u, left = tx + (tw - w - (icon ? ic + 10 * u : 0)) / 2; if (icon) { if (it.draw) it.draw(x, left + ic / 2, y + th / 2, ic, sh); else drawIcon(x, it.icon || 'play', left + ic / 2, y + th / 2, ic); } x.font = sh.font(fs); x.fillStyle = '#ffffff'; x.textAlign = 'left'; x.textBaseline = 'middle'; x.fillText(it.label, left + (icon ? ic + 10 * u : 0), y + th / 2); m._tiles.push([tx, y, tw, th]); }); x.textAlign = 'center';
    if (sh.teaching() && !window.ULTRA && m._tiles[m.sel] && !m.noHand) { const [tx, y, tw2, th2] = m._tiles[m.sel]; drawHand(x, tx + tw2 * 0.88, y + th2 * 0.75, 46 * u, (performance.now() % 1000) / 1000); }
  }
  // the prompt bar: what A and B do here, with the player's own pad's labels
  const badgeR = () => Math.max(sh.px(20) * 0.75, (sh.minPx + 1) / 1.1);   // (a badge's letter is 1.1 r tall: never under the readable floor)
  function drawPrompts(x, m) {
    if (m.prompts === false || m.kind === 'loading') return; const u = sh.u, {w: W, h: H} = room(), f = input.family === 'touch' ? 'ultra' : input.family, r = badgeR();
    const parts = [['A', m.aWord || t('choose')]]; if (m.back !== false) parts.push(['B', t('back')]);
    x.font = sh.font(20); let w = 0; const ws = parts.map(([b, word]) => { const lab = glyphFor(b, f); const bw = lab.length > 2 ? r * (0.9 + lab.length * 0.42) : 2 * r; const tw2 = x.measureText(word).width; w += bw + 10 * u + tw2 + 30 * u; return [lab, bw, word, tw2]; });
    let px = (W - w + 30 * u) / 2; const y = H - 34 * u;
    x.fillStyle = 'rgba(0,0,0,0.45)'; rr(x, px - 16 * u, y - r - 8 * u, w + 2 * u, 2 * r + 16 * u, r + 8 * u); x.fill();
    const pulse = sh.teaching() ? (window.ULTRA ? 1.12 : 1.08 + 0.08 * Math.sin(performance.now() / 160)) : 1;   // (on the console the badge stands still: 20 redraws a second of a full-screen layer took about half the CPU on the title, BLACKLINE 16 Dec 2026)
    m._prompts = []; const marks = parts.map(q => q[0]); let pi = 0;   // (where each one is drawn, so a finger can press it)
    for (const [lab, bw, word, tw2] of ws) { m._prompts.push([marks[pi++], px - 15 * u, y - 34 * u, bw + 10 * u + tw2 + 30 * u, 68 * u]); drawBadge(x, lab, px + bw / 2, y, r * (lab === glyphFor('A', f) ? pulse : 1), f, T.font); px += bw + 10 * u;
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
    if (L.width !== Math.max(1, Math.round(sh.W)) || L.height !== Math.max(1, Math.round(sh.H))) sh.place(L, sh.W, sh.H, 'left:0px;top:0px;');
    L.hidden = false;
    // the selection breathes at 2 steps a second: a menu left up never shows the same picture for long, so the runtime's
    // screen watchdog (no frame shown for 6 s = screen-nodraw fault) never fires on a results or pause screen
    sh.beat = Math.floor(performance.now() / 500) % 2;
    const anim = (sh.teaching() && !window.ULTRA) || m.animate ? Math.floor(performance.now() / 50) : 0;   // (the hand and the pulsing badge move)
    const s = gen + '|' + m.sel + '|' + (m.scroll || 0) + '|' + (m.progress || 0).toFixed(2) + '|' + sh.beat + '|' + anim + '|' + input.family + handSig() + '|' + (m.sig ? m.sig() : '');
    if (s === sig) return; sig = s;
    const x = L.getContext('2d'); x.clearRect(0, 0, L.width, L.height); x.textBaseline = 'middle';
    const R0 = m.kind === 'loading' || (m.draw && !m.roomy) ? null : sh.room(); BX = R0 && (R0.w < L.width || R0.h < L.height) ? R0 : null; m._at = BX ? [BX.x, BX.y] : null;
    if (BX) { if (m.shade !== false) { x.fillStyle = T.shade; x.fillRect(0, 0, L.width, L.height); } x.save(); x.translate(BX.x, BX.y); }
    if (m.draw) m.draw(x, m, sh); else if (m.kind === 'loading') drawLoading(x, m); else if (m.kind === 'tiles') drawTiles(x, BX ? Object.assign(m, {}) : m); else drawList(x, m);
    drawPrompts(x, m); if (BX) { x.restore(); BX = null; }
    if (toastMsg && performance.now() < toastUntil) { x.font = sh.font(22); x.textAlign = 'center'; x.fillStyle = T.ink; x.fillText(toastMsg, L.width / 2, L.height - sh.px(70)); }
  }
  // a short note on whatever menu is up ("Save synced"); during play nothing shows
  let toastMsg = '', toastUntil = 0;
  sh.toast = (msg, ms = 2500) => { toastMsg = msg; toastUntil = performance.now() + ms; sig = ''; setTimeout(() => { sig = ''; }, ms + 50); };

  // ---- a finger on a picture, or on the A or B words along the bottom, presses it (a phone has no pad; the rows and tiles are the page's) ----
  if (!ULTRA) { let on = null;
    const at = e => { const m = sh.menu; if (!m || L.hidden || (e.pointerType !== 'touch' && e.pointerType !== 'pen')) return null; const b = L.getBoundingClientRect(), side = document.documentElement.classList.contains('turned');   // (turned: the whole picture is drawn a quarter round)
      const O = m._at || [0, 0], px = (side ? (e.clientY - b.top) / b.height : (e.clientX - b.left) / b.width) * L.width - O[0], py = (side ? (b.right - e.clientX) / b.width : (e.clientY - b.top) / b.height) * L.height - O[1];   // (the same box the menu was drawn in)
      const cell = (m._cells || []).findIndex(r => px >= r[0] && px < r[0] + r[2] && py >= r[1] && py < r[1] + r[3]); if (cell >= 0) return {m, k: 'A', sel: cell};
      const tile = m.kind === 'tiles' ? (m._tiles || []).findIndex(r => px >= r[0] && px < r[0] + r[2] && py >= r[1] && py < r[1] + r[3]) : -1;   // (15 Dec: a finger on a tile presses it; only the code picker had cells)
      if (tile >= 0 && m.items[tile] && !m.items[tile].disabled) return {m, k: 'A', sel: tile};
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
  sh.saveNow = W2;
  sh.quit = () => { W2(); const p = SY?.push(); o.onQuit?.(); if (ULTRA) { if (p) Promise.resolve(p).finally(() => { location.href = '/'; }); else location.href = '/'; } else if (window.parent !== window) { try { window.parent.postMessage({ultra: 'quit'}, '*'); } catch (e) {} sh.title(); } else sh.title(); };   // (in the web player's frame: the player closes the game)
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
  sh.title = () => {
    if (!warmed && (o.warm || o.three)) { sh.warm().then(() => sh.title()); return; }   // (warm behind the card first)
    sh.close(); sh.screen = 'title'; audio.duck(false); playSig(false);
    const cont = o.hasContinue ? !!o.hasContinue() : false;
    // the standard title (UX-STANDARD.md): Play, the three online tiles when the game plays online, Settings, Quit
    const on = sh.online && sh.online.available();
    const m = {kind: 'tiles', title: o.title || '', back: false, items: [
      {icon: 'play', label: t('play'), act: () => sh.play(() => cont ? o.onContinue?.() : o.onNew?.())},
      ...(on ? sh.online.tiles() : []),   // (14 Dec: with an account the three friend tiles; without one Play now, Join a game, Start a game)
      {icon: 'settings', label: t('settings'), act: () => sh.settings()},
      {icon: 'quit', label: t('quit'), act: () => sh.quit()}]};
    if (on) m.cols = 3;
    if (invites.length) m.items.splice(1, 0, {icon: 'friends', label: t('invites') + ' (' + invites.length + ')', act: () => sh.invites()});   // (friends' room invites, rooms.json)
    if (o.titleLow) m.low = true;
    if (o.titleMenu) o.titleMenu(m, sh);
    sh.open(m); o.onTitle?.(); giveBehind();

    CS.title().then(took => { if (took && sh.screen === 'title') { sh.toast?.(t('saved')); sh.title(); } });   // (cloud saves: a newer copy from another console, then this one up)
  };
  try { setInterval(() => { if (sh.screen === 'play') CS.playing(CS.id); }, 120e3).unref?.(); } catch (e) {}   // (friends: what this console is playing, every 2 minutes in play)
  // friends' invites (16 Dec, rooms.json): read on the title and every 60 s while it shows, never in play
  let invites = [], invSig = '';
  const pollInvites = () => { if (sh.screen !== 'title') return; CS.invites().then(r => { invites = r; const sg = r.map(x => x.id).join(); if (sg !== invSig && sh.screen === 'title' && !sh.stack.length) { invSig = sg; sh.title(); } else invSig = sg; }); };
  try { setInterval(pollInvites, 60e3).unref?.(); setTimeout(pollInvites, 1500); } catch (e) {}
  sh.invites = () => sh.open({title: t('invites'), items: [...invites.map(v => ({label: ((v.from && v.from.name) || '?') + ': ' + v.game, act: () => sh.ask(((v.from && v.from.name) || '') + ': ' + v.game, v.room, () => {
      const f = CS.friends(); f && f.clear(v.id); invites = invites.filter(x => x !== v);
      if (v.game === CS.id && sh.online && sh.online.joinRoom) { sh.close(); sh.online.joinRoom(v.room); }
      else location.href = v.url || 'https://r36sgames.com/games/' + encodeURIComponent(v.game) + '/?room=' + v.room; }) })),
    ...(invites.length ? [{label: t('decline'), act: () => { const f = CS.friends(); for (const v of invites) f && f.clear(v.id); invites = []; sh.title(); }}] : []), {label: t('back'), act: () => sh.back()}]});
  /** a host with its 4-letter room code: pick a friend, send the invite; the site's refusal is shown once */
  sh.inviteFriend = async (code, game = CS.id) => { const f = CS.friends(); const list = f ? await f.list() : null; if (!list || !list.length) { sh.toast(t('noFriends')); return; }
    sh.open({title: t('invite'), items: [...list.map(p => ({label: p.name + (p.playing ? ' (' + p.playing + ')' : ''), act: async () => { const r = await f.invite(p.id, game, code); sh.back(); sh.toast(r && r.ok ? t('inviteSent') : (r && r.error) || t('offline')); }})), {label: t('back'), act: () => sh.back()}]}); };
  const RATED = o.rating !== undefined || o.kidSafe !== undefined ? Promise.resolve({rating: o.rating, kidSafe: o.kidSafe})
    : (() => { try { return fetch('ultra-game.json').then(r => r.ok ? r.json() : {}).catch(() => ({})); } catch (e) { return Promise.resolve({}); } })();
  /** kid mode: a game rated above what kid mode plays shows why and goes no further (kidLocked, above) */
  sh.kidLock = () => sh.open({kind: 'tiles', title: t('kidLocked'), sub: t('kidLockedSub'), items: [{icon: 'back', label: t('back'), act: () => sh.back()}, {icon: 'quit', label: t('quit'), act: () => sh.quit()}]});
  sh.play = f => { if (PL && PL.kid) { RATED.then(m => kidLocked(m) ? sh.kidLock() : go(f)); return; } go(f); };
  // menu first: what the game gave as createShell({behind}) and is not done yet is done now, behind the load card, before play starts
  const go = f => { giveBehind(); if (LD && LD.left && LD.left()) { if (sh.finishing) return; sh.finishing = true; sh.close(); sh.screen = 'loading'; input.clear(); LD.finish().then(() => { sh.finishing = false; start(f); }); return; } start(f); };
  const start = f => { CS.playing(CS.id); sh.close(); sh.screen = 'play'; audio.duck(false); input.clear(); playSig(true); f && f(); };
  sh.ask = (title, sub, yes) => sh.open({kind: 'tiles', title, sub, sel: 1, items: [{icon: 'go', label: t('yes'), act: yes}, {icon: 'back', label: t('no'), act: () => sh.back()}]});
  let pauseMenu = null;
  const SU = selfUpdate(o); SU.check();
  sh.pause = () => {
    if (sh.screen !== 'play') return;
    sh.screen = 'pause'; audio.duck(true); input.clear(); playSig(false); o.onPause?.();
    CS.push();   // (cloud saves and stats: the save and the batched counts go to the account, in the background)
    pauseMenu = {kind: 'tiles', title: t('pause'), sub: o.pauseSub ? o.pauseSub() : (save.ok ? t('saved') : t('noSave')), back: () => sh.resume(), items: [
      {icon: 'resume', label: t('resume'), act: () => sh.resume()}, {icon: 'settings', label: t('settings'), act: () => sh.settings()},
      ...(o.kit ? [{icon: 'controls', label: t('controls'), act: () => sh.controls()}] : []),
      ...(o.pauseItems ? o.pauseItems(sh).map(i => Object.assign({icon: 'play'}, i)) : []),
      ...(o.progress ? [{icon: 'tick', label: t('awards'), act: () => sh.awards()}] : []),
      ...SU.item(t('updateReady'), W2, () => sh.quit()),
      {icon: 'quit', label: t('quit'), act: () => { W2(); sh.quit(); }}]};
    sh.open(pauseMenu);
  };
  sh.resume = () => { if (sh.screen !== 'pause') return; sh.close(); sh.screen = 'play'; audio.duck(false); input.clear(); o.kit?.flush(); playSig(true); o.onResume?.(); };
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
    if (!o.kit) { sh.open({title: t('controls'), body: (o.controls || []).map(([k, v]) => ({kv: [k, v], c: T.title})), items: [{label: t('back'), act: () => sh.back()}]}); return; }
    // (ownCard has no type: a game that keeps its own buttons, whose right stick may not be a camera, gets no Look or Turn speed rows)
    const rowsOf = o.kit.cardRows(), look = !!o.kit.type && rowsOf.some(r => r.b[0] === 'RS'), SP = [60, 80, 100, 125, 150, 200], SN = ['ui.speed.1', 'ui.speed.2', 'ui.speed.3', 'ui.speed.4', 'ui.speed.5', 'ui.speed.6'];
    const m = {title: t('controls'), compact: true, roomy: true, items: [], draw(x, mm) { const {w: RW, h: RH, x: RX, y: RY} = room(), boxed = RW < L.width || RH < L.height; x.fillStyle = 'rgba(6,8,10,0.9)'; x.fillRect(-RX, -RY, L.width, L.height); drawList(x, Object.assign({}, mm, {shade: false, title: '', body: null})); x.textAlign = 'center'; x.font = sh.font(30); x.fillStyle = T.title; x.fillText(mm.title, RW / 2, 12 * sh.u + sh.px(30) / 2); o.kit.draw(x, {W: RW, H: RH, free: boxed ? {x: 0, y: 0, w: RW, h: RH} : undefined, top: 20 * sh.u + sh.px(30), bottom: RH - 44 * sh.u - (mm.items.length) * Math.max(sh.px(20) * 1.9, 46 * sh.u)}); }};
    const fill = () => { const c = ctlGet(), s = c.sens || 100, i = Math.max(0, SP.findIndex(v => v >= s));
      const fly = o.kit.type === 'flight';
      m.items = [...(look || fly ? [{label: fly ? t('ui.ctl.climb') : t('ui.ctl.look'), choices: true, right: fly ? (c.invertY ? t('ui.ctl.pushUp') : t('ui.ctl.pullBack')) : c.invertY ? t('ui.ctl.flipped') : t('ui.speed.3'), act: () => { ctlSet('invertY', !c.invertY); fill(); gen++; }},
        {label: t('ui.ctl.turn'), choices: true, right: t(SN[i]), act: () => { const l = input.held.ArrowLeft; ctlSet('sens', SP[(i + (l ? SP.length - 1 : 1)) % SP.length]); fill(); gen++; }}] : []),
        ...(window.ultraSettings ? [{label: t('ui.ctl.remap'), act: () => window.ultraSettings.open('remap')}] : []), {label: t('back'), act: () => sh.back()}]; };
    fill(); sh.open(m); };
  sh.showCredits = () => {
    const m = {title: t('credits'), body: sh.credits, compact: true, items: [{label: t('back'), act: () => sh.back()}],
      keys: (mm) => { if (input.took('UP')) { mm.scroll = Math.max(0, (mm.scroll || 0) - 3); return true; } if (input.took('DOWN')) { mm.scroll = Math.min(mm.maxScroll || 0, (mm.scroll || 0) + 3); return true; } }};
    sh.open(m);
  };
  // Settings: the game's own rows (o.settings), the sound mix, and the console's Settings sheet.
  // A row: {id, label, sub, values: [...], names: [...]} stored in save.data.settings[id]; LEFT/RIGHT or A cycle it.
  sh.setting = id => (save.data.settings || {})[id];
  sh.settings = () => {
    save.data.settings = save.data.settings || {};
    const S = save.data.settings, mix = save.data.mix = Object.assign({}, audio.vol, save.data.mix || {});
    const cyc = (vals, cur) => vals[(vals.indexOf(cur) + 1) % vals.length];
    const rows = () => [
      ...(o.settings || []).map(r => ({label: r.label, sub: r.sub, choices: true, right: (r.names || r.values.map(String))[Math.max(0, r.values.indexOf(S[r.id] ?? r.values[0]))],
        act: () => { S[r.id] = cyc(r.values, S[r.id] ?? r.values[0]); r.change?.(S[r.id]); rebuild(); }})),
      ...['music', 'sfx', 'amb'].map(b => ({label: {music: t('music'), sfx: t('effects'), amb: t('ambience')}[b], choices: true, right: Math.round(mix[b] * 100) + '%',
        act: () => { mix[b] = cyc([0, 0.2, 0.4, 0.6, 0.8, 1], Math.round(mix[b] * 5) / 5); audio.setVol(b, mix[b]); rebuild(); }})),
      ...(window.ultraSettings ? [{label: t('consoleSettings'), act: () => window.ultraSettings.open()}] : []),
      {label: t('controls'), act: () => sh.controls()}, {label: t('credits'), act: () => sh.showCredits()},
      ...(sh.screen === 'title' && o.hasContinue && o.hasContinue() ? [{label: t('startAgain'), act: () => sh.ask(t('startAgain') + '?', '', () => sh.play(() => o.onNew?.()))}] : []),
      {label: t('done'), act: () => { W2(); sh.back(); }}];
    let m = null;
    const rebuild = () => { const sel = m ? m.sel : 0; m.items = rows(); m.sel = sel; gen++; };
    m = sh.open({title: t('settings'), items: rows(), back: () => { W2(); sh.menu = sh.stack.pop() || null; gen++; if (!sh.menu) hideL(); }});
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
    input.menu = !!sh.menu; input.poll && input.poll();
    if (sh.online) sh.online.frame();
    if (sh.screen === 'movie') { if (movieSkip && (input.took('A') || input.took('B') || input.took('START'))) movieEnd && movieEnd(); return true; }
    if (sh.screen === 'play' && !sh.menu) {
      // the controls picture when play first starts (kit/controls card.mjs): the game holds still under it, any button closes it
      if (o.kit && o.kit.intro && !window.ultraNet?.session) { if (!introAsked) { introAsked = true; o.kit.intro.start(); } if (o.kit.intro.up) { if (o.kit.intro.frame(Math.min(.1, Math.max(0, (performance.now() - introAt) / 1000 || 0)))) { introAt = performance.now(); return true; } input.clear(); } introAt = performance.now(); }
      if (input.took('START')) { sh.pause(); draw(); return true; }
      draw(); return false;
    }
    if (window.ultraSettings?.isOpen?.()) return true;
    menuKeys(); draw();
    return true;
  };
  sh.draw = draw;

  // ---- housekeeping: save on hide or quit, pause when the screen goes off, faults to the state folder ----
  window.addEventListener('pagehide', W2);
  window.addEventListener('beforeunload', W2);
  document.addEventListener?.('visibilitychange', () => { if (document.hidden) { W2(); if (sh.screen === 'play' && !sh.menu) sh.pause(); } });
  window.addEventListener('error', e => { try { localStorage.setItem((o.id || 'game') + '-fault', JSON.stringify({v: o.version, t: Date.now(), msg: String(e.message || e.error)})); } catch (x) {} });

  // save sync, when the game's ultra-game.json says "saves": "sync" (on the console only: elsewhere there is no store client).
  // Only pushes from here: the cloud copy was already taken by ultra-run before this page loaded, so a save never changes in play.
  let SY = null;
  if (ULTRA) try { fetch('ultra-game.json').then(r => r.ok ? r.json() : {}).then(m => {
    if (!m || m.saves !== 'sync') return;
    SY = createSaveSync({save, key: (o.id || 'game') + '-save', id: String(location.pathname || '').split('/').filter(Boolean)[0] || o.id, toast: sh.toast, ...(window.ultraStore ? {base: window.ultraStore} : {})});
    input.onKey(() => SY.touch()); setInterval(() => SY.tick(), 30e3);
  }).catch(() => {}); } catch (e) {}
  sh.saveSync = () => SY;

  // online play (UX-STANDARD.md): o.online = {game, ver, maxPlayers, onStart({net, seat, isHost, players, room})}
  if (o.online) sh.online = createOnline(sh, o.online);

  sh.resize();
  sh.loading(0);
  return sh;
}
