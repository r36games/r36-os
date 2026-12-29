// Checked-against: ultra-run.mjs host.pad (raw evdev events, A/B swapped and the R36S's 0..18 turned into -1800..1800 already),
// ultra-padkeys.py (sends only the left stick's X and the right stick's Y, B R1 L2 R2 all as a space, reach learned per
// direction: this unit's sticks stop at 66 to 99 % of the range), ultra_settings.mjs (map, swaps, hold, turbo), 14 Dec 2026.
//
// THE FULL PAD, only for a game whose ultra-game.json says "layout": {"type": "..."}. Every other game keeps the pad it was
// written for. navigator.getGamepads()[0] is then one standard gamepad, the same one the web player gives:
//   buttons 0 A bottom, 1 B right, 2 X left, 3 Y top (jobs, by place: ultra_padkind.mjs), 4 L1, 5 R1, 6 L2, 7 R2, 8 SELECT, 9 START, 10 L3, 12-15 D-pad;
//   axes 0 left X, 1 left Y, 2 right X, 3 right Y, -1..1, down positive; pad.presses[i] counts presses, so a tap that starts
//   and ends between two frames is never lost; pad.slack is how far this unit's sticks rest from centre.
// Calibration: the resting point of each axis (median of the last rests) and the reach of each direction (a full push is
// 90 % of the furthest seen three readings running), kept per device in state/pad-cal.json. No curve and no dead zone here:
// kit/controls does both, so a round dead zone is possible.
import {performance, setTimeout, setInterval} from './ultra_realtime.mjs';
import {DISK, swap as swapFile} from './ultra_saves.mjs';
import {readFileSync, writeFileSync, renameSync, mkdirSync} from 'node:fs';
import {writeFile, rename, mkdir} from 'node:fs/promises';
import path from 'node:path';
import {buttonTarget} from './ultra_settings.mjs'; import {padProfile} from './ultra_padkind.mjs';

export const INDEX = {A: 0, B: 1, X: 2, Y: 3, L1: 4, R1: 5, L2: 6, R2: 7, SELECT: 8, START: 9, L3: 10, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15};
const AXES = [0, 1, 3, 4];   // evdev ABS_X, ABS_Y, ABS_RX, ABS_RY
const REACH0 = .74, FULL = .9, REST_MAX = .12;

/** One axis: raw -1..1 in, centred and scaled -1..1 out. Pure, so node can test it. */
export function axisCal(saved = {}) {
  const c = {rests: (saved.rests || []).slice(-7), lo: saved.lo || REACH0, hi: saved.hi || REACH0}, last = [0, 0, 0]; let raw = 0, at = 0, rested = true;
  const mid = () => { if (!c.rests.length) return 0; const s = [...c.rests].sort((a, b) => a - b); return s[s.length >> 1]; };
  return {c, mid, get raw() { return raw; },
    feed(v, t = 0) { raw = v; at = t; rested = false; last.shift(); last.push(v); const o = last.map(x => x - mid());
      if (Math.min(...o) > 0) c.hi = Math.min(1, Math.max(c.hi, Math.min(...o))); else if (Math.max(...o) < 0) c.lo = Math.min(1, Math.max(c.lo, -Math.max(...o))); },
    /** still for `ms` and near the middle: that is where this stick rests now */
    rest(t, ms = 1500) { if (rested || t - at < ms || Math.abs(raw) > REST_MAX) return false; rested = true; c.rests.push(raw); if (c.rests.length > 7) c.rests.shift(); return true; },
    slack() { const m = mid(); return c.rests.length ? Math.max(...c.rests.map(r => Math.abs(r - m) / (FULL * (r < m ? c.lo : c.hi)))) : 0; },
    get value() { const v = raw - mid(), f = FULL * (v < 0 ? c.lo : c.hi); return Math.max(-1, Math.min(1, v / f)); }};
}

export function mountFullPad(host, pads) {
  const FILE = path.join(process.env.ULTRA_STATE_ROOT || host.STATE || path.join(host.HERE, 'state'), 'pad-cal.json'), id = (host.device && host.device.id) || 'pad';
  let all = {}; try { all = JSON.parse(readFileSync(FILE, 'utf8')); } catch {}
  const cal = AXES.map((a, i) => axisCal((all[id] || [])[i]));
  const btn = () => ({pressed: false, touched: false, value: 0});
  const pad = {id: 'Ultra full pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({length: 17}, btn), presses: new Array(17).fill(0), slack: 0, full: true, calibration: () => cal.map(c => ({mid: c.mid(), lo: c.c.lo, hi: c.c.hi, slack: c.slack()}))};
  const down = new Map(), latched = new Set(), turbo = new Set(); let saveAt = 0, sig = '';
  // (while Settings or the keyboard is up the game's pad is at rest; what was held then must be let go before it counts again)
  const away = () => !!(host.stickMenu && host.stickMenu()) || !!(host.settings && host.settings.isOpen && host.settings.isOpen()) || !!(host.keyboardOpen && host.keyboardOpen());
  const ctl = () => { try { return host.settings ? host.settings.get('controls') : null; } catch { return null; } };
  // (HOLD START, ultra-run.mjs holdStart: the button that acts as START is held back while it is down; a release before the
  // second lights button 9 for 100 ms then, with the key side's tap (holdStart.onTap); a hold that went home lights nothing)
  const startHeld = new Set();
  if (host.holdStart) host.holdStart.onTap.push(() => { down.set('START tap', 'START'); pad.presses[INDEX.START]++; setTimeout(() => down.delete('START tap'), 100); });
  host.padButton = (name, v) => { const c = ctl(), HS = host.holdStart;
    if (HS && (v ? buttonTarget(c, name) === 'START' && !away() && HS.on() && !(host.pad && host.pad.held && host.pad.held(0x13a)) : startHeld.has(name))) {
      if (v) { startHeld.add(name); return; }
      startHeld.delete(name); return; }
    if (v) { if (away()) return; const t = buttonTarget(c, name); if (t === 'NONE') return;
      if (c && c.hold && c.hold[name] && latched.has(name)) { latched.delete(name); down.delete(name); return; }
      if (c && c.hold && c.hold[name]) latched.add(name); down.set(name, t); if (c && c.turbo && c.turbo[name]) turbo.add(name); const i = INDEX[t]; if (i !== undefined) pad.presses[i]++; }
    else if (!latched.has(name)) { down.delete(name); turbo.delete(name); } };
  host.padAxis = (code, v) => { const i = AXES.indexOf(code); if (i >= 0) cal[i].feed(v, performance.now()); };
  // (15 Dec 2026) the save every 10 s in play is written off the game thread (libuv's pool): a synchronous write on the SD card stalled a
  // frame. Only the save at exit stays synchronous, so it is on the card before the process ends. One write in flight at a time.
  let writing = false;
  const save = (sync = true) => { const o = cal.map(c => ({rests: c.c.rests.map(x => +x.toFixed(3)), lo: +c.c.lo.toFixed(3), hi: +c.c.hi.toFixed(3)})), s = JSON.stringify(o); if (s === sig) return; all[id] = o;
    if (!sync) { if (writing) return; sig = s; writing = true; const body = JSON.stringify(all);
      Promise.resolve().then(() => mkdir(path.dirname(FILE), {recursive: true})).then(() => DISK.putLater(FILE + '.new', body)).then(() => rename(FILE + '.new', FILE)).catch(() => { sig = ''; }).finally(() => { writing = false; }); return; }
    sig = s; try { mkdirSync(path.dirname(FILE), {recursive: true}); swapFile(FILE, JSON.stringify(all)); } catch {} };
  let tOn = true, tAt = 0;
  pads.list = [pad];
  Object.defineProperty(pads, 'open', {get: () => true, set() {}, configurable: true});
  pads.refresh = () => { const t = performance.now(), off = away(); if (off) { down.clear(); latched.clear(); turbo.clear(); }
    let sl = 0; cal.forEach((c, i) => { c.rest(t); sl = Math.max(sl, c.slack()); pad.axes[i] = off ? 0 : c.value; }); pad.slack = sl;
    if (t - tAt > 50) { tAt = t; tOn = !tOn; if (tOn) for (const n of turbo) { const i = INDEX[down.get(n)]; if (i !== undefined) pad.presses[i]++; } }
    const on = new Set(); for (const [n, b] of down) if (!turbo.has(n) || tOn) on.add(INDEX[b]);
    if (host.padNudge > t && !off) on.add(16);   /* (ultra_playstate.mjs: a key closed the opening picture) */
    pad.buttons.forEach((b, i) => { b.pressed = b.touched = on.has(i); b.value = on.has(i) ? 1 : 0; }); pad.timestamp = t;
    if (t - saveAt > 10000) { if (saveAt) save(false); saveAt = t; } };
  host.onFinish.push(() => save(true));
  return pad;
}

// ---- PLAYERS 2, 3, 4: any other pad plugged in or paired (Settings > Bluetooth): Xbox, PlayStation, Switch Pro, 8BitDo.
// Found like the console's own pad (a south button and START, never by name), the console's own node skipped. Each is one
// standard gamepad at navigator.getGamepads()[1..], read straight from its Linux input node. The kernel drivers (hid-playstation,
// hid-nintendo, hid-microsoft, xpad, hid-generic) already give the standard codes; only the stick ranges differ (0..255,
// 0..65535, signed): the resting value at connect is the middle and the range is guessed from it, then widened by the travel seen.
import {openSync, readSync, closeSync, readdirSync as rd, constants as fsK} from 'node:fs'; import {everyOf} from './ultra_report.mjs';
const BTN = {0x131: 0, 0x130: 1, 0x133: 2, 0x134: 3, 0x136: 4, 0x137: 5, 0x138: 6, 0x139: 7, 0x13a: 8, 0x13b: 9, 0x13d: 10, 0x13e: 11, 0x220: 12, 0x221: 13, 0x222: 14, 0x223: 15, 0x13c: 16};
// (the four faces by job, after the pad's own profile has said which is which)
const STICK = {0: 0, 1: 1, 3: 2, 4: 3}, TRIG = {2: 6, 5: 7};   // ABS_X Y RX RY -> axes; ABS_Z RZ -> L2 R2 as values
/** one stick or trigger axis: first value = rest; range guessed from where it rests, widened by travel */
export function rangeAxis() { let rest = null, lo = 0, hi = 0;
  return {feed(v) { if (rest === null) { rest = v; const g = Math.abs(v) > 1000 ? Math.abs(v) : Math.abs(v) > 60 ? 128 : 32767; lo = rest - g; hi = rest + g; } if (v < lo) lo = v; if (v > hi) hi = v; },
    stick(v) { const d = v - rest; return Math.max(-1, Math.min(1, d < 0 ? d / (rest - lo) : d / (hi - rest))); },
    trig(v) { const span = Math.max(hi, 255) - Math.min(rest, 0) || 1; return Math.max(0, Math.min(1, (v - Math.min(rest, 0)) / span)); }}; }
export function mountExtraPads(host, pads, own = () => null) {
  pads.extra = []; const open = new Map(), buf = Buffer.alloc(24 * 64);
  const isPadNode = d => { try { const bits = BigInt('0x' + readFileSync('/sys/class/input/' + d + '/device/capabilities/key', 'utf8').trim().split(/\s+/).map(w => w.padStart(16, '0')).join('')); return !!(bits >> 0x130n & 1n) && !!(bits >> 0x13bn & 1n); } catch { return false; } };
  const name = d => { try { return readFileSync('/sys/class/input/' + d + '/device/name', 'utf8').trim(); } catch { return 'Pad'; } };
  const vendor = d => { try { return readFileSync('/sys/class/input/' + d + '/device/id/vendor', 'utf8').trim(); } catch { return ''; } };
  const reindex = () => { pads.extra = [...open.values()].map(o => o.pad); pads.extra.forEach((p, i) => { p.index = i + 1; }); pads.extraV = (pads.extraV || 0) + 1; };
  const look = () => { let list = []; try { list = rd('/sys/class/input').filter(d => d.startsWith('event')); } catch { return; }
    const mine = own(); let changed = false;
    for (const d of list) { if (open.has(d) || '/dev/input/' + d === mine || !isPadNode(d) || name(d) === 'r36-link-joypad') continue;   /* (the devkit's link pad is the pad's twin, read by host.pad, never a player) */ let fd; try { fd = openSync('/dev/input/' + d, fsK.O_RDONLY | fsK.O_NONBLOCK); } catch { continue; }
      const pad = {id: name(d), index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({length: 17}, () => ({pressed: false, touched: false, value: 0})), vibrationActuator: null};
      open.set(d, {fd, pad, ax: new Map(), map: padProfile({name: pad.id, vendor: vendor(d)}).map}); changed = true; host.log && host.log('player pad ' + pad.id + ' /dev/input/' + d); }
    if (changed) reindex(); };
  const set = (b, v) => { b.value = v; b.pressed = b.touched = v > .5; };
  const away = () => !!(host.settings && host.settings.isOpen && host.settings.isOpen()) || !!(host.keyboardOpen && host.keyboardOpen());
  const pump = () => { const off = away();
    for (const [d, o] of open) { for (;;) { let n = 0; try { n = readSync(o.fd, buf, 0, buf.length, null); } catch (e) { if (e && e.code === 'EAGAIN') break; try { closeSync(o.fd); } catch {} open.delete(d); o.pad.connected = false; reindex(); break; } if (n < 24) break;
        for (let i = 0; i + 24 <= n; i += 24) { const type = buf.readUInt16LE(i + 16), sent = buf.readUInt16LE(i + 18), code = type === 1 && o.map[sent] || sent, v = buf.readInt32LE(i + 20), p = o.pad;
          if (type === 1 && BTN[code] !== undefined && v !== 2) set(p.buttons[BTN[code]], v ? 1 : 0);
          else if (type === 3 && (STICK[code] !== undefined || TRIG[code] !== undefined)) { let a = o.ax.get(code); if (!a) o.ax.set(code, a = rangeAxis()); a.feed(v);
            if (STICK[code] !== undefined) p.axes[STICK[code]] = a.stick(v); else set(p.buttons[TRIG[code]], a.trig(v)); }
          else if (type === 3 && (code === 0x10 || code === 0x11)) { const [neg, pos] = code === 0x10 ? [14, 15] : [12, 13]; set(p.buttons[neg], v < 0 ? 1 : 0); set(p.buttons[pos], v > 0 ? 1 : 0); }
          p.timestamp = performance.now(); } }
      if (off) { o.pad.axes.fill(0); for (const b of o.pad.buttons) set(b, 0); } } };
  look(); everyOf(host)('pads', look, 2000); setInterval(pump, 10).unref();
  return pads.extra; }
