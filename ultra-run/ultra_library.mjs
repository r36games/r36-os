// Checked-against: ultra_store_client.mjs (deviceLayout, the 127.0.0.1:8083 service this joins), the public asset library
// index https://r36sgames.com/lib/open/index.json ({count, assets:[{id, category, title, tags, licence, author, credit, format,
// url, thumb, bytes, sha256, triangles?, size?, seconds?, source?}]}, absolute URLs, CC0/CC-BY only), the asset page
// https://r36sgames.com/game-builder/library/#<id>, and the OS's USB drive signal (/run/r36-usb-drive "on", GAMES not
// mounted while it exists; /run/ultra-usb-gadget the same). 15 Dec 2026.
// THE LIBRARY on the console: the store's Library section downloads assets over Wi-Fi into GAMES/library/, and Studio shows
// every downloaded asset and every remix in GAMES/library/remixes/ by itself (a folder watch bumps a stamp; no import step).
//   GET /library/state     {usb, online, stamp, dir, free}
//   GET /library/index     the public index (cached on the drive for offline browsing), each asset marked have:true when downloaded
//   GET /library/get?id=   download one asset (and its thumbnail), sha256 checked, then one rename puts it in place
//   GET /library/local     downloaded assets and remixes, newest first
//   GET /library/file?p=   a file from GAMES/library (models, textures, thumbnails) for the STORE and Studio pages
//   GET /library/thumb?id= the asset's thumbnail, fetched once and kept
//   GET|POST /library/remix  {base, name, edits} (GET: ?d=<json>)
//   POST /library/remix-thumb?id=  the remix's picture as a PNG data URL (Studio renders it from the saved edits) saved as remixes/<id>.json with the original's licence and credit
// A remix is an edit list over its original (colours, texture, scale, parts, name), the way photo apps keep edits: the
// original file stays untouched, the remix is a few hundred bytes and always carries the original's licence and credit.
import {setTimeout, clearTimeout, setInterval} from './ultra_realtime.mjs';
import fs from 'node:fs';
import {freeRoom} from './ultra_room.mjs';
import path from 'node:path';
import crypto from 'node:crypto';
import {prepareModel, BUDGET} from './ultra_asset_prep.mjs';
import {t} from './lang/index.mjs';

export const INDEX_URL = process.env.ULTRA_LIBRARY_INDEX || 'https://r36sgames.com/lib/open/index.json';
export const PAGE = id => 'https://r36sgames.com/game-builder/library/#' + encodeURIComponent(id);
export const BUILDER = id => 'https://r36sgames.com/game-builder/?asset=' + encodeURIComponent(id);
const USB_FLAGS = ['/run/r36-usb-drive', '/run/ultra-usb-gadget'];
const ID = /^[\w.-]{1,96}$/;
const TYPES = {'.glb': 'model/gltf-binary', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.wav': 'audio/wav', '.json': 'application/json'};
const rj = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const wj = (p, v) => { fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(p + '.tmp', p); };

export function libraryDir(L, env = process.env) {
  if (env.ULTRA_LIBRARY_DIR) return env.ULTRA_LIBRARY_DIR;
  try { if (fs.statSync('/games').isDirectory()) return '/games/library'; } catch {}
  return path.join(path.dirname(L.store), 'library'); }

export function makeLibrary(L, opt = {}) {
  const D = opt.dir || libraryDir(L), R = path.join(D, 'remixes'), T = path.join(D, '.thumbs');
  const log = opt.log || ((...a) => console.log('[library]', ...a));
  const usb = () => USB_FLAGS.concat(opt.usbFlags || [], process.env.ULTRA_USB_FLAG ? [process.env.ULTRA_USB_FLAG] : []).some(f => fs.existsSync(f));   // (ULTRA_USB_FLAG: a test's stand-in flag)
  let stamp = Date.now(), watcher = null, online = null, job = {phase: 'idle'};
  const ready = () => { if (usb()) return false; try { fs.mkdirSync(R, {recursive: true}); fs.mkdirSync(T, {recursive: true}); return true; } catch { return false; } };
  // the folder watch: anything added, saved or copied in by cable shows in Studio within a second (re-armed after the USB drive comes back)
  const watch = () => { if (watcher || !ready()) return;
    try { const w1 = fs.watch(D, () => { stamp = Date.now(); }), w2 = fs.watch(R, () => { stamp = Date.now(); });
      watcher = {close() { w1.close(); w2.close(); }}; w1.on('error', unwatch); w2.on('error', unwatch); stamp = Date.now(); } catch { watcher = null; } };
  const unwatch = () => { try { watcher && watcher.close(); } catch {} watcher = null; stamp = Date.now(); };
  const tick = () => { if (usb()) { if (watcher) unwatch(); } else if (!watcher) watch(); };
  setInterval(tick, 1000).unref(); tick();

  const get = async (url, ms = 20000) => { const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try { const r = await fetch(url, {signal: c.signal}); if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url); return r; } finally { clearTimeout(t); } };
  const ext = a => { const e = path.extname(new URL(a.url).pathname).toLowerCase(); return e || '.' + (a.format || 'bin'); };
  const metaOf = id => { const m = ID.test(id) ? rj(path.join(D, id + '.json')) : null; return m && ID.test(String(m.id)) ? m : null; };
  // the console copy Studio draws (ultra_asset_prep.mjs): textures and triangles cut to this device's budget, once per model
  const budget = BUDGET[L.profile] || BUDGET.r36s;
  async function prep(m) { if (m.format !== 'glb' || (m.play && m.playBudget === JSON.stringify(budget) && fs.existsSync(path.join(D, m.play)))) return m;
    try { const play = m.id + '.play.glb', st = await prepareModel(path.join(D, m.file), path.join(D, play), budget);   // i18n-ok
      Object.assign(m, {play, playBudget: JSON.stringify(budget), playStats: st}); wj(path.join(D, m.id + '.json'), m); log('console copy', m.id, JSON.stringify(st)); }
    catch (e) { log('console copy of', m.id, 'not made:', e.message); } return m; }   // i18n-ok
  setTimeout(async () => { if (!ready()) return; for (const n of fs.readdirSync(D)) if (n.endsWith('.json') && n !== 'index.json') { const m = rj(path.join(D, n)); if (m && m.file) await prep(m); } stamp = Date.now(); }, 2000).unref();
  const haveFile = a => { const m = metaOf(a.id); return m && m.sha256 === a.sha256 && fs.existsSync(path.join(D, m.file)); };

  // (the index is held for 5 minutes: with 3,000+ assets, fetching it again for every thumbnail left the pictures blank)
  let held = null;
  async function index() {
    const cache = path.join(D, 'index.json'); let idx = null;
    if (held && Date.now() - held.at < 300e3) idx = held.idx;
    else try { idx = await (await get(INDEX_URL, 15000)).json(); online = true; held = {at: Date.now(), idx}; if (ready()) wj(cache, idx); }
    catch (e) { online = false; idx = rj(cache); if (!idx) throw new Error(t('lib.needWifiFirst')); }
    const assets = (idx.assets || []).filter(a => a && ID.test(a.id) && a.url).map(a => Object.assign({}, a, {have: !usb() && !!haveFile(a), page: PAGE(a.id)}));
    const cats = [...new Set(assets.map(a => a.category))];
    return {online, count: assets.length, categories: cats, assets}; }

  async function fetchTo(url, file, sha) {   // into a .part file, checked, then one rename
    const r = await get(url, 120000), total = +r.headers.get('content-length') || 0, h = crypto.createHash('sha256'), part = file + '.part';
    const out = fs.createWriteStream(part); let n = 0;
    for await (const ch of r.body) { h.update(ch); n += ch.length; if (!out.write(ch)) await new Promise(res => out.once('drain', res)); if (total) job.pct = Math.round(100 * n / total); }
    await new Promise((res, rej) => out.end(e => e ? rej(e) : res()));
    const got = h.digest('hex'); if (sha && got !== sha) { fs.unlinkSync(part); throw new Error(t('lib.badDl')); }
    fs.renameSync(part, file); return n; }

  async function thumb(a) { if (!a.thumb) return null; const f = path.join(T, a.id + path.extname(new URL(a.thumb).pathname || '.webp'));
    if (!fs.existsSync(f)) await fetchTo(a.thumb, f); return f; }

  async function download(id) {
    if (usb()) throw new Error(t('lib.usbDl'));
    if (job.phase === 'downloading') throw new Error(t('lib.busy', {name: job.title}));
    job = {phase: 'downloading', id, title: id, pct: 0};   // (taken at once: a second press while the index loads waits its turn)
    let a = null; try { a = (await index()).assets.find(x => x.id === id); } catch (e) { job = {phase: 'failed', id, msg: e.message}; throw e; }
    if (!a) { job = {phase: 'failed', id, msg: t('lib.notIn')}; throw new Error(job.msg); }
    if (a.have) { job = {phase: 'done', id, title: a.title, pct: 100}; return {ok: true, have: true}; }
    ready(); job.title = a.title;
    try { const file = a.id + ext(a); const bytes = await fetchTo(a.url, path.join(D, file), a.sha256); let tf = null; try { tf = await thumb(a); } catch {}
      const meta = {id: a.id, title: a.title, category: a.category, format: a.format || ext(a).slice(1), file, thumb: tf && path.relative(D, tf).split(path.sep).join('/'),
        bytes, sha256: a.sha256, licence: a.licence, author: a.author, credit: a.credit, source: a.source || null, triangles: a.triangles || null, page: PAGE(a.id), got: new Date().toISOString()};
      job.phase = 'downloading'; job.pct = 100; await prep(meta); wj(path.join(D, a.id + '.json'), meta);
      stamp = Date.now(); job = {phase: 'done', id, title: a.title, pct: 100}; log('downloaded', id, bytes, 'bytes'); return {ok: true}; }
    catch (e) { job = {phase: 'failed', id, title: a.title, msg: e.message}; throw e; } }

  function local() {
    if (usb()) return {usb: true, stamp, assets: [], remixes: []};
    const assets = [], remixes = [];
    for (const n of (() => { try { return fs.readdirSync(D); } catch { return []; } })()) if (n.endsWith('.json') && n !== 'index.json') { const m = rj(path.join(D, n)); if (m && m.file && fs.existsSync(path.join(D, m.file))) assets.push(m); }
    for (const n of (() => { try { return fs.readdirSync(R); } catch { return []; } })()) if (n.endsWith('.json')) { const m = rj(path.join(R, n)); if (m && m.base) { if (fs.existsSync(path.join(R, m.id + '.png'))) m.thumb = 'remixes/' + m.id + '.png'; remixes.push(m); } }
    const t = m => m.saved || m.got || ''; assets.sort((a, b) => t(b).localeCompare(t(a))); remixes.sort((a, b) => t(b).localeCompare(t(a)));
    return {usb: false, stamp, dir: D, assets, remixes}; }

  function saveRemix(b) {
    if (usb()) throw new Error(t('lib.usbSave'));
    const base = metaOf(String(b.base || '')); if (!base) throw new Error(t('lib.noOriginal'));
    const id = b.id && ID.test(b.id) ? b.id : 'remix-' + base.id + '-' + Date.now().toString(36);
    const name = String(b.name || base.title + ' remix').slice(0, 48);
    const m = {id, name, base: base.id, baseTitle: base.title, edits: b.edits || {}, licence: base.licence, author: base.author,
      credit: (base.credit || base.title + ' by ' + base.author + ' (' + base.licence + ')') + '. Remixed on R36 Games Studio.', page: base.page, saved: new Date().toISOString()};   // i18n-ok
    ready(); wj(path.join(R, id + '.json'), m); try { fs.unlinkSync(path.join(R, id + '.png')); } catch {}   // (the picture is made again from the new edits)
    stamp = Date.now(); return {ok: true, remix: m}; }
  function saveThumb(id, dataUrl) {   // a remix's picture, rendered by Studio: a PNG data URL, at most 256 KB
    if (usb() || !ID.test(id) || !fs.existsSync(path.join(R, id + '.json'))) throw new Error(t('lib.noRemix'));
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl).trim()); if (!m) throw new Error(t('lib.notPng'));
    const b = Buffer.from(m[1], 'base64'); if (b.length > 262144) throw new Error('too big'); const f = path.join(R, id + '.png');
    fs.writeFileSync(f + '.tmp', b); fs.renameSync(f + '.tmp', f); stamp = Date.now(); return {ok: true}; }

  function file(p, res) {   // only inside the library folder
    const f = path.resolve(D, String(p || '')); if (usb() || !f.startsWith(path.resolve(D) + path.sep) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, {'content-type': TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream', 'access-control-allow-origin': '*', 'cache-control': 'no-store'});
    fs.createReadStream(f).pipe(res); }

  const state = () => { const free = freeRoom(fs.existsSync(D) ? D : path.dirname(D));
    return {usb: usb(), online, stamp, dir: D, free, job}; };

  // the HTTP part, called by the store client's server for any /library/ path; returns false when the path is not ours
  async function handle(q, r, u, send) {
    if (!u.pathname.startsWith('/library/')) return false;
    const id = String(u.searchParams.get('id') || '');
    switch (u.pathname) {
      case '/library/state': send(r, 200, state()); return true;
      case '/library/index': send(r, 200, await index()); return true;
      case '/library/local': send(r, 200, local()); return true;
      case '/library/job': send(r, 200, job); return true;
      case '/library/get': download(id).catch(e => log(id, e.message)); send(r, 200, {ok: true, started: true}); return true;
      case '/library/file': file(u.searchParams.get('p'), r); return true;
      case '/library/thumb': { const a = (await index()).assets.find(x => x.id === id); const f = a && !usb() && ready() ? await thumb(a).catch(() => null) : null;
        if (!f) { r.writeHead(404); r.end(); } else file(path.relative(D, f), r); return true; }
      case '/library/remix-thumb': { let body = ''; for await (const c of q) { body += c; if (body.length > 360000) throw new Error('too big'); }
        send(r, 200, saveThumb(id, body)); return true; }
      case '/library/remix': { let body = u.searchParams.get('d') || ''; if (!body && q.method === 'POST') for await (const c of q) { body += c; if (body.length > 65536) throw new Error('too big'); }
        send(r, 200, saveRemix(JSON.parse(body || '{}'))); return true; }
      default: send(r, 404, {error: 'not found'}); return true; } }

  return {dir: D, usb, index, download, local, saveRemix, state, handle}; }
