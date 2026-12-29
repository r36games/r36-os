// Checked-against: ultra_wifiscan.mjs (makeScanner, wpaJob, WPA_LIST), ultra_children.mjs (run), ultra_settings.mjs wifiScan (the press
// and the redraw call scan({force}) and scan() exactly like this), lang/en.mjs + lang/es.mjs (set.wifi.searching, set.wifi.couldNotSearch).
// 17 Dec 2026, on the R36 Ultra, 0.3.4: Settings > Wi-Fi > Look again, the console got hot and froze. Against a fake wpa_cli
// (a scan that takes 3 s, and one that hangs): ten fast presses give one scan process at a time, the frame loop is never held
// over 100 ms, this program uses under 30 % of a core over the 10 s, the hang ends in the timeout, and nothing scans in a loop.
import './own_tmp.mjs'; import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, readFileSync, chmodSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {makeScanner, wpaJob} from './ultra_wifiscan.mjs';
import {live} from './ultra_children.mjs';
import en from './lang/en.mjs';
import es from './lang/es.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'fake-wpa-'));
const LOG = path.join(dir, 'log');
writeFileSync(path.join(dir, 'wpa_cli'), `#!/bin/sh
case "$3" in
  scan) echo "start $$" >> "${LOG}"; if [ "$FAKE_WPA" = hang ]; then exec sleep 1000; fi; sleep 3; echo OK;;
  status) printf 'wpa_state=COMPLETED\\nssid=Home Wi-Fi\\n';;
  scan_results) printf 'bssid / frequency / signal level / flags / ssid\\naa:bb:cc:dd:ee:ff\\t2412\\t-40\\t[WPA2-PSK-CCMP][ESS]\\tHome Wi-Fi\\n';;
esac
`); chmodSync(path.join(dir, 'wpa_cli'), 0o755);
process.env.PATH = dir + ':' + process.env.PATH;

const starts = () => existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(l => +l.split(' ')[1]) : [];
const running = pid => { try { return readFileSync('/proc/' + pid + '/stat', 'utf8').split(') ')[1][0] !== 'Z'; } catch { return false; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function tenPresses(mode, windowMs) {
  writeFileSync(LOG, ''); process.env.FAKE_WPA = mode;
  const sc = makeScanner({job: wpaJob(() => 'wlan0')});
  let last = performance.now(), worstGap = 0, frames = 0, on = true, most = 0, label = 'Look again';
  const frame = () => { const t = performance.now(); worstGap = Math.max(worstGap, t - last); last = t; frames++;
    label = sc.pending ? en['set.wifi.searching'] : en['set.wifi.again']; sc.scan();   /* (each redraw asks, as wifiShort did) */
    most = Math.max(most, starts().filter(running).length); if (on) setTimeout(frame, 16); };
  const c0 = process.cpuUsage(), w0 = performance.now(); setTimeout(frame, 16);
  const answers = new Set(), results = [];
  for (let i = 0; i < 10; i++) { const p = sc.scan({force: true}); answers.add(p); p.then(r => results.push(r)); await sleep(100); }
  const sawSearching = label === en['set.wifi.searching'];
  await sleep(windowMs - 1000);
  on = false; const c = process.cpuUsage(c0), wall = performance.now() - w0;
  return {answers: answers.size, results, worstGap, frames, most, cpu: (c.user + c.system) / 1000 / wall, starts: starts(), sawSearching, sc};
}

test('ten fast presses, a scan that takes 3 s: one scan, frames keep coming, low CPU', async () => {
  const r = await tenPresses('slow', 10000); console.log('# slow: scans ' + r.starts.length + ', most at once ' + r.most + ', worst frame gap ' + r.worstGap.toFixed(1) + ' ms, frames ' + r.frames + ', CPU ' + (r.cpu * 100).toFixed(1) + ' %');
  assert.equal(r.answers, 1, 'every press while it runs gets the same scan');
  assert.equal(r.starts.length, 1, 'the radio was asked once');
  assert.ok(r.most <= 1, 'never two scan processes at once: ' + r.most);
  assert.ok(r.sawSearching, 'the button says Searching… while it runs');
  assert.ok(r.worstGap < 100, 'frame loop held ' + r.worstGap.toFixed(1) + ' ms');
  assert.ok(r.frames > 300, 'frames: ' + r.frames);
  assert.ok(r.cpu < 0.30, 'CPU ' + (r.cpu * 100).toFixed(1) + ' %');
  assert.ok(r.results.length === 10 && r.results.every(x => x.ok && /Home Wi-Fi/.test(x.out)), 'the networks came back');
});

test('ten fast presses, a scan that hangs: the 10 s timeout, the stuck helper killed, no retry loop', async () => {
  const r = await tenPresses('hang', 10600); console.log('# hang: scans ' + r.starts.length + ', most at once ' + r.most + ', worst frame gap ' + r.worstGap.toFixed(1) + ' ms, frames ' + r.frames + ', CPU ' + (r.cpu * 100).toFixed(1) + ' %');
  assert.equal(r.answers, 1); assert.equal(r.starts.length, 1, 'the radio was asked once: ' + r.starts.length);
  assert.ok(r.most <= 1, 'never two scan processes at once');
  assert.ok(r.worstGap < 100, 'frame loop held ' + r.worstGap.toFixed(1) + ' ms');
  assert.ok(r.cpu < 0.30, 'CPU ' + (r.cpu * 100).toFixed(1) + ' %');
  assert.equal(r.results.length, 10); assert.ok(r.results.every(x => !x.ok && x.why === 'timeout'), 'every press ends in the timeout');
  await sleep(200); assert.ok(!r.starts.some(running), 'the hung wpa_cli is gone'); assert.equal(live().length, 0, 'no helper left');
  assert.equal(r.sc.scan(), null, 'after a failure nothing scans by itself');
  assert.equal(en['set.wifi.couldNotSearch'], "Couldn't search, try again"); assert.equal(es['set.wifi.couldNotSearch'], 'No se pudo buscar, inténtalo de nuevo');
  assert.equal(es['set.wifi.searching'], 'Buscando…');
  // a second hang in a row: nothing for 60 s, even pressed
  const p2 = r.sc.scan({force: true}); const h = await p2; assert.equal(h.why, 'timeout');
  const p3 = await r.sc.scan({force: true}); assert.equal(p3.why, 'hold', 'two failures: held'); assert.equal(starts().length, 2);
});

test('redraws never scan the radio in a loop: reads at most every 2 s, the radio at most every 30 s', async () => {
  writeFileSync(LOG, ''); process.env.FAKE_WPA = 'fast';
  let now = 0; const sc = makeScanner({job: async o => { if (o.hw) writeFileSync(LOG, 'start 1\n', {flag: 'a'}); return {ok: true, out: '', why: ''}; }, now: () => now});
  let jobs = 0; for (let i = 0; i < 600; i++) { now = i * 100; const p = sc.scan(); if (p) { jobs++; await p; } }   /* (60 s of redraws, 10 a second, no networks found) */
  assert.ok(jobs <= 31, 'reads: ' + jobs); assert.ok(starts().length <= 2, 'radio scans: ' + starts().length);
});
