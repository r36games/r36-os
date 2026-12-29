// Checked-against: ultra_store_client.mjs (remove, preloads, installSigned), the card's import-games.mjs (.from-my-drive.json, .builtin-<id>, .was.json, .removed) and link.mjs removeGame (the desktop app's way of the same),
// library_sync.mjs (driveAway, .library.json), ultra_mygames.mjs (pass), ultra_fits.mjs (SYSTEM). 25 Dec 2026.
// "REMOVE FROM THIS DEVICE", FOR EVERY GAME THAT IS NOT THE SYSTEM'S. A game the Store can give again just goes. Of any other the copy here may be the only one: its files go to the games drive's .removed first and are compared, or
// the game stays and the player is told why. Saves are never touched. And NOT ON THIS DEVICE is remembered here, for this console only: what the account's list or library brings by itself does not come back until somebody adds the game again.
import fs from 'node:fs'; import path from 'node:path'; import {createHash} from 'node:crypto';
const rj = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } }, wj = (f, v) => { fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f + '.tmp', JSON.stringify(v)); fs.renameSync(f + '.tmp', f); };
export const HAND = '.from-my-drive.json', FILE = '_nothere.json', DRIVE = () => process.env.R36_DRIVE || '/games';
// ---------- not on this device ----------
export const notHere = state => (rj(path.join(state, FILE), {}) || {}).games || {};
/** taken off here and not added since. addedAt: when the account's list got it, so adding it again on the website brings it back */
export const isOff = (state, id, addedAt) => { const at = notHere(state)[id]; return !!at && !(Date.parse(addedAt || '') > at); };
export const setOff = (state, ids, now = Date.now()) => { const g = notHere(state); for (const id of ids) if (id) g[id] = now; wj(path.join(state, FILE), {games: g}); };
export const clearOff = (state, ids) => { const g = notHere(state), n = Object.keys(g).length; for (const id of ids) delete g[id]; if (Object.keys(g).length !== n) wj(path.join(state, FILE), {games: g}); };
// ---------- the games that can go ----------
/** every game folder that is not the system's: [folder] */
export const takeable = (site, isSystem) => { let l = []; try { l = fs.readdirSync(site); } catch {} return l.filter(n => /^[a-z0-9][\w.-]{0,80}$/i.test(n) && !isSystem(n) && ['ultra-game.json', 'index.html'].some(f => fs.existsSync(path.join(site, n, f)))); };
/** is the games drive here to keep files on: '' or 'computer' (a computer has it) or 'gone' */
export function driveState(drive = DRIVE(), {flag = process.env.ULTRA_LIBSYNC_AWAY || '/run/r36-usb-drive', mounts = '/proc/mounts'} = {}) { if (fs.existsSync(flag)) return 'computer'; if (drive !== '/games') return fs.existsSync(drive) ? '' : 'gone'; try { return / \/games /.test(fs.readFileSync(mounts, 'utf8')) ? '' : 'gone'; } catch { return 'gone'; } }
const files = (d, at = '') => fs.readdirSync(path.join(d, at), {withFileTypes: true}).flatMap(e => { const r = at ? at + '/' + e.name : e.name, s = e.isSymbolicLink() ? fs.statSync(path.join(d, r)) : e; return s.isDirectory() ? files(d, r) : s.isFile() ? [r] : []; });
const sha = f => new Promise((ok, no) => { const h = createHash('sha256'); fs.createReadStream(f).on('data', b => h.update(b)).on('end', () => ok(h.digest('hex'))).on('error', no); });
const why = (kind, x = {}) => Object.assign(new Error('take off: ' + kind), {kind, ...x});   // i18n-ok (the client gives it its words)
/** could its files be kept now? '' or the reason: computer, gone, room */
export function mayKeep(live, {drive = DRIVE(), from = null, free = p => { const s = fs.statfsSync(p); return s.bavail * s.bsize; }} = {}) { const st = driveState(drive); if (st) return {kind: st}; if (from && fs.existsSync(path.join(drive, path.basename(String(from))))) return null; const list = files(live), need = list.reduce((a, r) => a + fs.statSync(path.join(live, r)).size, 0) * 1.1 + 64e6, there = free(drive); return there < need ? {kind: 'room', need: Math.ceil((need - there) / 1e6)} : null; }
/** keep a game's files on the games drive, compared. Its own file or folder there (what it was put on from) is that copy already. -> where they are */
export async function keepFiles(live, {drive = DRIVE(), from = null, free, now = Date.now()} = {}) { const no = mayKeep(live, {drive, from, free}); if (no) throw why(no.kind, no); const bin = path.join(drive, '.removed'), src = from ? path.join(drive, path.basename(String(from))) : null; fs.mkdirSync(bin, {recursive: true});
  if (src && fs.existsSync(src)) { const to = path.join(bin, now + '-' + path.basename(src)); fs.renameSync(src, to); return to; }
  const list = files(live);
  const to = path.join(bin, now + '-' + path.basename(live)); try { for (const r of list) { fs.mkdirSync(path.dirname(path.join(to, r)), {recursive: true}); await fs.promises.copyFile(path.join(live, r), path.join(to, r)); const h = await fs.promises.open(path.join(to, r), 'r+'); await h.sync().finally(() => h.close()); }
    for (const r of list) if (await sha(path.join(live, r)) !== await sha(path.join(to, r))) throw new Error('differs: ' + r); if (!list.length) throw new Error('no files'); }
  catch (e) { for (const r of list) try { fs.unlinkSync(path.join(to, r)); } catch {} throw why('kept', {detail: e.message}); }
  return to; }
/** take the folder off this console once its files are safe. The older copy that came with the console and stood behind a newer one goes with it, or it would be back at the next start; its name is noted (.was.json), so the game comes back as the same tile with the same save */
export function drop(site, folder) { const live = path.join(site, folder), gone = path.join(site, '.old-' + folder), aside = path.join(site, '.builtin-' + folder), c = rj(path.join(live, 'ultra-game.json'), {}) || {};
  if (!/^my-/.test(folder)) { const f = path.join(site, '.was.json'); wj(f, {...rj(f, {}), [folder]: String(c.id || folder).replace(/-public$/, '')}); }
  fs.rmSync(gone, {recursive: true, force: true}); fs.renameSync(live, gone); fs.rmSync(gone, {recursive: true, force: true}); fs.rmSync(aside, {recursive: true, force: true}); return c; }
