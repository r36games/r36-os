// Checked-against: ultra_wifi_state.mjs (readWifi, wifiMachine, testState), ultra_system.mjs statusBar (the header Wi-Fi icon),
// games/_home/home.mjs (up from the tabs selects the icon, A opens Settings > Wi-Fi), ultra-run.mjs (--wifistate, --keys, --shot). 17 Dec 2026.
import './own_tmp.mjs'; import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync} from 'node:fs';
import path from 'node:path'; import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {readWifi, wifiMachine, testState, pickRadio} from './ultra_wifi_state.mjs';
// a fake radio: /sys/class/net/wlan0 {wireless, operstate, phy80211/rfkill0/soft}, /proc/net/wireless and a wpa_cli that prints a wpa_state
function radio() { const d = mkdtempSync(path.join(os.tmpdir(), 'wifi-')), net = path.join(d, 'net'), wl = path.join(d, 'wireless'), cli = path.join(d, 'wpa_cli'), st = path.join(d, 'wpa_state');
  const r = {ip: false, calls: 0, opts: {net, wireless: wl, wpaCli: cli, ipOf: () => r.ip},
    none() { mkdirSync(net, {recursive: true}); return r; },
    set({oper = 'down', q = 0, wpa = 'SCANNING', ip = false, rfkill = '0'} = {}) { const n = path.join(net, 'wlan0'); mkdirSync(path.join(n, 'wireless'), {recursive: true}); mkdirSync(path.join(n, 'phy80211', 'rfkill0'), {recursive: true});
      writeFileSync(path.join(n, 'operstate'), oper + '\n'); writeFileSync(path.join(n, 'phy80211', 'rfkill0', 'soft'), rfkill + '\n'); r.ip = ip;
      writeFileSync(wl, 'Inter-| sta-|   Quality        |   Discarded packets\n face | tus | link level noise |  nwid  crypt   frag  retry   misc | beacon | 22\n  wlan0: 0000   ' + q + '.  -60.  -256        0      0      0      0      0        0\n');
      writeFileSync(st, wpa); return r; },
    look: () => new Promise(res => readWifi(r.opts, res))};
  writeFileSync(cli, '#!/bin/sh\n[ "$1 $2 $3" = "-i wlan0 status" ] || exit 1\necho bssid=00:11:22:33:44:55\necho wpa_state=$(cat ' + st + ')\n'); chmodSync(cli, 0o755); return r; }
test('no radio: no icon', async () => { const r = radio().none(), step = wifiMachine({t0: 0}); assert.deepEqual(step(await r.look(), 1000), {st: 'off', bars: 0}); });
test('off -> connecting -> connected with bars from the signal', async () => { const r = radio(), step = wifiMachine({t0: 0, wait: 45000});
  r.set({rfkill: '1'}); assert.equal(step(await r.look(), 0).st, 'off', 'switched off (rfkill): no icon');
  r.set({wpa: 'INTERFACE_DISABLED'}); assert.equal(step(await r.look(), 500).st, 'off', 'the interface disabled in wpa_supplicant: no icon');
  for (const wpa of ['SCANNING', 'ASSOCIATING', '4WAY_HANDSHAKE', 'COMPLETED']) { r.set({wpa}); assert.deepEqual(step(await r.look(), 2000), {st: 'connecting', bars: 0}, wpa); }
  r.set({oper: 'up', q: 52, wpa: 'COMPLETED'}); assert.deepEqual(step(await r.look(), 3000), {st: 'connecting', bars: 0}, 'up, no address yet (DHCP): still connecting');
  r.set({oper: 'up', q: 52, ip: true}); assert.deepEqual(step(await r.look(), 4000), {st: 'connected', bars: 3}, '52/70 = 74 %: 3 bars');
  r.set({oper: 'up', q: 66, ip: true}); assert.deepEqual(step(await r.look(), 5500), {st: 'connected', bars: 4});
  r.set({oper: 'up', q: 10, ip: true}); assert.deepEqual(step(await r.look(), 7000), {st: 'connected', bars: 1}); });
test('connecting -> failed when nothing joins, and back to connecting on a new join', async () => { const r = radio(), step = wifiMachine({t0: 0, wait: 45000});
  r.set({wpa: 'SCANNING'}); assert.equal(step(await r.look(), 10000).st, 'connecting'); r.set({wpa: 'DISCONNECTED'}); assert.equal(step(await r.look(), 20000).st, 'connecting', 'a moment between scans is not a failure');
  r.set({wpa: 'SCANNING'}); assert.equal(step(await r.look(), 46000).st, 'failed', '45 s with nothing joined');
  assert.equal(step(await r.look(), 50000).st, 'failed', 'stays failed while it only scans');
  r.set({wpa: 'ASSOCIATING'}); assert.equal(step(await r.look(), 60000).st, 'connecting', 'a join under way (Settings, or a network in range)');
  r.set({oper: 'up', q: 40, ip: true}); assert.deepEqual(step(await r.look(), 62000), {st: 'connected', bars: 3});
  r.set({wpa: 'INACTIVE'}); assert.equal(step(await r.look(), 63000).st, 'failed', 'no network to join: failed at once');
  r.set({wpa: 'SCANNING'}); assert.equal(wifiMachine({t0: 0})(await r.look(), 1000, {dead: true}).st, 'failed', 'the radio not answering');
  assert.equal(wifiMachine({t0: 0})(await r.look(), 99000, {booting: true}).st, 'connecting', 'the radio may still be starting'); });
// (27 Dec 2026) a radio of its own and a Wi-Fi stick: the first in the list said "No Wi-Fi" while the stick was connected
test('two radios: the connected one counts, whichever is first in the list; none connected: the first, as before', async () => { const net = mkdtempSync(path.join(os.tmpdir(), 'radios-')), wl = path.join(net, '..', path.basename(net) + '.wireless'), radio = (n, oper) => { mkdirSync(path.join(net, n, 'wireless'), {recursive: true}); writeFileSync(path.join(net, n, 'operstate'), oper + '\n'); };
  let withIp = ''; const ipOf = n => n === withIp, look = () => new Promise(r => readWifi({net, wireless: wl, wpaCli: null, ipOf}, r)); writeFileSync(wl, 'a\nb\n wlan0: 0000 0. 0. 0\n wlan1: 0000 66. -40. -256\n'); mkdirSync(path.join(net, 'usb0')); writeFileSync(path.join(net, 'usb0', 'operstate'), 'up\n'); assert.equal(pickRadio({net, ipOf}), '', 'a cable is no radio');
  radio('wlan0', 'down'); radio('wlan1', 'up'); withIp = 'wlan1'; const o = await look(); assert.deepEqual([o.iface, o.up, o.ip], ['wlan1', true, true]); assert.deepEqual(wifiMachine({t0: 0})(o, 99000), {st: 'connected', bars: 4}, 'not "No Wi-Fi"');
  radio('wlan0', 'up'); assert.equal((await look()).iface, 'wlan1', 'both up: the one with an address'); withIp = 'wlan0'; assert.equal((await look()).iface, 'wlan0'); radio('wlan0', 'down'); radio('wlan1', 'down'); withIp = ''; const none = await look(); assert.deepEqual([none.iface, none.up], ['wlan0', false]); });
test('the test states', () => { assert.deepEqual(testState('connected3'), {st: 'connected', bars: 3}); assert.deepEqual(testState('connected'), {st: 'connected', bars: 4});
  assert.deepEqual(testState('failed'), {st: 'failed', bars: 0}); assert.equal(testState('nonsense'), null); assert.equal(testState(''), null); });

// ---- the real header in a real home menu run, off screen: the icon or none
const HERE = import.meta.dirname, NC = createRequire(path.join(HERE, 'ultra-run.mjs'))('@napi-rs/canvas');
const menu = (name, {wifi, keys = 'wait:1', at = 6, query = ''}) => { const st = mkdtempSync(path.join(os.tmpdir(), 'wifi-menu-')), shot = path.join(st, name + '.png');
  const r = spawnSync(process.execPath, ['ultra-run.mjs', '_home', '--site=' + path.join(HERE, 'games'), '--state=' + path.join(st, 'home'), '--offscreen', '--size=640x480', '--hz=60', '--nosound',
    '--seconds=' + (at + 4), '--query=welcome=0&fake=1' + query, '--keys=' + keys, '--shot=' + shot + '@' + at, '--evalat=' + (at + 1) + ':const c = ultraSystem.statusBoxes().clock; return {end: c ? (c.x + c.w) * innerWidth / 720 : null}', ...(wifi ? ['--wifistate=' + wifi] : [])],
    {cwd: HERE, encoding: 'utf8', timeout: 90e3, env: {...process.env, ULTRA_SETTINGS: path.join(st, 'settings.json'), ULTRA_STATE_ROOT: st, ULTRA_SHOTS: path.join(st, 'shots'),
      ULTRA_WIFI_FAKE: '', ULTRA_DEVICE_FILE: '/nonexistent', ULTRA_BOOT: '/nonexistent', ULTRA_START_FILE: ''}});
  const end = +(/evalat \{"end":([\d.]+)/.exec(r.stdout + r.stderr) || [])[1];   /* (where the clock ends, in pixels: its beginning moves with the minute) */
  return {log: (r.stdout || '') + (r.stderr || ''), end, shot}; };
const region = async (f, x0, y0, w, h) => { const im = await NC.loadImage(readFileSync(f)), c = NC.createCanvas(im.width, im.height), g = c.getContext('2d'); g.drawImage(im, 0, 0); return Buffer.from(g.getImageData(x0, y0, w, h).data); };
test('the status bar: no icon when off, the icon pushes the clock left when connecting, connected or failed', {timeout: 300e3}, async () => {
  const SIDE = 200, R = f => region(f, 420, 16, SIDE, 28), /* (23 Dec: the bar is top right, on the title's row, over the right end of the page) */ lit = (p, i) => p[i] > 200 && p[i + 1] > 200 && p[i + 2] > 200;
  // (the build computer has radios of its own, so the header with no test state is not the baseline: off is, the clock alone)
  const M = [menu('off', {wifi: 'off'}), menu('cn', {wifi: 'connecting'}), menu('ok', {wifi: 'connected3'}), menu('bad', {wifi: 'failed'})], [none, cn, okM, badM] = M.map(m => m.end), [ok, bad] = await Promise.all(M.slice(2).map(m => R(m.shot)));
  assert.ok(none > 440 && none < 620, 'off: no icon, only the clock (' + none + ')');
  for (const [n, b] of [['connecting', cn], ['connected', okM], ['failed', badM]]) assert.ok(b < none - 20, n + ': an icon (' + b + ' vs ' + none + ')');
  assert.notDeepEqual(bad, ok, 'failed does not look like connected'); });
// (23 Dec: there are no icons to walk to any more; Wi-Fi is in Settings, and settings_on_top.test.mjs opens it there)
