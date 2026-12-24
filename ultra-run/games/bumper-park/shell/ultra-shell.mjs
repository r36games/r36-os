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
//     credits: 'credits/CREDITS.md', tips, logo: 'art/logo.png', theme, onNew, onContinue, hasContinue, onQuit, onPause, onResume});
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
import {t} from './strings.mjs';
import {drawIcon, drawBadge, drawHand, ICON_COLOR, rr} from './menu-icons.mjs';
import {familyOf, glyph as glyphFor} from './input.mjs';
import {createOnline} from './online.mjs';
export {t};

const MAX_VOICES = 24;
const KEYS = {A: ['Enter'], B: [' '], X: ['s'], Y: ['r'], SELECT: ['c'], START: ['Escape'], L: ['x'],
  UP: ['PageUp', 'ArrowUp', 'w'], DOWN: ['PageDown', 'ArrowDown'], LEFT: ['ArrowLeft', 'a'], RIGHT: ['ArrowRight', 'd']};
const DEF_THEME = {font: '"DejaVu Sans", Verdana, sans-serif', ink: '#f4f1e8', dim: '#b4ab9c', accent: '#ffb347',
  title: '#ffd27a', shade: 'rgba(6,8,13,0.78)', row: 'rgba(255,255,255,0.05)', rowOn: 'rgba(255,179,71,0.18)', off: '#7a7268', bg: '#07090d'};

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
      let v = +w.v || 1, d = w.data && typeof w.data === 'object' ? w.data : w;   // an older unwrapped save is its own data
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

// ---------------------------------------------------------------- pad input
export function createInput() {
  const held = Object.create(null), pressed = Object.create(null);
  const norm = k => k.length === 1 ? k.toLowerCase() : k;
  const listeners = [];
  window.addEventListener('keydown', e => {
    const k = norm(e.key);
    if (k.startsWith('Arrow') || k === ' ' || k.startsWith('Page')) e.preventDefault?.();
    if (e.repeat) return;
    held[k] = true; pressed[k] = true; if (!window.ULTRA) I.family = 'keyboard';
    for (const f of listeners) f(k);
  });
  window.addEventListener('keyup', e => { held[norm(e.key)] = false; });
  // in a browser a pad's buttons become the same presses (A 0, B 1, START 9, D-pad 12-15, left stick); the console's
  // runtime already turns its pad into keys, so this stays off there
  const padPrev = {}; let stickPrev = '';
  const press = k => { pressed[k] = true; for (const f of listeners) f(k); };
  const I = {
    held, keys: KEYS, family: window.ULTRA ? 'ultra' : 'keyboard',
    poll() {
      if (window.ULTRA || !navigator.getGamepads) return;
      for (const pad of navigator.getGamepads()) { if (!pad) continue;
        const map = {0: 'Enter', 1: ' ', 9: 'Escape', 8: 'c', 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight'};
        for (const [b, k] of Object.entries(map)) { const on = !!(pad.buttons[b] && pad.buttons[b].pressed), id = pad.index + ':' + b;
          if (on && !padPrev[id]) { press(k); I.family = familyOf(pad.id); } padPrev[id] = on; }
        const x = pad.axes[0] || 0, y = pad.axes[1] || 0, dir = Math.abs(x) > 0.6 ? (x > 0 ? 'ArrowRight' : 'ArrowLeft') : Math.abs(y) > 0.6 ? (y > 0 ? 'ArrowDown' : 'ArrowUp') : '';
        if (dir && dir !== stickPrev) { press(dir); I.family = familyOf(pad.id); } stickPrev = dir; } },
    onKey(f) { listeners.push(f); },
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
  M.start = () => {
    if (M.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = M.ctx = new AC();
    M.comp = c.createDynamicsCompressor(); M.comp.connect(c.destination);
    M.master = c.createGain(); M.master.gain.value = 0.9; M.master.connect(M.comp);
    for (const b of ['music', 'amb', 'sfx', 'voice']) { const g = M.bus[b] = c.createGain(); g.gain.value = M.vol[b]; g.connect(M.master); }
    for (const k in M.bytes) M.decode(k);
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
  M.loop = (slot, name, bus = 'music', fade = 1.2) => {
    const c = M.ctx; if (!c) return;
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
      if (who && !/^own/i.test(lic)) byLic.get(lic).add(who); else if (/^own/i.test(lic)) byLic.get(lic).add('made for this game');
      continue;
    }
    cols = null;
    if (!l) continue;
    if (l.startsWith('#')) { flush(); const h = l.replace(/^#+\s*/, ''); if (!/^credits$/i.test(h)) out.push({h}); continue; }
    flush(); out.push(l.replace(/[*_`]/g, ''));
  }
  flush();
  out.push('Every asset with its licence and source: credits/CREDITS.md in the game folder.');
  return out;
}

// ---------------------------------------------------------------- the shell
export function createShell(o) {
  const T = Object.assign({}, DEF_THEME, o.theme || {});
  const input = o.input || createInput();
  const save = createSave(Object.assign({key: (o.id || 'game') + '-save'}, o.save || {}));
  const audio = o.audio || createMixer(o.sounds || {}, save.data.mix || {});
  if (save.data.mix) Object.assign(audio.vol, save.data.mix);
  input.onKey(() => audio.start());
  const ULTRA = !!window.ULTRA;
  const sh = {
    T, input, save, audio, menu: null, stack: [], screen: 'loading', u: 1, W: 0, H: 0, minPx: 21,
    get data() { return save.data; },
  };

  // ---- layers ----
  sh.layer = (id, hidden = true) => {
    const c = document.createElement('canvas'); c.id = id; c.setAttribute('data-ultra-layer', id);
    document.body.appendChild(c); c.hidden = hidden; return c;
  };
  sh.place = (c, w, h, css) => { c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); c.setAttribute('style', 'position:fixed;' + css + `width:${c.width}px;height:${c.height}px;pointer-events:none;`); };
  const L = sh.layer('shell-menu');
  sh.resize = (W = window.innerWidth, H = window.innerHeight) => {
    sh.W = W; sh.H = H; sh.u = Math.min(W, H) / 720; sh.minPx = minTextPx(W, H);
    sh.place(L, W, H, 'left:0px;top:0px;'); sig = '';
  };
  /** a canvas font at `px` (written for a 720-high screen), never under the readable floor */
  sh.font = (px, weight = 700) => `${weight} ${sh.px(px)}px ${T.font}`;
  sh.px = px => Math.max(sh.minPx, Math.round(px * sh.u));
  sh.round = (x, X, Y, w, h, r) => { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); };
  sh.wrap = (x, text, maxW) => {
    const words = String(text).split(' '), out = []; let line = '';
    for (const w of words) { const t = line ? line + ' ' + w : w; if (x.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
    if (line) out.push(line); return out;
  };
  window.addEventListener('resize', () => sh.resize());

  // ---- menus: a stack; open() pushes, replace() swaps the top, back() pops, close() clears ----
  // m: {kind: 'list' (default) | 'loading' | custom, title, sub, body: [str | {h} | {kv: [a, b]} | {t, c}],
  //     items: [{label, sub, right, disabled, act}], sel, back: fn | false, footer, draw(x, m, shell), keys(m, shell)}
  let sig = '', gen = 0;
  // the menu layer goes on top of the game's own layers whenever a menu opens (layers stack in DOM order)
  const raise = () => { try { if (document.body.lastChild !== L) document.body.appendChild(L); } catch (e) {} };
  sh.open = m => { if (sh.menu) sh.stack.push(sh.menu); else raise(); sh.menu = sh.norm(m); gen++; sig = ''; return sh.menu; };
  sh.replace = m => { sh.menu = sh.norm(m); gen++; sig = ''; return sh.menu; };
  sh.close = () => { sh.menu = null; sh.stack.length = 0; gen++; sig = ''; L.hidden = true; };
  sh.back = () => {
    const m = sh.menu; if (!m) return;
    if (typeof m.back === 'function') { m.back(); return; }
    if (m.back === false) return;
    sh.menu = sh.stack.pop() || null; gen++; sig = '';
    if (!sh.menu) { L.hidden = true; if (sh.screen === 'pause') sh.resume(); }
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

  function drawList(x, m) {
    const u = sh.u, W = L.width, H = L.height;
    if (m.shade !== false) { x.fillStyle = T.shade; x.fillRect(0, 0, W, H); }
    const pw = Math.min(W - 32 * u, 620 * u), px = (W - pw) / 2;
    let y = 64 * u;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    if (m.title) { x.font = sh.font(32); x.fillStyle = T.title; x.fillText(m.title, W / 2, y); y += sh.px(32) * 0.9 + 18 * u; }
    if (m.sub) { x.font = sh.font(18, 400); x.fillStyle = T.dim; for (const l of sh.wrap(x, m.sub, pw - 30 * u)) { x.fillText(l, W / 2, y); y += sh.px(18) * 1.25; } y += 8 * u; }
    const items = m.items || [], ih = Math.max(sh.px(20) * (m.compact ? 1.9 : 2.4), (m.compact ? 46 : 58) * u);
    const itemsTop = H - 36 * u - (m.footer ? sh.px(16) * 1.6 : 0) - items.length * ih;
    if (m.body) {
      x.textAlign = 'left';
      const lh = sh.px(17) * 1.3, rows = [];
      for (const p of m.body) {
        if (p && p.h) { x.font = sh.font(19); for (const l of sh.wrap(x, p.h, pw - 40 * u)) rows.push({h: l, c: p.c}); }
        else if (p && p.kv) rows.push({kv: p.kv, c: p.c});
        else { x.font = sh.font(17, 400); for (const l of sh.wrap(x, typeof p === 'string' ? p : p.t, pw - 40 * u)) rows.push({t: l, c: p && p.c}); }
      }
      // long bodies (credits) scroll with up/down when the menu has a single item
      const fit = Math.max(1, Math.floor((itemsTop - y - 6 * u) / lh));
      m.scroll = Math.max(0, Math.min(m.scroll || 0, rows.length - fit));
      for (const r of rows.slice(m.scroll, m.scroll + fit)) {
        if (r.h) { x.font = sh.font(19); x.fillStyle = r.c || T.title; x.fillText(r.h, px + 20 * u, y); }
        else if (r.kv) { x.font = sh.font(17, 400); x.fillStyle = T.ink; x.fillText(r.kv[0], px + 20 * u, y); x.textAlign = 'right'; x.fillStyle = r.c || T.dim; x.fillText(r.kv[1], px + pw - 20 * u, y); x.textAlign = 'left'; }
        else { x.font = sh.font(17, 400); x.fillStyle = r.c || T.ink; x.fillText(r.t, px + 20 * u, y); }
        y += lh;
      }
      if (rows.length > fit) { x.textAlign = 'center'; x.font = sh.font(16, 600); x.fillStyle = T.dim; x.fillText((m.scroll + fit < rows.length ? '▼ ' : '') + (m.scroll ? '▲ ' : '') + 'more', W / 2, itemsTop - 12 * u); }
      m.maxScroll = Math.max(0, rows.length - fit);
    }
    const top = Math.max(y, itemsTop);
    items.forEach((it, i) => {
      const iy = top + i * ih, on = i === m.sel, hh = ih - 8 * u;
      x.fillStyle = on ? T.rowOn : T.row; sh.round(x, px, iy, pw, hh, 10 * u); x.fill();
      if (on) { x.globalAlpha = sh.beat ? 1 : 0.7; x.strokeStyle = T.accent; x.lineWidth = 2 * u; sh.round(x, px, iy, pw, hh, 10 * u); x.stroke(); x.globalAlpha = 1; }
      x.textAlign = 'left'; x.font = sh.font(21); x.fillStyle = it.disabled ? T.off : (on ? '#ffffff' : T.ink);
      x.fillText(it.label, px + 20 * u, iy + (it.sub && on ? hh * 0.34 : hh / 2));
      let rw = 0;
      if (it.right != null) { const rt = (it.choices ? '◂ ' : '') + it.right + (it.choices ? ' ▸' : ''); x.textAlign = 'right'; x.font = sh.font(19); x.fillStyle = it.rightColor || T.accent; x.fillText(rt, px + pw - 18 * u, iy + hh / 2); rw = x.measureText(rt).width + 16 * u; }
      if (it.sub && on) { x.textAlign = 'left'; x.font = sh.font(15, 400); x.fillStyle = T.dim; const w = pw - 40 * u - rw, l = sh.wrap(x, it.sub, w); x.fillText(l[0] + (l.length > 1 ? '…' : ''), px + 20 * u, iy + hh * 0.74); }
    });
    if (m.footer) { x.textAlign = 'center'; x.font = sh.font(16, 600); x.fillStyle = T.dim; x.fillText(m.footer, W / 2, H - 26 * u); }
  }

  // big icon tiles with one word each (title, pause, play with friends...): the standard look of every choice screen
  function drawTiles(x, m) {
    const u = sh.u, W = L.width, H = L.height, items = m.items || [], n = items.length, c = cols(m), rows = Math.ceil(n / c);
    x.fillStyle = m.shade === false ? 'rgba(0,0,0,0)' : T.shade; x.fillRect(0, 0, W, H);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    let top = 40 * u;
    if (m.title) { x.font = sh.font(m.titleSize || 36); x.fillStyle = T.title; x.fillText(m.title, W / 2, top + sh.px(36) / 2); top += sh.px(36) + 16 * u; }
    if (m.sub) { x.font = sh.font(20, 400); x.fillStyle = T.dim; x.fillText(m.sub, W / 2, top + sh.px(20) / 2); top += sh.px(20) + 14 * u; }
    if (m.head) top = m.head(x, top, sh) || top;
    const bottom = H - 70 * u, gap = 16 * u, tw = Math.min((W - 40 * u - gap * (c - 1)) / c, 260 * u), th = Math.max(40 * u, Math.min((bottom - top - gap * (rows - 1)) / rows, tw * 0.95));
    const x0 = (W - (tw * c + gap * (c - 1))) / 2; m._tiles = [];
    items.forEach((it, i) => {
      const tx = x0 + (i % c) * (tw + gap), ty = top + Math.floor(i / c) * (th + gap), on = i === m.sel;
      x.fillStyle = it.disabled ? 'rgba(255,255,255,0.06)' : (it.color || ICON_COLOR[it.icon] || '#5c636a'); x.globalAlpha = on ? 1 : 0.72; rr(x, tx, ty, tw, th, 18 * u); x.fill(); x.globalAlpha = 1;
      if (on) { x.lineWidth = 6 * u; x.strokeStyle = '#ffffff'; rr(x, tx - 3 * u, ty - 3 * u, tw + 6 * u, th + 6 * u, 20 * u); x.stroke(); }
      const word = sh.px(it.small ? 22 : 26), iconS = Math.max(10, Math.min(tw * 0.55, th - word * 2.2));
      if (it.draw) it.draw(x, tx + tw / 2, ty + (th - word * 1.4) / 2, iconS, sh); else drawIcon(x, it.icon || 'play', tx + tw / 2, ty + (th - word * 1.4) / 2, iconS);
      x.font = sh.font(it.small ? 22 : 26); x.fillStyle = '#ffffff'; x.textAlign = 'center';
      const lines = sh.wrap(x, it.label, tw - 16 * u).slice(0, 2); lines.forEach((l, j) => x.fillText(l, tx + tw / 2, ty + th - word * (lines.length - j) * 1.1 + word * 0.1));
      m._tiles.push([tx, ty, tw, th]); });
    if (sh.teaching() && m._tiles[m.sel] && !m.noHand) { const [tx, ty, tw, th] = m._tiles[m.sel]; drawHand(x, tx + tw * 0.7, ty + th * 0.6, 70 * u, (performance.now() % 1000) / 1000); }
  }
  // the prompt bar: what A and B do here, with the player's own pad's labels
  function drawPrompts(x, m) {
    if (m.prompts === false || m.kind === 'loading') return; const u = sh.u, W = L.width, H = L.height, f = input.family, r = sh.px(20) * 0.75;
    const parts = [['A', m.aWord || t('choose')]]; if (m.back !== false) parts.push(['B', t('back')]);
    x.font = sh.font(20); let w = 0; const ws = parts.map(([b, word]) => { const lab = glyphFor(b, f); const bw = lab.length > 2 ? r * (0.9 + lab.length * 0.42) : 2 * r; const tw2 = x.measureText(word).width; w += bw + 10 * u + tw2 + 30 * u; return [lab, bw, word, tw2]; });
    let px = (W - w + 30 * u) / 2; const y = H - 34 * u;
    x.fillStyle = 'rgba(0,0,0,0.45)'; rr(x, px - 16 * u, y - r - 8 * u, w + 2 * u, 2 * r + 16 * u, r + 8 * u); x.fill();
    const pulse = sh.teaching() ? 1 + 0.12 * Math.sin(performance.now() / 160) : 1;
    for (const [lab, bw, word, tw2] of ws) { drawBadge(x, lab, px + bw / 2, y, r * (lab === glyphFor('A', f) ? pulse : 1), f, T.font); px += bw + 10 * u;
      x.fillStyle = '#ffffff'; x.font = sh.font(20); x.textAlign = 'left'; x.textBaseline = 'middle'; x.fillText(word, px, y); px += tw2 + 30 * u; }
  }

  function drawLoading(x, m) {
    if (globalThis.__ultraCard) { globalThis.__ultraCard(x, L.width, L.height, {title: o.title || '', tip: m.tip || '', shown: Math.min(1, m.progress || 0), sec: performance.now() / 1000}); return; }   // (the runtime draws the one loading card: ultra_loader.mjs)
    const u = sh.u, W = L.width, H = L.height;
    const g = x.createRadialGradient(W / 2, H * 0.42, 10, W / 2, H * 0.42, W * 0.7); g.addColorStop(0, T.loadGlow || '#1d1a16'); g.addColorStop(1, T.bg);
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    if (sh.logo) { const lw = Math.min(W * 0.8, 520 * u), lh = lw * sh.logo.height / sh.logo.width; x.drawImage(sh.logo, (W - lw) / 2, H * 0.3 - lh / 2, lw, lh); }
    else { x.font = sh.font(52); x.fillStyle = T.title; x.fillText(o.title || '', W / 2, H * 0.3); }
    const bw = Math.min(W * 0.6, 380 * u), bx = (W - bw) / 2, by = H * 0.6;
    x.fillStyle = 'rgba(255,255,255,.1)'; sh.round(x, bx, by, bw, 10 * u, 5 * u); x.fill();
    x.fillStyle = T.accent; sh.round(x, bx, by, Math.max(10 * u, bw * Math.min(1, m.progress || 0)), 10 * u, 5 * u); x.fill();
    x.font = sh.font(17, 400); x.fillStyle = T.dim;
    sh.wrap(x, m.tip || '', Math.min(W - 40 * u, 560 * u)).forEach((l, i) => x.fillText(l, W / 2, by + 44 * u + i * sh.px(17) * 1.3));
  }

  function draw() {
    const m = sh.menu;
    if (!m) { L.hidden = true; return; }
    L.hidden = false;
    // the selection breathes at 2 steps a second: a menu left up never shows the same picture for long, so the runtime's
    // screen watchdog (no frame shown for 6 s = screen-nodraw fault) never fires on a results or pause screen
    sh.beat = Math.floor(performance.now() / 500) % 2;
    const anim = sh.teaching() || m.animate ? Math.floor(performance.now() / 50) : 0;   // (the hand and the pulsing badge move)
    const s = gen + '|' + m.sel + '|' + (m.scroll || 0) + '|' + (m.progress || 0).toFixed(2) + '|' + sh.beat + '|' + anim + '|' + input.family + '|' + (m.sig ? m.sig() : '');
    if (s === sig) return; sig = s;
    const x = L.getContext('2d'); x.clearRect(0, 0, L.width, L.height); x.textBaseline = 'middle';
    if (m.draw) m.draw(x, m, sh); else if (m.kind === 'loading') drawLoading(x, m); else if (m.kind === 'tiles') drawTiles(x, m); else drawList(x, m);
    drawPrompts(x, m);
  }

  // ---- loading screen ----
  sh.logo = null;
  if (o.logo) { const img = new Image(); img.onload = () => { sh.logo = img; sig = ''; }; img.src = o.logo; }
  const tips = o.tips || [];
  const loadMenu = {kind: 'loading', progress: 0, tip: tips.length ? tips[Math.floor(Math.random() * tips.length)] : '', back: false};
  sh.loading = p => { if (sh.screen !== 'loading') return; loadMenu.progress = p; if (sh.menu !== loadMenu) { sh.menu = loadMenu; gen++; } draw(); };

  // ---- credits ----
  sh.credits = Array.isArray(o.credits) ? o.credits : [o.title || ''];
  if (typeof o.credits === 'string') {
    try { fetch(o.credits).then(r => r.ok ? r.text() : '').then(t => { if (t) sh.credits = creditsFromMarkdown(t, o.title); }).catch(() => {}); } catch (e) {}
  }

  // ---- standard screens ----
  const W2 = () => save.write();
  sh.saveNow = W2;
  sh.quit = () => { W2(); o.onQuit?.(); if (ULTRA) location.href = '/'; else if (window.parent !== window) { try { window.parent.postMessage({ultra: 'quit'}, '*'); } catch (e) {} sh.title(); } else sh.title(); };   // (in the web player's frame: the player closes the game)
  sh.title = () => {
    sh.close(); sh.screen = 'title'; audio.duck(false);
    const cont = o.hasContinue ? !!o.hasContinue() : false;
    // the standard title (UX-STANDARD.md): Play, the three online tiles when the game plays online, Settings, Quit
    const on = sh.online && sh.online.available();
    const m = {kind: 'tiles', title: o.title || '', back: false, items: [
      {icon: 'play', label: t('play'), act: () => sh.play(() => cont ? o.onContinue?.() : o.onNew?.())},
      ...(on ? [{icon: 'friends', label: t('playFriends'), act: () => sh.online.friends()},
        {icon: 'join', label: t('join'), act: () => sh.online.joinCode()},
        {icon: 'start', label: t('startFriends'), small: true, act: () => sh.online.start()}] : []),
      {icon: 'settings', label: t('settings'), act: () => sh.settings()},
      {icon: 'quit', label: t('quit'), act: () => sh.quit()}]};
    if (on) m.cols = 3;
    if (o.titleMenu) o.titleMenu(m, sh);
    sh.open(m); o.onTitle?.();
  };
  sh.play = f => { sh.close(); sh.screen = 'play'; audio.duck(false); input.clear(); f && f(); };
  sh.ask = (title, sub, yes) => sh.open({kind: 'tiles', title, sub, sel: 1, items: [{icon: 'go', label: t('yes'), act: yes}, {icon: 'back', label: t('no'), act: () => sh.back()}]});
  let pauseMenu = null;
  sh.pause = () => {
    if (sh.screen !== 'play') return;
    sh.screen = 'pause'; audio.duck(true); input.clear(); o.onPause?.();
    pauseMenu = {kind: 'tiles', title: t('pause'), sub: o.pauseSub ? o.pauseSub() : (save.ok ? t('saved') : t('noSave')), back: () => sh.resume(), items: [
      {icon: 'resume', label: t('resume'), act: () => sh.resume()}, {icon: 'settings', label: t('settings'), act: () => sh.settings()},
      ...(o.pauseItems ? o.pauseItems(sh).map(i => Object.assign({icon: 'play'}, i)) : []),
      {icon: 'quit', label: t('quit'), act: () => { W2(); sh.quit(); }}]};
    sh.open(pauseMenu);
  };
  sh.resume = () => { if (sh.screen !== 'pause') return; sh.close(); sh.screen = 'play'; audio.duck(false); input.clear(); o.onResume?.(); };
  sh.controls = () => sh.open({title: t('controls'), body: (o.controls || []).map(([k, v]) => ({kv: [k, v], c: T.title})), items: [{label: t('back'), act: () => sh.back()}]});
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
    m = sh.open({title: t('settings'), items: rows(), back: () => { W2(); sh.menu = sh.stack.pop() || null; gen++; if (!sh.menu) L.hidden = true; }});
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
  /** call every frame. Returns true while a menu has the screen (title, pause, any open menu): skip play input then. */
  sh.frame = () => {
    input.poll && input.poll();
    if (sh.online) sh.online.frame();
    if (sh.screen === 'movie') { if (movieSkip && (input.took('A') || input.took('B') || input.took('START'))) movieEnd && movieEnd(); return true; }
    if (sh.screen === 'play' && !sh.menu) {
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

  // online play (UX-STANDARD.md): o.online = {game, ver, maxPlayers, onStart({net, seat, isHost, players, room})}
  if (o.online) sh.online = createOnline(sh, o.online);

  sh.resize();
  sh.loading(0);
  return sh;
}
