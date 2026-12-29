// Checked-against: ultra_battery.mjs (findSupplies, readSample, createTracker, startBattery, chargerKind, spanParts), ultra_system.mjs
// (THE BATTERY: the toasts, the warnings, the header icon), ultra_settings.mjs (Settings > Battery), r36-keys.py's /run/r36-charge.json.
// Every state on a fake sysfs (a folder laid out like /sys/class/power_supply). 17 Dec 2026 (0.3.6.2).
import './own_tmp.mjs'; import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync} from 'node:fs';
import path from 'node:path'; import os from 'node:os';
import {spawn} from 'node:child_process';
import {findSupplies, readSample, createTracker, startBattery, chargerKind, spanParts, LOW, CRITICAL} from './ultra_battery.mjs';
const HERE = import.meta.dirname;

// a fake power_supply folder: the RK817's two supplies, as the 6.12 kernel lays them out
function fakeSys({cap = 50, status = 'Discharging', uA = -500000, uV = 3800000, online = 0, full = 3560000, design = 4000000, usbType = 'Unknown SDP [DCP] CDP', health = null, noCurrent = false, noCharge = false, charge = null} = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'ps-')), b = path.join(root, 'battery'), c = path.join(root, 'rk817-charger'); mkdirSync(b); mkdirSync(c);
  const cur = {cap, status, uA, uV, online, full, design, usbType, health, noCurrent, noCharge, charge}, set = (o = {}) => { const v = {...cur, ...o};
    writeFileSync(b + '/type', 'Battery\n'); writeFileSync(b + '/capacity', v.cap + '\n'); writeFileSync(b + '/status', v.status + '\n'); writeFileSync(b + '/voltage_avg', v.uV + '\n');
    if (!v.noCurrent) writeFileSync(b + '/current_avg', v.uA + '\n');
    if (!v.noCharge) { writeFileSync(b + '/charge_full', v.full + '\n'); writeFileSync(b + '/charge_full_design', v.design + '\n'); writeFileSync(b + '/charge_now', Math.round(v.full * v.cap / 100) + '\n'); }
    if (v.health) writeFileSync(b + '/health', v.health + '\n');
    writeFileSync(c + '/type', 'USB\n'); writeFileSync(c + '/online', v.online + '\n'); writeFileSync(c + '/usb_type', v.usbType + '\n');
    if (v.charge) writeFileSync(root + '/charge.json', JSON.stringify(v.charge)); Object.assign(cur, v); };
  set(); return {root, set, chargeFile: root + '/charge.json'}; }
// feed a tracker readings 2 s apart from a fake folder
async function feed(fs, tr, n = 1, o = {}, slow = true) { const sup = await findSupplies(fs.root); let ev = [], t0 = feed.t || 1e6;
  for (let k = 0; k < n; k++) { if (o && k === 0) fs.set(o); t0 += 2000; ev = ev.concat(tr.update(await readSample(sup, {slow, chargeFile: fs.chargeFile, now: t0}))); } feed.t = t0; return ev; }

test('the supplies are found: the battery and its charger', async () => { const fs = fakeSys(); const s = await findSupplies(fs.root);
  assert.match(s.battery, /battery$/); assert.equal(s.chargers.length, 1); assert.deepEqual(await findSupplies('/nonexistent'), {battery: null, chargers: [], has: null}); });

test('on battery: level, state, power out and a time left from the smoothed current', async () => { const fs = fakeSys({cap: 50, uA: -500000}), tr = createTracker();
  const ev = await feed(fs, tr, 4); const i = tr.info(); assert.deepEqual(ev, []);
  assert.equal(i.pct, 50); assert.equal(i.state, 'discharging'); assert.equal(i.level, 'ok'); assert.equal(i.plugged, false); assert.equal(i.kind, null);
  assert.ok(Math.abs(i.watts + 1.9) < .01, 'power out ' + i.watts); assert.equal(i.toward, 'empty'); assert.ok(Math.abs(i.eta - 213.6) < 1, 'eta ' + i.eta); assert.equal(i.health, 89); });

test('charging: the charger type, power in and a time to 80 % with smart charging, to full without', async () => {
  const fs = fakeSys({cap: 64, status: 'Charging', uA: 1200000, online: 1}); let smart = true; const tr = createTracker({smart: () => smart}); await feed(fs, tr, 3);
  let i = tr.info(); assert.equal(i.state, 'charging'); assert.equal(i.kind, 'wall'); assert.ok(i.watts > 4.5); assert.equal(i.toward, 'full'); assert.equal(i.target, 80); assert.ok(Math.abs(i.eta - 28.48) < .5, 'eta ' + i.eta);
  smart = false; i = tr.info(); assert.equal(i.target, 100); assert.ok(Math.abs(i.eta - 64.08 - 35) < .5, 'eta to 100 ' + i.eta); });

test('the estimate is smoothed: one spike barely moves it', async () => { const fs = fakeSys({cap: 50, uA: -500000}), tr = createTracker(); await feed(fs, tr, 30);
  const before = tr.info().eta; await feed(fs, tr, 1, {uA: -2000000}); const spike = tr.info().eta; await feed(fs, tr, 1, {uA: -500000});
  assert.ok(spike > before * .9, 'a 4x spike for one reading moved the estimate ' + before.toFixed(0) + ' -> ' + spike.toFixed(0) + ' min'); });

test('a gauge with no current or charge: the estimate comes from the percentage slope, and says nothing until it can', async () => {
  const fs = fakeSys({cap: 60, noCurrent: true, noCharge: true}), tr = createTracker(), sup = await findSupplies(fs.root); let t0 = 0;
  for (let k = 0; k < 10; k++) { tr.update(await readSample(sup, {slow: true, now: t0})); t0 += 30e3; } assert.equal(tr.info().eta, null); assert.equal(tr.info().estimating, true);
  for (let c = 59; c >= 55; c--) { fs.set({cap: c}); for (let k = 0; k < 8; k++) { tr.update(await readSample(sup, {slow: true, now: t0})); t0 += 30e3; } }
  const i = tr.info(); assert.equal(i.toward, 'empty'); assert.ok(i.eta > 180 && i.eta < 260, 'about 1 % every 4 min from 55 %, 220 min: ' + i.eta); });

test('plugged and unplugged are said once each', async () => { const fs = fakeSys({cap: 50}), tr = createTracker(); await feed(fs, tr, 2);
  assert.deepEqual(await feed(fs, tr, 3, {online: 1, status: 'Charging', uA: 900000}), ['plugged']);
  assert.deepEqual(await feed(fs, tr, 3, {online: 0, status: 'Discharging', uA: -400000}), ['unplugged']); });

test('charger too weak: plugged in and still draining, said once after three readings, not while held at 80 % or paused for heat', async () => {
  const fs = fakeSys({cap: 41}), tr = createTracker(); await feed(fs, tr, 1);
  assert.deepEqual(await feed(fs, tr, 2, {online: 1, status: 'Discharging', uA: -250000}), ['plugged'], 'two readings: not yet');
  assert.deepEqual(await feed(fs, tr, 1), ['weak']); assert.equal(tr.info().state, 'weak'); assert.deepEqual(await feed(fs, tr, 5), [], 'said once');
  await feed(fs, tr, 2, {status: 'Charging', uA: 600000}); assert.equal(tr.info().state, 'charging', 'a better charger: charging again');
  const h = fakeSys({cap: 80, online: 1, status: 'Not charging', uA: -60000, charge: {held: true, reason: 'full', capacity: 80}}), t2 = createTracker(); const ev = await feed(h, t2, 6);
  assert.ok(!ev.includes('weak'), 'held at 80 % is not weak'); assert.equal(t2.info().state, 'held');
  const n = fakeSys({cap: 78, online: 1, status: 'Not charging', uA: -60000}), t3 = createTracker(); assert.ok(!(await feed(n, t3, 6)).includes('weak'), 'Not charging in the smart band before r36-keys wrote its file');
  const hot = fakeSys({cap: 50, online: 1, status: 'Not charging', uA: -300000, charge: {held: true, reason: 'hot'}}), t4 = createTracker(); assert.ok(!(await feed(hot, t4, 6)).includes('weak')); assert.equal(t4.info().state, 'hot');
  const tiny = fakeSys({cap: 50, online: 1, status: 'Charging', uA: -10000}), t5 = createTracker(); assert.ok(!(await feed(tiny, t5, 6)).includes('weak'), 'a drain under 30 mA is noise'); });

test('full already when it starts: no card, until the plug goes out and in', async () => { const h = fakeSys({cap: 98, online: 1, status: 'Not charging', uA: 0, charge: {held: true, reason: 'full'}}), tr = createTracker(); assert.deepEqual(await feed(h, tr, 5), []);
  await feed(h, tr, 2, {online: 0, status: 'Discharging', uA: -300000}); assert.ok((await feed(h, tr, 2, {online: 1, status: 'Not charging', uA: 0})).includes('plugged')); });

test('full: said once when the charge ends, at 100 % or held at 80 %', async () => { const fs = fakeSys({cap: 99, online: 1, status: 'Charging', uA: 300000}), tr = createTracker(); await feed(fs, tr, 2);
  assert.deepEqual(await feed(fs, tr, 3, {cap: 100, status: 'Full', uA: 0}), ['full']); assert.equal(tr.info().state, 'full');
  const h = fakeSys({cap: 79, online: 1, status: 'Charging', uA: 500000}), t2 = createTracker(); await feed(h, t2, 2);
  assert.deepEqual(await feed(h, t2, 3, {cap: 80, status: 'Not charging', uA: 0, charge: {held: true, reason: 'full'}}), ['full']); assert.equal(t2.info().state, 'held'); });

test('low at 15 % and critical at 5 %: each once per discharge, again only after a charge', async () => { const fs = fakeSys({cap: 20}), tr = createTracker(); await feed(fs, tr, 1);
  assert.equal(LOW, 15); assert.equal(CRITICAL, 5);
  assert.deepEqual(await feed(fs, tr, 1, {cap: 15}), ['low']); assert.equal(tr.info().level, 'low');
  assert.deepEqual(await feed(fs, tr, 4, {cap: 14}), [], 'not again'); assert.deepEqual(await feed(fs, tr, 1, {cap: 16}), [], 'a gauge wobble up does not arm it');
  assert.deepEqual(await feed(fs, tr, 1, {cap: 15}), []); assert.deepEqual(await feed(fs, tr, 1, {cap: 5}), ['critical']); assert.equal(tr.info().level, 'critical');
  assert.deepEqual(await feed(fs, tr, 3, {cap: 4}), []);
  await feed(fs, tr, 2, {cap: 30, online: 1, status: 'Charging', uA: 900000}); await feed(fs, tr, 2, {online: 0, status: 'Discharging', uA: -500000});
  assert.deepEqual(await feed(fs, tr, 1, {cap: 15}), ['low'], 'a new discharge warns again'); });

test('a reading that jumps past both lines says only critical; the player\'s own warning level is used, 0 turns it off', async () => {
  const fs = fakeSys({cap: 40}), tr = createTracker(); await feed(fs, tr, 1); assert.deepEqual(await feed(fs, tr, 1, {cap: 3}), ['critical']);
  const f2 = fakeSys({cap: 40}), t2 = createTracker({warnAt: () => 25}); await feed(f2, t2, 1); assert.deepEqual(await feed(f2, t2, 1, {cap: 25}), ['low']);
  const f3 = fakeSys({cap: 40}), t3 = createTracker({warnAt: () => 0}); await feed(f3, t3, 1); assert.deepEqual(await feed(f3, t3, 1, {cap: 15}), []); assert.deepEqual(await feed(f3, t3, 1, {cap: 5}), ['critical']); });

test('health: from charge_full / design, the kernel word, or nothing', async () => {
  const a = fakeSys(), ta = createTracker(); await feed(a, ta, 1); assert.equal(ta.info().health, 89);
  const b = fakeSys({noCharge: true, health: 'Good'}), tb = createTracker(); await feed(b, tb, 1); assert.equal(tb.info().health, null); assert.equal(tb.info().healthWord, 'Good');
  const c = fakeSys({noCharge: true}), tc = createTracker(); await feed(c, tc, 1); assert.equal(tc.info().health, null); assert.equal(tc.info().healthWord, null); });

test('charger words and time words', () => {
  assert.equal(chargerKind('Unknown SDP [DCP] CDP', 'USB'), 'wall'); assert.equal(chargerKind('[SDP] DCP', 'USB'), 'usb'); assert.equal(chargerKind('C [PD] PD_PPS', 'USB'), 'pd');
  assert.equal(chargerKind(null, 'Mains'), 'wall'); assert.equal(chargerKind(null, 'USB'), 'usb'); assert.equal(chargerKind(null, null), 'charger');
  assert.deepEqual(spanParts(.4), {k: 'lt1'}); assert.deepEqual(spanParts(28.5), {k: 'm', m: 29}); assert.deepEqual(spanParts(213.6), {k: 'hm', h: 3, m: 35}); assert.equal(spanParts(null), null); });

test('no battery (a PC, a sim): nothing read, nothing said', async () => { const tr = createTracker(); assert.deepEqual(tr.update(await readSample(await findSupplies('/nonexistent'))), []); assert.equal(tr.info(), null); });

test('the reader: one read at a time on its own interval, events delivered, stop ends it', async () => { const fs = fakeSys({cap: 50}), seen = [];
  const r = startBattery({root: fs.root, chargeFile: fs.chargeFile, every: 50, onChange: (i, ev) => seen.push(...ev)}); await r.ready; assert.equal(r.info().pct, 50);
  fs.set({online: 1, status: 'Charging', uA: 800000}); await new Promise(f => setTimeout(f, 400)); const n = r.reads(); r.stop();
  assert.ok(seen.includes('plugged'), 'plugged seen'); assert.ok(n >= 4 && n <= 10, '400 ms at 50 ms: ' + n + ' reads');
  await new Promise(f => setTimeout(f, 200)); assert.equal(r.reads(), n, 'stopped'); });

// the whole console: the home menu on a fake sysfs, the charger plugged in, then a weak one: the cards are said, play goes on
const NODE = process.env.ULTRA_NODE || process.execPath;
function home(fs, {secs = 14, act = () => {}, size = '720x720'} = {}) { return new Promise(done => { const st = mkdtempSync(path.join(os.tmpdir(), 'bh-')); writeFileSync(path.join(st, 'settings.json'), '{}');
  const p = spawn(NODE, ['ultra-run.mjs', '_home', '--site=' + path.join(HERE, 'games'), '--state=' + path.join(st, 'home'), '--offscreen', '--size=' + size, '--hz=60', '--nosound', '--seconds=' + secs, '--query=welcome=0&fake=1', '--keys=wait:1', '--wifistate=connected3', '--verbose'],
    {cwd: HERE, env: {...process.env, ULTRA_POWER_SUPPLY: fs.root, ULTRA_CHARGE_STATE: fs.chargeFile, ULTRA_BATTERY_MS: '500', ULTRA_SETTINGS: path.join(st, 'settings.json'), ULTRA_STATE_ROOT: st, ULTRA_LINK_STATE: '/nonexistent', ULTRA_DEVICE_FILE: '/nonexistent', ULTRA_BOOT: '/nonexistent', ULTRA_START_FILE: ''}});
  let log = ''; p.stdout.on('data', b => { log += b; }); p.stderr.on('data', b => { log += b; }); act(p); p.on('exit', () => done(log)); }); }
test('on the console: plugged in says Charging, a weak charger says so, unplugging says so; the menu keeps running', {timeout: 120e3}, async () => {
  const fs = fakeSys({cap: 50});
  const log = await home(fs, {secs: 16, act: () => { setTimeout(() => fs.set({online: 1, status: 'Charging', uA: 900000}), 7000); setTimeout(() => fs.set({status: 'Discharging', uA: -300000}), 9500); setTimeout(() => fs.set({online: 0}), 13000); }});
  assert.match(log, /battery: plugged in 50/); assert.match(log, /battery: charger too weak 50/); assert.match(log, /battery: unplugged 50/); assert.match(log, /\[home\] ready/);
  assert.doesNotMatch(log, /TypeError|ReferenceError/); });
test('on the console: the low warning once at 15 %, then the very low one at 5 %', {timeout: 120e3}, async () => {
  const fs = fakeSys({cap: 20});
  const log = await home(fs, {secs: 14, act: () => { setTimeout(() => fs.set({cap: 15}), 6000); setTimeout(() => fs.set({cap: 14}), 8000); setTimeout(() => fs.set({cap: 5}), 10500); }});
  assert.equal((log.match(/battery card low/g) || []).length, 1, 'low said once'); assert.equal((log.match(/battery card now 5/g) || []).length, 1, 'very low said once'); assert.doesNotMatch(log, /TypeError|ReferenceError/); });

// Settings > Battery: every fact on the page, and Charge to 100% writes the one switch r36-keys.py reads (power.smartCharge)
function settingsRun(fs, keys) { return new Promise(done => { const st = mkdtempSync(path.join(os.tmpdir(), 'bs-')), f = path.join(st, 'settings.json'); writeFileSync(f, '{}');
  const p = spawn(NODE, ['ultra-run.mjs', '_home', '--site=' + path.join(HERE, 'games'), '--state=' + path.join(st, 'home'), '--offscreen', '--size=720x720', '--hz=60', '--nosound', '--seconds=11', '--query=welcome=0&fake=1', '--keys=' + keys, '--wifistate=connected3', '--settings=battery', '--verbose'],
    {cwd: HERE, env: {...process.env, ULTRA_POWER_SUPPLY: fs.root, ULTRA_CHARGE_STATE: fs.chargeFile, ULTRA_SETTINGS: f, ULTRA_STATE_ROOT: st, ULTRA_LINK_STATE: '/nonexistent', ULTRA_DEVICE_FILE: '/nonexistent', ULTRA_BOOT: '/nonexistent', ULTRA_START_FILE: ''}});
  let log = ''; p.stdout.on('data', b => { log += b; }); p.stderr.on('data', b => { log += b; }); p.on('exit', () => { let j = null; try { j = JSON.parse(readFileSync(f, 'utf8')); } catch {} done({log, settings: j}); }); }); }
test('Settings > Battery: Charge to 100% turns smart charging off for r36-keys, and back on', {timeout: 120e3}, async () => {
  const fs = fakeSys({cap: 64, online: 1, status: 'Charging', uA: 1200000});
  const one = await settingsRun(fs, 'wait:4 ENTER:.1 wait:2'); assert.equal(one.settings && one.settings.power && one.settings.power.smartCharge, false, 'A on Charge to 100%: smartCharge false');
  const two = await settingsRun(fs, 'wait:4 ENTER:.1 wait:.5 ENTER:.1 wait:2'); assert.notEqual(two.settings && two.settings.power && two.settings.power.smartCharge, false, 'twice: back on');
  assert.doesNotMatch(one.log + two.log, /TypeError|ReferenceError/); });

test('no battery file is read on the frame thread: the system layer and Settings only ask the reader', () => {
  for (const f of ['ultra_system.mjs', 'ultra_settings.mjs']) { const src = readFileSync(path.join(HERE, f), 'utf8');
    assert.doesNotMatch(src, /readFileSync\([^)]*(capacity|power_supply)|rd\(PS \+/, f + ' reads the battery itself'); } });

import {atEmpty, EMPTY_MV} from './ultra_battery.mjs';
test('the empty stop needs the voltage to agree, as the OS backstop (0.3.7)', () => {
  assert.equal(EMPTY_MV, 3600);
  assert.equal(atEmpty({pct: 0, plugged: false, uV: 3700000}, 2), false, 'gauge 0 % at 3.70 V: not empty (the rk817 zero on one low reading)');
  assert.equal(atEmpty({pct: 2, plugged: false, uV: 3610000}, 2), false, '2 % at 3.61 V: not empty');
  assert.equal(atEmpty({pct: 2, plugged: false, uV: 3540000}, 2), true, '2 % at 3.54 V: empty');
  assert.equal(atEmpty({pct: 1, plugged: false, uV: null}, 2), true, 'no voltage: the gauge decides, as the OS does');
  assert.equal(atEmpty({pct: 1, plugged: true, uV: 3400000}, 2), false, 'plugged in: never');
  assert.equal(atEmpty({pct: 3, plugged: false, uV: 3400000}, 2), false, 'above the floor: never');
  assert.equal(atEmpty({pct: 1, plugged: false, uV: 3400000}, 0), false, 'no floor set: never'); });

import {dcPortHint} from './ultra_battery.mjs';
test('the R36S says it charges from its DC port when a computer is on the cable and it is not charging (0.3.7)', () => {
  assert.equal(dcPortHint('r36s', {up: true, wifi: false}, false), true);
  assert.equal(dcPortHint('r36s', {up: true, wifi: false}, true), false, 'charging already: nothing to say');
  assert.equal(dcPortHint('r36s', {up: true, wifi: true}, false), false, 'a computer on the Wi-Fi: not the port');
  assert.equal(dcPortHint('r36ultra', {up: true, wifi: false}, false), false, 'the Ultra charges over USB-C');
  assert.equal(dcPortHint('r36s', null, false), false, 'no computer'); });

// THE FIRST NUMBER (24 Dec 2026): the second Ultra's own chip said 8 % at 4.08 V for its first two minutes
import {firstLook, createGlide, GAUGE_WAIT, counted} from './ultra_battery.mjs'; import * as FS1 from 'node:fs'; import OS1 from 'node:os'; import PATH1 from 'node:path';
test('no number before the look, the looked-up one at once, the chip\'s own afterwards, and never a jump', async () => {
  const T = FS1.mkdtempSync(PATH1.join(OS1.tmpdir(), 'bat1-')), P = PATH1.join(T, 'ps'), B = PATH1.join(P, 'battery'), run = PATH1.join(T, 'run'); FS1.mkdirSync(B, {recursive: true}); FS1.mkdirSync(run); const put = (n, v) => FS1.writeFileSync(PATH1.join(B, n), v + '\n');
  put('type', 'Battery'); put('status', 'Discharging'); put('capacity', 8); put('voltage_avg', 4081470); put('current_avg', -145340); FS1.writeFileSync(PATH1.join(run, 'r36-gauge-wait'), ''); let up = 7; const seen = [], ev = [];
  const b = startBattery({root: P, lookDir: run, uptime: () => up, every: 1e6, chargeFile: null, onChange: (i, e) => { seen.push(i.pct); ev.push(...e); }}); await b.ready; assert.equal(b.info(), null, 'nothing is shown before the look'); assert.equal(b.waiting(), true);
  FS1.writeFileSync(PATH1.join(run, 'r36-gauge-first'), '{"pct": 95, "until": 18.2}'); FS1.unlinkSync(PATH1.join(run, 'r36-gauge-wait')); up = 9.4; await b.now(); assert.equal(b.info().pct, 95); assert.equal(b.waiting(), false); assert.deepEqual(ev, [], 'no low battery warning for the 8');
  put('capacity', 94); up = 41; await b.now(); assert.equal(b.info().pct, 94); put('capacity', 60); const got = []; for (let i = 0; i < 60; i++) { up += 2; await b.now(); got.push(b.info().pct); } assert.equal(got[0], 94); assert.equal(got.at(-1), 90, 'two minutes, four points, though the chip says 60'); put('capacity', 84); for (let i = 0; i < 40; i++) { up += 2; await b.now(); } assert.ok(b.info().pct >= 87); up += 600; await b.now(); assert.equal(b.info().pct, 84, 'nobody looked for ten minutes: the number as it is'); seen.pop(); assert.ok(seen.every((v, i) => !i || Math.abs(v - seen[i - 1]) <= 1), seen.join(' '));
  put('capacity', 1); put('voltage_avg', 3500000); await b.now(); assert.equal(b.info().pct, 84); assert.equal(b.info().real, 1); assert.equal(atEmpty(b.info(), 2), true, 'an empty battery stops the console at once, whatever is shown'); b.stop(); });
test('with no look at all the number comes by itself, and an older system is as it was', async () => { const T = FS1.mkdtempSync(PATH1.join(OS1.tmpdir(), 'bat2-')); assert.deepEqual(await firstLook(T, 5), {}); FS1.writeFileSync(PATH1.join(T, 'r36-gauge-wait'), ''); assert.deepEqual(await firstLook(T, 5), {wait: true}); assert.deepEqual(await firstLook(T, GAUGE_WAIT + 1), {});
  for (const x of ['{', '{"pct": null, "until": 99}', '{"pct": 95, "until": 4}', '[]']) { FS1.writeFileSync(PATH1.join(T, 'r36-gauge-first'), x); assert.deepEqual(await firstLook(T, 5), {}, x); } const g = createGlide(); assert.equal(g(40, 0), 40); assert.equal(g(84, 10), 40); assert.equal(g(84, 30), 41); assert.equal(g(84, 40), 41); assert.equal(g(84, 60), 42); assert.equal(g(30, 90), 41, 'down no faster'); });
test('the full charge the console measured itself: the time left, the hours to full and the health go by it', async () => { const T = FS1.mkdtempSync(PATH1.join(OS1.tmpdir(), 'bat3-')); assert.equal(await counted(T), null); FS1.writeFileSync(PATH1.join(T, 'r36-battery.json'), '{'); assert.equal(await counted(T), null);
  FS1.writeFileSync(PATH1.join(T, 'r36-battery.json'), '{"pct": 50, "full_mah": 1900, "measured": true}'); const c = await counted(T); assert.deepEqual(c, {full: 1900000, measured: true}); const tr = createTracker({smart: () => false}), s = {status: 'Charging', online: true, uA: 500000, uV: 4e6, chargeDesign: 3124000, chargeFull: 3124000, chargeNow: 1562000};
  for (let i = 0; i < 5; i++) tr.update({...s, at: i * 2000, cap: 50, counted: c}); let i = tr.info(); assert.equal(i.health, 61); assert.equal(Math.round(i.eta), 114 + 35); tr.update({...s, at: 12000, cap: 50, counted: {full: 3124000, measured: false}}); i = tr.info(); assert.equal(i.health, null); assert.equal(i.unmeasured, true); });

// ---- 24 Dec 2026: an R36 Ultra went off in the middle of a game at 3.347 V while it said 40 %: no warning, no "Battery empty", and the game's save failed ----
import * as B24 from './ultra_battery.mjs';
test('under the critical voltage it is empty whatever the number says; plugged in never', () => {
  assert.equal(atEmpty({pct: 40, plugged: false, uV: 3347000}, 2), true, 'the Ultra of that night'); assert.equal(atEmpty({pct: 40, plugged: false, uV: 3360000}, 2, 3350), false); assert.equal(atEmpty({pct: 40, plugged: false, uV: 3440000}, 2, 3450), true, 'the board says where');
  assert.equal(atEmpty({pct: 40, plugged: true, uV: 3300000}, 2), false); assert.equal(atEmpty({pct: 40, plugged: false, uV: null}, 2), false); assert.equal(atEmpty({pct: 40, plugged: false, uV: 0}, 2), false, 'a reading that failed is not an empty battery'); });
test('a voltage that stays under a line brings its warning until the charger comes; a dip does not; the number stays', () => { const v = B24.createVolt(), use = (mv, n = 1) => { let r; for (let k = 0; k < n; k++) r = v({uV: mv * 1000, uA: -850000}, false); return r; };
  assert.equal(use(3600, 30), 100); for (let k = 0; k < 20; k++) { use(3440); assert.equal(use(3700), 100, 'a dip'); } assert.equal(use(3512, 60), 100, 'the second Ultra of 25 Dec 00:24: no warning yet, a third of the battery is left'); assert.equal(use(3445, 14), 100); assert.equal(use(3445), 15); assert.equal(use(3700, 40), 15, 'said once'); assert.equal(use(3390, 15), 5);
  const tr = createTracker(), at = (k, volt) => tr.update({at: k * 2000, cap: 40, volt, status: 'Discharging', online: false, uA: -850000, uV: 3.44e6}); assert.deepEqual(at(0, 100), []); assert.deepEqual(at(1, 15), ['low']); assert.equal(tr.info().pct, 40, 'the number does not jump'); assert.equal(tr.info().level, 'low'); assert.deepEqual(at(2, 15), []); assert.deepEqual(at(3, 5), ['critical']);
  assert.equal(v({uV: 3600000, uA: 400000}, true), 100, 'the charger'); assert.equal(use(3440, 14), 100); });
test('on the console: a stuck 40 % at a falling voltage gets both warnings, then the "Battery empty" screen, with the save on the card before it', {timeout: 120e3}, async () => {
  const fs = fakeSys({cap: 40, uA: -850000, uV: 3700000}), st = mkdtempSync(path.join(os.tmpdir(), 'be-')), site = mkdtempSync(path.join(os.tmpdir(), 'bg-')), g = path.join(site, 'savegame'); mkdirSync(g);
  writeFileSync(path.join(g, 'ultra-game.json'), JSON.stringify({name: 'SAVE', version: '1.0.0'})); writeFileSync(path.join(g, 'index.html'), '<!doctype html><canvas id="c"></canvas><script type="module" src="game.mjs"></script>');
  writeFileSync(path.join(g, 'game.mjs'), 'let n = 0; const c = document.getElementById("c").getContext("webgl2"); const f = () => { c.clearColor(.2, .4, .2, 1); c.clear(c.COLOR_BUFFER_BIT); localStorage.setItem("n", String(++n)); requestAnimationFrame(f); }; f();');
  writeFileSync(path.join(st, 'settings.json'), '{}'); const file = path.join(st, 'savegame', 'localStorage.json'); let log = '', atScreen = null;
  await new Promise(done => { const p = spawn(NODE, ['--max-semi-space-size=16', 'ultra-run.mjs', 'savegame', '--site=' + site, '--state=' + path.join(st, 'savegame'), '--offscreen', '--size=640x480', '--hz=60', '--nosound', '--seconds=34', '--wifistate=connected3', '--verbose'],
    {cwd: HERE, env: {...process.env, ULTRA_POWER_SUPPLY: fs.root, ULTRA_CHARGE_STATE: fs.chargeFile, ULTRA_BATTERY_MS: '250', ULTRA_SETTINGS: path.join(st, 'settings.json'), ULTRA_STATE_ROOT: st, ULTRA_LINK_STATE: '/nonexistent', ULTRA_DEVICE_FILE: '/nonexistent', ULTRA_BOOT: '/nonexistent', ULTRA_START_FILE: '', ULTRA_POWER_DRY: '1'}});
    const see = b => { log += b; if (atScreen === null && /power empty/.test(log)) { try { atScreen = JSON.parse(readFileSync(file, 'utf8')).n; } catch (e) { atScreen = 'no save: ' + e.message; } } }; p.stdout.on('data', see); p.stderr.on('data', see);
    setTimeout(() => fs.set({uV: 3440000}), 6000); setTimeout(() => fs.set({uV: 3390000}), 13000); setTimeout(() => fs.set({uV: 3347000}), 20000); p.on('exit', done); });
  const at = w => log.search(w); assert.ok(at(/battery card low 40/) > 0, 'the low warning\n' + log.slice(-1500)); assert.ok(at(/battery card now 40/) > at(/battery card low 40/), 'the very low warning'); assert.ok(at(/power empty/) > at(/battery card now 40/), 'the "Battery empty" screen');
  assert.ok(+atScreen > 60, 'the save was on the card when the screen came: ' + atScreen); assert.ok(at(/would run systemctl poweroff/) > at(/power empty/), 'the switching off comes after the screen'); assert.doesNotMatch(log, /could not save|TypeError|ReferenceError/); });
