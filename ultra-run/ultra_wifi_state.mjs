// Checked-against: ultra_settings.mjs (Settings > Wi-Fi: wpa_cli on the R36 Ultra, ultraSettings.wifi.dead()), the OS r36-wifi@.service
// (ip link up, wpa_supplicant -B, dhcpcd -4; the unit waits for the menu, so the radio is down for a while after boot). 17 Dec 2026.
// THE WI-FI STATE the header icon shows, like a phone:
//   off         no radio, the profile has no Wi-Fi, or the radio is switched off (rfkill, wpa INTERFACE_DISABLED): no icon
//   connecting  scanning, associating, the handshake, or up without an IPv4 address yet (DHCP): the bars fill in turn
//   connected   up with an address: solid, bars 1-4 from the signal (/proc/net/wireless link quality of 70)
//   failed      nothing joined for WAIT ms (or wpa INACTIVE: no network to join, or the radio not answering): dim with a small x
// Read cheaply: the kernel first (operstate, the address, /proc/net/wireless); wpa_cli status only while the link is not up.
// wpaCli null: the kernel only, no program started (while a program starts, a fork of it holds its thread; 0.3.6).
import {readFileSync, readdirSync, existsSync} from 'node:fs';
import {execFile} from 'node:child_process';
import {networkInterfaces} from './ultra_netcards.mjs';
const PROGRESS = /^(AUTHENTICATING|ASSOCIATING|ASSOCIATED|4WAY_HANDSHAKE|GROUP_HANDSHAKE|COMPLETED)$/;
export const barsOf = q => q >= 75 ? 4 : q >= 50 ? 3 : q >= 25 ? 2 : 1;
// WHICH RADIO (27 Dec 2026): a console can have two, its own and a Wi-Fi stick, and the first one in the list said "No Wi-Fi" while the stick was connected. Any radio that is up counts: up with an address, else up, else the first. '' when there is none
export function pickRadio({net = '/sys/class/net', ipOf = n => (networkInterfaces()[n] || []).some(a => a.family === 'IPv4' && !a.internal)} = {}) {
  let l = []; try { l = readdirSync(net).filter(d => existsSync(net + '/' + d + '/wireless')); } catch {} if (l.length < 2) return l[0] || '';
  const up = l.filter(n => { try { return readFileSync(net + '/' + n + '/operstate', 'utf8').trim() === 'up'; } catch { return false; } }); return up.find(ipOf) || up[0] || l[0]; }
// one look at the radio: {radio: false} | {radio, off, up, ip, q, wpa} (wpa: the wpa_state, '' when wpa_cli has no answer)
export function readWifi({net = '/sys/class/net', wireless = '/proc/net/wireless', wpaCli = 'wpa_cli', ipOf = n => (networkInterfaces()[n] || []).some(a => a.family === 'IPv4' && !a.internal)} = {}, done) {
  const n = pickRadio({net, ipOf}); if (!n) return done({radio: false});
  const rd = f => { try { return readFileSync(f, 'utf8').trim(); } catch { return ''; } };
  let off = false; try { const p = net + '/' + n + '/phy80211'; for (const d of readdirSync(p)) if (d.startsWith('rfkill') && rd(p + '/' + d + '/soft') === '1') off = true; } catch {}
  const up = rd(net + '/' + n + '/operstate') === 'up', ip = up && ipOf(n), m = new RegExp('^\\s*' + n + ':\\s+\\S+\\s+(\\d+)', 'm').exec(rd(wireless)), q = m ? Math.min(100, Math.round(+m[1] * 100 / 70)) : 0;
  const o = {radio: true, iface: n, off, up, ip, q, wpa: ''}; if (off || ip || !wpaCli) return done(o);
  execFile(wpaCli, ['-i', n, 'status'], {encoding: 'utf8', timeout: 1500}, (e, out) => { const w = /^wpa_state=(\S+)/m.exec(String(out || '')); o.wpa = w ? w[1] : ''; done(o); }); }
// the state from the looks so far: step(look, now, extra) -> {st, bars}; extra.dead (the radio not answering), extra.booting (the radio may still be starting)
export function wifiMachine({wait = 45000, t0 = Date.now()} = {}) { let since = t0, failed = false;
  return function step(o, now = Date.now(), {dead = false, booting = false} = {}) {
    if (!o || o.off || o.wpa === 'INTERFACE_DISABLED') { since = now; failed = false; return {st: 'off', bars: 0}; }
    if (!o.radio) { if (booting) return {st: 'connecting', bars: 0}; since = now; failed = false; return {st: 'off', bars: 0}; }
    if (o.ip) { since = now; failed = false; return {st: 'connected', bars: barsOf(o.q)}; }
    if (dead || o.wpa === 'INACTIVE') { failed = true; return {st: 'failed', bars: 0}; }
    if (o.up || PROGRESS.test(o.wpa)) { if (failed) since = now; failed = false; }   /* (progress: a join under way; a new window to finish it) */
    if (!failed && now - since >= wait && !booting) failed = true;
    return failed ? {st: 'failed', bars: 0} : {st: 'connecting', bars: 0}; }; }
// a test state (--wifistate / ULTRA_WIFI_STATE): off | connecting | failed | connected | connected0..4
export function testState(s) { const m = /^(off|connecting|failed|connected)([0-4])?$/.exec(String(s || '')); return m ? {st: m[1], bars: m[1] === 'connected' ? (m[2] === undefined ? 4 : +m[2]) : 0} : null; }
