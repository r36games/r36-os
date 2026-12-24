// Checked-against: overlay/usr/local/lib/r36/link.mjs heat() and check() (the same signature door as /v1/logs), build/link-client.mjs (the
// heat command), test-link.mjs (how the link is started on stand-in folders), devices/r36s/device.json (clock_max_khz, thermal_c) and the
// runtime's ultra_system.mjs tempNow (the highest zone reading). 22 Dec 2026.
// Test of GET /v1/heat: a stand-in /sys (two thermal zones with trips, a cooling device, one cpufreq policy at a lowered ceiling, gpu and
// dmc devfreq, a battery and a charger): every field; an unreadable zone and a garbage temperature are null with a word and the other
// zone still wins; no thermal folder at all is empty lists and a 200; unsigned and wrongly signed calls are refused exactly as /v1/logs
// refuses them; nothing in the stand-in /sys is changed (a hash of every folder, file, content and time before and after); the client's
// heat command prints the same JSON. Runs on Linux and on Windows.   node build/r36s-image/test-link-heat.mjs
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, statSync, unlinkSync} from 'node:fs';
import {spawn} from 'node:child_process';
import crypto from 'node:crypto'; import path from 'node:path'; import os from 'node:os'; import assert from 'node:assert/strict';
const HERE = import.meta.dirname, ROOT = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'link-heat-'));
const D = n => { const p = path.join(ROOT, n); mkdirSync(p, {recursive: true}); return p; };
const LINK = path.join(HERE, 'overlay/usr/local/lib/r36/link.mjs'), CLIENT = path.join(HERE, '..', 'link-client.mjs');
let passed = 0; const ok = what => { passed++; console.log('ok ' + passed + ' ' + what); };
// ---- the stand-in /sys ----
const SYS = D('sys'), put = (rel, files) => { const d = path.join(SYS, rel); mkdirSync(d, {recursive: true}); for (const [n, v] of Object.entries(files)) writeFileSync(path.join(d, n), v + '\n'); return d; };
const Z0 = put('class/thermal/thermal_zone0', {type: 'soc-thermal', temp: 71450, mode: 'enabled', policy: 'step_wise', trip_point_0_type: 'passive', trip_point_0_temp: 90000, trip_point_1_type: 'critical', trip_point_1_temp: 95000});
put('class/thermal/thermal_zone1', {type: 'gpu-thermal', temp: 64600, mode: 'enabled', policy: 'power_allocator', trip_point_0_type: 'hot', trip_point_0_temp: 85000});
const C0 = put('class/thermal/cooling_device0', {type: 'cpufreq-cpu0', cur_state: 2, max_state: 5});
put('devices/system/cpu/cpufreq/policy0', {scaling_governor: 'schedutil', scaling_cur_freq: 816000, scaling_min_freq: 408000, scaling_max_freq: 816000, cpuinfo_min_freq: 408000, cpuinfo_max_freq: 1512000,
  scaling_available_frequencies: '408000 600000 816000 1008000 1200000 1296000 1512000 ', related_cpus: '0 1 2 3'});
put('class/devfreq/ff400000.gpu', {governor: 'simple_ondemand', cur_freq: 400000000, min_freq: 200000000, max_freq: 480000000, available_frequencies: '200000000 300000000 400000000 480000000'});
put('class/devfreq/dmc', {governor: 'performance', cur_freq: 528000000, min_freq: 194000000, max_freq: 528000000, available_frequencies: '194000000 328000000 450000000 528000000'});
put('class/power_supply/battery', {type: 'Battery', status: 'Discharging', capacity: 41, voltage_avg: 3812000, current_avg: -612000, temp: 312});   // (the names our battery chip's driver uses)
put('class/power_supply/usb', {type: 'USB', online: 0});
const WANT = {
  zones: [{id: 'thermal_zone0', type: 'soc-thermal', temp_c: 71.45, mode: 'enabled', policy: 'step_wise', trips: [{n: 0, type: 'passive', temp_c: 90}, {n: 1, type: 'critical', temp_c: 95}]},
    {id: 'thermal_zone1', type: 'gpu-thermal', temp_c: 64.6, mode: 'enabled', policy: 'power_allocator', trips: [{n: 0, type: 'hot', temp_c: 85}]}],
  cooling: [{id: 'cooling_device0', type: 'cpufreq-cpu0', cur_state: 2, max_state: 5}],
  cpu: [{id: 'policy0', governor: 'schedutil', cur_khz: 816000, min_khz: 408000, max_khz: 816000, hw_min_khz: 408000, hw_max_khz: 1512000, available_khz: [408000, 600000, 816000, 1008000, 1200000, 1296000, 1512000], related_cpus: [0, 1, 2, 3]}],
  gpu: {id: 'ff400000.gpu', governor: 'simple_ondemand', cur_hz: 400000000, min_hz: 200000000, max_hz: 480000000, available_hz: [200000000, 300000000, 400000000, 480000000]},
  memory: {id: 'dmc', governor: 'performance', cur_hz: 528000000, min_hz: 194000000, max_hz: 528000000, available_hz: [194000000, 328000000, 450000000, 528000000]},
  power: [{id: 'battery', type: 'Battery', status: 'Discharging', online: null, capacity: 41, voltage_now: 3812000, current_now: -612000, temp: 312},
    {id: 'usb', type: 'USB', status: null, online: 0, capacity: null, voltage_now: null, current_now: null, temp: null}],
  reads: {rule: 'highest valid zone', zone: 'thermal_zone0', type: 'soc-thermal', temp_c: 71.45, shown_c: 71, valid: ['thermal_zone0', 'thermal_zone1'],
    how: 'the runtime reads every thermal_zone*/temp, keeps the readings that are numbers above zero and takes the highest, in whole degrees'},
  device: {id: 'r36s', model: 'R36S', board: 'r36s-clone-type2-amp', board_model: 'Clone R36s Type 2 With Amplifier', clock_max_khz: 1296000, gpu_max_mhz: null, thermal_c: [90, 95]}};
// every folder, every file, its bytes and its time: one hash
const hashTree = root => { const h = crypto.createHash('sha256'); const walk = d => { for (const n of readdirSync(d).sort()) { const f = path.join(d, n), st = statSync(f); h.update(path.relative(root, f).replace(/\\/g, '/') + '\0');
  if (st.isDirectory()) { h.update('dir\0'); walk(f); } else { h.update(String(st.mtimeMs) + '\0' + st.size + '\0'); h.update(readFileSync(f)); } } }; walk(root); return h.digest('hex'); };
// ---- the link on stand-in folders ----
const DIR = D('state'), RUN = D('run'), ETC = D('etc'), HW = path.join(ROOT, 'hardware.json'), WIFI = path.join(ROOT, 'wifi-addrs'); writeFileSync(WIFI, '');
writeFileSync(path.join(ETC, 'device.json'), JSON.stringify({id: 'r36s', name: 'R36S', clock_max_khz: 1296000, thermal_c: [90, 95]})); writeFileSync(path.join(ETC, 'version'), 'R36 Games OS 0.3.10'); writeFileSync(path.join(ETC, 'build.json'), '{"build":"t"}');
writeFileSync(HW, JSON.stringify({board: {variant: 'r36s-clone-type2-amp', known: true, model: 'Clone R36s Type 2 With Amplifier'}, lights: {present: false}, amp: {present: true}, defaults: {}}));
const base = {...process.env, R36_LINK_ADDR: '127.0.0.1', R36_LINK_PORT: '0', R36_LINK_DIR: DIR, R36_LINK_RUN: RUN, R36_DRIVE: D('drive'), R36_SITE: D('site'), R36_BOOT: D('boot'), R36_ETC: ETC, R36_HW_STATE: HW, R36_STATE_DIR: D('rtstate'),
  R36_USB_DRIVE_FLAG: path.join(RUN, 'given'), R36_LINK_ASK_MS: '5000', R36_LINK_WIFI_FILE: WIFI, R36_LINK_MDNS: '0', R36_LINK_UP: '1', R36_NAME_FILE: path.join(ROOT, 'none'), R36_INCOMING_FILE: path.join(ROOT, 'incoming.json'), R36_RUNTIME: D('runtime'),
  R36_TEST_RT_DIR: D('test-runtimes'), R36_DEVMODE_FILE: path.join(ROOT, 'devmode.json'), R36_LAUNCHER_URL: 'http://127.0.0.1:9', R36_JOURNALCTL: process.execPath, R36_LOGFILES: path.join(ROOT, 'menu-log.txt')};
delete base.R36_POWER_SUPPLY;
let out = ''; const sleep = ms => new Promise(r => setTimeout(r, ms));
const start = async (sys, ready) => { const s = spawn(process.execPath, [LINK], {env: {...base, R36_SYS: sys, R36_LINK_READY: ready}, stdio: ['ignore', 'pipe', 'inherit']}); s.stdout.on('data', d => out += d);
  for (let i = 0; i < 200 && !existsSync(ready); i++) await sleep(50); assert.ok(existsSync(ready), 'the link started'); return {s, B: 'http://127.0.0.1:' + readFileSync(ready, 'utf8')}; };
const stop = async s => { s.kill(); await new Promise(r => s.on('exit', r)); };
const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519'), PUB = publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('base64url');
const EMPTY = crypto.createHash('sha256').digest('hex');
const call = (B, p, {t = Date.now(), key = privateKey, pub = PUB, sig} = {}) => fetch(B + p, {headers: {'X-R36-Key': pub, 'X-R36-Time': String(t), 'X-R36-Sig': sig ?? crypto.sign(null, Buffer.from('r36-link-v1\nGET\n' + p + '\n' + t + '\n' + EMPTY), key).toString('base64url')}});
const answer = async () => { for (let i = 0; i < 100; i++) { try { const a = JSON.parse(readFileSync(path.join(RUN, 'ask.json'), 'utf8')); writeFileSync(path.join(RUN, 'answer.json'), JSON.stringify({id: a.id, yes: true})); return; } catch {} await sleep(50); } throw new Error('no question'); };
const core = ({at, uptime_s, took_ms, ...rest}) => rest;
let live = null;
try {
  live = await start(SYS, path.join(ROOT, 'ready1')); const B = live.B;
  // before pairing: refused as every signed call is
  let r = await call(B, '/v1/heat'); assert.equal(r.status, 401); assert.deepEqual(await r.json(), {error: 'not paired'}); ok('before pairing: 401 not paired');
  const p = fetch(B + '/v1/pair', {method: 'POST', body: JSON.stringify({app_pub: PUB, app_name: 'Test PC'})}); await answer(); assert.equal((await p).status, 200);
  // 1. every field, and nothing in /sys touched
  const before = hashTree(SYS), t1 = Date.now();
  r = await call(B, '/v1/heat'); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /application\/json/); const H = await r.json();
  assert.deepEqual(core(H), WANT); ok('every field of zones, trips, cooling, cpu, gpu, memory, power, reads and device is as the stand-in /sys says');
  assert.ok(Math.abs(H.at - t1) < 5000 && Number.isInteger(H.at)); assert.equal(H.uptime_s, Math.round(H.uptime_s)); assert.ok(Math.abs(H.uptime_s - os.uptime()) < 30); ok('at is the clock in ms, uptime_s whole seconds');
  assert.deepEqual(Object.keys(H), ['at', 'uptime_s', 'zones', 'cooling', 'cpu', 'gpu', 'memory', 'power', 'reads', 'device', 'took_ms']); ok('one object, these eleven keys in this order');
  assert.ok(H.cpu[0].max_khz < H.cpu[0].hw_max_khz && H.cpu[0].max_khz < H.device.clock_max_khz); ok('a lowered ceiling shows: scaling 816000 under cpuinfo 1512000 and under the device file 1296000');
  assert.ok(H.took_ms >= 0 && H.took_ms < 50, 'built in ' + H.took_ms + ' ms'); ok('built in under 50 ms (here: ' + H.took_ms + ' ms)');
  assert.ok((await (await call(B, '/v1/info')).json()).can.includes('heat')); ok('/v1/info can lists heat');
  // 2. refused exactly as /v1/logs is: no headers, a wrong signature, a key that is not paired, an old time, the same signature twice
  const other = crypto.generateKeyPairSync('ed25519'), OPUB = other.publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('base64url');
  const same = async (what, ask) => { const a = await ask('/v1/heat'), b = await ask('/v1/logs'), ja = await a.json(), jb = await b.json(); assert.equal(a.status, 401, what); assert.equal(b.status, 401, what); assert.deepEqual(ja, jb, what); assert.ok(!('zones' in ja)); ok('refused as /v1/logs is, ' + what + ': 401 ' + ja.error); return ja.error; };
  assert.equal(await same('no signature at all', pth => fetch(B + pth)), 'not paired');
  assert.equal(await same('a signature that is not one', pth => call(B, pth, {sig: 'AAAA'})), 'bad signature');
  assert.equal(await same('signed with another key', pth => call(B, pth, {key: other.privateKey})), 'bad signature');
  assert.equal(await same('signed for another path', pth => call(B, pth, {sig: crypto.sign(null, Buffer.from('r36-link-v1\nGET\n/v1/info\n' + t1 + '\n' + EMPTY), privateKey).toString('base64url'), t: t1})), 'bad signature');
  assert.equal(await same('a key that is not paired', pth => call(B, pth, {key: other.privateKey, pub: OPUB})), 'not paired');
  assert.equal(await same('a time five minutes old', pth => call(B, pth, {t: Date.now() - 300e3})), 'stale');
  { const t = Date.now() + 7; assert.equal((await call(B, '/v1/heat', {t})).status, 200); r = await call(B, '/v1/heat', {t}); assert.equal(r.status, 401); assert.deepEqual(await r.json(), {error: 'replay'}); ok('the same signature twice: 401 replay'); }
  for (const m of ['POST', 'PUT', 'DELETE']) { const t = Date.now(), sg = crypto.sign(null, Buffer.from('r36-link-v1\n' + m + '\n/v1/heat\n' + t + '\n' + EMPTY), privateKey).toString('base64url');
    r = await fetch(B + '/v1/heat', {method: m, headers: {'X-R36-Key': PUB, 'X-R36-Time': String(t), 'X-R36-Sig': sg}}); assert.equal(r.status, 404, m); } ok('only GET: a signed POST, PUT or DELETE is 404');
  // 3. the client's heat command prints the JSON (its own key: trusted on the same cable, or by the card)
  { const CH = D('client-home'), run = (...a) => new Promise(res => { const c = spawn(process.execPath, [CLIENT, ...a], {env: {...process.env, R36_LINK_URL: B, R36_LINK_HOME: CH}}); let o = '', e = ''; c.stdout.on('data', d => o += d); c.stderr.on('data', d => e += d); c.on('exit', code => res({code, o, e})); });
    const pr = run('pair'); let done = false; pr.then(() => done = true); while (!done) { try { const a = JSON.parse(readFileSync(path.join(RUN, 'ask.json'), 'utf8')); writeFileSync(path.join(RUN, 'answer.json'), JSON.stringify({id: a.id, yes: true})); } catch {} await sleep(50); }
    const pj = await pr; assert.equal(pj.code, 0, pj.e + pj.o);
    const c = await run('heat'); assert.equal(c.code, 0, c.e); const CJ = JSON.parse(c.o); assert.deepEqual(core(CJ), WANT); assert.equal(c.o, JSON.stringify(CJ, null, 1) + '\n'); ok('link-client.mjs heat prints the whole answer as JSON'); }
  assert.equal(hashTree(SYS), before); ok('nothing in /sys was changed by any of it (every folder, file, byte and time hashed before and after)');
  // 4. a garbage temperature, an unreadable zone, a garbage cooling state: nulls with a word, the call still 200, the other zone wins
  writeFileSync(path.join(Z0, 'temp'), 'hot\n'); mkdirSync(path.join(SYS, 'class/thermal/thermal_zone2/temp'), {recursive: true}); writeFileSync(path.join(SYS, 'class/thermal/thermal_zone2/type'), 'bat-thermal\n');
  put('class/thermal/thermal_zone3', {type: 'off-thermal', temp: -274000}); put('class/thermal/thermal_zone4', {type: 'blank-thermal', temp: ''}); put('class/thermal/thermal_zone10', {type: 'late-thermal', temp: 30000}); writeFileSync(path.join(C0, 'cur_state'), 'n/a\n');
  const before2 = hashTree(SYS); r = await call(B, '/v1/heat'); assert.equal(r.status, 200); const G = await r.json(); const z = id => G.zones.find(x => x.id === id);
  assert.deepEqual(G.zones.map(x => x.id), ['thermal_zone0', 'thermal_zone1', 'thermal_zone2', 'thermal_zone3', 'thermal_zone4', 'thermal_zone10']); ok('zones in number order (10 after 4)');
  assert.equal(z('thermal_zone0').temp_c, null); assert.equal(z('thermal_zone0').error, 'not a number'); assert.equal(z('thermal_zone0').type, 'soc-thermal'); assert.equal(z('thermal_zone0').trips.length, 2); ok('a garbage temperature: null, error "not a number", the rest of the zone still read');
  assert.equal(z('thermal_zone2').temp_c, null); assert.match(z('thermal_zone2').error, /^E[A-Z]+$/); assert.equal(z('thermal_zone2').type, 'bat-thermal'); assert.deepEqual(z('thermal_zone2').trips, []); ok('an unreadable temperature: null, error ' + z('thermal_zone2').error);
  assert.equal(z('thermal_zone4').temp_c, null); assert.equal(z('thermal_zone4').error, 'empty'); assert.equal(z('thermal_zone3').temp_c, -274); assert.ok(!('error' in z('thermal_zone3'))); ok('an empty temperature: null, error "empty"; a reading under zero is given but is not valid');
  assert.deepEqual(G.reads, {...WANT.reads, zone: 'thermal_zone1', type: 'gpu-thermal', temp_c: 64.6, shown_c: 65, valid: ['thermal_zone1', 'thermal_zone10']}); ok('the other zone wins reads: thermal_zone1 64.6, shown 65');
  assert.deepEqual(G.cooling, [{id: 'cooling_device0', type: 'cpufreq-cpu0', cur_state: null, max_state: 5, errors: {cur_state: 'not a number'}}]); ok('a garbage cooling state: null with errors.cur_state');
  assert.deepEqual([G.cpu, G.gpu, G.memory, G.power, G.device], [WANT.cpu, WANT.gpu, WANT.memory, WANT.power, WANT.device]); ok('everything else is unchanged by the bad files');
  assert.equal(hashTree(SYS), before2); ok('nothing in /sys was changed by the call with bad files');
  await stop(live.s); live = null;
  // 5. no thermal folder, no /sys at all, no device file: empty lists, nulls, 200
  unlinkSync(path.join(ETC, 'device.json')); unlinkSync(HW); const BARE = D('bare-sys'); live = await start(BARE, path.join(ROOT, 'ready2'));
  r = await call(live.B, '/v1/heat'); assert.equal(r.status, 200); const N = await r.json();
  assert.deepEqual(core(N), {zones: [], cooling: [], cpu: [], gpu: null, memory: null, power: [], reads: {...WANT.reads, zone: null, type: null, temp_c: null, shown_c: null, valid: []},
    device: {id: null, model: null, board: null, board_model: null, clock_max_khz: null, gpu_max_mhz: null, thermal_c: null}}); ok('no thermal folder and no device file: 200, empty lists and nulls');
  assert.deepEqual(readdirSync(BARE), []); ok('and nothing was made in the empty /sys');
  // 6. the code itself: heat() reads and lists, nothing else
  const src = readFileSync(LINK, 'utf8'), fn = src.slice(src.indexOf('\nfunction heat() {'), src.indexOf('\n}\n', src.indexOf('\nfunction heat() {')));
  assert.ok(fn.length > 500); assert.ok(!/write|rename|unlink|mkdir|rmSync|chmod|copyFile|cpSync|createWriteStream|execFile|spawn|fetch\(|setTimeout|await /.test(fn)); ok('heat() has no write, no program run, no wait in it');
  assert.ok(!/testKey|DEVMODE|developer/.test(src.split('\n').find(l => l.includes("P === '/v1/heat'")))); ok('the route asks for no test card and no developer mode: it is on every card');
  console.log('link heat: ' + passed + ' checks, all pass');
} catch (e) { console.error(out); throw e; } finally { if (live) live.s.kill(); }
