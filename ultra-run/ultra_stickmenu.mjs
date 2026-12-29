// Checked-against: ultra-run.mjs (host.pad.axes: the raw sticks; sendKey), ultra-padkeys.py (sends no stick keys while a program
// holds its line open, so in the home menu, the store, Settings and every game's pause menu the sticks did nothing: found on the
// console, 14 Dec 2026: the sticks did nothing in the menu), ultra_settings.mjs, ultra_system.mjs and ultra_menu.mjs (all
// key driven), kit/shell (its menu is the layer #shell-menu), 14 Dec 2026.
// THE STICKS IN MENUS: both sticks move like the D-pad, all four ways, one step a flick, repeating while held. It works in the
// console's own screens, over any game, and in a game's own menus; never while a game is being played.
// (the home menu and the store speed up while held, the same steps as the D-pad hold in games/_home/home.mjs; short menus keep one pace)
import {performance, setTimeout, setInterval, clearInterval} from './ultra_realtime.mjs';
export const REPEAT = {first: 400, next: 140, on: .5, off: .3, hold: 40}, BROWSE = {...REPEAT, first: 320, next: 150, shrink: .88, least: 55};

/** Pure: feed (x1, y1, x2, y2, t, active) and get '' or U D L R to press now. */
export function stickSteps(R = REPEAT) {
  let dir = '', at = 0, gap = 0, armed = false, was = false;
  return (x1, y1, x2, y2, t, active) => {
    if (!active) { dir = ''; was = false; return ''; }
    const one = Math.hypot(x1, y1) >= Math.hypot(x2, y2), x = one ? x1 : x2, y = one ? y1 : y2, ax = Math.abs(x), ay = Math.abs(y), m = Math.max(ax, ay);
    if (!was) { was = true; armed = m < R.off; }                       // a stick still held from play counts once it has been let go
    if (!armed) { if (m < R.off) armed = true; return ''; }
    if (dir) { const v = {U: -y, D: y, L: -x, R: x}[dir]; if (v > R.off && !(m > R.on && v < m * .6)) { if (t >= at) { at = t + gap; gap = Math.max(R.least || 0, gap * (R.shrink || 1)); return dir; } return ''; } dir = ''; }
    if (m < R.on) return '';
    dir = ax > ay ? (x > 0 ? 'R' : 'L') : y > 0 ? 'D' : 'U'; at = t + R.first; gap = R.next; return dir;
  };
}

const KEY = {U: 'PageUp', D: 'PageDown', L: 'ArrowLeft', R: 'ArrowRight'};
export function mountStickMenu(host) {
  const {pad, cfg, ARG, document} = host, home = !!cfg.home || !!cfg.storeApp || !!cfg.settingsApp || ['store', 'together', 'connect'].includes(host.game);
  const step = stickSteps(home && !cfg.settingsApp ? BROWSE : REPEAT); let seen = false, layer = null;
  const system = () => home || !!(host.settings && host.settings.isOpen()) || host.keyboardOpen() || !!(host.system && host.system.isOpen()) || !!host.ratingOpen || !!(host.trustUp && host.trustUp()) || !!(host.asks && host.asks());
  const shellMenu = () => { if (!layer || !layer.isConnected) layer = document.getElementById('shell-menu'); return !!layer && !layer.hidden; };
  // a game that says itself when its menu is up (window.__uiNav, as HEAVE does: its HUD stays up while paused, so "playing" alone missed it)
  const own = () => { const f = host.G && host.G.__uiNav; return typeof f === 'function' && !!f(); };
  // 2: a menu for certain (the game's own stick reading rests); 1: the game says it is not being played; 0: play
  const state = () => { if (host.pictureUp && host.pictureUp()) return 0; if (system() || host.menuActive() || shellMenu() || own()) return 2; if (host.fullPad || !cfg.playing) return 0; if (host.playing()) { seen = true; return 0; } return seen ? 2 : 1; };
  // which screen takes the buttons (ultra_settings.mjs: keys of their own there): 'system' one of the console's, 'menu' a game's own for certain ("not playing" alone is no proof), '' play
  host.screenUp = () => system() ? 'system' : !(host.pictureUp && host.pictureUp()) && (host.menuActive() || shellMenu() || own()) ? 'menu' : '';
  let st = 0; host.stickMenu = () => st === 2; host.stickInMenu = () => st > 0;
  const serviceKeys = !!ARG.pad && cfg.pad === false;   // (then the pad service itself sends the left stick's sides and the right stick's up and down as keys)
  const go = () => { const a = pad.axes; st = state(); const d = step(serviceKeys ? 0 : a[0], a[1], a[3], serviceKeys ? 0 : a[4], performance.now(), st > 0 && !(host.settings && host.settings.waking && host.settings.waking()));   /* (a stick that woke the screen counts once it has been let go) */
    if (d) { host.sendKey(true, KEY[d]); setTimeout(() => host.sendKey(false, KEY[d]), REPEAT.hold).unref(); } };
  // the opening controls picture (kit/controls card.mjs) goes up and comes down: said once each in the log, so a scripted walk knows
  // its next press will reach the game (14 Dec 2026)
  if (host.fullPad) { let up = false; const iv = setInterval(() => { const c = document.getElementById('controls-card'), on = !!c && !c.hidden; if (on && !up) { up = true; host.log('controls-picture up'); } else if (up && !on) { host.log('controls-picture gone'); clearInterval(iv); } }, 100); iv.unref(); }
  pad.on(type => { if (type === 3) go(); }); setInterval(go, 33).unref();
}
