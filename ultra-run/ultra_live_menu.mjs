// Checked-against: pack/launcher.mjs (starts the menu, looks whether it stands), ultra-run.mjs (ULTRA_MENU_ROOT), ultra_update.mjs (OS_KEYS and the same way of signing). 29 Dec 2026.
// A NEWER MENU WITHOUT A NEW SYSTEM. A package is a folder <number> with menu.json (every file with its sum, the lowest base it can stand on) and menu.json.sig. It is only used when the system's release key signed it, for a menu and nothing else.
// The bytes that were checked are the bytes that run: they are written into memory (/run) once for each switch-on, and everything the package does not bring is a link to the base's own file. The base's own menu is never touched: with no package, a broken
// one, or one that did not stand, it is what starts.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';

export const MENU_KEYS = ['07db9b3aaf3f0a87131b35135d1c3cf242b9e6a8b2a7f4b09ba63745ba649da1'];   // (the public half of the system's release key, the same as OS_KEYS)
export const CTX = 'r36-menu-v1', STORE = '/var/lib/r36/menu', RUN = '/run/r36-menu', MOST = 16e6, STANDS = 20e3;   // STANDS: ms a new menu has to have drawn and stayed, as for menu-mend.sh
const PART = /^(?:games\/_home|kit\/shell|kit\/controls|lang)\/[\w@.-]+(?:\/[\w@.-]+)*$/, NUMBER = /^[1-9]\d{0,8}$/, sum = b => crypto.createHash('sha256').update(b).digest('hex');
const rj = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const keyOf = hex => crypto.createPublicKey({key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(hex, 'hex')]), format: 'der', type: 'spki'});
/** what this base is: {base: the number of the agreement, menu: the number of the menu it came with} */
export const baseOf = here => { const j = rj(path.join(here, 'menu-base.json'), {}); return {base: +j.base || 0, menu: +j.menu || 0}; };
/** the manifest, when it is one of ours and fits this base; else {why} */
export function read(text, sig, {base, keys = MENU_KEYS} = {}) { let j, s; try { s = typeof sig === 'string' ? JSON.parse(sig) : sig; } catch { s = null; }
  if (!s || s.alg !== 'ed25519' || !keys.includes(s.key) || !/^[0-9a-f]{128}$/.test(String(s.sig))) return {why: 'not signed'};
  try { if (!crypto.verify(null, Buffer.concat([Buffer.from(CTX + '\0', 'latin1'), Buffer.from(text)]), keyOf(s.key), Buffer.from(s.sig, 'hex'))) return {why: 'not signed'}; j = JSON.parse(text); } catch { return {why: 'not signed'}; }
  const l = j && j.files && typeof j.files === 'object' ? Object.entries(j.files) : []; if (j.kind !== 'menu' || !NUMBER.test(String(j.version)) || !l.length || l.length > 2000) return {why: 'not a menu'};
  for (const [rel, f] of l) if (!PART.test(rel) || rel.split('/').some(p => /^\.+$/.test(p)) || !f || !Number.isSafeInteger(f.size) || f.size < 0 || !/^[0-9a-f]{64}$/.test(f.sha256)) return {why: 'a file it may not bring'};
  if (l.reduce((n, [, f]) => n + f.size, 0) > MOST) return {why: 'too big'}; if (!j.files['games/_home/home.mjs'] || !j.files['games/_home/index.html'] || !j.files['games/_home/ultra-game.json']) return {why: 'not whole'};
  if (base !== undefined && !(+j.needs > 0 && +j.needs <= base)) return {why: 'it needs a newer system', version: +j.version}; return {version: +j.version, needs: +j.needs, files: new Map(l), text: String(text)}; }
/** a package in its folder, every byte read and summed: {version, files: Map(name -> bytes)} or {why} */
export function check(dir, o) { let text, sig; try { text = fs.readFileSync(path.join(dir, 'menu.json'), 'utf8'); sig = fs.readFileSync(path.join(dir, 'menu.json.sig'), 'utf8'); } catch { return {why: 'not whole'}; }
  const m = read(text, sig, o); if (m.why) return m; const files = new Map();
  for (const [rel, f] of m.files) { let b; try { const p = path.join(dir, rel), st = fs.lstatSync(p); if (!st.isFile() || st.size !== f.size) return {why: 'not whole'}; b = fs.readFileSync(p); } catch { return {why: 'not whole'}; } if (sum(b) !== f.sha256) return {why: 'not as signed'}; files.set(rel, b); }
  return {version: m.version, files, id: sum(text)}; }

// ---------- laid out in memory ----------
/** root: the package's files, and beside them a link to each file of the base that it does not bring. The menu's own folder is the package's alone, and no other game's folder is there */
function lay(root, here, files) { const T = root + '.new', under = d => [...files.keys()].some(k => k.startsWith(d + '/')), wipe = d => { let l = []; try { l = fs.readdirSync(d, {withFileTypes: true}); } catch { return; } for (const e of l) { const p = path.join(d, e.name); if (e.isDirectory()) wipe(p); else fs.unlinkSync(p); } fs.rmdirSync(d); };
  wipe(T); wipe(root); fs.mkdirSync(T, {recursive: true, mode: 0o755});
  const go = rel => { for (const e of fs.readdirSync(path.join(here, rel))) { const r = rel ? rel + '/' + e : e; if (r === 'games' || files.has(r)) continue; if (under(r)) { fs.mkdirSync(path.join(T, r)); go(r); } else fs.symlinkSync(path.join(here, r), path.join(T, r)); } }; go('');
  for (const [rel, b] of files) { const p = path.join(T, rel); fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p, b, {mode: 0o644}); } fs.renameSync(T, root); }
const failedIn = store => rj(path.join(store, 'failed.json'), {}) || {};
/** the newest menu that may start here, laid out: {version, root}, or null: the base's own */
export function pick({here, store = STORE, run = RUN, keys, log = () => {}} = {}) { const B = baseOf(here), bad = failedIn(store); let l = []; if (!B.base) return null; try { l = fs.readdirSync(store).filter(n => NUMBER.test(n)).map(Number).sort((a, b) => b - a); } catch { return null; }
  let stamp = ''; try { const s = fs.statSync(path.join(here, 'menu-base.json')); stamp = s.mtimeMs + '.' + s.size; } catch {}
  for (const v of l) { if (v <= B.menu) break; if (bad[v]) continue; const root = path.join(run, String(v)), note = rj(path.join(run, v + '.json')); if (note && note.stamp === stamp && fs.existsSync(path.join(root, 'games/_home/home.mjs'))) return {version: v, root};
    try { const c = check(path.join(store, String(v)), {base: B.base, ...(keys ? {keys} : {})}); if (c.why || c.version !== v) { log('menu', v, 'is not used:', c.why || 'another number inside'); continue; } lay(root, here, c.files); fs.writeFileSync(path.join(run, v + '.json'), JSON.stringify({stamp, id: c.id})); return {version: v, root}; } catch (e) { log('menu', v, 'could not be laid out:', e.message); } }   // i18n-ok
  return null; }
/** it did not stand: never again on this console. Said in the report too */
export function bad(version, why, {store = STORE, log = () => {}} = {}) { const j = {...failedIn(store), [version]: {why, at: Date.now()}}; try { const f = path.join(store, 'failed.json'); fs.writeFileSync(f + '.new', JSON.stringify(j)); fs.renameSync(f + '.new', f); } catch (e) { log('menu: the note was not written:', e.message); } log('menu', version, 'did not stand (' + why + '): the one this system came with is used'); }   // i18n-ok

// ---------- it comes ----------
/** take({manifest, sig, get, here}): get(sha256, size) gives a file's bytes. What the base or an older package has already is not fetched. {version} when it is here whole, {why} else. Nothing is started by it */
export async function take({manifest, sig, get, here, store = STORE, keys, room = () => Infinity, log = () => {}}) { const B = baseOf(here), m = read(manifest, sig, {base: B.base, ...(keys ? {keys} : {})}); if (m.why) return {why: m.why}; const v = m.version, dir = path.join(store, String(v));
  if (v <= B.menu) return {why: 'not newer'}; if (failedIn(store)[v]) return {why: 'it did not stand here'}; if (!check(dir, {base: B.base, ...(keys ? {keys} : {})}).why) return {version: v, had: true};
  const all = [...m.files.values()].reduce((n, f) => n + f.size, 0); if (room() < all + 8e6) return {why: 'no room'}; const T = path.join(store, '.' + v + '.new'); fs.mkdirSync(T, {recursive: true, mode: 0o755}); let old = []; try { old = fs.readdirSync(store).filter(n => NUMBER.test(n) && +n !== v); } catch {} let got = 0;
  for (const [rel, f] of m.files) { const to = path.join(T, rel); let b = null; for (const p of [to, path.join(here, rel), ...old.map(n => path.join(store, n, rel))]) { try { if (fs.lstatSync(p).isFile() && fs.statSync(p).size === f.size) { const x = fs.readFileSync(p); if (sum(x) === f.sha256) { b = x; break; } } } catch {} }
    if (!b) { b = Buffer.from(await get(f.sha256, f.size)); if (b.length !== f.size || sum(b) !== f.sha256) return {why: 'a file came wrong'}; got += b.length; } fs.mkdirSync(path.dirname(to), {recursive: true}); fs.writeFileSync(to, b, {mode: 0o644}); }
  fs.writeFileSync(path.join(T, 'menu.json'), manifest); fs.writeFileSync(path.join(T, 'menu.json.sig'), typeof sig === 'string' ? sig : JSON.stringify(sig)); const c = check(T, {base: B.base, ...(keys ? {keys} : {})}); if (c.why) return {why: c.why};
  if (fs.existsSync(dir)) fs.renameSync(dir, path.join(store, '.' + v + '.old-' + Date.now())); fs.renameSync(T, dir); log('menu', v, 'is here,', got, 'bytes came'); return {version: v, got}; }   // i18n-ok

export const FEED = 'https://downloads.r36sgames.com/menu';   // LATEST: one number; <number>/menu.json and menu.json.sig; f/<sha256>: a file. Only plain files, nothing about this console is said
/** the look, made with the one for games (ultra_store_client.mjs tick). '' when there is nothing newer; the number of a menu that is here now; null when nobody answered */
export async function look({here, feed = FEED, fetch: F = globalThis.fetch, stop = () => false, ...o}) { const B = baseOf(here), get = async (p, most) => { const r = await F(feed + p, {signal: AbortSignal.timeout(20e3), redirect: 'error'}); if (r.status === 404) return null; if (!r.ok) throw new Error('the menu\'s door says ' + r.status); if (+r.headers.get('content-length') > most) throw new Error('too long'); const b = Buffer.from(await r.arrayBuffer()); if (b.length > most) throw new Error('too long'); return b; };   // i18n-ok
  if (!B.base) return ''; try { const l = await get('/LATEST', 64), v = l && l.toString('latin1').trim(); if (!v || !NUMBER.test(v) || +v <= B.menu || failedIn(o.store || STORE)[v]) return ''; if (rj(path.join(o.store || STORE, v, 'menu.json'), null) && !check(path.join(o.store || STORE, v), {base: B.base, ...(o.keys ? {keys: o.keys} : {})}).why) return '';
    const m = await get('/' + v + '/menu.json', 1e6), s = m && await get('/' + v + '/menu.json.sig', 4096); if (!m || !s) return ''; const r = await take({manifest: m.toString('utf8'), sig: s.toString('utf8'), here, ...o, get: async (sha, size) => { if (stop()) throw new Error('not now'); const b = await get('/f/' + sha, size); if (!b) throw new Error('a file is not there'); return b; }}); if (r.why) { (o.log || (() => {}))('menu', v, 'was not taken:', r.why); return ''; } return r.had ? '' : r.version; }   // i18n-ok
  catch (e) { (o.log || (() => {}))('menu: no answer:', e.message); return null; } }
