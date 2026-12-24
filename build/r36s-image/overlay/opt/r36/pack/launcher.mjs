// Shows the home menu and runs one game at a time, on any handheld. Started by "R36 Games OS.sh". It serves the few doors the
// menu and the runtime ask (127.0.0.1:8082: /menu /art /start /status /running) and, for "Other games", ends,
// so the menu the device came with shows again. It writes only inside its own folder (state/, log.txt, games/).
//   ULTRA_EXTRA="--offscreen --size=640x480 --seconds=10"   more runtime options for every run (tests)
// FAST GAME START (0.3.7, 17 Dec 2026): when the menu asks for a game, the game's node starts AT ONCE, beside the closing menu, with
// ULTRA_AFTER_PID=<the menu's pid>: ultra-run.mjs loads node, its modules, linkedom (1.3 s on the Ultra), the canvas and the GL layer
// while the menu closes, and takes the screen and sound only once the menu's program has gone. Before, the game's node started only
// after the menu had fully ended. ULTRA_EARLY_START=0 keeps the old order. Shipped by the OS (overlay opt/r36/pack/launcher.mjs).
//   ULTRA_LAUNCHER_PORT   the menu's door (default 8082; tests)
// DEVKIT (0.3.8): /start?game=<id>&dev=<run> starts the game with that run's own options, read from the link's root-only file
// (ULTRA_DEV_LAUNCH, /run/r36-link/dev/launch.json, written by devkit-link.mjs for a paired computer in developer mode; never from
// the query, so no local program can hand a game options). /stop ends the game playing (the menu comes back). /running also says now.
import http from 'node:http';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {constants} from 'node:os';
import {fileURLToPath} from 'node:url';
import {readFileSync, readdirSync, existsSync, mkdirSync, openSync, closeSync, fsyncSync, writeSync, renameSync, writeFileSync, unlinkSync} from 'node:fs';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), SITE = path.join(HERE, 'games'), PORT = +(process.env.ULTRA_LAUNCHER_PORT || 8082), SELF = 'http://127.0.0.1:' + PORT, EXTRA = (process.env.ULTRA_EXTRA || '').split(' ').filter(Boolean);
mkdirSync(path.join(HERE, 'state'), {recursive: true}); const LOG = path.join(HERE, 'log.txt'); if (existsSync(LOG)) try { renameSync(LOG, LOG + '.1'); } catch {}
const fd = openSync(LOG, 'a'), log = (...a) => writeSync(fd, '[launcher] ' + a.join(' ') + '\n');
const text = f => { try { return readFileSync(f, 'utf8').trim(); } catch { return ''; } }, json = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
// (25 Dec 2026) NOTHING BEFORE A GAME'S START MAY WAIT FOR THE NETWORK. Node's networkInterfaces() needs the kernel's network lock; with that lock held (a crash of udev's worker did it on the R36S) the
// call never comes back, and as it stood here no game started until the next power-on. A time limit cannot free a thread that sleeps in the kernel, so two plain files that take no lock are read instead
// (route and operstate; carrier does take it, never read it here). test-early-start.mjs holds node's call for ever and wants the game to start all the same
const ROUTES = process.env.R36_ROUTES || '/proc/net/route', NETD = process.env.R36_NETD || '/sys/class/net';
const online = () => text(ROUTES).split('\n').slice(1).some(l => { const n = l.split('\t')[0].trim(); return n && !/^(lo|docker|br-|veth)/.test(n) && /^(up|unknown|)$/.test(text(NETD + '/' + n + '/operstate')); }), hasWifi = () => { try { return readdirSync('/sys/class/net').some(n => existsSync('/sys/class/net/' + n + '/wireless')); } catch { return false; } };

// (24 Dec 2026) names a grown-up put on the BOOT drive from a computer: r36-games-off.txt (not shown, not started), r36-watch.txt (memory and heat written down while it runs)
const BOOTD = process.env.R36_BOOT || '/boot/firmware', named = (f, id) => text(path.join(BOOTD, f)).split(/\s+/).includes(id), isOff = id => named('r36-games-off.txt', id);
let watched = null;
const freeMB = () => { const m = /MemAvailable:\s+(\d+)/.exec(text(process.env.R36_BG_MEMINFO || '/proc/meminfo')); return m ? Math.round(m[1] / 1024) : null; };
// The record is kept on the SYSTEM drive (/var/lib/r36/watched, ext4), never on BOOT while a game runs: BOOT gets one copy when the game closes, or at the next start after a hard switch-off. A game is watched for 60 minutes of play in all, then no more
const WD = process.env.R36_WATCHED || '/var/lib/r36/watched', WMOST = +(process.env.R36_WATCH_SECS || 3600), WEVERY = +(process.env.R36_WATCH_EVERY || 30), REPD = path.join(BOOTD, 'r36-reports');
const whole = (f, t) => { mkdirSync(path.dirname(f), {recursive: true}); const h = openSync(f + '.tmp', 'w'); try { writeSync(h, t); fsyncSync(h); } finally { closeSync(h); } renameSync(f + '.tmp', f); for (const x of [f, path.dirname(f)]) { const g = openSync(x, 'r'); try { fsyncSync(g); } finally { closeSync(g); } } };
const toBoot = () => { try { for (const n of readdirSync(WD)) if (/^watched-[\w-]+\.txt$/.test(n)) { const t = text(path.join(WD, n)), to = path.join(REPD, n); if (t && existsSync(BOOTD) && t !== text(to)) { whole(to, t + '\n'); log('watched: copied to BOOT', n); } } } catch (e) { if (e.code !== 'ENOENT') log('watched:', e.message); } };
function watch(id) { if (id.startsWith('_') || !named('r36-watch.txt', id)) return null; const f = path.join(WD, 'watched-' + id + '.txt'), old = text(f).split('\n').filter(Boolean).slice(-200), had = old.reduce((n, l) => n + (+(/^[\w-]+: (\d+) s,/.exec(l) || [])[1] || 0), 0); if (had >= WMOST) return null;
  const at = Date.now(), before = freeMB(), w = {low: before, lowAt: 0, hot: null, hotAt: 0}, was = {low: before, hot: 0, at: 0}; let over = false;
  const secs = () => Math.round((Date.now() - at) / 1000), put = how => { was.low = w.low; was.hot = w.hot ?? 0; was.at = Date.now(); try { whole(f, [...old, `${id}: ${secs()} s, free when pressed ${before} MB, lowest free ${w.low} MB at ${w.lowAt} s, hottest ${w.hot ?? 'not known'} C at ${w.hotAt} s, ${how}`].join('\n') + '\n'); } catch (e) { log('watch:', e.message); } };
  const look = () => { const m = freeMB(), t = status().temp; if (m != null && (w.low == null || m < w.low)) { w.low = m; w.lowAt = secs(); } if (t != null && (w.hot == null || t > w.hot)) { w.hot = t; w.hotAt = secs(); }
    if (had + secs() >= WMOST) { over = true; clearInterval(iv); return put('still running, the watch is over'); }
    const gone = Date.now() - was.at; if (gone >= WEVERY * 1000 || (gone >= 2000 && (was.low - w.low >= 5 || w.hot - was.hot >= 3))) put('still running'); };   // (a new lowest or a hotter reading is not kept waiting for the 30 seconds)
  const iv = setInterval(look, 500); look(); return {end: how => { clearInterval(iv); if (!over || how === 'ENDED FOR MEMORY') put(how); toBoot(); }}; }
setTimeout(() => { if (!watched) toBoot(); }, +(process.env.R36_WATCH_COPY_MS || 20000)).unref();   // (what a hard switch-off left on the system drive)
function games() { const out = [];
  for (const id of readdirSync(SITE)) { if (/^[_.]/.test(id) || isOff(id)) continue; const c = json(path.join(SITE, id, 'ultra-game.json')); if (!c || c.menu === false || c.home || c.settingsApp || (c.needsWifi && !online())) continue;
    const art = {}; for (const k of ['cover', 'background']) if (c.art && c.art[k] && existsSync(path.join(SITE, id, c.art[k]))) art[k] = '/art?game=' + encodeURIComponent(id) + '&f=' + k;
    out.push({id, name: c.name || id.toUpperCase(), tagline: c.tagline || '', order: c.order ?? 100, color: c.color, genre: c.genre, description: c.description, controls: c.controls, rating: c.rating, kidSafe: c.kidSafe, multiplayer: c.multiplayer, art}); }
  return out.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)); }
const back = {id: '_exit', name: 'Other games', tagline: 'The menu this device came with', genre: 'Classic', color: '#7a5cff', order: 950, shelf: true, kidSafe: true, art: {}};
function status() { let battery = null, plugged = false, temp = null; const P = '/sys/class/power_supply/', T = '/sys/class/thermal/';
  try { for (const d of readdirSync(P)) { const c = text(P + d + '/capacity'), s = text(P + d + '/status'); if (c && battery == null) { battery = +c; plugged = /^(charging|full)/i.test(s); } } } catch {}
  try { for (const z of readdirSync(T)) { const t = +text(T + z + '/temp'); if (t > 0) temp = Math.max(temp || 0, Math.round(t / 1000)); } } catch {}
  return {battery, plugged, temp, limit: 95, hz: 60}; }

let child = null, what = '', next = null, last = {game: '', code: 0}, early = null;   // (early: {id, p, done, code}, a game started while the menu closes)
const DEVF = process.env.ULTRA_DEV_LAUNCH || '/run/r36-link/dev/launch.json'; let dev = null;   // (dev: {id, rid, args, env, nonet} for the next start of id)
const devFor = id => { const d = dev && dev.id === id ? dev : null; if (d) dev = null; return d; };
// A GAME HAS THE CONSOLE TO ITSELF (19 Dec 2026): /run/r36-game says one is open, and every background job (/run/r36-bg/*: bg.sh, shader-warm.sh) ends before it starts
const BGR = process.env.R36_BG_RUN || '/run', GAMEF = path.join(BGR, 'r36-game');
const alone = id => { try { writeFileSync(GAMEF, id); } catch {} let ns = []; try { ns = readdirSync(path.join(BGR, 'r36-bg')); } catch {}
  for (const n of ns) try { const p = parseInt(readFileSync(path.join(BGR, 'r36-bg', n), 'utf8'), 10); if (Math.abs(p) > 1) { process.kill(p, 'SIGKILL'); log('background job ended for', id + ':', n); } } catch {} };
// THE TEST DOOR (0.3.10, test-door.mjs): a game may be started with a runtime folder of its own. The link says which; here it is looked at again: a test card, a folder the link allowed since this start, a game (never the menu or an app)
const TRT = process.env.R36_TEST_RT_DIR || '/var/lib/r36/test-runtimes', TYES = process.env.R36_TEST_RT_YES || '/run/r36-link/test-runtimes.json', TKEY = process.env.R36_TEST_KEY || '/etc/r36/test-key.pub';
const testRt = (id, dir) => { const n = path.basename(String(dir)); return !id.startsWith('_') && !OWNAPPS.has(id) && existsSync(TKEY) && String(dir) === path.join(TRT, n) && !!(json(TYES) || {})[n] && existsSync(path.join(TRT, n, 'ultra-run.mjs')) ? path.join(TRT, n) : ''; };
const OWNAPPS = new Set(['ultra-settings', 'store', 'connect', 'together', 'studio']);   // (the console's own programs among the games)
// (23 Dec 2026) A TRIAL, off unless asked for: a game's blocks of 64 KB and more, not 128, go straight back to the system. For one devkit run (tune {malloc_64k: true}), or on a test card for the games named in r36-malloc64.txt on BOOT, one id a line
const OSR = process.env.R36_OS_ROOT || '', MM64 = (id, env) => { if (env.R36_MALLOC_64K === '1') return true; try { return /-TEST\d*$/.test(readFileSync(OSR + '/etc/r36/version', 'utf8').trim()) && readFileSync(OSR + '/boot/firmware/r36-malloc64.txt', 'utf8').split(/\s+/).includes(id); } catch { return false; } };
// A FENCE ROUND A GAME'S PROGRAM (24 Dec 2026), A FIRST STEP, OFF unless asked: R36_GAME_FENCE=1, or a file r36-game-fence.txt on BOOT of a test card. game-fence.sh says what it shuts. A game whose fence cannot be put up is NOT started without it: it ends with 97 and this log says why.
const FSH = process.env.R36_FENCE_SH || OSR + '/usr/local/lib/r36/game-fence.sh', NOFENCE = 97, fenceAsked = () => { if (process.env.R36_GAME_FENCE) return process.env.R36_GAME_FENCE === '1'; try { return /-TEST\d*$/.test(readFileSync(OSR + '/etc/r36/version', 'utf8').trim()) && existsSync(OSR + '/boot/firmware/r36-game-fence.txt'); } catch { return false; } };
const FENCE = fenceAsked(), FKIT = !FENCE ? null : await Promise.all([import('../settings/profiles.mjs'), import('../ultra_onetile.mjs').catch(() => null)]).catch(e => { log('fence: asked for, but the runtime\'s save rules cannot be read:', e.message); return null; });
// (step 3: the account, the settings and the console's own knobs are asked for at a door, ultra_game_door.mjs in the store service and orders.mjs here. A runtime that has no such door: steps 1 and 2 only, and the log says so. R36_GAME_DOOR=0 leaves it out, for tests.)
const DRUN = process.env.R36_DOOR_RUN || '/run', DOORS = path.join(DRUN, 'r36-door'), VIEWS = path.join(DRUN, 'r36-view'); let orders = null;
const DKIT = !FKIT || process.env.R36_GAME_DOOR === '0' ? null : await Promise.all([import('../ultra_game_door.mjs'), import('./orders.mjs')]).catch(e => { log('fence: no door for games in this runtime:', e.message); return null; });
if (FENCE) log('fence: asked for on this console', DKIT ? 'with its door' : 'without a door');
const PROF = DKIT && await import('../settings/profiles.mjs').catch(() => null); if (DKIT) for (const d of [DOORS, path.join(DRUN, 'r36-marks')]) mkdirSync(d, {recursive: true, mode: 0o700});   // (its folder is there from the start: the service opens doors only where it is)
const doorFor = id => { if (!DKIT) return {}; const d = path.join(DOORS, id), v = path.join(VIEWS, id), st = path.join(HERE, 'state'); mkdirSync(d, {recursive: true, mode: 0o700}); DKIT[0].makeView({state: st, dir: DOORS, view: v, id, settings: process.env.ULTRA_SETTINGS || path.join(st, 'settings.json')});
  if (orders) orders.close(); orders = DKIT[1].takeOrders(path.join(d, 'order'), {log, H: DKIT[1].hands({log, rest: () => PROF && PROF.slept(), wake: () => PROF && PROF.woke(st)})}); return {FENCE_DOORS: DOORS, FENCE_DOOR: d, FENCE_VIEWS: VIEWS, FENCE_VIEW: v, FENCE_WAS: DKIT[0].wasOf(DOORS), FENCE_MARKS: path.join(DRUN, 'r36-marks'), ULTRA_GAME_DOOR: path.join(d, 'door'), ULTRA_GAME_ORDERS: path.join(d, 'order'), ULTRA_PICKED: path.join(st, '.picked')}; };
const fenced = id => FENCE && !id.startsWith('_') && !OWNAPPS.has(id);
// (step 2, with the fence: ULTRA_PLAIN_GAME=1, the runtime keeps Node's own parts from the game's code: ultra_plain.mjs. R36_GAME_PLAIN=0 leaves it out, for tests)
// (the same save folder ultra-run.mjs will take: this profile's, and an added newer version of a built-in game plays on that game's save)
const fenceEnv = (id, after) => { if (!FKIT) return null; try { const [P, O] = FKIT, st = path.join(HERE, 'state'), saves = P.savesRoot(st), own = path.join(saves, O ? O.saveFolder(saves, SITE, id, {log: m => log(m)}) : id), all = P.SAVES_ROOT && own.startsWith(P.SAVES_ROOT + path.sep) ? P.SAVES_ROOT : '';
  if (!all) log('fence: no games drive, so the saves of other games stay open to', id); return {...doorFor(id), FENCE_HERE: HERE, FENCE_SAVES: all, FENCE_SAVE: own, FENCE_GAME: id, ULTRA_PLAIN_GAME: process.env.R36_GAME_PLAIN === '0' ? '0' : '1', FENCE_AFTER: after ? String(after) : ''}; } catch (e) { log('fence:', e.message); return null; } };
let asked = null; const spawnGame = (id, after, d = null) => { if (!id.startsWith('_')) { alone(id); if (watched) watched.end('not opened'); watched = watch(id); } else try { unlinkSync(GAMEF); } catch {}
   const env = {...process.env, ...(d ? d.env : {})}; if (!hasWifi() && !online()) env.ULTRA_NOWIFI = '1'; if (after) env.ULTRA_AFTER_PID = String(after); else delete env.ULTRA_AFTER_PID;
  // A GAME'S YOUNG MEMORY (max-out pass, 18 Dec 2026): on a 1 GB console node gives new objects about 3.7 MB at a time (it sizes this
  // from the memory in the machine; every PC and the sim Pi get 16 MB), so a game stops for a young collection four times as often
  // as in any test. Measured on the PC with the console's sizes, BLACKLINE, 28 s of play, two runs each: 65 and 66 collections at
  // 4 MB (20 and 36 ms in all), 17 and 15 at 16 MB (8.4 and 8.2 ms). Games get 16 MB; the menu and the apps (ids with _) stay as
  // they were. A devkit run's tune {semi: 0} is the A/B door (R36_SEMI_MB=0, node's own size): the run reads gc ms per frame either way.
  const game = !id.startsWith('_'), semi = game ? +(env.R36_SEMI_MB ?? 16) || 0 : 0, nf = [];
  // A GAME GIVES BACK THE MEMORY IT NO LONGER USES (20 Dec 2026, 0.3.10). The C library keeps a pool for every thread and raises its own limits as it goes, so what a game let go of while it loaded stayed with it.
  // Two pools, and a block of 128 KB or more goes straight back to the system. Measured on an arm64 computer, BLACKLINE 1.8.21 driving, three runs each: the most it held went from 802 MB to 717 with these alone, and to
  // 641 with the late and let_go of the runtime (late is off in 0.3.10); no frame time lost there. Only for games: not the menu, nor the console's own apps, which were not measured. R36_MALLOC=0 (a devkit run's tune {malloc: false}) is off.
  if (game && !OWNAPPS.has(id) && env.R36_MALLOC !== '0') Object.assign(env, {MALLOC_ARENA_MAX: '2', MALLOC_TRIM_THRESHOLD_: '131072', MALLOC_MMAP_THRESHOLD_: MM64(id, env) ? '65536' : '131072'});
  if (semi > 0) nf.push('--max-semi-space-size=' + Math.min(64, Math.round(semi)));
  // (a devkit run's tune, for an A/B on the console: full-collection headroom, the collector's log, the cores the game may use)
  if (game && +env.R36_HEAP_GROW > 0) nf.push('--heap-growing-percent=' + Math.min(400, Math.round(+env.R36_HEAP_GROW)));
  if (game && env.R36_TRACE_GC === '1') nf.push('--trace-gc');
  const T = d && d.runtime || ''; if (T) { delete env.NODE_OPTIONS; env.NODE_COMPILE_CACHE = path.join(T, '.compile-cache'); env.ULTRA_TEST_RUNTIME = path.basename(T); log('test runtime', path.basename(T), 'for', id); }   // (its own code cache; the start-up picture was made from the other one)
  const argv = [...nf, path.join(T || HERE, 'ultra-run.mjs'), id, '--site=' + SITE, '--server=' + SELF, ...EXTRA, ...(d ? d.args : [])];
  if (FENCE) env.ULTRA_LAUNCHER_STARTS = '1'; if (asked && asked.id === id) { argv.push('--query=' + asked.q); } if (!id.startsWith('_')) asked = null;   // (the lobby starts a room's game through here, so it gets its fence)
  const fe = fenced(id) ? fenceEnv(id, after) : null; if (fe) { Object.assign(env, fe); delete env.ULTRA_AFTER_PID; }
  const fence = !fenced(id) ? [] : fe ? ['/bin/bash', FSH] : ['/bin/sh', '-c', 'echo "[fence] not put up: the launcher does not know its save folder" >&2; exit ' + NOFENCE];
  const run = [...(game && /^[0-3]([-,][0-3])*$/.test(env.R36_CORES || '') && existsSync('/usr/bin/taskset') ? ['/usr/bin/taskset', '-c', env.R36_CORES] : []), ...fence, process.execPath, ...argv];
  if (d) log('devkit run', d.rid, id);
  if (d && d.nonet && existsSync('/usr/bin/unshare')) return spawn('/usr/bin/unshare', ['-n', 'sh', '-c', 'ip link set lo up 2>/dev/null; exec "$@"', 'nonet', ...run], {cwd: HERE, env, stdio: ['ignore', fd, fd]});
  return spawn(run[0], run.slice(1), {cwd: HERE, env, stdio: ['ignore', fd, fd]}); };
const dropEarly = () => { if (early) { try { early.p.kill('SIGTERM'); } catch {} log('early start dropped', early.id); early = null; if (watched) { watched.end('not opened'); watched = null; } } };
const go = job => { next = job; if (early && early.id !== job) dropEarly();
  if (child && what === '_home' && !early && job !== 'exit' && job !== '_home' && process.env.ULTRA_EARLY_START !== '0') {
    const p = spawnGame(job, child.pid, devFor(job)), e = {id: job, p, done: false, code: null}; early = e; log('early start', job, 'beside the closing menu');
    p.on('exit', (c, s) => { e.done = true; e.code = c ?? s; }); p.on('error', er => { log(er.message); e.done = true; e.code = 1; }); }
  if (child) child.kill('SIGTERM'); };
// A CHILD'S PROFILE NEVER STARTS A GAME THAT IS NOT FOR IT (19 Dec 2026). Every start comes through here (the menu, Play from a computer, the Store), so here it is refused: the game's
// own ultra-game.json says what it is, kid mode is the one rule in settings/profiles.mjs. No answer from that rule: a game marked teen, mature or not for kids stays shut.
async function childPlays() { const st = path.join(HERE, 'state'); try { const P = await import('../settings/profiles.mjs'), f = json(process.env.ULTRA_SETTINGS || path.join(st, 'settings.json')) || {}; return P.kidModeOn({setting: (f.access || {}).kid, st}); } catch { return true; } }   // (no answer: as if one were)
async function shutForKid(id) { if (id.startsWith('_')) return false; const dir = path.join(SITE, id), c = json(path.join(dir, 'ultra-game.json')) || {}, st = path.join(HERE, 'state');
  try { const P = await import('../settings/profiles.mjs'); if (!P.shutFor(c, dir, st)) return false;   /* (its own word, the Store's, and an unrated game that no grown-up has opened: settings/profiles.mjs) */
    const f = json(process.env.ULTRA_SETTINGS || path.join(st, 'settings.json')) || {}; return P.kidModeOn({setting: (f.access || {}).kid, st}); } catch (e) { log('kid check:', e.message); return c.kidSafe !== true && (c.kidSafe === false || /teen|mature/i.test(String(c.rating || ''))); } }
const server = http.createServer(async (q, r) => { const u = new URL(q.url, SELF), id = u.searchParams.get('game') || '', send = (c, b, t = 'application/json') => { r.writeHead(c, {'content-type': t}); r.end(b); };
  if (u.pathname === '/menu') return send(200, JSON.stringify({games: games(), wifi: hasWifi() ? {up: online()} : null, browser: false}));
  if (u.pathname === '/status') return send(200, JSON.stringify(status()));
  // (20 Dec 2026, 0.3.10: "game" is what is on the screen, the game before it is in "left". It named the last game while the menu was up, so after one game the Store, My games, the updates and Play from a computer waited for it until the next start)
  if (u.pathname === '/running') return send(200, JSON.stringify({running: !!child, game: what, code: last.code, ...(last.memory ? {memory: true} : {}), now: child ? what : '', ...(what === '_home' && last.game ? {left: last} : {})}));
  if (u.pathname === '/stop') { if (child && what !== '_home') { log('stop asked', what); child.kill('SIGTERM'); } return send(200, '{"ok":true}'); }
  if (u.pathname === '/poweroff' && FENCE) { log('power off, asked from inside the fence'); spawn(process.env.R36_POWEROFF || 'systemctl', ['poweroff'], {stdio: 'ignore'}).on('error', e => log('power off:', e.message)); return send(200, '{"ok":true}'); }   // (a fenced game's home card cannot reach systemd: fence-systemctl.sh)
  if (u.pathname === '/art') { const c = /^[\w-]+$/.test(id) && json(path.join(SITE, id, 'ultra-game.json')), k = u.searchParams.get('f'), f = c && c.art && ['cover', 'background'].includes(k) && c.art[k] && path.resolve(SITE, id, c.art[k]);
    return f && f.startsWith(path.join(SITE, id) + path.sep) && existsSync(f) ? send(200, readFileSync(f), /png$/i.test(f) ? 'image/png' : 'image/jpeg') : send(404, ''); }
  if (u.pathname === '/start') { if (/^[\w-]+$/.test(id) && !id.startsWith('_') && isOff(id)) { log('not started, switched off on this card:', id); return send(200, '{"ok":false,"why":"off"}'); }
    if (/^[\w-]+$/.test(id) && await shutForKid(id)) { log('not started, a kid is playing:', id); return send(200, '{"ok":false,"why":"kid"}'); }
    if (/^[\w-]+$/.test(id) && existsSync(path.join(SITE, id, 'ultra-game.json'))) { const rid = u.searchParams.get('dev');
      if (rid) { const d = json(DEVF); if (d && d.rid === rid && d.id === id && Date.now() - d.at < 30e3 && Array.isArray(d.args)) dev = {id, rid, args: d.args.map(String), env: d.env || {}, nonet: !!d.nonet, runtime: ''};
        if (d && d.rid === rid && d.runtime) { const t = testRt(id, d.runtime); if (!t || await childPlays()) { dev = null; log('test runtime refused for', id); return send(200, JSON.stringify({ok: false, why: t ? 'kid' : 'runtime'})); } if (dev) dev.runtime = t; } }
      const q0 = FENCE && u.searchParams.get('q'); asked = q0 && q0.length <= 400 && /^[\w=&%.,:+-]*$/.test(q0) ? {id, q: q0} : null; go(id); } return send(200, '{"ok":true}'); }
  send(200, '{}'); });
server.on('error', e => { log('port', PORT, e.message); process.exit(1); }); server.listen(PORT, '127.0.0.1');
// THE MENU FIRST (18 Dec 2026, boot speed: the menu within 3 s of the loading screen): the catalogue (its modules: streams, crypto, zip)
// loads once the menu's node has been started below, beside it, not before it; the Get games tab asks it long after.
let cat = null; setImmediate(() => import('./catalogue.mjs').then(({makeCatalogue}) => { cat = makeCatalogue({root: HERE, log}).serve(); }).catch(e => log('catalogue', e.message)));

// A GAME THAT TOOK TOO MUCH MEMORY (20 Dec 2026): r36-memguard ended it and left a note; the menu is told, so it can say so in place of "closed by itself". The note is taken once
const MEMF = path.join(BGR, 'r36-memory-ended'), tooBig = id => { const j = json(MEMF); try { unlinkSync(MEMF); } catch {} const hit = !!j && j.game === id; if (hit) log('ended for memory', id, j.free + ' MB free,', j.why); return hit; };
const run = id => new Promise(res => { what = id; log('start', id);
  const e = early && early.id === id ? early : null; if (early && !e) dropEarly(); early = null;
  if (e && e.done) { log('ended', id, e.code); if (e.code === NOFENCE && fenced(id)) log('fence: could not be put up, so', id, 'was not started'); return res(typeof e.code === 'number' ? e.code : 0); }   // (it had already ended while the menu closed)
  child = e ? e.p : spawnGame(id, 0, devFor(id));
  const end = (code, s) => { if (!child) return; if (fenced(id) && code > 128 && code < 160) s = Object.entries(constants.signals).find(x => x[1] === code - 128)?.[0] || s, code = s ? null : code;   /* (a fence hands a signal on as 128 and its number) */ child = null; if (orders && fenced(id) && !(early && early.id !== id && fenced(early.id))) { orders.close(); orders = null; } log('ended', id, code ?? s ?? ''); if (code === NOFENCE && fenced(id)) log('fence: could not be put up, so', id, 'was not started'); res(code ?? 0); };   /* (ended by a signal: its name is written down) */
  child.on('exit', end); child.on('error', er => { log(er.message); end(1); }); });
process.on('SIGTERM', () => { if (child) child.kill('SIGTERM'); dropEarly(); process.exit(0); });
for (let menuFails = 0; ;) { const job = next || '_home'; next = null; if (job === 'exit') break; const code = await run(job);
  if (job !== '_home') { const mem = tooBig(job); if (watched) { watched.end(mem ? 'ENDED FOR MEMORY' : code ? 'ended by itself, code ' + code : 'closed'); watched = null; } last = {game: job, code: next ? 0 : mem ? code || 1 : code, memory: mem && !next}; continue; }
  if (!next) { if (code && ++menuFails < 2) continue; break; } }   // (the menu was closed, or failed twice: hand the screen back)
dropEarly(); server.close(); if (cat) cat.close(); process.exit(0);
