// Checked-against: ultra_readouts.mjs (reads a game's page for readouts; nothing drives the console's stick lights).
// Lights for any game: window.ultraLights(name) sets a named state or a plain colour (a game written for the runtime
// calls it; in a normal browser the function is absent, so a game calls window.ultraLights?.(name)). For a game that
// cannot be changed, its ultra-game.json maps what the game shows on its page to lights:
//   "lights": {"states": {"idle": "heartbeat", "win": "rainbow"},
//     "rules": [{"mode": "white", "sel": "#gear", "changed": true, "hold": 300},     a flash when the text changes
//               {"mode": "cyan", "key": " "},                                       while a key is held
//               {"mode": "red", "sel": "#rpm-num", "above": 7000},                  by a number on the page
//               {"mode": "purple", "sel": "#boost", "var": "--boost", "above": 0.5},
//               {"mode": "rainbow", "sel": "#combo", "filled": true},               while an element has text
//               {"mode": "blue", "sel": "#air", "visible": true}, {"mode": "white", "sel": "#air", "visible": true, "ended": true, "hold": 300},
//               {"mode": "heartbeat", "menu": true}, {"mode": "green"}]}            first rule that holds wins
// The runtime only names a mode; the console's lights service (ultra-lights, UDP 127.0.0.1:8083) owns the device and
// limits how often it changes. Modes: red yellow green cyan blue purple white heartbeat rainbow off. While the game's loader
// shows (before it first plays) the runtime says "sunset" twice a second: the service steps the loader's colours (15 Dec 2026).
// THE OBJECT FORM (17 Dec 2026), for rev lights and limiter flashes:
//   window.ultraLights?.set({color: 'red', effect: 'flash', ms: 600})   effect: solid (the default), flash (colour and off, 3 a second),
//                                                                      breathe, rainbow, off; ms: how long, else until release()
//   window.ultraLights?.release()                                      back to the game's rules, or the console's own glow
// set() returns false for a colour or effect the lights cannot show. Breathe and rainbow are the lights' own (the stick lights take
// one of ten fixed modes, as on the stock firmware): their colour is not chosen. The player's fixed mode (Settings > Lights) wins.
import {performance, setInterval} from './ultra_realtime.mjs';
import dgram from 'node:dgram';
export const COLORS = ['red', 'yellow', 'green', 'cyan', 'blue', 'purple', 'white'], EFFECTS = ['solid', 'flash', 'breathe', 'rainbow', 'off'], FLASH_MS = 340;
// (a colour and an effect as the one mode the lights service takes; null when the lights cannot show it)
export const modeOf = (color, effect = 'solid') => effect === 'breathe' ? 'heartbeat' : effect === 'rainbow' ? 'rainbow' : effect === 'off' ? 'off'
  : (effect === 'solid' || effect === 'flash') && COLORS.includes(color) ? color : null;
export function mountLights(host) {
  const {document, cfg, keyFilters} = host, L = cfg.lights || {}, rules = L.rules || [], sock = dgram.createSocket('udp4'), PORT = +(process.env.ULTRA_LIGHTS_PORT || 8083); sock.unref(); sock.on('error', () => {});
  const MODES = ['red', 'yellow', 'green', 'cyan', 'blue', 'purple', 'white', 'heartbeat', 'rainbow', 'off'], held = new Set(), mem = rules.map(() => ({last: undefined, until: 0}));
  let asked = null, askedUntil = 0, flash = null, sent = '', beat = 0, played = false, sunAt = 0;
  const send = m => { if (host.lightsLocked) return;   /* (the player chose a fixed lights mode: ultra_system.mjs) */
    const t = performance.now(); if (m === sent && t - beat < 2000) return; sent = m; beat = t; sock.send(m, PORT, '127.0.0.1'); };   /* (the same mode again every 2 s only tells the service a game is still there) */
  const lights = host.G.ultraLights = (name, ms) => { const m = (L.states && L.states[name]) || name; if (!MODES.includes(m)) return false; asked = m; flash = null; askedUntil = ms ? performance.now() + ms : Infinity; return true; };
  lights.set = (o = {}) => { const fx = o.effect || 'solid', c = (L.states && L.states[o.color]) || o.color, until = o.ms ? performance.now() + o.ms : Infinity;
    const m = modeOf(c, fx); if (!m) return false;
    if (fx === 'flash') { flash = c; asked = c; } else { flash = null; asked = m; } askedUntil = until; return true; };
  lights.release = () => { asked = null; flash = null; askedUntil = 0; if (!host.lightsLocked) sock.send('release', PORT, '127.0.0.1'); return true; };   /* (the service goes back to its own glow at once) */
  keyFilters.unshift(e => { if (e.type === 'keydown') held.add(e.key); else held.delete(e.key); return false; });
  const holds = (r, i, t) => { const s = mem[i];
    if (r.menu !== undefined) return r.menu === (host.menuActive() || !host.playing());
    if (r.key !== undefined) return [].concat(r.key).some(k => held.has(k));
    if (!r.sel) return true;
    const e = host.el(r.sel), vis = !!e && e.offsetParent !== null, raw = !e ? '' : r.var ? e.style.getPropertyValue(r.var) : (e.textContent || '').trim(), n = parseFloat(raw);
    let now = r.visible !== undefined ? vis === r.visible : r.above !== undefined ? vis && n > r.above : r.below !== undefined ? vis && n < r.below : r.equals !== undefined ? vis && raw === r.equals : r.has !== undefined ? vis && raw.toUpperCase().includes(String(r.has).toUpperCase()) : r.filled ? vis && raw !== '' : vis;
    if (r.changed) { const was = s.last; s.last = raw; if (was !== undefined && was !== raw && vis) s.until = t + (r.hold || 300); return t < s.until; }
    if (r.ended) { const was = s.last; s.last = now; if (was === true && !now) s.until = t + (r.hold || 300); return t < s.until; }
    if (r.hold) { if (now) s.until = t + r.hold; return t < s.until; }
    return now; };
  setInterval(() => { try { const t = performance.now(); let m = null;
    if (!played) { if (host.playing()) played = true; else { if (!host.lightsLocked && t - sunAt >= 500) { sunAt = t; sock.send('sunset', PORT, '127.0.0.1'); } return; } }
    if (asked && t < askedUntil) m = flash ? (Math.floor(t / FLASH_MS) % 2 ? 'off' : flash) : asked; else { asked = null; flash = null; for (let i = 0; i < rules.length; i++) { const ok = holds(rules[i], i, t); if (ok && !m) m = rules[i].mode; } }   /* (every rule is looked at each time so "changed" and "ended" never miss a moment) */
    if (m) send(m); } catch (e) { host.fault(e); } }, 100).unref();
}
