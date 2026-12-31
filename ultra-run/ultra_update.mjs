// Checked-against: tools/ultra_release.py (TRUSTED_KEYS, CTX_RELEASE / CTX_PACKAGE, sign_blob: {alg, key, sig} with hex fields,
// stage-slot, switch, select, PENDING.json / GOOD.json / BAD.json), ultra_store_client.mjs (api, download, busy, the layout),
// tools/store/ultra_store_server.mjs (/api/system/V/signed, /api/system/V/file/PATH, /api/pkgsig/G/V), ultra_settings.mjs
// (state/settings.json: system.autoUpdate), the R36 Ultra (/sys/class/power_supply, nmcli, /opt/ultra-release). 14 Dec 2026.
// Updates the way a console does them: the console fetches a new R36 Games version by itself, in the background, only when
// nobody is playing, on Wi-Fi that is not a phone hotspot, with the battery over 30 % or on the charger. Nothing live changes
// while it downloads (a cut download resumes). Where it is, what the player is told and what a press does: ultra_update_state.mjs.
// It starts when the player says so, at night, or at the next power-on, and the old system is back by itself if it does not. Every release and every store game is signed (ed25519): a manifest
// whose signature is missing, from an unknown key, or does not match is refused before one file is used.
// Settings > System > Updates: "Automatic updates" (on by default), "Check for updates now", "What's new", this version, the last update.
// Two kinds of console: the R36 Ultra takes a release into a slot (makeSystemUpdater); the R36 Games OS card takes one signed
// bundle per version (makeBundleUpdater, made by build/sign-update.sh). Both answer the same state() for Settings.
import {performance, setTimeout, setInterval, clearInterval, setImmediate} from './ultra_realtime.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {execFile, execFileSync, spawn} from 'node:child_process';
import {t, language} from './lang/index.mjs';
import {makeSwap, walk, ino} from './ultra_update_swap.mjs';
import {updatesOff} from './ultra_updates_off.mjs';
import {networkInterfaces} from './ultra_netcards.mjs';
import {readWifi} from './ultra_wifi_state.mjs';
import {pace} from './kit/shell/progress-look.mjs'; import {leaveAsleep, cameAsleep, MIN_BATTERY} from './ultra_restart_count.mjs';
import {shownPct, liveSay, leftSay, onSay, makeStatus, card, line, dot, pressed, counts as countsOf, WAITS, lines} from './ultra_update_state.mjs';
import {follow} from './ultra_carry.mjs';

// the same list as TRUSTED_KEYS in tools/ultra_release.py (tools/store/update_test.mjs fails when they differ)
export const TRUSTED_KEYS = ['39c978380481424c324d1bc7852f45b373eed5b950b4fb572c6f3a5851932e75',   // release signing key
  '6ad3138331e29690740be6258d02e87d7e99b25e2432872860b7ec622dc75817'];                              // recovery key
export const CTX = {release: 'r36games-release-v1\0', package: 'r36games-package-v1\0', bundle: 'r36os-bundle-v1\0', set: 'r36games-set-v1\0'};
// the R36 Games OS update key (build/sign-update.sh in the build repo; the private half kept off the console)
export const OS_KEYS = ['07db9b3aaf3f0a87131b35135d1c3cf242b9e6a8b2a7f4b09ba63745ba649da1'];
export const osKeys = () => process.env.ULTRA_OS_TRUST_KEYS ? process.env.ULTRA_OS_TRUST_KEYS.split(',').map(k => k.trim().toLowerCase()).filter(Boolean) : OS_KEYS;
export {MIN_BATTERY}; export const IDLE_MS = 5 * 60e3, POWER_ON_S = 180;
const rj = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const wj = (p, v) => { fs.writeFileSync(p + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(p + '.tmp', p); };
/** what a program of ours said last, in one line: the line that names the place and the reason, with what belongs to it. Left out: how far it was, and the words that name nothing. (29 Dec 2026, a write that stopped on an R36 Ultra: mount names the drive and the reason first
 *  and ends with "dmesg(1) may have more information after failed mount system call", and that was all the log had) */
export function lastWords(text) { const l = String(text || '').split('\n').map(x => x.trimEnd()).filter(x => x && !/^pct \d|^\s*dmesg\(1\) may have more|^tar: (Exiting with failure status|Error is not recoverable)|^(e2fsck|mke2fs|tune2fs) \d/.test(x));
  let i = l.length - 1; while (i > 0 && (/^\s/.test(l[i]) || /^mount (warning|error|info):$/.test(l[i]))) i--; return l.slice(Math.max(i, 0)).map(x => x.trim()).join(' ').slice(0, 400); }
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
export function autoUpdateOn(stateDir) { const s = rj(process.env.ULTRA_SETTINGS || path.join(stateDir, 'settings.json'), {}) || {}; return s.system && typeof s.system.autoUpdate === 'boolean' ? s.system.autoUpdate : !updatesOff(); }   // (what somebody chose; nobody yet: what the card was made with)
export function power() {   // {ok, pct, charging}: over 30 % or on the charger (a device with no battery counts as plugged in)
  const base = process.env.ULTRA_POWER_DIR || '/sys/class/power_supply'; let pct = null, charging = false, seen = false;
  try { for (const n of fs.readdirSync(base)) { const rd = f => { try { return fs.readFileSync(path.join(base, n, f), 'utf8').trim(); } catch { return ''; } };
    const type = rd('type'), st = rd('status'), on = rd('online'); if (rd('scope') === 'Device') continue;   // i18n-ok (a pad's own battery)
    if (type === 'Battery') { seen = true; const c = parseInt(rd('capacity'), 10); if (Number.isFinite(c)) pct = c; if (st === 'Charging' || st === 'Full') charging = true; }   // i18n-ok
    else if (on === '1') charging = true; } } catch {}
  if (!seen) return {ok: true, pct: null, charging: true};
  return {ok: charging || (pct != null && pct > MIN_BATTERY), pct, charging}; }
/** {ok, up, metered, why}. up: this console has the internet's address, by its own radio or through the one on its cable. metered: a phone's hotspot, by what the phone itself says when it gives the address (Android writes
 *  ANDROID_METERED in it, an iPhone gives 172.20.10.x); one that says nothing counts as home Wi-Fi. (25 Dec 2026: nmcli was asked before and is on no card of ours, so the Wi-Fi was always "there" and never "counts data") */
export function network() {
  const E = process.env, no = why => ({ok: false, up: why !== 'upd.nowifi', metered: why === 'upd.metered', why: t(why)});
  if (E.ULTRA_NET_METERED) return E.ULTRA_NET_METERED === '1' ? no('upd.metered') : E.ULTRA_NET_METERED === 'none' ? no('upd.nowifi') : {ok: true, up: true, metered: false};
  if (follow()) return {ok: true, up: true, metered: false};   // (through the computer on the cable, ultra_carry.mjs)
  let w = {radio: false}; try { readWifi({wpaCli: null}, o => { w = o; }); } catch {}
  if (!w.radio || fs.existsSync(E.R36_INTERNET_VIA || '/run/r36-internet-via')) return {ok: true, up: true, metered: false};   // (a console without a radio of its own; through another one)
  if (!w.ip) return no('upd.nowifi');
  return hotspot(w.iface) ? no('upd.metered') : {ok: true, up: true, metered: false}; }
/** A DOWNLOAD THAT PUTS UP WITH BAD WI-FI, for the system and for games alike (25 Dec 2026). d: {download(url, dst, size, want, onBytes, signal), network(), nap?}. What has landed stays and it goes on from there by itself.
 *  o: at(bytes so far), ask(n) -> '' or why to end now (asked each second; n counts them, so a heavy look can be taken every fourth), waiting(): the Wi-Fi is away. -> 'ok', or what ask said. Half an hour without Wi-Fi, or 8 tries with nothing received, ends it with an error (net: true) */
const NO = /^download 4(?!08|25|29)/;   // (29 Dec 2026: a no is a no. 408, 425 and 429 only mean "not now": asked again after the time they name, a minute at most; and the waits differ by a random part, or every console of a house comes back in the same second)
export function steady(d) { const nap = d.nap || (ms => new Promise(r => { const x = setTimeout(r, ms); x.unref && x.unref(); })), sizeOf = p => { try { return fs.statSync(p).size; } catch { return 0; } };
  return async (url, dst, size, want, {at = () => {}, ask = async () => '', waiting = () => {}} = {}) => { let empty = 0;
    for (;;) { const ac = new AbortController(), had = Math.max(sizeOf(dst), sizeOf(dst + '.part')); let got = had, why = '', net = false, wait = 0, seen = got, last = Date.now(), n = 0, mine = false; at(Math.min(got, size));
      const w = setInterval(async () => { if (mine) return; mine = true; try { if (got !== seen) { seen = got; last = Date.now(); } why = why || await ask(++n); if (!why && (!d.network().up || Date.now() - last > 20e3)) net = true; if (why || net) ac.abort(); } catch {} finally { mine = false; } }, 1000);   // (a radio that drops says nothing to the download: it would hang for minutes)
      try { await d.download(url, dst, size, want, b => { got += b; at(Math.min(got, size)); }, ac.signal); return 'ok'; }
      catch (e) { if (why) return why; if (!net && (/ENOSPC/.test(e.message) || e.checksum || NO.test(e.message))) throw Object.assign(e, {net: NO.test(e.message)}); wait = Math.min(60, e.after || 0); } finally { clearInterval(w); }
      empty = got > had ? 1 : empty + 1; if (empty > 8) throw Object.assign(new Error('no answer from the network'), {net: true}); waiting();   // i18n-ok
      for (let i = 0; ; i++) { if (i > 900) throw Object.assign(new Error('no Wi-Fi'), {net: true}); await nap((i ? 2000 : Math.max(wait, Math.min(20, empty * empty)) * 1000) * (1 + Math.random() / 4)); const a = await ask(0); if (a) return a; if (d.network().up) break; } } }; }   // i18n-ok

/** does the network that gave this address say it counts data? dhcpcd keeps the whole answer beside the network's name; the newest is the one in use */
export function hotspot(iface, {dir = process.env.R36_LEASES || '/var/lib/dhcpcd', addrs = () => (networkInterfaces()[iface] || []).filter(a => a.family === 'IPv4').map(a => a.address)} = {}) {
  try { if (addrs().some(a => a.startsWith('172.20.10.'))) return true; } catch {}
  try { const l = fs.readdirSync(dir).filter(n => (n === iface + '.lease' || n.startsWith(iface + '-')) && n.endsWith('.lease')).map(n => ({n, at: fs.statSync(path.join(dir, n)).mtimeMs})).sort((a, b) => b.at - a.at)[0];
    return !!l && fs.readFileSync(path.join(dir, l.n)).includes('ANDROID_METERED'); } catch { return false; } }
/** why an automatic update must wait, or null. */
export function holdReason(stateDir, asked = false) { if (!asked && !autoUpdateOn(stateDir)) return t('upd.hold.off');
  const p = power(); if (!p.ok) return t('upd.hold.battery', {pct: p.pct, min: MIN_BATTERY + 1});
  const n = asked ? {ok: true} : network(); if (!n.ok) return n.up ? t('upd.hold.net', {why: n.why}) : n.why; return null; }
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
const RESTART = ['re', 'boot'].join('');   // (systemctl's verb, as in the OS's ota-link.mjs)
const RT = 'opt/r36', STAY_MS = 60e3, MAX_STARTS = 2;
const newerV = (a, b) => !!a && a !== b && String(a).localeCompare(String(b || ''), 'en', {numeric: true}) > 0;
const safeRel = rp => rp && !path.isAbsolute(rp) && !rp.split('/').includes('..') && /^(opt|etc|usr)(\/|$)/.test(rp);
const filesUnder = (dir, rel = '') => { const out = []; for (const e of fs.readdirSync(path.join(dir, rel), {withFileTypes: true})) { const r = rel ? rel + '/' + e.name : e.name;
  if (e.isDirectory()) out.push(...filesUnder(dir, r)); else out.push(r); } return out; };
const there = p => { try { fs.lstatSync(p); return true; } catch { return false; } };

/** ONE OF OUR OWN CONSOLES (a release is offered to those first; what they take is signed as for everybody): a test card notes it in the player's folder, so it stays ours on the plain version too. That folder
 *  goes along with every update, never onto a friend's card, and a reset empties it, so a console given away is not ours any more */
export function oneOfOurs(state, version) { const f = path.join(state, '_ours.json'); try { if (fs.existsSync(f)) return true; if (!/-TEST\d*$/.test(String(version || ''))) return false; fs.mkdirSync(state, {recursive: true}); fs.writeFileSync(f, '{}\n'); return true; } catch { return false; } }
export function makeBundleUpdater(c) {
  const L = c.L, ROOT = osRoot(), U = path.join(ROOT, 'opt/r36-update'), log = (...a) => c.log('os update:', ...a);   // i18n-ok
  fs.mkdirSync(U, {recursive: true});
  let job = {phase: 'idle'}, running = false, latest = null, feed = null, lastCheck = 0, starting = true, trialWas = null;
  const have = () => osVersion(ROOT), model = osModel(ROOT), ST = makeStatus(U, {log, have}), tag = {};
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
  // (26 Dec 2026) A PRESS ON "Check for updates" TAKES THE BAR AWAY: nobody could get out of it before a newer version came. By itself a barred update is still never put on; if it goes back again it is barred again
  const forgive = v => { if (!bad(v) || !newerV(v, have())) return; const b = note_('BAD.json'); delete b[hashFor(v)]; delete b['v:' + v]; keep('BAD.json', b); keep('WENTBACK.json', {}); if (ST.get().state === 'wentback') ST.start('none'); log(v, 'was barred, and may be put on again: asked for in Settings'); };   // i18n-ok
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

  function state() { const h = have(), newer = newerV(latest, h), up = newer && !bad(latest), last = note_('LAST.json').version === h ? note_('LAST.json') : null, wb = note_('WENTBACK.json'), back = typeof wb.version === 'string' && newerV(wb.version, h) ? wb : null;
    return {able: true, kind: 'bundle', have: h, latest, update: up, skipped: !!(newer && !up), staged: !!(up && staged(latest)), auto: autoUpdateOn(L.state), power: power(), line: line(ST.get(), t), notes: lines(ST.get(), language()), at: ST.get().state, dot: dot(ST.get()),
      job, checked: lastCheck, onTrial: (rj(path.join(U, 'PENDING.json')) || {}).version || null, good: (rj(path.join(U, 'GOOD.json')) || {}).version || null,
      last: last ? {version: last.version, from: last.from, at: last.at} : null, wentBack: back ? {version: back.version, why: back.why, at: back.at} : null}; }

  /** the card for the menu, words and all; asked: opened from Settings */
  const cardNow = (asked = false) => roomNow() || card(ST.get(), {t, lang: language(), power: power(), asked});
  async function check() {   // the signed feed entry; nothing is trusted before the signature and the model match
    let s; try { s = await c.api('/api/os/' + encodeURIComponent(model) + '/latest?u=' + ST.lot() + '&v=' + encodeURIComponent(have()) + (c.first ? '&ring=first' : ''), {timeout: 20000, tag}); }
    catch (e) { if (e.status !== 404) throw e; latest = null; feed = null; delete tag.v; lastCheck = Date.now(); return null; }   // (19 Dec: no version offered for this console is an answer, not a failure: up to date)
    if (s === undefined) { lastCheck = Date.now(); return feed && feed.man; }   // (304: the same answer as last time)
    feed = null; latest = null; const text = Buffer.from(String(s.manifest || ''), 'utf8'), why = checkSigned('bundle', text, s.sig);
    if (why) throw Object.assign(new Error('refused: this update ' + why), {refused: true});
    const man = JSON.parse(text.toString('utf8'));
    if (man.kind !== 'r36os-bundle' || man.device !== model || !/^[\w.-]{1,64}$/.test(String(man.version)) || !/^[0-9a-f]{64}$/.test(String(man.sha256)))
      throw Object.assign(new Error('refused: the signed manifest is not for this console'), {refused: true});
    if (man.min_from && newerV(String(man.min_from), have())) { log(man.version, 'needs', man.min_from, 'first'); latest = null; feed = null; lastCheck = Date.now(); return null; }   // i18n-ok   (an update in between has to come first)
    feed = {man, text, sig: s.sig, hash: hashOf(text)}; latest = man.version; lastCheck = Date.now(); return man; }

  // (in its own program, and it stands still while a game is open: this service answers the menu meanwhile)
  const tar = args => still('tar', args, 600e3);
  // HOW FAR IT REALLY IS, for the ring, the card and the full screen (kit/shell/progress-look.mjs): what is being done, how far, and what it waits for. Only from the work itself; no work, null
  let live = null, stopAsked = false; const PACE = pace(), PACE2 = pace(); const net = () => (c.network || network)();
  /** a program of ours that stops where it is while a game is played, and goes on after it */
  function still(cmd, args, timeout, pct) { return new Promise((res, rej) => { const nix = process.platform !== 'win32', p = spawn(nix ? 'nice' : cmd, nix ? ['-n', '15', cmd, ...args] : args, {detached: nix, stdio: ['ignore', 'pipe', 'pipe']}); let out = '', err = '', held_ = false, ran = 0;
      const sig = s => { try { process.kill(nix ? -p.pid : p.pid, s); } catch {} }; p.stdout.on('data', d => { out += d; if (pct) for (const m of String(d).matchAll(/^pct (\d{1,3})(?: (\w+))?$/gm)) pct(Math.min(100, +m[1]), m[2]); });   // (a line "pct 40 copy": how far the program says it is)
      p.stderr.on('data', d => err = (err + d).slice(-4000));
      const w = setInterval(async () => { const b = !!(await c.busy()); if (b !== held_ && nix) { held_ = b; sig(b ? 'SIGSTOP' : 'SIGCONT'); } if (!b && (ran += 2000) > timeout) { sig('SIGCONT'); sig('SIGKILL'); } }, 2000); w.unref && w.unref();   // (the time it stands still is not counted)
      p.on('error', e => { clearInterval(w); rej(e); }); p.on('close', code => { clearInterval(w); code === 0 ? res(out) : rej(Object.assign(new Error(lastWords(err) || lastWords(out) || cmd + ' ' + code), {code})); }); }); }

  // ONLY WHAT CHANGED (25 Dec 2026, build/bundle-parts.py): an update is made in pieces, each one or more whole files, and its signed manifest names a list of them inside the same file. What this console has already, byte for byte, it
  // takes from its own drive; the rest it fetches. The list is used only with the checksum the signed manifest gives, a piece only with the list's, a file of our own only with the list's: so what is put on is what was signed.
  // null: this update has no pieces, or they do not work out here, and then all of it is fetched as ever
  const pieceUrl = v => c.base() + '/api/os/' + encodeURIComponent(model) + '/' + encodeURIComponent(v) + '/bundle';
  async function partsPlan(v, man, base, opt) { const w = man.parts; if (!w || ![w.at, w.size].every(Number.isSafeInteger) || w.at < 0 || w.size < 1 || w.size > 4e6 || w.at + w.size > man.size || !/^[0-9a-f]{64}$/.test(String(w.sha256))) return null;
    const f = base + '.list', get = (spans, on = () => {}) => (d, size, want) => steady({download: (u, a, b, h, o, s) => c.download(u, a, b, h, o, s, spans), network: net})(pieceUrl(v), d, size, want, {...opt, ...on}); let l;
    if (!fs.existsSync(f)) { const e = await get([[w.at, w.size]])(f, w.size, w.sha256); if (e !== 'ok') return {end: e}; } const z = fs.readFileSync(f); if (hashOf(z) !== w.sha256) { fs.unlinkSync(f); throw Object.assign(new Error('the list of pieces is not the signed one'), {checksum: true}); }   // i18n-ok
    l = JSON.parse(gunzipSync(z, {maxOutputLength: 64e6})).parts; const bad = l.flatMap(p => p.has).find(x => x[0] && x[0] !== '.' && !safeRel(x[0])); if (bad) throw Object.assign(new Error(t('upd.refused', {path: bad[0]})), {refused: true});
    const mine = async ([p, kind, , , size, h]) => { if (kind === 'd' || kind === 'l') return true; if (kind !== 'f') return false; const q = path.join(ROOT, p); try { const st = fs.lstatSync(q); return st.isFile() && st.size === size && await c.sha(q) === h; } catch { return false; } };
    const take = [], keep = []; for (const p of l) { let all = true; for (const x of p.has) if (!await mine(x)) { all = false; break; } (all && p !== l[l.length - 1] ? keep : take).push(p); }   // (the last one has the end of the archive in it)
    const spans = []; for (const p of take) { const e = spans[spans.length - 1]; if (e && e[0] + e[1] === p.at) e[1] += p.size; else spans.push([p.at, p.size]); }
    return {list: l, take, keep, size: take.reduce((n, p) => n + p.size, 0), get: on => get(spans, on)}; }
  /** every piece as the list says? then the folder: all its folders, what this console has already (looked at again after the copy), and the pieces */
  async function partsLay(plan, f, dir) { const no = w => Object.assign(new Error('a piece is not as signed: ' + w), {checksum: true}), fd = fs.openSync(f, 'r');   // i18n-ok
    try { let at = 0; for (const p of plan.take) { const b = Buffer.alloc(p.size); if (fs.readSync(fd, b, 0, p.size, at) !== p.size || hashOf(b) !== p.sha256) throw no(p.at); at += p.size; } } finally { fs.closeSync(fd); }
    const all = plan.list.flatMap(p => p.has).filter(x => x[0] && x[0] !== '.'); for (const [p, kind, mode] of all) if (kind === 'd') { fs.mkdirSync(path.join(dir, p), {recursive: true}); fs.chmodSync(path.join(dir, p), mode); }
    let i = 0; for (const [p, kind, mode, at, , h] of plan.keep.flatMap(q => q.has)) { const d = path.join(dir, p); if (kind === 'l') { fs.symlinkSync(h, d); fs.lutimesSync(d, at, at); } else if (kind === 'f') { fs.copyFileSync(path.join(ROOT, p), d); if (await c.sha(d) !== h) throw no(p); fs.chmodSync(d, mode); fs.utimesSync(d, at, at); } if (++i % 40 === 0) await new Promise(r => setImmediate(r)); }
    return () => { for (const [p, kind, , at] of all) if (kind === 'd') fs.utimesSync(path.join(dir, p), at, at); }; }

  /** the room an update takes here: the download, what it unpacks to and 64 MB (the spare side has its own place) */
  const roomOf = man => man.size * 2.9 + 64e6;
  async function stage() {
    const {man, text, sig} = feed, v = man.version; tidy(v); if (staged(v)) return {ok: true, already: true};
    const dir = path.join(U, 'stage', v), tz = path.join(U, 'stage', v + '.' + feed.hash.slice(0, 12) + '.tar.zst'); fs.mkdirSync(path.dirname(tz), {recursive: true});   // i18n-ok
    for (const n of fs.readdirSync(path.dirname(tz))) if (/\.(tar\.zst|some|list)(\.part)?(\.bad-\d+)?$/.test(n) && !n.startsWith(v + '.' + feed.hash.slice(0, 12) + '.')) try { fs.unlinkSync(path.join(path.dirname(tz), n)); } catch {}   // (a half download of another update)
    discard(dir, v);   // (an unpack that was cut short, or of another build: it takes room and is made again)
    // the room: the download, what it unpacks to (1.8 times the download today, 1.9 allowed for) and 64 MB over; what is already fetched is not asked for again
    let part = 0; for (const f of [tz, tz + '.part']) try { part = Math.max(part, fs.statSync(f).size); } catch {}
    let free = null; try { const st = fs.statfsSync(U); free = st.bavail * st.bsize; } catch {}
    const need = roomOf(man) - part; if (free != null && free < need) throw Object.assign(new Error(t('store.err.space', {need: Math.round(need / 1e6), free: Math.round(free / 1e6)})), {room: need - free, free});
    ST.set('loading', {...offer(), pct: 0}); job = {phase: 'downloading', version: v, pct: 0, bytes: part, total: man.size}; stopAsked = false; live = man.parts && !part ? null : {step: 'loading', got: part, size: man.size};   // (how much it is, is not known before the list was read: no number until then)
    const base = path.join(U, 'stage', v + '.' + feed.hash.slice(0, 12)), some = base + '.some', ask = async n => stopAsked ? 'stop' : n % 4 === 0 && (await c.busy() || !ST.get().go && c.halted && c.halted()) ? 'play' : '';   // (halted: asleep, and the battery came under what an update needs. It goes on when somebody is there, or on the charger)
    const on = size => ({at: got => { live = {step: 'loading', got, size}; job.bytes = got; job.total = size; job.pct = Math.min(99, Math.floor(got * 100 / Math.max(1, size))); ST.set('loading', {pct: job.pct}); }, waiting: () => { held('net', {pct: job.pct, go: ST.get().go}, false); live = {step: 'loading', got: 0, size: 0, ...live, wait: 'net'}; }});
    const stopped = end => { live = null; if (end === 'stop') { job = {phase: 'idle'}; ST.set('available', {...offer(), stop: feed.hash}); return {ok: false, stopped: true}; } job = {phase: 'paused', version: v, pct: job.pct, why: t('upd.paused')}; held('play', {go: ST.get().go}); return {ok: false, paused: true}; };
    const fresh = () => { discard(dir, v); fs.rmSync(listOf(v), {force: true}); fs.mkdirSync(dir, {recursive: true}); };
    // the pieces that are new here; a whole download that is well on its way is simply finished
    let laid = false; if (!part) try { const plan = await partsPlan(v, man, base, {ask, waiting: on(man.size).waiting}); if (plan && plan.end) return stopped(plan.end);
      if (plan && plan.size < man.size * .9) { log(v, 'needs', plan.take.length, 'of', plan.list.length, 'pieces,', Math.round(plan.size / 1e5) / 10, 'of', Math.round(man.size / 1e5) / 10, 'MB');   // i18n-ok
        if (!fs.existsSync(some)) { const end = await plan.get(on(plan.size))(some, plan.size, null); if (end !== 'ok') return stopped(end); }
        job = {phase: 'checking', version: v, pct: 100}; live = {step: 'checking', pct: 0}; fresh(); const done = await partsLay(plan, some, dir); live = {step: 'checking', pct: 60};
        await tar(['--zstd', '-xf', some, '-C', dir, '--no-same-owner', '--no-overwrite-dir']); done(); laid = true; } }
      catch (e) { if (e.net || e.refused || /ENOSPC/.test(e.message)) throw e; log('all of it, not the pieces:', e.message); try { fs.unlinkSync(some); } catch {} }   // i18n-ok
    if (!laid) { const end = await steady({download: c.download, network: net})(pieceUrl(v), tz, man.size, man.sha256, {ask, ...on(man.size)}); if (end !== 'ok') return stopped(end);
    job = {phase: 'checking', version: v, pct: 100}; live = {step: 'checking', pct: 0};
    if (await c.sha(tz) !== man.sha256) { fs.unlinkSync(tz); throw Object.assign(new Error('refused: the download does not match its signed checksum'), {refused: true}); }
    const list = (await tar(['--zstd', '-tf', tz])).split('\n').map(x => x.replace(/^\.\//, '').replace(/\/$/, '')).filter(x => x && x !== '.');
    live = {step: 'checking', pct: 40}; const off = list.find(x => !safeRel(x)); if (off) throw Object.assign(new Error(t('upd.refused', {path: off})), {refused: true});
    fresh(); await tar(['--zstd', '-xf', tz, '-C', dir, '--no-same-owner', '--no-overwrite-dir']); }
    live = {step: 'checking', pct: 90}; if (!fs.existsSync(path.join(dir, RT))) throw new Error('the bundle has no ' + RT);
    fs.writeFileSync(path.join(dir, '..', v + '.manifest.json'), text); wj(path.join(dir, '..', v + '.manifest.json.sig'), sig);
    keep('stage/' + v + '.files.json', [...walk(path.join(dir, RT))].map(x => x.r)); S.settle();   // (READY only when all of it is on the drive)
    for (const f of [tz, some, base + '.list']) fs.rmSync(f, {force: true}); fs.writeFileSync(path.join(dir, 'READY'), String(Date.now()));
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
    const of = n => n.replace(/\.(old|gone)-\d+$|\.manifest\.json(\.sig)?$|\.files\.json(\.tmp)?$|(\.[0-9a-f]{12})?\.(tar\.zst|some|list)(\.part)?(\.bad-\d+)?$/, ''), list = n => n.endsWith('.files.json');
    const out = ns.filter(n => /\.(old|gone)-\d+$|^undone-/.test(n) || !newerV(of(n), have()) || (only ? of(n) !== only : bad(of(n)))).sort((a, b) => list(a) - list(b));   // i18n-ok   (the list of a folder goes after the folder)
    for (const n of out) try { if (list(n) && there(path.join(st, of(n)))) continue; if (/\.gone-\d+$/.test(n)) fs.rmSync(path.join(st, n), {recursive: true, force: true}); else discard(path.join(st, n), of(n) === n ? n : null); } catch (e) { log('left in stage:', n, e.message); } }   // i18n-ok
  /** what became of the update written into the other drive: still open, kept, or gone back (then never again by itself) */
  function settle() { try { const s = slotInfo(); if (!s) return oneDrive() ? tidy() : undefined; if (s.slots !== 2) return tidy(); open = !!s.try; if (open) return; tidy(); const tr = note_('TRIAL.json'), f = path.join(U, 'TRIAL.json'); if (!fs.existsSync(f)) return;
      if (typeof tr.version === 'string' && /^[0-9a-f]{64}$/.test(tr.hash) && have() !== tr.version && (tr.phase === 'written' || s.wentBack)) { ban(tr.version, tr.hash, 'did not start'); log(tr.version, 'did not start properly: back on', have(), 'and not tried again'); }   // i18n-ok
      if (tr.version === have()) trialWas = tr.version; fs.unlinkSync(f); } catch (e) { log('the last update could not be looked up:', e.message); } }   // i18n-ok   (kept, cut off while it was written, or an unreadable note: nothing is held against any update)
  const REP = path.join(U, 'REPORT.json');
  settle(); place();
  /** the state said to the player follows what the drives say: the new system runs, it went back, or it waits for its first start */
  function place() { const st = ST.get(), h = have(), wb = note_('WENTBACK.json');
    // (the last update, whichever way it came: over Wi-Fi, from a computer, or with the card in one. This version is newer than the one that wrote the state down; or nothing was written down yet and this side came from the one before it)
    if (starting && note_('LAST.json').version !== h && (st.have ? newerV(h, st.have) : fs.existsSync(path.join(ROOT, 'var/lib/r36/bring-done')))) try { keep('LAST.json', {version: h, from: st.have, at: Date.now()}); } catch {}
    if (st.have && st.have !== h && !newerV(st.have, h) || st.version === h && !['none', 'done'].includes(st.state) || trialWas === h) { trialWas = null; if (!(st.state === 'done' && st.version === h)) { ST.start('done', {version: h, from: st.have && st.have !== h ? st.have : st.from, notes: st.version === h ? st.notes : undefined}); report('good', h, st.from); } }
    else if (open) { const tr = note_('TRIAL.json'); if (tr.version && (!WAITS.has(st.state) || starting)) ST.start('ready', {version: tr.version}); }
    else if (st.version && st.version === wb.version && !['wentback', 'none', 'done'].includes(st.state)) { ST.start('wentback', {version: st.version, from: h}); report('back', st.version, h, 'start'); }
    else if (WAITS.has(st.state) && twoSlots()) ST.start('none');   // (written, and the other side is not on trial any more: nothing waits)
    else if (starting && ['writing', 'loading', 'restarting'].includes(st.state)) ST.start('none');   // (cut off: the look that comes next goes on with it)
    if (starting) ST.lot();   // (which version this is, written down at the first start already: the next one may come from a computer before this console ever looked)
    starting = false; }
  /** a version the site has stopped offering, or a newer one in its place: the side written goes off trial, so it never starts */
  async function drop() { const v = ST.get().version; if (open && fs.existsSync(path.join(U, 'TRIAL.json'))) { await new Promise((res, rej) => execFile('bash', [SLOT, 'drop'], {timeout: 60e3}, (e, o, x) => e ? rej(new Error(String(x || o || e.message).trim().split('\n').pop())) : res())); fs.rmSync(path.join(U, 'TRIAL.json'), {force: true}); open = false; log(v, 'is not offered any more: taken away before it started'); }   // i18n-ok
    if (!open) ST.start('none'); }
  // HOW IT WENT, for us: the version, and good, back or held with one word why. No name, no games, no number of this console. One report for one pair of versions and one result, however often it happens again; sent only while "Send play reports" is on (Settings, Privacy), looked at when it is sent: off, and it is dropped for good. Tried again only after no answer or a 5xx. The website's privacy page says exactly this
  function report(result, version, from, why) { const q = rj(REP), l = Array.isArray(q) ? q : [], key = [result, version, from || ''].join(); if (!version || l.some(x => x.key === key)) return; l.push({key, version, from: from || undefined, result, why}); try { wj(REP, l.slice(-12)); } catch {} }
  async function sendReports() { const l = rj(REP); if (!Array.isArray(l) || !c.post) return; for (const x of l) { if (x.sent) continue; const st = !(c.reports && c.reports()) ? 204 : await c.post('/api/os/' + encodeURIComponent(model) + '/report', {version: x.version, from: x.from, result: x.result, why: x.why}).catch(() => 0); if (!(st >= 200 && st < 500)) return; x.sent = 1; try { wj(REP, l); } catch {} } }
  /** the update waits, and says why with one word (battery room network download check start off, as the site knows them) */
  // A FAILED WRITE leaves the system in use as it is, and is tried again by itself: after 2 minutes, 20, 2 hours, then once a day. Each try writes the whole other side (700 MB), and at every look that would wear the card for nothing. A press goes at once
  const tries = () => { const n = note_('TRIES.json'); return feed && n.hash === feed.hash && n.n > 0 ? n : {n: 0, at: 0}; }, tryDue = () => { const n = tries(), ago = Date.now() - n.at; return !n.n || ago < 0 || ago >= [2, 20, 120, 1440][Math.min(n.n, 4) - 1] * 60e3; };
  const held = (why, more = {}, tell = true) => { ST.set('held', {...offer(), why, need: undefined, ...more}); const w = {net: 'network', play: null}[why]; if (tell && w !== null) report('held', feed ? feed.man.version : ST.get().version, have(), w || why); return state(); };
  const offer = () => { const m = feed.man, n = m.notes && typeof m.notes === 'object' ? m.notes : {}, pick = l => Array.isArray(l) ? l.filter(x => typeof x === 'string').slice(0, 8).map(x => x.slice(0, 120)) : undefined; return {version: m.version, from: have(), size: m.size, notes: pick(n.en) ? {en: pick(n.en), es: pick(n.es)} : undefined, important: m.important === true || undefined}; };
  async function applySlot(v, why) {
    const dir = path.join(U, 'stage', v), from = have(), hash = hashFor(v), trial = {version: v, hash, from, phase: 'writing', at: Date.now()}; keep('TRIAL.json', trial);
    job = {phase: 'installing', version: v, pct: 100}; log(v, 'going into the other system drive (' + why + ')');
    ST.set('writing'); const alone = !(live && live.step === 'checking'); live = {step: 'writing', pct: 0, alone}; let at = '0 %'; await still('bash', [SLOT, 'write', dir], 1800e3, (pct, what) => { at = pct + ' %' + (what ? ' ' + what : ''); live = {step: 'writing', pct, alone}; ST.set('writing', {pct}); }).catch(e => { e.at = at; try { fs.unlinkSync(path.join(U, 'TRIAL.json')); } catch {} throw e; });
    keep('TRIAL.json', {...trial, phase: 'written'}); open = true; ST.set('ready'); fs.rmSync(path.join(U, 'TRIES.json'), {force: true});
    discard(dir, v); for (const f of ['.manifest.json', '.manifest.json.sig', '.files.json']) fs.rmSync(path.join(U, 'stage', v + f), {force: true});
    job = {phase: 'done', version: v, pct: 100}; log(v, 'written to the other system drive: on trial at the next power-on');
    return {ok: true, slot: true}; }

  async function apply(v, why) {
    const b = await c.busy(); if (b) return {ok: false, why: b};
    if (twoSlots()) { try { return await applySlot(v, why); } catch (e) { log(v, 'slot write stopped at', (e.at || '0 %') + ':', e.message); job = {phase: 'failed', version: v, msg: e.message}; throw e; } }
    job = {phase: 'installing', version: v, pct: 100}; log(v, 'going on now (' + why + ')');
    try { swap(v); } catch (e) { log(v, 'swap stopped:', e.message); const pv = note_('PREVIOUS.json'); if (pv.to === v && pv.ino === ino(LIVE) && !pv.done) try { rollback('the swap stopped: ' + e.message); } catch (x) { log('putting back failed:', x.message); } throw e; }   // i18n-ok
    job = {phase: 'done', version: v, pct: 100, msg: t('store.updatedTo', {v})}; log('now on', v);
    // the menu and this client run from the old files until they start again: the menu service restarts (systemd restarts both)
    restart(); return {ok: true}; }
  function restart() { if (!process.env.ULTRA_UPDATE_NORESTART && fs.existsSync('/run/systemd/system')) setTimeout(() => execFile('systemctl', ['restart', 'r36-home.service'], () => {}), 1500).unref(); }   // i18n-ok

  /** One pass. asked: the player pressed "Check for updates now" or "Install now". */   // i18n-ok
  const note = () => state();
  let again = false;   // (19 Dec: a press on Install while the console was looking by itself did nothing, and the screen was told it had started: now the look under way takes it up, or it is done straight after)
  // ONE PASS, from the look to the side written. It never restarts anything on a card with two sides: that is the player's press, the night, or the next power-on. asked: the player said "Update now"
  async function tick(_sys, asked = false) {
    if (running) { again = again || asked; return state(); } running = true;
    try { settle(); place(); await check().catch(e => { throw Object.assign(e, {look: true}); }); sendReports().catch(() => {});
      const h = have(), want = latest, wrong = want && newerV(want, h) && bad(want), mine = note_('TRIAL.json').version;
      if (!want || !newerV(want, h) || wrong) { if (open ? !!mine && !(want && !newerV(want, h) && want === mine) : true) if (!['done', 'wentback', 'none'].includes(ST.get().state)) await drop();
        job = wrong ? {phase: 'failed', version: want, msg: t('upd.wentBack', {v: want})} : {phase: 'idle'}; return state(); }
      if (open) { if (!mine || note_('TRIAL.json').hash === feed.hash) { job = {phase: 'done', version: mine || want, pct: 100}; if (mine) ST.set(WAITS.has(ST.get().state) ? ST.get().state : 'ready', offer()); return state(); } await drop(); }   // (no note of ours: the computer's app wrote that side, and its own screen speaks)
      const yes = asked || again || ST.get().go === feed.hash && ST.get().version === want, go = yes ? feed.hash : undefined, two = twoSlots(), net = (c.network || network)(), now_ = asked || again; again = false;
      if (!yes && !staged(want) && (!autoUpdateOn(L.state) || net.metered || ST.get().stop === feed.hash)) { ST.set('available', offer()); if (!net.metered && ST.get().stop !== feed.hash) report('held', want, h, 'off'); job = {phase: 'waiting', version: want}; return state(); }
      const wait = (why, more) => { held(why, {go, ...more}); job = {phase: 'waiting', version: want, why: line(ST.get(), t)}; return state(); };
      if (!now_ && !tryDue()) { if (ST.get().state !== 'held' || ST.get().why !== 'start') held('start', {go}, false); job = {phase: 'waiting', version: want, why: line(ST.get(), t)}; return state(); }
      if (!staged(want)) { if (!net.up) return wait('net'); if (await c.busy()) return wait('play'); ST.set('loading', {...offer(), go}); const r = await stage(); if (!r.ok) return state(); }
      if (!power().ok) return wait('battery'); if (await c.busy()) return wait('play'); if (c.warming && await c.warming()) return wait('start');
      if (!two && !yes && uptime() >= POWER_ON_S) { ST.set('ready', offer()); job = {phase: 'staged', version: want, pct: 100}; return state(); }   // (one side only: it goes on in place, at a press or the next power-on)
      if (!WAITS.has(ST.get().state)) ST.set('loading', {...offer(), pct: 100});
      await apply(want, yes ? 'asked for' : two ? 'loaded' : 'power-on');
    } catch (e) { if (e.look && !e.refused) throw e;   // (nobody answered: what was known stays as it was)
      const v = latest || ST.get().version; job = {phase: 'failed', version: v, msg: e.message}; log(e.refused ? 'REFUSED' : 'failed', v, e.message);
      if (feed) { if (e.room) held('room', {need: Math.ceil(e.room), free: e.free}); else if (e.refused) { report('held', v, have(), 'check'); ST.start('none'); } else if (/^battery /.test(e.message)) held('battery'); else if (e.net) held('net', {go: ST.get().go}); else { keep('TRIES.json', {hash: feed.hash, n: tries().n + 1, at: Date.now(), msg: String(e.message).slice(0, 200)}); report('held', v, have(), 'start'); held('start', {}, false); } } if (!e.refused && !feed) { running = false; throw e; } }
    finally { running = false; live = null; if (again) { again = false; setImmediate(() => tick(null, true).catch(e => log('system update:', e.message))); } }   // i18n-ok
    return state(); }

  /** a press on the notice, or from Settings: restart get seen off */
  async function press(what) {
    if (what === 'stop') { if (!live || live.step !== 'loading') return {ok: false}; stopAsked = true; return {ok: true}; }   // (what has arrived stays)
    if (what === 'get') { ST.set(ST.get().state, {stop: undefined, go: feed && feed.hash, off: undefined}); tick(null, true).catch(e => log('system update:', e.message)); return {ok: true}; }   // i18n-ok
    if (what === 'restart') { const st = ST.get(); if (st.state !== 'ready') return {ok: false}; if (!power().ok) return {ok: false, why: 'battery'}; const b = await c.busy(); if (b) return {ok: false, why: 'play'}; return go(); }
    const n = pressed(ST.get(), what); if (!n) return {ok: false}; const {state: s, ...more} = n; return {ok: ST.set(s, more)}; }
  /** down and up again on the new side; a card with one side changes over in place */
  // what the player did since the update was written goes over now (bring-over.sh ahead), while this side can still say what is wrong: no room, or a card that does not take it. The new side only brings the last of it
  const BRING = path.join(path.dirname(SLOT), 'bring-over.sh'), freeNow = () => { try { const s = fs.statfsSync(path.join(ROOT, 'opt/r36')); return s.bavail * s.bsize; } catch { return 0; } };
  /** the room asked for is there now: the card says ready again */
  function roomNow() { const st = ST.get(); if (st.need && st.room != null && freeNow() - st.room >= st.need) ST.set(st.state, {need: undefined, room: undefined}); }
  async function go() { ST.set('restarting', {need: undefined, room: undefined}); live = {step: 'checking', full: true, pct: 0}; log('restarting into', ST.get().version);
    if (twoSlots() && fs.existsSync(BRING)) try { live = {step: 'keeping', full: true, pct: 10}; await still('bash', [BRING, 'ahead'], 1800e3, p => { live = {step: 'keeping', full: true, pct: 10 + p * .85}; }); }
      catch (e) { live = null; const m = /^room (\d+)$/.exec(e.message); log('not restarted:', e.message); ST.set('ready', m ? {need: +m[1], room: freeNow()} : {}); return {ok: false, why: m ? 'room' : 'copy'}; }   // i18n-ok
    live = {step: 'restarting', full: true, pct: 100}; if (!twoSlots()) { await apply(ST.get().version, 'asked for'); live = null; return {ok: true}; }   // i18n-ok
    if (c.restart) c.restart(); else if (!process.env.ULTRA_UPDATE_NORESTART) execFile('systemctl', [RESTART], e => { if (e) { log('the restart did not go:', e.message); live = null; ST.set('ready'); } }); return {ok: true}; }   // i18n-ok
  // WHAT IT WAITED FOR IS OVER (25 Dec 2026): the game was left, the charger is in, there is room, Wi-Fi is back. Then it goes on in a moment, not at the next look (up to half an hour later). The looker asks every five seconds (ultra_sync.mjs);
  // the same reason again and again counts less and less: a minute, two, four, at most half an hour
  let wentOn = {why: '', at: -1e12, n: 0};
  async function over(at = performance.now()) { const s = ST.get(); if (s.state !== 'held' || running) return false; if (wentOn.why === s.why && at - wentOn.at < Math.min(30, 2 ** (wentOn.n - 1)) * 60e3) return false;
    const free = () => { try { const f = fs.statfsSync(U); return f.bavail * f.bsize; } catch { return 0; } }, gone = {start: tryDue, play: async () => !(await c.busy()) && !(c.halted && c.halted()), battery: () => power().ok, net: () => (c.network || network)().up, room: () => s.need > 0 && s.free != null && free() - s.free >= s.need}[s.why];
    if (!gone || !await gone()) return false; wentOn = {why: s.why, at, n: wentOn.why === s.why && at - wentOn.at < 3600e3 ? wentOn.n + 1 : 1}; return true; }
  const counts = () => countsOf(ST.get(), {auto: autoUpdateOn(c.L.state), power: power()});
  /** the screen is dark and a new system is ready: into it now, no press (25 Dec 2026), on the charger or with enough in the battery (29 Dec 2026). Not with automatic updates off: then it waits for the player's word. It did not go: not tried again until the next look. quiet: no song in the dark, no computer that writes (29 Dec 2026) */
  let slept1 = ''; async function whileAsleep() { const s = ST.get(); if (running || s.state !== 'ready' || !autoUpdateOn(c.L.state) || !power().ok || slept1 === s.version || c.quiet && !c.quiet()) return false; slept1 = s.version; leaveAsleep(c.L.state); const r = await press('restart'); if (!r || !r.ok) cameAsleep(c.L.state); if (r && r.ok) log('nobody is there: restarting into', s.version); return !!(r && r.ok); }   // i18n-ok
  return {room: () => feed ? roomOf(feed.man) : 0, whileAsleep, counts, state, note, tick, stage, apply, rollback, press, over, live: () => { if (!live) { PACE.clear(); PACE2.clear(); return null; } if (live.step === 'loading' && !live.wait) PACE.add(live.got, Date.now()); else PACE.clear(); if (live.step === 'writing') PACE2.add(shownPct(live), Date.now()); else PACE2.clear(); return {...live, version: ST.get().version, pct: shownPct(live), say: liveSay(live, t), ...(live.step === 'restarting' ? {sub: t('up.s.dark')} : live.step === 'loading' && !live.wait ? {sub: leftSay(t, PACE.left(live.size))} : live.step === 'checking' || live.step === 'writing' ? {sub: onSay(t, PACE2.left(100))} : {})}; }, card: cardNow, tell: () => { const k = cardNow(); return k ? [k.id, ST.get().version || ''].join(' ') : ''; }, status: ST.get, busy: () => running, ask: async () => { if (running) return null; const m = await check(); if (m) forgive(m.version); return m; }, able: () => true}; }   // (ask: only the question, for a press in Settings)
