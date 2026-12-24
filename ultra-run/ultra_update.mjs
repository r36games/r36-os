// Checked-against: tools/ultra_release.py (TRUSTED_KEYS, CTX_RELEASE / CTX_PACKAGE, sign_blob: {alg, key, sig} with hex fields,
// stage-slot, switch, select, PENDING.json / GOOD.json / BAD.json), ultra_store_client.mjs (api, download, busy, the layout),
// tools/store/ultra_store_server.mjs (/api/system/V/signed, /api/system/V/file/PATH, /api/pkgsig/G/V), ultra_settings.mjs
// (state/settings.json: system.autoUpdate), the R36 Ultra (/sys/class/power_supply, nmcli, /opt/ultra-release). 14 Dec 2026.
// Updates the way a console does them: the console fetches a new R36 Games version by itself, in the background, only when
// nobody is playing, on Wi-Fi that is not a phone hotspot, with the battery over 30 % or on the charger. Nothing live changes
// while it downloads (a cut download resumes; unchanged files are copied from the installed version). The new version goes on
// at power-on or after five idle minutes at the home menu, never during play, and the release tool's guard puts the last
// version back by itself if the new one does not start. Every release and every store game is signed (ed25519): a manifest
// whose signature is missing, from an unknown key, or does not match is refused before one file is used.
// Settings > System > Updates: "Automatic updates" (on by default), "Check for updates now", "What's new", this version, the last update.
// Two kinds of console: the R36 Ultra takes a release into a slot (makeSystemUpdater); the R36 Games OS card takes one signed
// bundle per version (makeBundleUpdater, made by build/sign-update.sh). Both answer the same state() for Settings.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFile, execFileSync} from 'node:child_process';
import {t} from './lang/index.mjs';
import {makeSwap, walk, ino} from './ultra_update_swap.mjs';

// the same list as TRUSTED_KEYS in tools/ultra_release.py (tools/store/update_test.mjs fails when they differ)
export const TRUSTED_KEYS = ['39c978380481424c324d1bc7852f45b373eed5b950b4fb572c6f3a5851932e75',   // release signing key
  '6ad3138331e29690740be6258d02e87d7e99b25e2432872860b7ec622dc75817'];                              // recovery key
export const CTX = {release: 'r36games-release-v1\0', package: 'r36games-package-v1\0', bundle: 'r36os-bundle-v1\0'};
// the R36 Games OS update key (build/sign-update.sh in the build repo; the private half kept off the console)
export const OS_KEYS = ['07db9b3aaf3f0a87131b35135d1c3cf242b9e6a8b2a7f4b09ba63745ba649da1'];
export const osKeys = () => process.env.ULTRA_OS_TRUST_KEYS ? process.env.ULTRA_OS_TRUST_KEYS.split(',').map(k => k.trim().toLowerCase()).filter(Boolean) : OS_KEYS;
export const MIN_BATTERY = 30, IDLE_MS = 5 * 60e3, POWER_ON_S = 180;
const rj = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const wj = (p, v) => { fs.writeFileSync(p + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(p + '.tmp', p); };
export const trustedKeys = () => process.env.ULTRA_TRUST_KEYS ? process.env.ULTRA_TRUST_KEYS.split(',').map(k => k.trim().toLowerCase()).filter(Boolean) : TRUSTED_KEYS;

// Send to my R36 (r36sgames.com /api/account/inbox.json): each item's manifest is signed by the website's store key
// (STORE_SIGNING_KEY; its public half at /api/store/key, spki-der-base64) over the exact manifest string, with NO context
// prefix and a base64 signature. That is a different key and a different form from TRUSTED_KEYS above (which must stay equal to
// tools/ultra_release.py), so it has its own pinned list: raw 32-byte ed25519 public keys in hex. Empty until the site's key is
// pinned here; while it is empty every sent item is refused. A key fetched from the site is never trusted unless it is in this list.
export const SITE_SEND_KEYS = ['a2fdbc84b835bd2ec53a8c9719d4ecd4f39d87a841f295cf48aa36266af955c1'];   // r36sgames.com store key, live 15 Dec 2026 (GET /api/store/key: MCowBQYDK2VwAyEAov28hLg1vS7FOoyXGdTs1POdh6hB8pXPSKo2Jmr5VcE=)
export const siteSendKeys = () => process.env.ULTRA_SITE_KEYS ? process.env.ULTRA_SITE_KEYS.split(',').map(k => k.trim().toLowerCase()).filter(Boolean) : SITE_SEND_KEYS;
/** null when sigB64 is a pinned site key's ed25519 signature over the exact manifest string; otherwise why not. */
export function checkSiteSigned(manifest, sigB64) {
  const sig = Buffer.from(String(sigB64 || ''), 'base64'); if (typeof manifest !== 'string' || !manifest || sig.length !== 64) return 'is not signed';
  for (const k of siteSendKeys()) { if (!/^[0-9a-f]{64}$/.test(k)) continue;
    try { const key = crypto.createPublicKey({key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(k, 'hex')]), format: 'der', type: 'spki'});
      if (crypto.verify(null, Buffer.from(manifest, 'utf8'), key, sig)) return null; } catch {} }
  return siteSendKeys().length ? 'is not signed by a key this console trusts' : 'cannot be checked: no website key is pinned on this console'; }   // i18n-ok (log reason)

/** null when sig is a trusted key's signature over bytes; otherwise why not (the end of "this update ..."). */
export function checkSigned(kind, bytes, sig) {
  if (!sig || sig.alg !== 'ed25519' || !/^[0-9a-f]{64}$/.test(String(sig.key)) || !/^[0-9a-f]{128}$/.test(String(sig.sig))) return 'is not signed';
  if (!(kind === 'bundle' ? osKeys() : trustedKeys()).includes(sig.key)) return 'is signed by a key this console does not trust';
  try { const key = crypto.createPublicKey({key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(sig.key, 'hex')]), format: 'der', type: 'spki'});
    return crypto.verify(null, Buffer.concat([Buffer.from(CTX[kind], 'latin1'), bytes]), key, Buffer.from(sig.sig, 'hex')) ? null : 'has a signature that does not match its contents'; }
  catch { return 'has an unreadable signature'; } }

// ---------- the player's switch, the battery, the network ----------
export function autoUpdateOn(stateDir) { const s = rj(process.env.ULTRA_SETTINGS || path.join(stateDir, 'settings.json'), {}) || {}; return !(s.system && s.system.autoUpdate === false); }
export function power() {   // {ok, pct, charging}: over 30 % or on the charger (a device with no battery counts as plugged in)
  const base = process.env.ULTRA_POWER_DIR || '/sys/class/power_supply'; let pct = null, charging = false, seen = false;
  try { for (const n of fs.readdirSync(base)) { const rd = f => { try { return fs.readFileSync(path.join(base, n, f), 'utf8').trim(); } catch { return ''; } };
    const type = rd('type'), st = rd('status'), on = rd('online');
    if (type === 'Battery') { seen = true; const c = parseInt(rd('capacity'), 10); if (Number.isFinite(c)) pct = c; if (st === 'Charging' || st === 'Full') charging = true; }   // i18n-ok
    else if (on === '1') charging = true; } } catch {}
  if (!seen) return {ok: true, pct: null, charging: true};
  return {ok: charging || (pct != null && pct > MIN_BATTERY), pct, charging}; }
export function network() {   // {ok, why}: a phone hotspot or any connection NetworkManager marks as metered never carries an update
  if (process.env.ULTRA_NET_METERED) return process.env.ULTRA_NET_METERED === '1' ? {ok: false, why: t('upd.metered')} : {ok: true};
  try { const out = execFileSync('nmcli', ['-t', '-f', 'GENERAL.METERED', 'device', 'show'], {timeout: 3000, stdio: ['ignore', 'pipe', 'ignore']}).toString();   // i18n-ok
    if (/^GENERAL\.METERED:yes/im.test(out)) return {ok: false, why: t('upd.metered')}; } catch {}
  return {ok: true}; }
/** why an automatic update must wait, or null. */
export function holdReason(stateDir, asked = false) { if (!asked && !autoUpdateOn(stateDir)) return t('upd.hold.off');
  const p = power(); if (!p.ok) return t('upd.hold.battery', {pct: p.pct, min: MIN_BATTERY + 1});
  const n = asked ? {ok: true} : network(); if (!n.ok) return t('upd.hold.net', {why: n.why}); return null; }
const uptime = () => { try { return parseFloat(fs.readFileSync('/proc/uptime', 'utf8')); } catch { return 1e9; } };
const leaseHeld = () => { if (process.env.ULTRA_STORE_NOPROC || !fs.existsSync('/run/ultra-bench.lock')) return false;   // (the factory's console lease: a measurement is running)
  try { execFileSync('flock', ['-n', '/run/ultra-bench.lock', 'true'], {timeout: 3000, stdio: 'ignore'}); return false; } catch (e) { return e.status === 1; } };

// ---------- the system update, fetched by the console itself (a slot device: the R36 Ultra) ----------
// c: {L, api, base(), download, busy, log, platform, lastBusyAt()} from the store client
export function makeSystemUpdater(c) {
  const L = c.L, R = L.release, log = (...a) => c.log('system update:', ...a);   // i18n-ok
  const tool = () => path.join(R, 'current', 'tools', 'ultra_release.py');
  const py = (args, o = {}) => new Promise((res, rej) => execFile('python3', args, Object.assign({timeout: 900e3, maxBuffer: 64 << 20}, o), (e, out, err) => e ? rej(new Error(String(err || out || e.message).trim().split('\n').pop())) : res(String(out))));
  const able = () => L.kind === 'ultra' && fs.existsSync(tool());
  const staged = v => fs.existsSync(path.join(R, v, 'INSTALL-MAP.json'));
  const badOf = v => (rj(path.join(R, 'BAD.json'), {}) || {})[v] || null;
  let job = {phase: 'idle'}, running = false, latest = null, lastCheck = 0;
  const vnum = v => { const m = /^(\d{4})\.(\d\d)\.(\d\d)-(\d+)$/.exec(String(v || '')); return m ? [+m[1], +m[2], +m[3], +m[4]] : null; };
  const newer = (a, b) => { const A = vnum(a), B = vnum(b); if (!A || !B) return false; for (let i = 0; i < 4; i++) if (A[i] !== B[i]) return A[i] > B[i]; return false; };

  function state() { const have = c.platform(), want = latest, up = !!(want && newer(want, have)), bad = want ? badOf(want) : null;
    const pend = rj(path.join(R, 'PENDING.json')), good = rj(path.join(R, 'GOOD.json')), back = Object.entries(rj(path.join(R, 'BAD.json'), {}) || {}).sort((a, b) => b[1].at - a[1].at)[0];
    return {able: able(), have, latest: want, update: up && !bad, staged: !!(up && staged(want)), auto: autoUpdateOn(L.state), hold: up ? holdReason(L.state) : null, power: power(),
      job, checked: lastCheck, onTrial: pend ? pend.version : null, good: good ? good.version : null, wentBack: back ? {version: back[0], why: back[1].why, at: back[1].at} : null}; }

  async function fetchInto(dir, ver, rp, f, seed, onBytes, signal) {
    if (rp.includes('..') || path.isAbsolute(rp)) throw new Error(t('upd.badPath', {path: rp}));
    const dst = path.join(dir, rp); fs.mkdirSync(path.dirname(dst), {recursive: true});
    try { if (fs.statSync(dst).size === f.size && await c.sha(dst) === f.sha256) return 0; } catch {}
    if (seed) { try { fs.copyFileSync(seed, dst + '.part'); if (await c.sha(dst + '.part') === f.sha256) { fs.renameSync(dst + '.part', dst); return 0; } fs.unlinkSync(dst + '.part'); } catch {} }
    await c.download(c.base() + '/api/system/' + ver + '/file/' + rp.split('/').map(encodeURIComponent).join('/'), dst, f.size, f.sha256, onBytes, signal); return f.size; }

  /** Downloads ver into its own folder and makes it a slot beside the live one. Nothing live changes. */
  async function stage(ver) {
    if (staged(ver)) return {ok: true, already: true};
    const s = await c.api('/api/system/' + ver + '/signed', {timeout: 60000});
    const text = Buffer.from(String(s.manifest || ''), 'utf8'), why = checkSigned('release', text, s.sig);
    if (why) throw Object.assign(new Error('refused: this update ' + why), {refused: true});
    const man = JSON.parse(text.toString('utf8')); if (man.version !== ver) throw Object.assign(new Error('refused: the signed manifest is for ' + man.version), {refused: true});
    const dir = path.join(R, '.pull-' + ver); fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(path.join(dir, 'manifest.json'), text); wj(path.join(dir, 'manifest.json.sig'), s.sig);
    fs.writeFileSync(path.join(dir, 'SHA256SUMS'), Object.keys(man.files).sort().map(k => man.files[k].sha256 + '  ' + k + '\n').join(''));
    const curMan = rj(path.join(R, 'current', 'manifest.json'), {files: {}}), curMap = rj(path.join(R, 'current', 'INSTALL-MAP.json'), {});
    const seedOf = (rp, f) => curMan.files[rp] && curMan.files[rp].sha256 === f.sha256 && curMap[rp] ? path.join(R, 'current', curMap[rp]) : null;
    // the profile first (it is in the signed manifest), then the installed tool says which files this console takes
    for (const rp of ['profiles/' + L.profile + '.json', 'tools/ultra_release.py']) { if (!man.files[rp]) throw new Error('the release has no ' + rp); await fetchInto(dir, ver, rp, man.files[rp], null, () => {}); }
    const list = (await py([tool(), 'select', dir, L.profile])).split('\n').map(x => x.trim()).filter(x => man.files[x]);
    const need = list.filter(rp => !seedOf(rp, man.files[rp])), bytes = need.reduce((n, rp) => n + man.files[rp].size, 0), total = list.reduce((n, rp) => n + man.files[rp].size, 0);
    let free = null; try { const st = fs.statfsSync(R); free = st.bavail * st.bsize; } catch {}
    if (free != null && free < total * 1.05 + 64e6) throw new Error(t('store.err.space', {need: Math.round(total / 1e6), free: Math.round(free / 1e6)}));
    let got = 0; job = {phase: 'downloading', version: ver, pct: 0, bytes: 0, total: bytes};
    const ac = new AbortController(), watch = setInterval(async () => { if (await c.busy() || leaseHeld()) ac.abort(); }, 4000);   // a game started: the download stops at once and resumes later
    try { for (const rp of list) { if (ac.signal.aborted) break;
        await fetchInto(dir, ver, rp, man.files[rp], seedOf(rp, man.files[rp]), n => { got += n; job.bytes = got; job.pct = Math.min(99, Math.floor(got * 100 / Math.max(1, bytes))); }, ac.signal); } }
    catch (e) { if (!ac.signal.aborted) throw e; }
    finally { clearInterval(watch); }
    if (ac.signal.aborted) { job = {phase: 'paused', version: ver, pct: job.pct, why: t('upd.paused')}; return {ok: false, paused: true}; }
    job = {phase: 'checking', version: ver, pct: 100};
    await py([tool(), 'stage-slot', dir, L.profile, R]);   // (the installed tool: checks the signature and every file again, then makes the slot)
    wj(path.join(R, 'STAGED.json'), {version: ver, at: Date.now(), downloaded: got, total});
    job = {phase: 'staged', version: ver, pct: 100}; log(ver, 'downloaded and checked,', Math.round(got / 1e6), 'MB fetched of', Math.round(total / 1e6), '(the rest copied from', c.platform() + ')');
    return {ok: true, downloaded: got, total}; }

  /** Puts a staged version on (the release tool's atomic switch). Never during play: the tool checks again itself. */
  async function apply(ver, why) {
    const b = await c.busy(); if (b || leaseHeld()) return {ok: false, why: b || 'a measurement is running'};
    job = {phase: 'installing', version: ver, pct: 100}; log(ver, 'going on now (' + why + ')');
    const args = [tool(), 'switch', R, ver, L.profile];
    // in its own unit: the switch may restart the launcher, which would take this process with it half way
    if (!process.env.ULTRA_UPDATE_DIRECT && fs.existsSync('/run/systemd/system') && process.getuid && process.getuid() === 0) {
      await new Promise(res => execFile('systemd-run', ['--collect', '--quiet', '--wait', '--unit=ultra-update-apply-' + Date.now(), 'python3', ...args], {timeout: 900e3}, () => res())); }
    else { try { await py(args); } catch (e) { log(ver, 'switch said:', e.message); } }   // i18n-ok
    if (c.platform() === ver) { try { fs.unlinkSync(path.join(R, 'STAGED.json')); } catch {} job = {phase: 'done', version: ver, pct: 100, msg: t('store.updatedTo', {v: ver})}; log('now on', ver); return {ok: true}; }
    const last = (() => { try { return fs.readFileSync(path.join(R, 'release-log.txt'), 'utf8').trim().split('\n').pop(); } catch { return ''; } })();
    job = {phase: 'waiting', version: ver, pct: 100, why: 'installs when the console is idle'}; log(ver, 'did not go on this time', last); return {ok: false, why: 'not switched'}; }

  /** One pass. asked: the player pressed "Check for updates now" (the switch in Settings and the idle wait do not apply). */   // i18n-ok
  const note = sys => { if (sys && sys.latest) { latest = sys.latest; lastCheck = Date.now(); } return state(); };
  async function tick(sys, asked = false) {
    note(sys);
    if (!able() || running) return state(); running = true;
    try { const have = c.platform(), want = latest;
      if (!want || !newer(want, have)) { if (job.phase !== 'done') job = {phase: 'idle'}; return state(); }
      const bad = badOf(want); if (bad) { job = {phase: 'failed', version: want, msg: t('upd.wentBack', {v: want})}; return state(); }
      const hold = holdReason(L.state, asked);
      if (hold) { job = {phase: 'waiting', version: want, why: hold}; return state(); }
      if (await c.busy() || leaseHeld()) return state();
      if (!staged(want)) { const r = await stage(want); if (!r.ok) return state(); }
      const idle = Date.now() - c.lastBusyAt() >= IDLE_MS;
      if (asked || idle || uptime() < POWER_ON_S) await apply(want, asked ? 'asked for in Settings' : idle ? 'idle at the home menu' : 'power-on');
      else job = {phase: 'staged', version: want, pct: 100, why: 'goes on at the next power-on or after 5 idle minutes'};
    } catch (e) { job = {phase: 'failed', version: latest, msg: e.message}; log(e.refused ? 'REFUSED' : 'failed', latest, e.message); }
    finally { running = false; }
    return state(); }
  return {state, note, tick, stage, apply, able}; }

// ---------- the R36 Games OS card: one signed bundle per version (no slots yet) ----------
// The feed is the store: GET /api/os/MODEL/latest -> {manifest, sig}, GET /api/os/MODEL/V/bundle -> the tar.zst that
// build/sign-update.sh made (the files patch-image.sh writes on a card: opt/r36, etc, usr). The manifest {kind, device, version,
// size, sha256} must be signed by an OS_KEYS key and the bundle must match its sha256 before anything is unpacked.
// Putting it on, at power-on, after five idle minutes at the menu, or when asked in Settings (never during play):
//   unpack into <U>/stage/V; the player's own files in the live runtime (state, saves, added games: whatever the bundle does not
//   carry) are linked into the new runtime, so the running one stays whole; then the two change places in one step and the old one
//   goes to <U>/prev/opt/r36 (ultra_update_swap.mjs, 23 Dec 2026: a player's file is never only in a half finished folder);
//   every other file is kept in <U>/prev and replaced by a rename. PREVIOUS.json says what to put back. A new version that does not
//   stay up 60 s in two starts is put back by itself (PENDING.json counts the starts). Slots later: <U>/stage/V becomes the other
//   slot and only swap() changes.
// U = <root>/opt/r36-update, root = R36_OS_ROOT or / (the PC simulation sets it).
export function osRoot(env = process.env) { return env.R36_OS_ROOT || '/'; }
export function osVersion(root = osRoot()) { try { const t = fs.readFileSync(path.join(root, 'etc/r36/version'), 'utf8').trim(); return t.split(/\s+/).pop() || ''; } catch { return ''; } }
export function osModel(root = osRoot()) { const d = rj(path.join(root, 'etc/r36/device.json'), {}) || {}; return /^[\w.-]{1,64}$/.test(String(d.id || '')) ? d.id : 'r36s'; }
export const isOsCard = (root = osRoot()) => fs.existsSync(path.join(root, 'etc/r36/version'));
// (18 Dec 2026, 0.3.7) which updater a console runs. An R36 Games OS card takes the signed OS bundles whatever device it is in: the
// 0.3.7 Ultra card has /opt/ultra-device.json, so the old test (L.kind !== 'ultra' && isOsCard()) gave it the release-slot updater,
// which cannot run there (no /opt/ultra-release), and Wi-Fi OS updates never ran on the Ultra card. A stock Ultra (release
// slots, no etc/r36/version) keeps the slot updater.
export const updaterKind = (root = osRoot()) => isOsCard(root) ? 'bundle' : 'system';
const RT = 'opt/r36', STAY_MS = 60e3, MAX_STARTS = 2;
const newerV = (a, b) => !!a && a !== b && String(a).localeCompare(String(b || ''), 'en', {numeric: true}) > 0;
const safeRel = rp => rp && !path.isAbsolute(rp) && !rp.split('/').includes('..') && /^(opt|etc|usr)(\/|$)/.test(rp);
const filesUnder = (dir, rel = '') => { const out = []; for (const e of fs.readdirSync(path.join(dir, rel), {withFileTypes: true})) { const r = rel ? rel + '/' + e.name : e.name;
  if (e.isDirectory()) out.push(...filesUnder(dir, r)); else out.push(r); } return out; };
const there = p => { try { fs.lstatSync(p); return true; } catch { return false; } };

export function makeBundleUpdater(c) {
  const L = c.L, ROOT = osRoot(), U = path.join(ROOT, 'opt/r36-update'), log = (...a) => c.log('os update:', ...a);   // i18n-ok
  fs.mkdirSync(U, {recursive: true});
  let job = {phase: 'idle'}, running = false, latest = null, feed = null, lastCheck = 0;
  const have = () => osVersion(ROOT), model = osModel(ROOT);
  // AN UPDATE THAT WENT BACK IS NEVER PUT ON AGAIN BY ITSELF (19 Dec 2026: on a two-drive card the console went back, then fetched and
  // wrote the same broken update again). An update is known by the sha256 of its signed manifest's text, not its version number, so a
  // newer version, or the same version built again, still goes on. The notes, in /opt/r36-update; any of them may be missing or damaged:
  //   TRIAL.json {version, hash, from, phase, at}   written before slot.sh writes the other drive ("writing"), then "written"
  //   BAD.json {<hash>: {version, why, at}}          never put on again by itself
  //   WENTBACK.json {version, hash, why, at}         what Settings says
  const obj = x => x && typeof x === 'object' && !Array.isArray(x) ? x : {}, note_ = n => obj(rj(path.join(U, n)));
  const hashOf = text => crypto.createHash('sha256').update(text).digest('hex');
  const stagedHash = v => { try { return hashOf(fs.readFileSync(path.join(U, 'stage', v + '.manifest.json'))); } catch { return null; } };
  const hashFor = v => feed && feed.man.version === v ? feed.hash : stagedHash(v);
  // the names the bundle brought into the system folder, written when it was unpacked; null: unpacked by an older updater (then it is fetched again)
  const listOf = v => path.join(U, 'stage', v + '.files.json'), own = v => { const l = rj(listOf(v)); return Array.isArray(l) ? new Set(l) : null; };
  const staged = v => fs.existsSync(path.join(U, 'stage', v, 'READY')) && fs.existsSync(listOf(v)) && !(feed && feed.man.version === v && stagedHash(v) !== feed.hash);   // (the same version built again is another update: fetched again)
  const bad = v => { const b = note_('BAD.json'); return obj(b[hashFor(v)]).at || obj(b['v:' + v]).at || null; };
  const keep = (n, v) => { const p = path.join(U, n), f = fs.openSync(p + '.tmp', 'w'); try { fs.writeFileSync(f, JSON.stringify(v, null, 1)); fs.fsyncSync(f); } finally { fs.closeSync(f); } fs.renameSync(p + '.tmp', p);
    try { const d = fs.openSync(U, 'r'); try { fs.fsyncSync(d); } finally { fs.closeSync(d); } } catch {} };   // (on the card before the power can go)
  const ban = (version, hash, why) => { const b = note_('BAD.json'), at = Date.now(); b[hash || 'v:' + version] = {version, why, at}; keep('BAD.json', b); keep('WENTBACK.json', {version, hash: hash || null, why, at}); };
  const SLOT = process.env.R36_SLOT_SH || path.join(ROOT, 'usr/local/lib/r36/slot.sh');
  const S = makeSwap({U, log}), LIVE = path.join(ROOT, RT), gone = p => { const to = p + '.gone-' + Date.now(); fs.renameSync(p, to); fs.rmSync(to, {recursive: true, force: true}); };   // (.gone-: looked over already)
  /** the only way a folder of stage/ or prev goes: a player's file in it is put back first and that is checked, else this throws and the folder stays */
  function discard(p, v, whole = false) { let st; try { st = fs.lstatSync(p); } catch { return; } if (!st.isDirectory()) return fs.unlinkSync(p);
    const pv = note_('PREVIOUS.json'), list = v ? own(v) : null, half = whole || (fs.existsSync(path.join(p, 'READY')) && (list ? pv.to === v : oneDrive()));   // (an update never begun on, and one for the other drive, never had a player's file)
    if (half && fs.existsSync(path.join(p, RT))) { S.rescue(path.join(p, RT), LIVE, list, (v || 'prev') + '-' + st.ino, !!(list && pv.linked)); S.settle(); }
    gone(p); }
  recover();
  // the start guard: a version just put on counts its starts until it has stayed up STAY_MS
  { const pf = path.join(U, 'PENDING.json'), p = rj(pf);
    if (p && p.version === have()) { p.starts = (p.starts || 0) + 1;
      if (!(p.starts <= MAX_STARTS)) { try { rollback('did not stay up after ' + MAX_STARTS + ' starts'); restart(); } catch (e) { log('putting back failed:', e.message); } }   // i18n-ok
      else { wj(pf, p); setTimeout(() => { if ((rj(pf) || {}).version === p.version) { fs.unlinkSync(pf); wj(path.join(U, 'GOOD.json'), {version: p.version, at: Date.now()}); log(p.version, 'stayed up: kept'); } }, STAY_MS).unref(); } } }   // i18n-ok

  function state() { const h = have(), newer = newerV(latest, h), up = newer && !bad(latest), last = note_('LAST.json').version ? note_('LAST.json') : null, wb = note_('WENTBACK.json'), back = typeof wb.version === 'string' && newerV(wb.version, h) ? wb : null;
    return {able: true, kind: 'bundle', have: h, latest, update: up, skipped: !!(newer && !up), staged: !!(up && staged(latest)), auto: autoUpdateOn(L.state), hold: up ? holdReason(L.state) : null, power: power(),
      job, checked: lastCheck, onTrial: (rj(path.join(U, 'PENDING.json')) || {}).version || null, good: (rj(path.join(U, 'GOOD.json')) || {}).version || null,
      last: last ? {version: last.version, from: last.from, at: last.at} : null, wentBack: back ? {version: back.version, why: back.why, at: back.at} : null}; }

  async function check() {   // the signed feed entry; nothing is trusted before the signature and the model match
    let s; try { s = await c.api('/api/os/' + encodeURIComponent(model) + '/latest', {timeout: 20000}); }
    catch (e) { if (e.status !== 404) throw e; latest = null; feed = null; lastCheck = Date.now(); return null; }   // (19 Dec: no version offered for this console is an answer, not a failure: up to date)
    const text = Buffer.from(String(s.manifest || ''), 'utf8'), why = checkSigned('bundle', text, s.sig);
    if (why) throw Object.assign(new Error('refused: this update ' + why), {refused: true});
    const man = JSON.parse(text.toString('utf8'));
    if (man.kind !== 'r36os-bundle' || man.device !== model || !/^[\w.-]{1,64}$/.test(String(man.version)) || !/^[0-9a-f]{64}$/.test(String(man.sha256)))
      throw Object.assign(new Error('refused: the signed manifest is not for this console'), {refused: true});
    feed = {man, text, sig: s.sig, hash: hashOf(text)}; latest = man.version; lastCheck = Date.now(); return man; }

  async function stage() {
    const {man, text, sig} = feed, v = man.version; tidy(v); if (staged(v)) return {ok: true, already: true};
    const dir = path.join(U, 'stage', v), tz = path.join(U, 'stage', v + '.' + feed.hash.slice(0, 12) + '.tar.zst'); fs.mkdirSync(path.dirname(tz), {recursive: true});   // i18n-ok
    for (const n of fs.readdirSync(path.dirname(tz))) if (/\.tar\.zst(\.part)?(\.bad-\d+)?$/.test(n) && !n.startsWith(path.basename(tz))) try { fs.unlinkSync(path.join(path.dirname(tz), n)); } catch {}   // (a half download of another update)
    discard(dir, v);   // (an unpack that was cut short, or of another build: it takes room and is made again)
    // the room: the download, what it unpacks to (1.8 times the download today, 1.9 allowed for) and 64 MB over; what is already fetched is not asked for again
    let part = 0; for (const f of [tz, tz + '.part']) try { part = Math.max(part, fs.statSync(f).size); } catch {}
    let free = null; try { const st = fs.statfsSync(U); free = st.bavail * st.bsize; } catch {}
    const need = man.size * 2.9 + 64e6 - part; if (free != null && free < need) throw new Error(t('store.err.space', {need: Math.round(need / 1e6), free: Math.round(free / 1e6)}));
    job = {phase: 'downloading', version: v, pct: 0, bytes: 0, total: man.size}; let got = 0;
    const ac = new AbortController(), watch = setInterval(async () => { if (await c.busy()) ac.abort(); }, 4000);   // a game started: stop now, resume later
    try { await c.download(c.base() + '/api/os/' + encodeURIComponent(model) + '/' + encodeURIComponent(v) + '/bundle', tz, man.size, man.sha256,
      n => { got += n; job.bytes = got; job.pct = Math.min(99, Math.floor(got * 100 / Math.max(1, man.size))); }, ac.signal); }
    catch (e) { if (!ac.signal.aborted) throw e; } finally { clearInterval(watch); }
    if (ac.signal.aborted) { job = {phase: 'paused', version: v, pct: job.pct, why: t('upd.paused')}; return {ok: false, paused: true}; }
    job = {phase: 'checking', version: v, pct: 100};
    if (await c.sha(tz) !== man.sha256) { fs.unlinkSync(tz); throw Object.assign(new Error('refused: the download does not match its signed checksum'), {refused: true}); }
    const list = execFileSync('tar', ['--zstd', '-tf', tz], {maxBuffer: 64 << 20}).toString().split('\n').map(x => x.replace(/^\.\//, '').replace(/\/$/, '')).filter(x => x && x !== '.');
    const off = list.find(x => !safeRel(x)); if (off) throw Object.assign(new Error(t('upd.refused', {path: off})), {refused: true});
    discard(dir, v); fs.rmSync(listOf(v), {force: true}); fs.mkdirSync(dir, {recursive: true});
    execFileSync('tar', ['--zstd', '-xf', tz, '-C', dir, '--no-same-owner', '--no-overwrite-dir'], {timeout: 600e3});
    if (!fs.existsSync(path.join(dir, RT))) throw new Error('the bundle has no ' + RT);
    fs.writeFileSync(path.join(dir, '..', v + '.manifest.json'), text); wj(path.join(dir, '..', v + '.manifest.json.sig'), sig);
    keep('stage/' + v + '.files.json', [...walk(path.join(dir, RT))].map(x => x.r)); S.settle();   // (READY only when all of it is on the drive)
    fs.unlinkSync(tz); fs.writeFileSync(path.join(dir, 'READY'), String(Date.now()));
    job = {phase: 'staged', version: v, pct: 100}; log(v, 'downloaded, checked and unpacked'); return {ok: true}; }   // i18n-ok

  // THE SWAP. Power may go at any point: until exchange() the running system is whole and untouched, from it on the new one is; recover() finishes what is left at the next start.
  // PREVIOUS.json {version, to, hash, files, added, ino, linked, at, done}: ino is the new folder's number, so the next start knows which side of the exchange it is on
  function last(a, b) { return (a === 'etc/r36/version') - (b === 'etc/r36/version'); }   // (/etc/r36/version goes last: it names the version)
  function swap(v) {
    const dir = path.join(U, 'stage', v), prev = path.join(U, 'prev'), from = have(), list = own(v); if (!list) throw new Error('unpacked by an older updater');
    const hash = hashFor(v); dropPrev(); fs.mkdirSync(prev, {recursive: true});
    const others = filesUnder(dir).filter(rp => rp !== 'READY' && !rp.startsWith(RT + '/')).sort(last), kept = others.filter(rp => there(path.join(ROOT, rp)));
    keep('PREVIOUS.json', {version: from, to: v, hash, files: kept, added: others.filter(rp => !kept.includes(rp)), ino: ino(path.join(dir, RT)), linked: true, at: Date.now()});
    for (const rp of kept) { const d = path.join(prev, rp); fs.mkdirSync(path.dirname(d), {recursive: true}); fs.cpSync(path.join(ROOT, rp), d, {verbatimSymlinks: true}); }
    S.link(LIVE, path.join(dir, RT), list, v); S.settle();   // the player's own files go with the new runtime
    S.exchange(LIVE, path.join(dir, RT)); finish(v); }

  /** the new system folder is live: the rest of the update. Every step can be done again */
  function finish(v) {
    const dir = path.join(U, 'stage', v), pv = note_('PREVIOUS.json'), old = path.join(U, 'prev', RT), list = own(v);
    if (fs.existsSync(path.join(dir, RT)) && !fs.existsSync(old)) { fs.mkdirSync(path.dirname(old), {recursive: true}); fs.renameSync(path.join(dir, RT), old); }
    if (list) S.after(old, LIVE, list, v, true);
    for (const rp of [...(pv.files || []), ...(pv.added || [])].sort(last)) { const a = path.join(dir, rp), d = path.join(ROOT, rp); if (!there(a)) continue; fs.mkdirSync(path.dirname(d), {recursive: true}); fs.renameSync(a, d); }
    keep('PENDING.json', {version: v, from: pv.version, starts: 0, at: Date.now()}); keep('LAST.json', {version: v, hash: pv.hash, from: pv.version, at: Date.now()}); S.settle();
    keep('PREVIOUS.json', {...pv, done: true});
    discard(dir, v); for (const f of ['.manifest.json', '.manifest.json.sig', '.files.json']) fs.rmSync(path.join(U, 'stage', v + f), {force: true}); }

  /** the copy of the version before goes: after a finished update nothing of the player's is in it, else it is looked over like any half finished folder */
  function dropPrev() { const prev = path.join(U, 'prev'), pv = note_('PREVIOUS.json'); if (!there(prev)) return;
    if (pv.done || (typeof pv.to === 'string' && !pv.ino && note_('LAST.json').version === pv.to)) gone(prev); else discard(prev, null, true); }

  /** puts the version before the last update back (the start guard, or a refused swap). BACK.json {to, ino, own, why, hash}: a cut in the middle goes on from here at the next start */
  function rollback(why) {
    const pv = note_('PREVIOUS.json'), old = path.join(U, 'prev', RT), half = path.join(U, 'stage', String(pv.to), RT); let b = note_('BACK.json');
    if (Array.isArray(b.own) && b.to === pv.to && b.ino === ino(LIVE)) return goBack(pv, b);
    if (pv.ino && !pv.done && pv.ino === ino(LIVE) && !fs.existsSync(old) && fs.existsSync(half)) { fs.mkdirSync(path.dirname(old), {recursive: true}); fs.renameSync(half, old); }   // (stopped straight after the exchange)
    if (!pv.to || !fs.existsSync(old)) throw new Error('nothing to put back');
    if (!Array.isArray(b.own) || b.to !== pv.to) { const l = own(pv.to); if (l && !pv.done) S.after(old, LIVE, l, pv.to, true);
      b = {to: pv.to, hash: pv.hash, why, ino: ino(old), own: [...walk(old)].map(x => x.r)}; keep('BACK.json', b); }
    S.link(LIVE, old, new Set(b.own), 'back-' + pv.to); S.settle(); S.exchange(LIVE, old);   // the player's files made since go back with it
    goBack(pv, b); }

  /** the version before is live again: the rest of the way back. Every step can be done again */
  function goBack(pv, b) { const prev = path.join(U, 'prev'), old = path.join(prev, RT), dir = path.join(U, 'stage', b.to);
    S.after(old, LIVE, new Set(b.own), 'back-' + b.to, false);
    ban(b.to, b.hash, b.why);
    for (const rp of [...(pv.files || [])].sort(last)) { const a = path.join(prev, rp), d = path.join(ROOT, rp); if (!there(a)) continue; fs.mkdirSync(path.dirname(d), {recursive: true}); fs.renameSync(a, d); }
    for (const rp of pv.added || []) fs.rmSync(path.join(ROOT, rp), {force: true});
    fs.rmSync(path.join(U, 'PENDING.json'), {force: true}); S.settle();
    if (there(prev)) gone(prev); if (there(dir)) gone(dir);   // (S.after has just looked over every file of the system folder that was live; the update's own has none left in it)
    keep('PREVIOUS.json', {...pv, done: true}); fs.rmSync(path.join(U, 'BACK.json'), {force: true});
    log('put back', pv.version, 'in place of', b.to + ':', b.why); }

  /** at every start, before anything else: what a power cut left. A step back goes on back, a changed-over update is finished, and a player's file in a half finished folder comes back at once */
  function recover() { try { for (const n of fs.readdirSync(U)) if (/^prev\.(old|gone)-\d+$/.test(n)) fs.rmSync(path.join(U, n), {recursive: true, force: true});   // (its removal was cut off)
      const pv = note_('PREVIOUS.json'), b = note_('BACK.json'), v = pv.to, st = path.join(U, 'stage');
      if (typeof v === 'string' && /^[\w.-]{1,64}$/.test(v)) {
        if (Array.isArray(b.own) && b.to === v) { rollback(b.why); restart(); }
        else if (pv.ino ? pv.ino === ino(LIVE) && !pv.done : fs.existsSync(path.join(st, v, 'READY')) && !fs.existsSync(path.join(st, v, RT)) && fs.existsSync(path.join(U, 'prev', RT))) {   // (no ino: cut in an older updater, after its two renames)
          finish(v); log('the update to', v, 'was cut off: finished now'); restart(); } }   // i18n-ok
      halves(); } catch (e) { log('a half finished update could not be put right:', e.message); } }   // i18n-ok
  /** an update begun on and cut off before the change: whatever of the player's is only there comes back now, not when the folder goes */
  function halves() { const st = path.join(U, 'stage'), pv = note_('PREVIOUS.json'); let ns = []; try { ns = fs.readdirSync(st); } catch { return; }
    for (const n of ns) { const p = path.join(st, n), s = fs.lstatSync(p); if (!s.isDirectory() || /\.gone-\d+$/.test(n) || !fs.existsSync(path.join(p, 'READY')) || !fs.existsSync(path.join(p, RT))) continue;
      const list = own(n); if (list ? pv.to !== n || pv.done : !oneDrive()) continue; S.rescue(path.join(p, RT), LIVE, list, n + '-' + s.ino, !!(list && pv.linked)); } }

  // (18 Dec 2026, 0.3.7) a card with two system drives takes the update the A/B way: slot.sh writes the running system and the update
  // into the other drive and puts it on trial at the next power-on (the menu drawing keeps it, a start that dies goes back by itself).
  // The qemu A/B proof found the update swapped in place on the running drive, with no second drive behind it. One drive: in place.
  // (a damaged slot-wentback.json made the status unreadable, and a two-drive card looked like a one-drive one: the answer is read without it)
  function slotInfo() { let o = ''; try { o = execFileSync('bash', [SLOT, 'status'], {timeout: 20e3, stdio: ['ignore', 'pipe', 'ignore']}).toString(); } catch { return null; }
    try { return obj(JSON.parse(o)); } catch { const g = k => (new RegExp('"' + k + '":"?([a-z0-9]*)').exec(o) || [])[1]; return {slots: +g('slots') || 0, slot: g('slot'), good: g('good'), try: g('try'), wentBack: /"wentBack":\s*null/.test(o) ? null : {}}; } };
  function twoSlots() { return (slotInfo() || {}).slots === 2; }
  function oneDrive() { const s = slotInfo(); return s ? s.slots !== 2 : !fs.existsSync(SLOT); }   // (no answer from a card that has slot.sh: not known, so nothing is taken for a one-drive card's half)
  let open = false;   // (an update written and waiting for its first start, or on it now: nothing else is fetched)
  // NOTHING LEFT BEHIND (19 Dec 2026): slot.sh copied this whole system to the other drive with the unpacked update still in stage/, so every
  // update left its own files in the system it made (107 MB on the Ultra) and the second one was refused for lack of space. What goes: anything
  // for a version this console already has or that went back, half removed or half put back folders, and with an update on offer (only) whatever
  // is not that one. A download to go on with stays. Only inside stage/, by name; a link is taken away, never followed
  function tidy(only = null) { const st = path.join(U, 'stage'); let ns = []; try { if (!fs.lstatSync(st).isDirectory()) return; ns = fs.readdirSync(st); } catch { return; }
    const of = n => n.replace(/\.(old|gone)-\d+$|\.manifest\.json(\.sig)?$|\.files\.json(\.tmp)?$|(\.[0-9a-f]{12})?\.tar\.zst(\.part)?(\.bad-\d+)?$/, ''), list = n => n.endsWith('.files.json');
    const out = ns.filter(n => /\.(old|gone)-\d+$|^undone-/.test(n) || !newerV(of(n), have()) || (only ? of(n) !== only : bad(of(n)))).sort((a, b) => list(a) - list(b));   // i18n-ok   (the list of a folder goes after the folder)
    for (const n of out) try { if (list(n) && there(path.join(st, of(n)))) continue; if (/\.gone-\d+$/.test(n)) fs.rmSync(path.join(st, n), {recursive: true, force: true}); else discard(path.join(st, n), of(n) === n ? n : null); } catch (e) { log('left in stage:', n, e.message); } }   // i18n-ok
  /** what became of the update written into the other drive: still open, kept, or gone back (then never again by itself) */
  function settle() { try { const s = slotInfo(); if (!s) return oneDrive() ? tidy() : undefined; if (s.slots !== 2) return tidy(); open = !!s.try; if (open) return; tidy(); const tr = note_('TRIAL.json'), f = path.join(U, 'TRIAL.json'); if (!fs.existsSync(f)) return;
      if (typeof tr.version === 'string' && /^[0-9a-f]{64}$/.test(tr.hash) && have() !== tr.version && (tr.phase === 'written' || s.wentBack)) { ban(tr.version, tr.hash, 'did not start'); log(tr.version, 'did not start properly: back on', have(), 'and not tried again'); }   // i18n-ok
      fs.unlinkSync(f); } catch (e) { log('the last update could not be looked up:', e.message); } }   // i18n-ok   (kept, cut off while it was written, or an unreadable note: nothing is held against any update)
  settle();
  async function applySlot(v, why) {
    const dir = path.join(U, 'stage', v), from = have(), hash = hashFor(v), trial = {version: v, hash, from, phase: 'writing', at: Date.now()}; keep('TRIAL.json', trial);
    job = {phase: 'installing', version: v, pct: 100}; log(v, 'going into the other system drive (' + why + ')');
    await new Promise((res, rej) => execFile('bash', [SLOT, 'write', dir], {timeout: 1800e3, maxBuffer: 16 << 20}, (e, out, err) => e ? rej(new Error(String(err || out || e.message).trim().split('\n').pop())) : res())).catch(e => { try { fs.unlinkSync(path.join(U, 'TRIAL.json')); } catch {} throw e; });
    keep('TRIAL.json', {...trial, phase: 'written'}); open = true;
    discard(dir, v); for (const f of ['.manifest.json', '.manifest.json.sig', '.files.json']) fs.rmSync(path.join(U, 'stage', v + f), {force: true});
    wj(path.join(U, 'LAST.json'), {version: v, hash, from, slot: true, at: Date.now()});
    job = {phase: 'done', version: v, pct: 100, msg: t('store.updatedTo', {v})}; log(v, 'written to the other system drive: on trial at the next power-on');
    return {ok: true, slot: true}; }

  async function apply(v, why) {
    const b = await c.busy(); if (b) return {ok: false, why: b};
    if (twoSlots()) { try { return await applySlot(v, why); } catch (e) { log(v, 'slot write stopped:', e.message); job = {phase: 'failed', version: v, msg: e.message}; throw e; } }
    job = {phase: 'installing', version: v, pct: 100}; log(v, 'going on now (' + why + ')');
    try { swap(v); } catch (e) { log(v, 'swap stopped:', e.message); const pv = note_('PREVIOUS.json'); if (pv.to === v && pv.ino === ino(LIVE) && !pv.done) try { rollback('the swap stopped: ' + e.message); } catch (x) { log('putting back failed:', x.message); } throw e; }   // i18n-ok
    job = {phase: 'done', version: v, pct: 100, msg: t('store.updatedTo', {v})}; log('now on', v);
    // the menu and this client run from the old files until they start again: the menu service restarts (systemd restarts both)
    restart(); return {ok: true}; }
  function restart() { if (!process.env.ULTRA_UPDATE_NORESTART && fs.existsSync('/run/systemd/system')) setTimeout(() => execFile('systemctl', ['restart', 'r36-home.service'], () => {}), 1500).unref(); }   // i18n-ok

  /** One pass. asked: the player pressed "Check for updates now" or "Install now". */   // i18n-ok
  const note = () => state();
  let again = false;   // (19 Dec: a press on Install while the console was looking by itself did nothing, and the screen was told it had started: now the look under way takes it up, or it is
  // done straight after; and the screen never shows the old "automatic updates are off" to somebody who just pressed)
  async function tick(_sys, asked = false) {
    if (asked && latest && job.phase === 'waiting') job = {phase: 'downloading', version: latest, pct: 0, bytes: 0, total: 0};
    if (running) { again = again || asked; return state(); } running = true;
    try { settle(); await check();
      const h = have(), want = latest;
      if (open) { if (job.phase !== 'done') job = {phase: 'done', version: note_('TRIAL.json').version || want, pct: 100}; return state(); }
      if (!want || !newerV(want, h)) { if (job.phase !== 'done') job = {phase: 'idle'}; return state(); }
      const b = bad(want); if (b) { job = {phase: 'failed', version: want, msg: t('upd.wentBack', {v: want})}; return state(); }
      let yes = asked || again; again = false; const hold = holdReason(L.state, yes); if (hold) { job = {phase: 'waiting', version: want, why: hold}; return state(); }
      const bz = await c.busy(); if (bz) { job = {phase: 'waiting', version: want, why: bz}; return state(); }
      if (!staged(want)) { const r = await stage(); if (!r.ok) return state(); }
      const idle = Date.now() - c.lastBusyAt() >= IDLE_MS; yes = yes || again; again = false;
      if (yes || idle || uptime() < POWER_ON_S) await apply(want, yes ? 'asked for in Settings' : idle ? 'idle at the home menu' : 'power-on');
      else job = {phase: 'staged', version: want, pct: 100, why: 'goes on at the next power-on or after 5 idle minutes'};
    } catch (e) { job = {phase: 'failed', version: latest, msg: e.message}; log(e.refused ? 'REFUSED' : 'failed', latest, e.message); }
    finally { running = false; if (again) { again = false; setImmediate(() => tick(null, true).catch(e => log('system update:', e.message))); } }   // i18n-ok
    return state(); }
  return {state, note, tick, stage, apply, rollback, ask: async () => running ? null : check(), able: () => true}; }   // (ask: only the question, for a press in Settings)
