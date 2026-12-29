// Checked-against: the kernel power_supply ABI (Documentation/ABI/testing/sysfs-class-power: capacity, status, current_now /
// current_avg negative while discharging, voltage_now / voltage_avg, charge_now / charge_full / charge_full_design, online,
// usb_type with the active type in [brackets], health), drivers/power/supply/rk817_charger.c on 6.12.79 (supplies "battery" and
// "rk817-charger"; current_avg and voltage_avg), r36-keys.py in r36os-build (smart charging: stops at 80 %, goes on at 75 %,
// honours settings.json power.smartCharge, writes /run/r36-charge.json {held, reason, hot, error}). 17 Dec 2026.
// THE BATTERY, read once for the whole console (0.3.6.2): the system layer (ultra_system.mjs) owns one reader; the header icon,
// the toasts, the low and very low warnings and Settings > Battery all show what it last saw. No other file reads the battery.
//   READ     async (fs/promises: the reads run on libuv's pool, never on the frame thread; an rk817 property is an i2c transfer).
//            The supply folders are found once, again every 60 s or when a read fails. Every 2 s: capacity, status, current,
//            voltage, the chargers' online. Every 30 s: charge_now/full/design, health, the charger's type, /run/r36-charge.json.
//   STATE    charging, full, held (plugged in, r36-keys stopped at 80 %), hot (plugged in, charging paused for heat), weak
//            (plugged in but the battery still drains), discharging; level ok, low (15 % and under), critical (5 % and under).
//   EVENTS   plugged, unplugged, weak (once per plug-in, after 3 readings running of net drain), full, low and critical
//            (each once per discharge: armed again only after a charge took the level back over its line).
//   ESTIMATE time to full or to empty from an exponentially smoothed current (2 minute time constant) and the gauge's charge,
//            or, where the gauge gives no charge, from the smoothed slope of the percentage; null until there is enough to say.
import {setTimeout, clearTimeout} from './ultra_realtime.mjs';
import {readFile, readdir as readdirCb} from 'node:fs';   /* (the callback forms: one request each in the pool, cheaper on the loop than fs/promises file handles) */
import path from 'node:path'; import os from 'node:os';

export const LOW = 15, CRITICAL = 5, SMART_STOP = 80, SMART_GO = 75;
const num = s => { if (s == null || s === '') return null; const v = +String(s).trim(); return Number.isFinite(v) ? v : null; };
const rdA = f => new Promise(ok => readFile(f, 'utf8', (e, s) => ok(e ? null : s.trim())));
const readdir = d => new Promise((ok, no) => readdirCb(d, (e, n) => e ? no(e) : ok(n)));

/** the supply folders under root: {battery, chargers: [...]} (a charger is any supply with an online file that is not the battery) */
export async function findSupplies(root) {
  let names = []; try { names = await readdir(root); } catch { return {battery: null, chargers: [], has: null}; }
  const out = {battery: null, chargers: [], has: null};
  for (const n of names.sort()) { const d = path.join(root, n), type = await rdA(path.join(d, 'type'));
    if (await rdA(path.join(d, 'scope')) === 'Device') continue;   /* (27 Dec 2026) a pad's own battery, on its cable or by Bluetooth: the kernel says it belongs to a device, not to the console */ // i18n-ok
    if (type === 'Battery' && !out.battery) { out.battery = d; try { out.has = new Set(await readdir(d)); } catch { out.has = null; } }   // i18n-ok
    else if (type && type !== 'Battery' && (await rdA(path.join(d, 'online'))) != null) out.chargers.push(d); }   // i18n-ok
  return out; }

/** what the charger is, as a word id: from usb_type ("Unknown SDP [DCP] CDP") or the supply's own type */
export function chargerKind(usbType, type) {
  const m = /\[([\w_]+)\]/.exec(usbType || ''), k = (m ? m[1] : (usbType && !/\s/.test(usbType) ? usbType : '')).toUpperCase();
  const named = {SDP: 'usb', DCP: 'wall', CDP: 'port', ACA: 'usb', C: 'usbc', PD: 'pd', PD_DRP: 'pd', PD_PPS: 'pd', APPLE_BRICK_ID: 'wall'}[k];
  if (named) return named; if (type === 'Mains') return 'wall'; if (type && /^USB/.test(type)) return 'usb'; return 'charger'; }   // i18n-ok

/** one reading: {at, cap, status, uA, uV, online} and, when slow, chargeNow/Full/Design, health, charge (r36-keys), kind */
export async function readSample(sup, {slow = false, chargeFile = null, now = Date.now()} = {}) {
  if (!sup || !sup.battery) return null; const b = sup.battery, f = n => sup.has && !sup.has.has(n) ? null : rdA(path.join(b, n));   /* (only the files this gauge has: a missing file is a thrown error, dear on the console) */
  const [cap, status, cn, ca, vn, va, cj, ...on] = await Promise.all([f('capacity'), f('status'), f('current_now'), f('current_avg'), f('voltage_now'), f('voltage_avg'), chargeFile && sup.chargeOk !== false ? rdA(chargeFile).then(v => { if (v == null && sup.chargeOk == null) sup.chargeOk = false; else sup.chargeOk = true; return v; }) : null, ...sup.chargers.map(c => rdA(path.join(c, 'online')))]);
  if (num(cap) == null) return null;
  const s = {at: now, cap: Math.max(0, Math.min(100, Math.round(num(cap)))), status: status || 'Unknown', uA: num(cn) ?? num(ca), uV: num(vn) ?? num(va),   // i18n-ok
    online: on.length ? on.some(v => v === '1') : null};
  try { s.charge = cj ? JSON.parse(cj) : null; } catch { s.charge = null; }   /* (r36-keys' file, on tmpfs: read every time, so a stop at 80 % is never taken for a weak charger) */
  if (slow) { const [chn, chf, chd, hl] = await Promise.all([f('charge_now'), f('charge_full'), f('charge_full_design'), f('health')]);
    s.chargeNow = num(chn); s.chargeFull = num(chf); s.chargeDesign = num(chd); s.health = hl && hl !== 'Unknown' ? hl : null;   // i18n-ok
    const live = sup.chargers.find((c, i) => on[i] === '1') || null;
    if (live) { const [ut, ty] = await Promise.all([rdA(path.join(live, 'usb_type')), rdA(path.join(live, 'type'))]); s.kind = chargerKind(ut, ty); } else s.kind = null; }
  return s; }

/** minutes as parts the caller words: {k: 'lt1'} | {k: 'm', m} | {k: 'hm', h, m}; m rounded to 5 past the first hour */
export function spanParts(min) { if (min == null || !Number.isFinite(min)) return null; let m = Math.max(0, Math.round(min));
  if (m < 1) return {k: 'lt1'}; if (m >= 60) m = Math.round(m / 5) * 5; const h = Math.floor(m / 60), r = m % 60; return h ? {k: 'hm', h, m: r} : {k: 'm', m}; }

// (the charger gives less and less over the last tenth: about this much longer than the current says)
export const TAPER_MIN = 35;
/** the tracker: feed it readings, it keeps the state and the smoothed estimate, and says what happened */
export function createTracker({tau = 120, weakMa = 30, weakRuns = 3, smart = () => true, warnAt = () => LOW} = {}) {
  const st = {last: null, slow: {}, ema: null, emaAt: 0, slope: null, slopeRef: null, plugged: null, weakRun: 0, weakSaid: false, warned: new Set(), fullSaid: false, samples: 0};
  const pluggedOf = s => s.online != null ? s.online : s.status === 'Charging' || s.status === 'Full';   // i18n-ok
  // held back on purpose: r36-keys says so, or the charger reads Not charging in the smart stop's band before that file caught up
  const heldOf = (plugged, c, s) => !!(plugged && (c && c.held && (c.reason === 'full' || c.reason === 'hot') || s.status === 'Not charging' && smart() && s.cap >= SMART_GO));   // i18n-ok
  function update(s) {
    const ev = []; if (!s) return ev;
    for (const k of ['chargeNow', 'chargeFull', 'chargeDesign', 'health', 'charge', 'kind', 'counted']) if (k in s) st.slow[k] = s[k];
    const plugged = pluggedOf(s), prev = st.last;
    if (st.plugged !== null && plugged !== st.plugged) { ev.push(plugged ? 'plugged' : 'unplugged'); st.weakRun = 0; st.weakSaid = false; st.fullSaid = false; st.ema = null; st.slope = null; st.slopeRef = null; st.samples = 0; }
    st.plugged = plugged;
    // the current, smoothed with a time constant (a plug in or out starts it again)
    if (s.uA != null) { if (st.ema == null) st.ema = s.uA; else { const dt = Math.max(0, (s.at - st.emaAt) / 1000), a = 1 - Math.exp(-dt / tau); st.ema += a * (s.uA - st.ema); } st.emaAt = s.at; }
    // the percentage's slope in %/h, smoothed, for a gauge with no current: over at least 3 minutes and one whole step
    if (!st.slopeRef) st.slopeRef = {at: s.at, cap: s.cap};
    else if (s.cap !== st.slopeRef.cap && s.at - st.slopeRef.at >= 180e3) { const r = (s.cap - st.slopeRef.cap) / ((s.at - st.slopeRef.at) / 3600e3); st.slope = st.slope == null ? r : st.slope + .4 * (r - st.slope); st.slopeRef = {at: s.at, cap: s.cap}; }
    st.samples++; st.last = s;
    const c = st.slow.charge, held = heldOf(plugged, c, s);
    // too weak: plugged in, not held back on purpose, and the battery still gives out current, three readings running
    const drain = s.uA != null ? s.uA < -weakMa * 1000 : s.status === 'Discharging';   // i18n-ok
    if (plugged && !held && s.status !== 'Full' && s.cap < 100 && drain) { if (++st.weakRun >= weakRuns && !st.weakSaid) { st.weakSaid = true; ev.push('weak'); } }   // i18n-ok
    else { st.weakRun = 0; if (st.weakSaid && s.uA != null && s.uA > weakMa * 1000) st.weakSaid = false; }   /* (it charges again: a later drain may be said again) */
    const full = plugged && (s.status === 'Full' || s.cap >= 100 || (c && c.held && c.reason === 'full'));   // i18n-ok
    if (full && !st.fullSaid) { st.fullSaid = true; if (prev) ev.push('full'); }   /* (full already at the first look: nothing just happened, so no card over a game that starts on the charger) */
    // the warnings: once each per discharge; a reading that jumps past both says only the very low one
    // (the first line is the player's, Settings > Battery > Low battery warning, 15 % at first; 0 turns it off; 5 % always)
    if (!plugged) { const lw = +warnAt(), is = Math.min(s.cap, s.volt ?? 100), now = [...new Set([lw > CRITICAL ? lw : 0, CRITICAL])].filter(lv => lv && is <= lv && !st.warned.has(lv)); now.forEach(lv => st.warned.add(lv)); if (now.includes(CRITICAL)) ev.push('critical'); else if (now.length) ev.push('low'); }
    else if (!st.weakSaid) for (const lv of [...st.warned]) if (s.cap > lv) st.warned.delete(lv);
    return ev; }
  /** what everything shows */
  function info() { const s = st.last; if (!s) return null; const c = st.slow.charge, plugged = st.plugged;
    const hot = !!(plugged && c && c.held && c.reason === 'hot'), held = !hot && heldOf(plugged, c, s);
    const state = !plugged ? 'discharging' : s.status === 'Full' || s.cap >= 100 ? 'full' : held ? 'held' : hot ? 'hot' : st.weakSaid ? 'weak' : 'charging';   // i18n-ok
    const is = Math.min(s.cap, plugged ? 100 : s.volt ?? 100), level = is <= CRITICAL ? 'critical' : is <= LOW ? 'low' : 'ok';
    const uA = st.ema ?? s.uA, watts = uA != null && s.uV ? uA * s.uV / 1e12 : null;
    const own = st.slow.counted, cap = own ? own.full : st.slow.chargeFull || st.slow.chargeDesign || null, now = own ? cap * s.cap / 100 : st.slow.chargeNow ?? (cap ? cap * s.cap / 100 : null);
    const target = smart() ? SMART_STOP : 100; let eta = null, toward = null;
    if (st.samples >= 3 && uA != null && Math.abs(uA) > 20e3 && now != null && cap) {
      if (state === 'charging' && uA > 0 && s.cap < target) { toward = 'full'; eta = Math.max(0, (cap * target / 100 - now) / uA * 60) + (target === 100 && s.cap < 95 ? TAPER_MIN : 0); }
      else if ((state === 'discharging' || state === 'weak') && uA < 0) { toward = 'empty'; eta = now / -uA * 60; } }
    else if (st.slope != null) { if (state === 'charging' && st.slope > .5 && s.cap < target) { toward = 'full'; eta = (target - s.cap) / st.slope * 60; } else if (!plugged && st.slope < -.5) { toward = 'empty'; eta = s.cap / -st.slope * 60; } }
    if (eta != null && !(eta <= 48 * 60)) { eta = null; toward = null; }
    const health = own ? (own.measured ? Math.max(1, Math.min(100, Math.round(100 * own.full / (st.slow.chargeDesign || own.full)))) : null) : st.slow.chargeFull && st.slow.chargeDesign ? Math.max(1, Math.min(100, Math.round(100 * st.slow.chargeFull / st.slow.chargeDesign))) : null;
    return {pct: s.cap, real: s.real ?? s.cap, plugged, state, level, status: s.status, watts, uA, uV: s.uV, eta, toward, estimating: eta == null && ['charging', 'discharging', 'weak'].includes(state),
      kind: plugged ? st.slow.kind || null : null, health, unmeasured: !!own && !own.measured, healthWord: st.slow.health || null, smart: smart(), target, chargeError: c && c.error || null, at: s.at}; }
  return {update, info, state: st}; }

// THE NUMBER THAT IS SHOWN (24 Dec 2026). The chip can start with a wrong one (8 % at 4.08 V, on a console the card had not met): gauge.py looks once, before the menu, and leaves the right one in /run/r36-gauge-first, because the
// driver reads the chip only every 8 s. Until that look is done (/run/r36-gauge-wait) no number is shown, for GAUGE_WAIT s after power-on at most. After the first number it moves one point in 30 s, so a correction later on is
// never a jump. What switches the console off uses the chip's own number (real).
export const GAUGE_WAIT = 25;
export async function firstLook(dir, up = os.uptime()) { if (up > GAUGE_WAIT * 4) return {}; const j = await rdA(path.join(dir, 'r36-gauge-first')); if (j) { try { const o = JSON.parse(j); return Number.isFinite(o.pct) && up < o.until ? {pct: Math.max(0, Math.min(100, Math.round(o.pct)))} : {}; } catch { return {}; } }
  return up < GAUGE_WAIT && (await rdA(path.join(dir, 'r36-gauge-wait'))) != null ? {wait: true} : {}; }
// THE WARNINGS GO BY THE VOLTAGE TOO, THE NUMBER DOES NOT (25 Dec 2026). A battery that said 40 % was empty: off at 3.347 V with no warning (24 Dec). A line under load then pinned the number itself to 15 %, and a console went from 65 to
// 15 % in three seconds with a third of its battery left. So: while the battery is used, a voltage that stays under a line for half a minute (every reading of it) brings that line's warning, once, until the charger comes; what is shown
// stays the counted number (the OS's gauge.py). At 0.8 A the console has about twenty minutes from the first line and ten from the second to 3.35 V, where it goes off.
export const LINES = [[3400, 5], [3450, 15]], LINE_READINGS = 15;
export function createVolt({lines = LINES, need = LINE_READINGS} = {}) { let mv = [], most = 100;
  return (s, plugged) => { if (plugged) { mv = []; most = 100; return most; } if (s.uV == null || !(s.uV > 2.8e6 && s.uV < 4.5e6) || s.uA > 0) return most;
    mv.push(s.uV / 1000); if (mv.length > need) mv.shift(); if (mv.length === need) { const top = Math.max(...mv); for (const [line, pct] of lines) if (top <= line) { most = Math.min(most, pct); break; } }
    return most; }; }
// what is on the screen moves one point in GLIDE_S seconds at most, up or down (the OS moves the chip's own number no faster; the chip's driver still jumps to 100 at the end of a charge until the OS looks again). After AWAY_S without
// a reading nobody was looking: the number is taken as it is.
export const GLIDE_S = 30, AWAY_S = 120;
export function createGlide() { let v = null, at = 0, last = 0; return (cap, now) => { if (v == null || now - last > AWAY_S || now < last) { v = cap; at = now; } else if (cap === v) at = Math.max(at, now - GLIDE_S); else if (now - at >= GLIDE_S) { v += Math.sign(cap - v); at = now; } last = now; return v; }; }
// what the OS counted: the full charge, and whether this console has measured it itself
export async function counted(dir) { const j = dir && await rdA(path.join(dir, 'r36-battery.json')); if (!j) return null; try { const o = JSON.parse(j); return o.full_mah >= 500 && o.full_mah <= 6000 ? {full: o.full_mah * 1000, measured: !!o.measured} : null; } catch { return null; } }

/** the reader (onSample after every reading, onChange only when something shown changed or happened): one chained timer (never two reads at once), async reads, onChange(info, events) when anything shown changed */
export function startBattery({root = '/sys/class/power_supply', chargeFile = '/run/r36-charge.json', every = 2000, slowEvery = 30000, smart, warnAt, onChange = () => {}, onSample = () => {}, lookDir = root === '/sys/class/power_supply' ? '/run' : null, uptime = os.uptime} = {}) {
  let waiting = false; const volt = createVolt(), glide = createGlide(); const tr = createTracker({smart, warnAt}); let sup = null, supAt = 0, slowAt = 0, timer = null, stopped = false, busy = null, reads = 0;
  const sig = i => JSON.stringify(i && [i.pct, i.plugged, i.state, i.level, i.toward, i.eta == null ? null : Math.round(i.eta / 5), i.kind, i.health, i.watts == null ? null : Math.round(i.watts * 10)]);
  async function once() { const now = Date.now(); if (!sup || now - supAt > 60000) { sup = await findSupplies(root); supAt = now; }
    const slow = now - slowAt >= slowEvery || !tr.state.last, s = await readSample(sup, {slow, chargeFile, now}); reads++; if (!s) sup = null;
    if (s) { const l = lookDir ? await firstLook(lookDir, uptime()) : {}; waiting = !!l.wait; if (waiting) return; s.real = l.pct ?? s.cap; s.volt = volt(s, s.online != null ? s.online : s.status === 'Charging' || s.status === 'Full'); if (slow) s.counted = await counted(lookDir);   /* i18n-ok (the kernel's words) */
      if (lookDir) s.cap = glide(s.real, uptime()); if (slow) slowAt = now; }
    const before = sig(tr.info()), ev = tr.update(s); if (ev.length || sig(tr.info()) !== before) onChange(tr.info(), ev); onSample(tr.info()); }
  function tick() { if (stopped) return Promise.resolve(); if (!busy) busy = once().catch(() => {}).finally(() => { busy = null; if (!stopped) { clearTimeout(timer); timer = setTimeout(tick, every); timer.unref && timer.unref(); } }); return busy; }
  const first = tick();
  return {info: () => tr.info(), now: tick, ready: first, waiting: () => waiting, reads: () => reads, stop: () => { stopped = true; clearTimeout(timer); }, tracker: tr}; }
// THE EMPTY STOP (0.3.7): the runtime powers off at the battery floor only when the voltage agrees, exactly as the OS backstop does
// (r36os-build r36-keys.py empty_policy: pct <= empty_percent and (no voltage or under 3.6 V)). The gauge alone said 0-2 % on a battery
// that was not flat (rk817 zeroes on one low reading, 0.3.7 battery-dtb.sh), and the console switched itself off with charge left.
// (24 Dec 2026) and under the board's critical voltage whatever the number says, again as the OS's empty_policy: a number that is wrong must not take the "Battery empty" screen away.
export const EMPTY_MV = 3600, CRITICAL_MV = 3350;
export function atEmpty(i, floorPct, criticalMv = CRITICAL_MV) { const pct = i && (i.real ?? i.pct); if (!i || i.plugged || !floorPct || pct == null) return false;
  if (criticalMv && i.uV != null && i.uV > 0 && i.uV / 1000 < criticalMv) return true; if (pct > floorPct) return false;
  return i.uV == null || i.uV / 1000 < EMPTY_MV; }
// THE R36S CHARGES FROM ITS DC PORT (0.3.7): on the R36S the OTG port takes no charge (the OS's usb-role.sh, e9b8190: a computer's 5 V
// reaches the port's VBUS sense, never the charger). When a computer comes up on the cable and the battery is not charging, say where it
// charges. The R36 Ultra charges over USB-C, so it is never said there.
export const dcPortHint = (deviceId, link, plugged) => deviceId === 'r36s' && !!link && !link.wifi && !plugged;
