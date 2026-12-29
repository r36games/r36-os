// Checked-against: the pad's own evdev node (rocknix-singleadc-joypad 7f3272ff: FF_RUMBLE through input_ff_create_memless on
// rumble-gpio, gpio-15 on the R36 Ultra, measured 12 Dec 2026 with ultra-run/compat/ultra_ff_test.py: an
// uploaded FF_RUMBLE effect of 400 ms held the line high for ~400 ms), /etc/r36/device.json "rumble" (r36os-build devices/*:
// the R36S has no motor, but its ROCKNIX tree still names pwm0 for one, so its pad reports FF_RUMBLE driving nothing),
// host.status() (the battery, ultra-run.mjs) and the W3C Gamepad extensions (GamepadHapticActuator playEffect/reset as
// Chromium ships it, and the older hapticActuators[].pulse). 17 Dec 2026.
// The rumble for every game: window.ultraRumble(strength 0..1, ms), navigator.vibrate, each pad's vibrationActuator
// (playEffect('dual-rumble', {duration, startDelay, strongMagnitude, weakMagnitude}) and reset()) and hapticActuators
// ([{type: 'vibration', pulse(value, ms)}]). The motor is a plain on/off GPIO, so a strength under 1 is made by pulsing it
// (on for strength x 30 ms of every 30 ms, by native/ultra_rumble.c). The player's Settings (Controls: Rumble on/off and strength) scale or stop it.
// Battery: the motor runs at most MAX_MS per call (a long effect still resolves at its own end), and not at all under
// LOW_BATTERY % unplugged. Absent pad, no FF, or a console whose device.json says it has no motor: every call is a quiet no-op.
import {performance, setTimeout, clearTimeout} from './ultra_realtime.mjs';
import {readdirSync, readFileSync, existsSync, writeFileSync, unlinkSync, writeFile} from 'node:fs';

const FF_RUMBLE = 0x50, PERIOD = 30;
export const MAX_MS = 1000, LOW_BATTERY = 5, EFFECT_MAX_MS = 5000;
// the first input device whose ff capability has FF_RUMBLE (the pad found by what it has, never by name)
export function findFF(sys = '/sys/class/input') {
  try { for (const d of readdirSync(sys).sort()) { if (!d.startsWith('event')) continue;
    try { const ff = readFileSync(sys + '/' + d + '/device/capabilities/ff', 'utf8').trim().split(/\s+/).map(w => w.padStart(16, '0')).join('');
      if (BigInt('0x' + ff) >> BigInt(FF_RUMBLE) & 1n) return '/dev/input/' + d; } catch {} } } catch {}
  return null;
}
// what the OS says about this console's motor: false (none), true, or null (not said: trust the pad's FF)
export function motorOf(file = '/etc/r36/device.json') {
  try { const r = JSON.parse(readFileSync(file, 'utf8')).rumble; if (r === false || (r && r.motor === false)) return false; if (r === true || (r && r.motor === true)) return true; } catch {}
  return null;
}
// what the console measured (r36os rumble.py detect, /var/lib/r36/rumble.json): {motor: true|false|null, via: {kind: 'pad'} |
// {kind: 'pin', chip, line}}. It wins over device.json: a measured "no motor" hides Rumble; a motor on a plain pin is driven there.
export function detectedOf(file = '/var/lib/r36/rumble.json') {
  try { const r = JSON.parse(readFileSync(file, 'utf8')); return {motor: r.motor === true ? true : r.motor === false ? false : null, via: r.via || null}; } catch { return {motor: null, via: null}; }
}
export const PIN_SERVER = '/usr/local/lib/r36/rumble.py';

export function mountRumble(host, o = {}) {
  const {G, log, ARG} = host, V = ARG.verbose ? (...a) => log('rumble:', ...a) : () => {};
  const sys = o.sys || process.env.ULTRA_RUMBLE_SYS || '/sys/class/input', devFile = o.deviceFile || process.env.ULTRA_DEVICE_FILE || '/etc/r36/device.json';
  const detFile = o.detectedFile || process.env.ULTRA_RUMBLE_DETECTED || '/var/lib/r36/rumble.json';
  const N = o.native || host.native || {}, now = o.now || (() => performance.now());
  let opened = false, tried = false, motor, det = null, detAt = -1e9;
  const stats = {uploads: 0, plays: 0, calls: 0, failed: 0, lowBattery: 0};
  // what happened, for the device report (devreport.py 'rumble'.runtime) and the link's report: the pad, the motor's thread, its last error. Written half a second later and off the game's
  // thread: a rumble in play never waits for a file
  const statusFile = o.statusFile || process.env.ULTRA_RUMBLE_STATUS || '/run/ultra-rumble.json'; let why = null, padDev = null, noteT = 0;
  const live = () => { const s = N.rumbleState ? N.rumbleState() : [0, 0, 0, 0]; stats.uploads = s[1]; stats.plays = s[2]; if (s[0] === 3 && opened) { opened = false; stats.failed++; why = 'motor thread ended: error ' + s[3]; } return s[0]; };
  const note = w => { if (w) why = w; if (ARG.offscreen && !o.statusFile || noteT) return; noteT = setTimeout(() => { noteT = 0; const s = live(); writeFile(statusFile, JSON.stringify({at: new Date().toISOString(), pad: padDev, open: s === 2, motor: motor ?? null, why, ...stats}), () => {}); }, o.noteMs ?? 500); noteT.unref && noteT.unref(); };
  const measured = () => { const t = now(); if (!det || o.refresh && t - detAt > 10000) { detAt = t; const d = detectedOf(detFile); det = {motor: d.motor ?? motorOf(devFile), via: d.via}; } return det; };   /* (a game looks once, while it loads: it was two file reads for every rumble. The menu, up from power-on, looks again: the console may still be measuring) */
  // the motor's own thread (native/ultra_rumble.c) opens the pad and does everything that can wait. Called while a game loads (warm), or by the first rumble if it was turned on later
  const open = () => { if (tried) return opened; if (ARG.offscreen && !process.env.ULTRA_RUMBLE_SYS && !o.native) return false; tried = true;
    // no motor measured (or device.json says none) only makes Rumble default off; a player who turns it on gets the pad path
    const d = measured(); motor = d.motor;
    if (motor === false) V('no motor measured; the player turned Rumble on: trying the pad');
    const pin = d.via && d.via.kind === 'pin' ? d.via : null, dev = pin ? pin.chip + ':' + pin.line : findFF(sys), py = pin ? o.python || ['/usr/bin/python3', '/usr/local/bin/python3'].find(existsSync) : null; padDev = dev;
    if (!dev || pin && !py || !N.rumbleOpen) { const w = !N.rumbleOpen ? 'an add-on without rumble' : dev ? 'no python3' : 'no FF_RUMBLE pad'; V('no rumble:', w); note(w); return false; }
    opened = pin ? N.rumbleOpen(1, pin.chip, pin.line, py, o.pinServer || PIN_SERVER) : N.rumbleOpen(0, dev, 0, '', ''); V('pad', dev, opened); note(opened ? 'motor thread started' : 'motor thread did not start'); return opened; };
  const dflt = () => measured().motor !== false;   // the player's choice; unset, what the console measured
  const setting = () => { try { const c = G.ultraSettings ? G.ultraSettings.get('controls') : null; const r = c ? c.rumble : undefined; return {on: r == null ? dflt() : r !== false, k: c ? (c.rumbleStrength ?? 100) / 100 : 1}; } catch { return {on: dflt(), k: 1}; } };
  const low = () => { try { const s = host.status ? host.status() : null; return !!s && s.battery != null && +s.battery < LOW_BATTERY && !s.plugged; } catch { return false; } };
  const stop = () => { if (opened) N.rumblePlay(0, 0); };
  const warm = () => { if (setting().on) open(); };   /* (while the game loads: Rumble off starts nothing) */
  const rumble = (strength = 1, ms = 120, opt = {}) => { stats.calls++; const s = setting(); if (opt.force) s.on = true;   // (force: the Settings test buzz, as the toggle turns on)
    const k = Math.max(0, Math.min(1, +strength || 0)) * s.k; ms = Math.max(0, Math.min(MAX_MS, +ms || 0));
    if (!s.on || k <= .02 || !ms) return false;
    if (low()) { stats.lowBattery++; return false; }
    if (!open()) return false;
    V('play', k.toFixed(2), ms + 'ms');
    if (stats.calls <= 3 || stats.calls % 50 === 0) note();
    return N.rumblePlay(k >= .9 ? ms : Math.max(8, PERIOD * k), ms) ? true : (live(), note(), false); };
  // the standard web Gamepad rumble (Chromium's GamepadHapticActuator): one effect at a time; a new one or reset() ends the
  // one playing with 'preempted'; the promise resolves 'complete' at the effect's own end, whether or not the motor ran
  let cur = null;
  const end = (e, r) => { if (!e || e.done) return; e.done = true; clearTimeout(e.t0); clearTimeout(e.t1); if (cur === e) cur = null; e.resolve(r); };
  const bad = (name, msg) => Promise.reject(typeof DOMException === 'function' && name !== 'TypeError' ? new DOMException(msg, name) : Object.assign(new TypeError(msg), {name}));
  const actuator = {type: 'dual-rumble', effects: ['dual-rumble'],
    canPlayEffectType: t => t === 'dual-rumble',
    playEffect(type, p = {}) {
      if (type !== 'dual-rumble') return bad('NotSupportedError', 'effect type not supported: ' + type);
      const num = (v, d) => v === undefined ? d : +v, dur = num(p.duration, 0), delay = num(p.startDelay, 0), strong = num(p.strongMagnitude, 0), weak = num(p.weakMagnitude, 0);
      if (![dur, delay, strong, weak].every(Number.isFinite) || dur < 0 || delay < 0 || strong < 0 || strong > 1 || weak < 0 || weak > 1) return bad('TypeError', 'bad effect parameters');
      if (cur) { end(cur, 'preempted'); stop(); }
      const d = Math.min(EFFECT_MAX_MS, dur), e = {done: false}; cur = e;
      return new Promise(resolve => { e.resolve = resolve;
        const go = () => { if (e.done) return; const k = Math.max(strong, weak * .6); if (k > 0 && d > 0) rumble(k, d); };
        if (delay > 0) { e.t0 = setTimeout(go, delay); e.t0.unref && e.t0.unref(); } else go();
        e.t1 = setTimeout(() => end(e, 'complete'), delay + d); e.t1.unref && e.t1.unref(); });
    },
    reset() { if (cur) end(cur, 'preempted'); stop(); return Promise.resolve('complete'); }};
  // the older Gamepad extensions API (Firefox, some web games): hapticActuators[0].pulse(value 0..1, ms) -> Promise<boolean>
  const haptic = {type: 'vibration', pulse: (value, ms) => Promise.resolve(!!rumble(+value, +ms))};
  G.ultraRumble = rumble; G.ultraRumble.stop = stop;
  // false when this console measured no motor (or device.json says none): Rumble then starts off in Settings, never hidden
  G.ultraRumble.available = dflt; G.ultraRumble.stats = () => { const s = live(); return {...stats, open: s === 2, motor: motor ?? null}; };
  host.rumbleActuator = actuator; host.rumbleHaptics = [haptic];
  // the status lights (ultra-lights service): a game owns only 'multiplayer'; ultraLed('multiplayer') lights green
  // blinking for 10 s (call it every few seconds while connected), ultraLed('off') ends it. Other states are the system's.
  const MP = '/run/ultra-mp'; let mpOn = false;
  G.ultraLed = state => { if (ARG.offscreen) return false; try { if (state === 'multiplayer') { writeFileSync(MP, String(Date.now())); mpOn = true; } else if (state === 'off' && mpOn) { unlinkSync(MP); mpOn = false; } else return false; return true; } catch { return false; } };
  host.onFinish && host.onFinish.push(() => { if (mpOn) try { unlinkSync(MP); } catch {} });
  host.onFinish && host.onFinish.push(() => { if (cur) end(cur, 'preempted'); stop(); live(); if (ARG.verbose) log('rumble stats', JSON.stringify(stats)); });
  return {rumble, stop, warm, actuator, haptics: host.rumbleHaptics, stats: G.ultraRumble.stats};
}
