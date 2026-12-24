// Checked-against: the desktop app's src/ota.rs header (r36games/r36-games-desktop PR #53: THE CONTRACT, matched here word for word),
// docs/ota-updates.md (the bundle: manifest.json, manifest.json.sig {alg, key, sig}, bundle.tar.zst; the running system is never written;
// an update goes onto the other slot on trial and is kept only when the home menu draws), build/sign-update.sh (it signs
// "r36os-bundle-v1\0" + the manifest bytes), slot.sh (write <folder>, status, the battery rule), the runtime's ultra_update.mjs
// (checkSigned with the pinned OS_KEYS), link.mjs /v1/power (the same systemctl restart). 17 Dec 2026, 0.3.7.
// THE DESKTOP APP'S UPDATE over the trusted link (both consoles on the cable, the Ultra on the Wi-Fi too), all calls signed by link.mjs:
//   POST /v1/update {"manifest": "<text>", "sig": {...}, "sha256": "<hex>", "size": N} -> 200 {"ok": true, "id": "<token>"}; 400 {"error"}
//        when the console refuses (signature, device, not newer, min_from, one system slot, battery under 30 % off the charger, a sha256
//        or size that is not the signed one); 409 busy. From here the screen says "Updating, don't switch off".
//   PUT  /v1/update/<id>  the bundle bytes (the signed body sha256 is the bundle's) -> 202 {"ok": true}; then: every path under opt,
//        etc or usr, unpacked, slot.sh write onto the spare slot (on trial), the restart; kept only when the menu draws (slot.sh good).
//   GET  /v1/update/status -> {"stage": "receiving|checking|writing|ready|restarting|done|failed", "done": n, "total": n, "version", "error"}
//        "ready" (18 Dec): the spare slot is written; the screen says "Update ready. Press A to restart" ("message") and the console
//        restarts only when the player presses A. Never on its own.
// An OS older than 0.3.7 has no /v1/update: link.mjs answers 404 there, which the app reads as "too old".
// The same status file (RUN/update.json) is what the menu reads for its screen.
// Test roots: R36_OS_ROOT (etc/r36/version, etc/r36/device.json), R36_RT (the runtime folder with ultra_update.mjs), R36_SLOT (slot.sh),
// R36_SYSTEMCTL, R36_OTA_DIR (where the bundle lands), R36_PS (power_supply), ULTRA_OS_TRUST_KEYS (a test key, read by ultra_update.mjs).
import crypto from 'node:crypto';
import {testKey} from './test-door.mjs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFile, execFileSync} from 'node:child_process';
import {createReadStream, createWriteStream, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statfsSync, unlinkSync, writeFileSync} from 'node:fs';
const E = process.env, ROOT = E.R36_OS_ROOT || '/', RT = E.R36_RT || '/opt/r36', SLOT = E.R36_SLOT || '/usr/local/lib/r36/slot.sh';
const OTA = E.R36_OTA_DIR || path.join(ROOT, 'opt/r36-update/link'), PS = E.R36_PS || '/sys/class/power_supply', RESTART = ['re', 'boot'].join('');   // (systemctl's verb, as /v1/power)
const ACTIVE = ['receiving', 'checking', 'writing', 'ready', 'restarting'], WAIT_PUT_MS = 15 * 60e3;
const safeRel = rp => rp && !path.isAbsolute(rp) && !rp.split('/').includes('..') && /^(opt|etc|usr)(\/|$)/.test(rp);
const newerV = (a, b) => !!a && a !== b && String(a).localeCompare(String(b || ''), 'en', {numeric: true}) > 0;
const rd = f => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
const gone = f => { try { unlinkSync(f); } catch {} }, GIVEN_KEYS = !!E.ULTRA_OS_TRUST_KEYS;   // (given: the tests' own)
function battery() { let pct = null, chg = false;   // (slot.sh write's own rule: under 30 % only on the charger)
  try { for (const d of readdirSync(PS)) { const t = rd(path.join(PS, d, 'type')).trim();
    if (t === 'Battery') { const c = +rd(path.join(PS, d, 'capacity')); if (Number.isFinite(c)) pct = c; if (/Charging|Full/.test(rd(path.join(PS, d, 'status')))) chg = true; }
    else if (rd(path.join(PS, d, 'online')).trim() === '1') chg = true; } } catch {}
  return {pct, chg, ok: pct == null || chg || pct > 30}; }
// The player's A press on the console's own pad (kernel 6.12 'retrogame_joypad': A is BTN_EAST 0x131, devkit-link.mjs BUTTONS).
// R36_PAD: a test stand-in (a FIFO of input_event records). Each 64-bit input_event is 24 bytes: time 16, type u16, code u16, value s32.
export const READY_TEXT = 'Update ready. Press A to restart', BTN_A = 0x131;
function pads() { if (E.R36_PAD) return [E.R36_PAD];
  try { return readdirSync('/sys/class/input').filter(n => /^event\d+$/.test(n)).filter(n => /joypad|gamepad/i.test(rd(`/sys/class/input/${n}/device/name`))).map(n => '/dev/input/' + n); } catch { return []; } }
function waitForA(go) { let done = false; const streams = [];
  const fire = () => { if (done) return; done = true; for (const s of streams) s.destroy(); go(); };
  const open = f => { if (done) return; let buf = Buffer.alloc(0); const s = createReadStream(f); streams.push(s);
    s.on('data', d => { buf = Buffer.concat([buf, d]); for (; buf.length >= 24; buf = buf.subarray(24)) if (buf.readUInt16LE(16) === 1 && buf.readUInt16LE(18) === BTN_A && buf.readInt32LE(20) === 1) return fire(); });
    s.on('error', () => setTimeout(() => open(f), 2000)); s.on('end', () => setTimeout(() => open(f), 50)); };
  const list = pads(); if (!list.length) return setTimeout(() => waitForA(go), 5000); for (const f of list) open(f); }
// THE SAME UPDATE FROM THE CARD (24 Dec 2026): the desktop app, with the card in a computer, leaves the three signed files in R36GAMES/.r36/update (manifest.json, manifest.json.sig, bundle.tar.zst). fromDrive() takes
// them once the menu is up: the same checks, the same spare side, the same trial, and it says how it went in status.json there. Nothing in that folder is trusted: only the signature counts.
export function makeOta({RUN, log, check, send}) {
  const SF = path.join(RUN, 'update.json'), MARK = path.join(path.dirname(RUN), 'ultra-updating'); let job = null;   // job: {id, man, sha256, size, at}
  // nothing left behind (19 Dec): the bundle and its unpacked files are taken away when written, when it failed, and at each start (a cut, or an
  // older system that copied them along), or they fill the system drive until no update fits
  const tidy = () => { try { if (lstatSync(OTA).isDirectory()) for (const n of readdirSync(OTA)) rmSync(path.join(OTA, n), {recursive: true, force: true}); } catch (e) { if (e.code !== 'ENOENT') log('left in the update folder:', e.message); } };
  tidy();
  const status = s => { const v = {stage: s.stage, done: s.done ?? 0, total: s.total ?? 0, version: s.version || (job && job.man.version) || '', error: s.error || '', at: Date.now()};
    if (s.stage === 'ready') v.message = READY_TEXT;   // (the menu's update screen shows this line and its A button)
    try { mkdirSync(RUN, {recursive: true}); writeFileSync(SF + '.new', JSON.stringify(v)); renameSync(SF + '.new', SF); } catch {}
    try { if (ACTIVE.includes(v.stage)) writeFileSync(MARK, '1'); else gone(MARK); } catch {} };
  const failed = (error, version) => { status({stage: 'failed', error, version}); log('update failed:', error); tidy(); job = null; };
  const refuse = (res, error) => { log('update refused:', error); return send(res, 400, {error}); };
  const slotStatus = () => new Promise(r => execFile(SLOT, ['status'], {timeout: 20e3}, (e, o) => { try { r(JSON.parse(String(o).trim().split('\n').pop())); } catch { r({slots: 0}); } }));
  const body = req => new Promise((ok, no) => { const c = []; let n = 0; req.on('data', d => { n += d.length; if (n > 65536) { no(new Error('too big')); req.destroy(); } else c.push(d); }); req.on('end', () => ok(Buffer.concat(c))); req.on('error', no); });
  const no_ = why => ({why});
  // may this update go on here? {man} or {why}, or {busy} for one that waits. Asks everything there is to ask before a byte of the bundle is taken
  async function judge(manText, sig, sha, size) {
    const st = await slotStatus();
    if (st.slots !== 2) return no_('this card has one system drive: no second slot to write (make a new card with the newest version instead)');
    if (st.try) return {busy: 'an update is already on trial: start the console again first'};
    const b = battery(); if (!b.ok) return no_('the battery is at ' + b.pct + ' %: plug in the charger, or charge it over 30 %, then update');
    let U; try { U = await import(pathToFileURL(path.join(RT, 'ultra_update.mjs')).href); } catch { return no_('this console cannot check signatures (no runtime)'); }
    // (a test card in developer mode also takes a system signed with the test key, onto its spare side and on trial like any other; on every other card there is no such key)
    const tk = testKey(path.join(ROOT, 'etc/r36')), devm = /"on": *true/.test(rd(E.R36_DEVMODE_FILE || path.join(RT, 'state/developer.json'))); if (!GIVEN_KEYS) { if (tk && devm) process.env.ULTRA_OS_TRUST_KEYS = [...U.OS_KEYS, tk].join(); else delete process.env.ULTRA_OS_TRUST_KEYS; }
    const bad = U.checkSigned('bundle', manText, sig); if (bad) return no_('this update ' + bad);
    let man = {}; try { man = JSON.parse(manText.toString('utf8')); } catch {}
    const dev = (() => { try { return JSON.parse(rd(path.join(ROOT, 'etc/r36/device.json'))).id; } catch { return ''; } })(), have = rd(path.join(ROOT, 'etc/r36/version')).trim().split(/\s+/).pop() || '';
    const no = man.kind !== 'r36os-bundle' ? 'it is not an R36 Games OS bundle' : !(man.device === dev || (Array.isArray(man.devices) && man.devices.includes(dev))) ? 'it is for ' + (man.device || 'another console') + ', not this ' + dev
      : !newerV(man.version, have) ? 'it is ' + man.version + ', not newer than ' + have : man.min_from && newerV(man.min_from, have) ? 'it needs ' + man.min_from + ' or later first'
      : !/^[0-9a-f]{64}$/.test(String(man.sha256)) || String(sha).toLowerCase() !== man.sha256 ? 'its sha256 is not the signed one' : +size !== +man.size || !(+man.size > 0) ? 'its size is not the signed size' : '';
    if (no) return no_('refused: ' + no);
    // the room, the same sum as a Wi-Fi update (ultra_update.mjs): the download, what it unpacks to, and 64 MB over
    tidy(); mkdirSync(OTA, {recursive: true}); const fs_ = statfsSync(OTA), free = fs_.bavail * fs_.bsize, need = +man.size * 2.9 + 64e6;
    if (free < need) return no_('not enough space: needs ' + Math.round(need / 1e6) + ' MB, ' + Math.round(free / 1e6) + ' MB free');
    return {man}; }
  async function post(req, res) {
    if (job && Date.now() - job.at > WAIT_PUT_MS && !job.put) job = null;   // (an app that went away before sending the bundle)
    if (job) { req.resume(); return send(res, 409, {error: 'an update is already going on'}); }
    let raw; try { raw = await body(req); } catch { return send(res, 413, {error: 'too big'}); }
    const why = check(req, crypto.createHash('sha256').update(raw).digest('hex')); if (why) return send(res, 401, {error: why});
    let q = {}; try { q = JSON.parse(raw.toString('utf8') || '{}'); } catch { return refuse(res, 'the request is not JSON'); }
    const v = await judge(Buffer.from(String(q.manifest || ''), 'utf8'), q.sig, q.sha256, q.size); if (v.busy) return send(res, 409, {error: v.busy}); if (v.why) return refuse(res, v.why); const man = v.man;
    job = {id: crypto.randomBytes(12).toString('hex'), man, sha256: man.sha256, size: +man.size, at: Date.now(), put: false};
    status({stage: 'receiving', done: 0, total: job.size, version: man.version}); log('update', man.version, 'accepted: waiting for the bundle');
    return send(res, 200, {ok: true, id: job.id}); }
  async function put(req, res, id) {
    if (!job || id !== job.id || job.put) { req.resume(); return send(res, 404, {error: 'no such update: start with POST /v1/update'}); }
    const len = +req.headers['content-length']; if (len !== job.size) { req.resume(); return send(res, 400, {error: 'the bundle is not the signed size'}); }
    job.put = true; const j = job; mkdirSync(OTA, {recursive: true}); const tz = path.join(OTA, 'bundle.tar.zst.part'), h = crypto.createHash('sha256'), w = createWriteStream(tz); let got = 0, last = 0, full = '';
    w.on('error', e => { full = e.code === 'ENOSPC' ? 'the system drive is full' : 'the bundle could not be saved: ' + e.message; req.unpipe(w); req.resume(); });   // (with nobody listening, a full drive ended the whole link service)
    req.on('data', c => { got += c.length; h.update(c); if (got > len) req.destroy(); if (got - last > 4e6) { last = got; status({stage: 'receiving', done: got, total: j.size}); } }); req.pipe(w);
    await new Promise(r => { w.on('close', r); w.on('error', () => req.resume()); req.on('error', () => { w.destroy(); r(); }); });
    if (full) { failed(full); return send(res, 400, {error: full}); }
    const sum = h.digest('hex'); if (got !== len) { gone(tz); failed('the bundle was cut short'); return send(res, 400, {error: 'the bundle was cut short'}); }
    const why = check(req, sum); if (why) { gone(tz); j.put = false; status({stage: 'receiving', done: 0, total: j.size}); return send(res, 401, {error: why}); }
    if (sum !== j.sha256) { gone(tz); failed('the bundle does not match its signed sha256'); return send(res, 400, {error: 'the bundle does not match its signed sha256'}); }
    const off = await putOn(j, tz); if (off) return send(res, 400, {error: off}); send(res, 202, {ok: true}); writeSide(j, tz); }
  async function putOn(j, tz) {   // the bundle is whole: every path in it looked at. '' or why not
    status({stage: 'checking', done: j.size, total: j.size});
    let list = []; try { list = execFileSync('tar', ['--zstd', '-tf', tz], {maxBuffer: 64 << 20}).toString().split('\n').map(x => x.replace(/^\.\//, '').replace(/\/$/, '')).filter(x => x && x !== '.'); } catch {}
    const off = !list.length ? '(nothing in it)' : list.find(x => !safeRel(x)); if (off) { gone(tz); const why = 'refused: a path outside opt, etc and usr: ' + off; failed(why); return why; }
    log('update', j.man.version, 'bundle received and checked:', j.size, 'bytes, sha256', j.sha256.slice(0, 12)); return ''; }
  // unpacked, written to the spare side, on trial; then the player's A. end(why): said once, '' when it is ready
  function writeSide(j, tz, end = () => {}) {
    const dir = path.join(OTA, 'stage'); rmSync(dir, {recursive: true, force: true}); mkdirSync(dir, {recursive: true});
    try { execFileSync('tar', ['--zstd', '-xf', tz, '-C', dir, '--no-same-owner'], {timeout: 600e3}); gone(tz); } catch { failed('the bundle could not be unpacked'); return end('the bundle could not be unpacked'); }
    const used = p => { try { const s = statfsSync(p); return (s.blocks - s.bfree) * s.bsize; } catch { return 0; } }, total = used(ROOT);
    status({stage: 'writing', done: 0, total});
    const tick = setInterval(() => { for (const n of ['a', 'b']) { const u = used('/run/r36-slot-' + n); if (u > 0) status({stage: 'writing', done: Math.min(u, total), total}); } }, 1000);
    execFile(SLOT, ['write', dir], {timeout: 1800e3, maxBuffer: 4e6}, (e, out, err) => { clearInterval(tick); const said = String(out || err || '').trim().split('\n').pop();
      if (e) { failed(said || 'the spare slot could not be written'); return end(said || 'the spare slot could not be written'); }
      tidy(); end('');
      // (18 Dec) the console never restarts by itself: the screen says READY_TEXT and the restart waits for the player's A press
      status({stage: 'ready', done: total, total}); log('update', j.man.version, 'on the spare slot, on trial: waiting for A to restart');
      waitForA(() => { status({stage: 'restarting', done: total, total}); log('update', j.man.version, 'A pressed: restarting');
        setTimeout(() => execFile(E.R36_SYSTEMCTL || 'systemctl', [RESTART], () => {}), 1500); }); }); }
  // ---- from the card's own R36GAMES drive ----
  const DONE = new Set(['installed', 'refused', 'wentback']);   // (said once; the app takes the files away or brings a newer one)
  let boxAt = 0, boxSaid = '';
  async function fromDrive(dir, {again = 60e3} = {}) {
    if (job || Date.now() - boxAt < again) return false; const F = n => path.join(dir, n); if (!existsSync(F('manifest.json')) || !existsSync(F('manifest.json.sig'))) return false; boxAt = Date.now();
    const manText = readFileSync(F('manifest.json')), have = rd(path.join(ROOT, 'etc/r36/version')).trim().split(/\s+/).pop() || ''; let sig = null, m = {}, was = {}; try { sig = JSON.parse(rd(F('manifest.json.sig'))); } catch {} try { m = JSON.parse(manText.toString('utf8')) || {}; } catch {} try { was = JSON.parse(rd(F('status.json'))) || {}; } catch {}
    const key = String(m.sha256 || ''), same = was.sha256 === key, say = (stage, error = '', tries = same ? +was.tries || 0 : 0) => { const v = {stage, version: String(m.version || ''), sha256: key, error, tries}, t = JSON.stringify(v); if (t !== boxSaid) try { writeFileSync(F('status.json.new'), JSON.stringify({...v, at: Date.now()})); renameSync(F('status.json.new'), F('status.json')); boxSaid = t; } catch {} };
    if (m.version && m.version === have) { if (was.stage !== 'installed' || !same) { say('installed'); gone(F('bundle.tar.zst')); log('update', have, 'from the card is on'); } return false; }   // (the bundle has done its work; its room comes back)
    if (same && DONE.has(was.stage)) return false;
    if (same && was.stage === 'ready') { const s = await slotStatus(); if (s.try) return false; say('wentback', 'the new version did not start, so the console went back to ' + have); return false; }   // (it was on trial and this is the old side again)
    if (same && +was.tries >= 3) { say('refused', was.error || 'it was cut off three times'); return false; }
    const v = await judge(manText, sig, m.sha256, m.size); if (v.busy) return false;
    if (v.why) { say(/battery|not enough space/.test(v.why) ? 'waiting' : 'refused', v.why); return false; }
    const j = job = {id: '', man: v.man, sha256: v.man.sha256, size: +v.man.size, at: Date.now(), put: true}; say('writing', '', (same ? +was.tries || 0 : 0) + 1); was = {sha256: key, tries: (same ? +was.tries || 0 : 0) + 1, stage: 'writing'};
    const said = (st, e) => { try { writeFileSync(F('status.json.new'), JSON.stringify({stage: st, version: j.man.version, sha256: key, error: e || '', tries: was.tries, at: Date.now()})); renameSync(F('status.json.new'), F('status.json')); } catch {} };
    mkdirSync(OTA, {recursive: true}); const tz = path.join(OTA, 'bundle.tar.zst.part'), h = crypto.createHash('sha256'); let got = 0, last = 0; status({stage: 'receiving', done: 0, total: j.size});
    const bad = await new Promise(r => { const i = createReadStream(F('bundle.tar.zst')), w = createWriteStream(tz); i.on('data', c => { got += c.length; h.update(c); if (got > j.size) i.destroy(new Error('it is bigger than signed')); if (got - last > 4e6) { last = got; status({stage: 'receiving', done: got, total: j.size}); } }); i.on('error', e => { w.destroy(); r(e.code === 'ENOENT' ? 'the update on the card is not whole' : e.message); }); w.on('error', e => { i.destroy(); r(e.code === 'ENOSPC' ? 'the system drive is full' : e.message); }); w.on('finish', () => r('')); i.pipe(w); });
    const why = bad || (got !== j.size ? 'the update on the card is not whole' : h.digest('hex') !== j.sha256 ? 'the update does not match its signed sha256' : ''); if (why) { gone(tz); failed(why); said('refused', why); return true; }
    const off = await putOn(j, tz); if (off) { said('refused', off); return true; }
    writeSide(j, tz, e => said(e ? 'failed' : 'ready', e)); return true; }
  function get(res) { let s = {stage: 'done', done: 0, total: 0, version: '', error: ''};
    try { const f = JSON.parse(readFileSync(SF, 'utf8')); s = {stage: f.stage, done: f.done, total: f.total, version: f.version, error: f.error}; if (f.message) s.message = f.message; } catch {}
    return send(res, 200, s); }
  return {post, put, get, fromDrive}; }
