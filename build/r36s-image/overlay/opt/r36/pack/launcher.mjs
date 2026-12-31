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
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync, existsSync, statSync, lstatSync, readlinkSync, mkdirSync, openSync, closeSync, fsyncSync, writeSync, renameSync, writeFileSync, unlinkSync, fstatSync, readSync} from 'node:fs';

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
function status() { let battery = null, plugged = false, temp = null; const P = (process.env.ULTRA_POWER_SUPPLY || '/sys/class/power_supply') + '/', T = '/sys/class/thermal/';
  try { for (const d of readdirSync(P)) { if (text(P + d + '/scope') === 'Device') continue; /* (a pad's own battery: the menu showed it as the console's, on a Raspberry Pi that has none) */ const c = text(P + d + '/capacity'), s = text(P + d + '/status'); if (c && battery == null) { battery = +c; plugged = /^(charging|full)/i.test(s); } } } catch {}
  try { for (const z of readdirSync(T)) { const t = +text(T + z + '/temp'); if (t > 0) temp = Math.max(temp || 0, Math.round(t / 1000)); } } catch {}
  return {battery, plugged, temp, limit: 95, hz: 60}; }

let aiGame = '', stopped = '', child = null, what = '', next = null, last = {game: '', code: 0}, early = null;   // (early: {id, p, done, code}, a game started while the menu closes)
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
if (DKIT) for (const d of [DOORS, path.join(DRUN, 'r36-marks')]) mkdirSync(d, {recursive: true, mode: 0o700});   // (its folder is there from the start: the service opens doors only where it is)
const doorFor = id => { if (!DKIT) return {}; const d = path.join(DOORS, id), v = path.join(VIEWS, id), st = path.join(HERE, 'state'); mkdirSync(d, {recursive: true, mode: 0o700}); DKIT[0].makeView({state: st, dir: DOORS, view: v, id, settings: process.env.ULTRA_SETTINGS || path.join(st, 'settings.json')});
  if (orders) orders.close(); orders = DKIT[1].takeOrders(path.join(d, 'order'), {log, H: DKIT[1].hands({log})}); return {FENCE_DOORS: DOORS, FENCE_DOOR: d, FENCE_VIEWS: VIEWS, FENCE_VIEW: v, FENCE_WAS: DKIT[0].wasOf(DOORS), FENCE_MARKS: path.join(DRUN, 'r36-marks'), ULTRA_GAME_DOOR: path.join(d, 'door'), ULTRA_GAME_ORDERS: path.join(d, 'order'), ULTRA_PICKED: path.join(st, '.picked')}; };
let ultraIs = null; const isUltra = () => { if (ultraIs === null) { const d = json(process.env.ULTRA_DEVICE_FILE || OSR + '/opt/ultra-device.json'); ultraIs = !!d && d.id === 'r36ultra'; } return ultraIs; };
const fenced = id => FENCE && !id.startsWith('_') && !OWNAPPS.has(id);
// (step 2, with the fence: ULTRA_PLAIN_GAME=1, the runtime keeps Node's own parts from the game's code: ultra_plain.mjs. R36_GAME_PLAIN=0 leaves it out, for tests)
// (the same save folder ultra-run.mjs will take: this profile's, and an added newer version of a built-in game plays on that game's save)
const fenceEnv = (id, after) => { if (!FKIT) return null; try { const [P, O] = FKIT, st = path.join(HERE, 'state'), saves = P.savesRoot(st), own = path.join(saves, O ? O.saveFolder(saves, SITE, id, {log: m => log(m)}) : id), top = P.savesTop ? P.savesTop() : P.SAVES_ROOT, all = top && own.startsWith(top + path.sep) ? top : '';
  if (!all) log('fence: no games drive, so the saves of other games stay open to', id); return {...doorFor(id), FENCE_HERE: HERE, FENCE_SAVES: all, FENCE_SAVE: own, FENCE_GAME: id, ULTRA_PLAIN_GAME: process.env.R36_GAME_PLAIN === '0' ? '0' : '1', FENCE_AFTER: after ? String(after) : ''}; } catch (e) { log('fence:', e.message); return null; } };
// WHAT NODE AND THE C LIBRARY ARE TOLD FOR A GAME: put into env, and the options of node given back
const nodeFor = (id, env) => {
  // A GAME'S YOUNG MEMORY (max-out pass, 18 Dec 2026): on a 1 GB console node gives new objects about 3.7 MB at a time (it sizes this
  // from the memory in the machine; every PC and the sim Pi get 16 MB), so a game stops for a young collection four times as often
  // as in any test. Measured on the PC with the console's sizes, BLACKLINE, 28 s of play, two runs each: 65 and 66 collections at
  // 4 MB (20 and 36 ms in all), 17 and 15 at 16 MB (8.4 and 8.2 ms). Games get 16 MB; the menu and the apps (ids with _) stay as
  // they were. A devkit run's tune {semi: 0} is the A/B door (R36_SEMI_MB=0, node's own size): the run reads gc ms per frame either way.
  const game = !id.startsWith('_'), semi = game ? +(env.R36_SEMI_MB ?? 16) || 0 : 0, nf = [];
  // (29 Dec 2026: node catches SIGSEGV for its WebAssembly, so the kernel never says where the menu fell. The menu has none; with this the kernel writes the address and the file, and menu-mend.sh puts them into BOOT/r36-menu.txt. A node that does not know the word is not told it)
  if (id === '_home' && process.allowedNodeEnvironmentFlags.has('--disable-wasm-trap-handler')) nf.push('--disable-wasm-trap-handler');
  // A GAME GIVES BACK THE MEMORY IT NO LONGER USES (20 Dec 2026, 0.3.10). The C library keeps a pool for every thread and raises its own limits as it goes, so what a game let go of while it loaded stayed with it.
  // Two pools, and a block of 128 KB or more goes straight back to the system. Measured on the test Pi, BLACKLINE 1.8.21 driving, three runs each: the most it held went from 802 MB to 717 with these alone, and to
  // 641 with the late and let_go of the runtime (late is off in 0.3.10); no frame time lost there. Only for games: not the menu, nor the console's own apps, which were not measured. R36_MALLOC=0 (a devkit run's tune {malloc: false}) is off.
  if (game && !OWNAPPS.has(id) && env.R36_MALLOC !== '0') Object.assign(env, {MALLOC_ARENA_MAX: '2', MALLOC_TRIM_THRESHOLD_: '131072', MALLOC_MMAP_THRESHOLD_: env.R36_MALLOC_1M === '1' ? '1048576' : MM64(id, env) ? '65536' : '131072'});   // (R36_MALLOC_1M: one run's tune {malloc_1m: true}, 28 Dec 2026)
  if (semi > 0) nf.push('--max-semi-space-size=' + Math.min(64, Math.round(semi)));
  // NO CLEARING BY THE CLOCK WHILE A GAME PLAYS (26 Dec 2026). V8's memory reducer clears everything about 100 s after the last big clearing, needed or not: every game stopped for 78 to 100 ms at 100 s, 200 s and so on (all seven
  // drives read on one console). On the test Pi, BLACKLINE: 3 of them in 300 s with it, none in 619 s without, and 143 MB held after ten minutes against 117. A clearing because room runs short comes as before: only the clock is off.
  // The R36 Ultra only, until an R36S was measured. R36_REDUCER=1 (a devkit run's tune {reducer: true}) leaves it on, for an A/B; 0 takes it off on any console.
  if (game && !OWNAPPS.has(id) && (env.R36_REDUCER === '0' || env.R36_REDUCER !== '1' && isUltra())) nf.push('--no-memory-reducer');
  // (a devkit run's tune, for an A/B on the console: full-collection headroom, the collector's log, the cores the game may use)
  if (game && +env.R36_HEAP_GROW > 0) nf.push('--heap-growing-percent=' + Math.min(400, Math.round(+env.R36_HEAP_GROW)));
  if (game && env.R36_TRACE_GC === '1') nf.push('--trace-gc');
  return nf; };
// A PROGRAM MADE READY BEFORE A GAME IS CHOSEN (28 Dec 2026, ultra_ready.mjs). On an R36 Ultra about 3 of the 4.5 s before a game's first line are the program itself, the same for every game. While the menu stands still one is
// started at the lowest place in line; it loads all that and waits. The game that is chosen is handed to it as one line, and it goes on as if it had been started so. It is only taken for a start with the same settings of node, the
// same runtime, games drive and time zone (readyKey). Never for a fenced game, a developer's run or the menu. It holds about 100 MB, so only with 300 MB free, and it goes when less than 120 are left. ULTRA_READY=0: off
const READY = path.join(HERE, 'ultra_ready.mjs'), READY_MS = +(process.env.R36_READY_MS || 6000), readyOn = () => process.env.ULTRA_READY !== '0' && !FENCE && existsSync(READY); let ready = null, readyFails = 0, readyT = null;
const stamp = f => { try { const s = statSync(f); return s.dev + '.' + s.ino + '.' + s.mtimeMs + '.' + s.size; } catch { return ''; } }, zoneIs = () => { try { return readlinkSync(OSR + '/etc/localtime'); } catch { return stamp(OSR + '/etc/localtime'); } };
const readyKey = (env, nf) => JSON.stringify([nf, Object.keys(env).filter(k => /^(MALLOC_|NODE_|LD_|TZ$|ULTRA_NOWIFI$)/.test(k)).sort().map(k => k + '=' + env[k]), stamp(path.join(HERE, 'ultra-run.mjs')), (() => { try { return statSync(process.env.R36_DRIVE || '/games').dev; } catch { return 0; } })(), stamp('/run/r36-drive-locked'), zoneIs()]);
const dropReady = why => { clearTimeout(readyT); readyT = null; if (!ready) return; const x = ready; ready = null; clearInterval(x.watch); try { x.p.kill('SIGKILL'); } catch {} log('ready program let go:', why); };
// THE STARTUP PICTURE, AS SOON AS IT IS THERE (29 Dec 2026): home.sh takes node's startup snapshot only if it lies there when the menu starts. After an update it is made some 20 s later, so every game started about 0.55 s slower until the next start of
// the console. It is taken here from then on, by home.sh's own rule: the .ok file names this node and this entry and has the snapshot's own sum in its second line, and never after menu-mend's help (/run/r36-menu-plain) or after a program fell. true: just taken (a ready program made before it is then made anew)
const SNAP = OSR + '/var/cache/r36/ultra-run.blob', ofFile = f => { const s = lstatSync(f); return Math.floor(s.mtimeMs / 1000) + '.' + s.size; };
let noSnap = false, badSnap = ''; const takeSnap = () => { if (noSnap || /--snapshot-blob/.test(process.env.NODE_OPTIONS || '') || existsSync(OSR + '/run/r36-menu-plain')) return false;
  try { const [key, sum] = readFileSync(SNAP + '.ok', 'utf8').split('\n').map(x => x.trim()), it = stamp(SNAP); if (it === badSnap || !statSync(SNAP).size || key !== [path.join(HERE, 'node/bin/node'), path.join(HERE, 'vendor/snapshot-entry.cjs')].map(ofFile).join(' ')) return false;
    if (sum !== createHash('sha256').update(readFileSync(SNAP)).digest('hex')) { badSnap = it; log('the startup snapshot is not what was written: left out'); return false; } } catch { return false; }
  process.env.NODE_OPTIONS = '--snapshot-blob=' + SNAP + (process.env.NODE_OPTIONS ? ' ' + process.env.NODE_OPTIONS : ''); log('the startup snapshot is there: used from now on'); return true; };
// A PROGRAM THAT FELL (29 Dec 2026, menu-mend.sh). On an R36 Ultra something that every program loads was wrong in memory and right on the card: a page, the menu and the menu again ended with SIGSEGV, six in a row, until menu-mend let memory go. Now the first fall does it:
// what memory holds is held against the card (once a minute at most, 7 s at most, and the file that is wrong gets a name in the log and in BOOT/r36-menu.txt), let go, and the next start goes without the startup snapshot. A fall is an end by a signal of the processor
// or the C library, or a menu that ends with a number by itself; not a kill, and not what somebody asked for
const FALLS = new Set(['SIGSEGV', 'SIGBUS', 'SIGILL', 'SIGTRAP', 'SIGABRT', 'SIGFPE']), MEND = OSR + '/usr/local/lib/r36/menu-mend.sh', DROP = process.env.R36_MM_DROP || '/proc/sys/vm/drop_caches'; let lookedAt = -Infinity, lastPid = 0;
const fell = async (id, how) => { noSnap = true; dropReady('a program fell'); const o = (process.env.NODE_OPTIONS || '').split(' ').filter(x => x && !x.startsWith('--snapshot-blob')).join(' '); if (o) process.env.NODE_OPTIONS = o; else delete process.env.NODE_OPTIONS;
  let done = false; if (Date.now() - lookedAt > 60e3 && existsSync(MEND)) { lookedAt = Date.now(); done = await new Promise(res => { let said = ''; const p = spawn('/bin/bash', [MEND, 'fell', id, how, String(lastPid)], {stdio: ['ignore', 'pipe', 'ignore']}), t = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} res(false); }, 9e3);
    p.stdout.on('data', d => { said += d; }); p.on('error', () => { clearTimeout(t); res(false); }); p.on('close', c => { clearTimeout(t); for (const l of said.trim().split('\n')) if (l) log(l); res(c === 0); }); }); }
  if (!done) try { writeFileSync(DROP, '3'); } catch {} log('memory let go after', id, how); };
const makeReady = () => { takeSnap(); if (ready ||!readyOn() || readyFails >= 2 || what !== '_home' || next || early) return; const free = freeMB(); if (free !== null && free < 300) return log('ready program: not now,', free, 'MB free');
  const env = {...process.env}; delete env.ULTRA_AFTER_PID; if (!hasWifi() && !online()) env.ULTRA_NOWIFI = '1'; const nf = nodeFor('a-game', env), p = spawn(process.execPath, [...nf, READY, '-'.repeat(900)], {cwd: HERE, env, stdio: ['pipe', fd, fd]}), me = {p, env, key: readyKey(env, nf), at: Date.now()};   // (900: room for the game's own line, which it writes there)
  ready = me; p.stdin.on('error', () => {}); const gone = c => { if (ready !== me) return; ready = null; clearInterval(me.watch); readyFails++; log('ready program ended by itself', c); }; p.on('exit', (c, s) => gone(c ?? s)); p.on('error', e => gone(e.message));
  me.watch = setInterval(() => { const f = freeMB(); if (ready === me && f !== null && f < 120) dropReady(f + ' MB free'); else if (ready === me && takeSnap()) { dropReady('the startup snapshot is there'); makeReady(); } }, +(process.env.R36_READY_LOOK_MS || 10e3)); me.watch.unref(); };
const takeReady = (id, env, nf, argv) => { const x = ready; if (!x) return null; const like = {...env}; if (x.p.exitCode !== null || x.p.signalCode || x.key !== readyKey(like, OWNAPPS.has(id) ? nodeFor('a-game', like) : nf)) { dropReady('not the same settings'); return null; }
  ready = null; clearInterval(x.watch); x.p.removeAllListeners('exit'); x.p.removeAllListeners('error'); const give = {}; for (const k of new Set([...Object.keys(x.env), ...Object.keys(env)])) if (x.env[k] !== env[k] && !/^MALLOC_/.test(k)) give[k] = env[k] === undefined ? null : env[k];
  x.p.stdin.end(JSON.stringify({args: argv, env: give}) + '\n'); log('ready program taken for', id, Math.round((Date.now() - x.at) / 1000), 's after it was made'); return x.p; };
// A NEWER MENU, WITHOUT A NEW SYSTEM (29 Dec 2026, ultra_live_menu.mjs): the newest one that our key signed and that fits this system is laid out in memory, checked, and started in place of the one the system came with. It has to draw and to
// stand for 20 s; one that does not is never started here again, and the system's own comes up at once. After menu-mend's help (r36-menu-plain) the system's own is used. R36_LIVE_MENU=0: off
const LIVE = process.env.R36_LIVE_MENU === '0' ? null : await import(path.join(HERE, 'ultra_live_menu.mjs')).catch(() => null), LIVE_AT = {here: HERE, log, ...(process.env.R36_MENU_STORE ? {store: process.env.R36_MENU_STORE} : {}), ...(process.env.R36_MENU_RUN ? {run: process.env.R36_MENU_RUN} : {})}, STANDS = +(process.env.R36_MENU_STANDS || (LIVE && LIVE.STANDS)) || 20e3;
let live = null; const logSize = () => { try { return fstatSync(fd).size; } catch { return 0; } }, drewSince = from => { try { const n = logSize() - from; if (n <= 0) return false; const b = Buffer.alloc(Math.min(n, 4 << 20)), h = openSync(LOG, 'r'); try { readSync(h, b, 0, b.length, from); } finally { closeSync(h); } return b.includes('[home] ready '); } catch { return true; } };   // (a log that cannot be read says nothing against the menu)
const menuBad = why => { if (!live || live.judged) return; live.judged = true; LIVE.bad(live.version, why, LIVE_AT); live.gone = true; };
let asked = null; const spawnGame = (id, after, d = null) => { if (!ready) takeSnap(); if (!id.startsWith('_')) { alone(id); if (watched) watched.end('not opened'); watched = watch(id); } else try { unlinkSync(GAMEF); } catch {}
   const env = {...process.env, ...(d ? d.env : {})}; if (!hasWifi() && !online()) env.ULTRA_NOWIFI = '1'; if (after) env.ULTRA_AFTER_PID = String(after); else delete env.ULTRA_AFTER_PID;
  const game = !id.startsWith('_'), nf = nodeFor(id, env); delete env.ULTRA_MENU_ROOT;
  if (id === '_home') { live = null; if (LIVE && !d && !existsSync(OSR + '/run/r36-menu-plain')) try { live = LIVE.pick(LIVE_AT); } catch (e) { log('newer menu:', e.message); } if (live) { live.from = logSize(); live.at = Date.now(); env.ULTRA_MENU_ROOT = live.root; log('menu', live.version, 'in place of the one this system came with'); } }
  const T = d && d.runtime || ''; if (T) { delete env.NODE_OPTIONS; env.NODE_COMPILE_CACHE = path.join(T, '.compile-cache'); env.ULTRA_TEST_RUNTIME = path.basename(T); log('test runtime', path.basename(T), 'for', id); }   // (its own code cache; the start-up picture was made from the other one)
  const argv = [...nf, path.join(T || HERE, 'ultra-run.mjs'), id, '--site=' + SITE, '--server=' + SELF, ...EXTRA, ...(d ? d.args : [])];
  if (FENCE) env.ULTRA_LAUNCHER_STARTS = '1'; if (asked && asked.id === id) { argv.push('--query=' + asked.q); } if (!id.startsWith('_')) asked = null;   // (the lobby starts a room's game through here, so it gets its fence)
  const fe = fenced(id) ? fenceEnv(id, after) : null; if (fe) { Object.assign(env, fe); delete env.ULTRA_AFTER_PID; }
  const fence = !fenced(id) ? [] : fe ? ['/bin/bash', FSH] : ['/bin/sh', '-c', 'echo "[fence] not put up: the launcher does not know its save folder" >&2; exit ' + NOFENCE];
  const run = [...(game && /^[0-3]([-,][0-3])*$/.test(env.R36_CORES || '') && existsSync('/usr/bin/taskset') ? ['/usr/bin/taskset', '-c', env.R36_CORES] : []), ...fence, process.execPath, ...argv];
  if (!game) dropReady('the menu starts'); else if (!d && !fence.length && run[0] === process.execPath) { const p = takeReady(id, env, nf, argv.slice(nf.length + 1)); if (p) return p; } else dropReady('a start of its own kind');
  if (d) log('devkit run', d.rid, id);
  if (d && d.nonet && existsSync('/usr/bin/unshare')) return spawn('/usr/bin/unshare', ['-n', 'sh', '-c', 'ip link set lo up 2>/dev/null; exec "$@"', 'nonet', ...run], {cwd: HERE, env, stdio: ['ignore', fd, fd]});
  return spawn(run[0], run.slice(1), {cwd: HERE, env, stdio: ['ignore', fd, fd]}); };
const dropEarly = () => { if (early) { try { early.p.kill('SIGTERM'); } catch {} log('early start dropped', early.id); early = null; if (watched) { watched.end('not opened'); watched = null; } } };
// (beside, 26 Dec 2026: the next version of a game takes the place of the one that runs, asked by the link for the person's AI. Its program starts beside the closing one as well, when 250 MB are free for it; it reads its save, takes the screen and the sound only when that one has gone)
const go = (job, beside = false) => { next = job; aiGame = beside ? job : ''; if (early && early.id !== job) dropEarly();
  if (child && (what === '_home' || (beside && !watched && (freeMB() ?? 0) >= 250)) && !early && job !== 'exit' && job !== '_home' && process.env.ULTRA_EARLY_START !== '0') {
    const p = spawnGame(job, child.pid, devFor(job)), e = {id: job, p, done: false, code: null}; early = e; log('early start', job, 'beside the closing', what === '_home' ? 'menu' : what);
    p.on('exit', (c, s) => { e.done = true; e.code = c ?? s; }); p.on('error', er => { log(er.message); e.done = true; e.code = 1; }); }
  if (child) child.kill('SIGTERM'); };
// A STOP ENDS THE GAME WHATEVER MOMENT IT COMES (28 Dec 2026: half a second after a start "what" was still the menu that was closing, so the stop did nothing and the game came up and played on). One that is asked for and has not opened
// yet is dropped and the menu comes back; one that has not gone 12 s after it was told (it saves for 10 s at most) is ended
const stopNow = () => { if (next && next !== '_home' && next !== 'exit') { const id = next; log('stop asked', id, 'before it opened'); dropEarly(); last = {game: id, code: 0, at: Date.now(), secs: 0}; next = '_home'; aiGame = ''; }
  if (child && what !== '_home') { const p = child; log('stop asked', what); stopped = what; p.kill('SIGTERM'); setTimeout(() => { if (child === p) { log('still there 12 s after the stop: ended', what); p.kill('SIGKILL'); } }, +process.env.R36_STOP_KILL_MS || 12e3).unref(); } };
const server = http.createServer(async (q, r) => { const u = new URL(q.url, SELF), id = u.searchParams.get('game') || '', send = (c, b, t = 'application/json') => { r.writeHead(c, {'content-type': t}); r.end(b); };
  if (u.pathname === '/menu') return send(200, JSON.stringify({games: games(), wifi: hasWifi() ? {up: online()} : null, browser: false}));
  if (u.pathname === '/status') return send(200, JSON.stringify(status()));
  // (20 Dec 2026, 0.3.10: "game" is what is on the screen, the game before it is in "left". It named the last game while the menu was up, so after one game the Store, My games, the updates and Play from a computer waited for it until the next start)
  if (u.pathname === '/running') return send(200, JSON.stringify({running: !!child, game: what, code: last.code, ...(last.memory ? {memory: true} : {}), now: child ? what : '', ...((what === '_home' || !child) && last.game ? {left: last} : {})}));
  if (u.pathname === '/stop') { stopNow(); return send(200, '{"ok":true}'); }
  if (u.pathname === '/poweroff' && FENCE) { log('power off, asked from inside the fence'); spawn(process.env.R36_POWEROFF || 'systemctl', ['poweroff'], {stdio: 'ignore'}).on('error', e => log('power off:', e.message)); return send(200, '{"ok":true}'); }   // (a fenced game's home card cannot reach systemd: fence-systemctl.sh)
  if (u.pathname === '/art') { const c = /^[\w-]+$/.test(id) && json(path.join(SITE, id, 'ultra-game.json')), k = u.searchParams.get('f'), f = c && c.art && ['cover', 'background'].includes(k) && c.art[k] && path.resolve(SITE, id, c.art[k]);
    return f && f.startsWith(path.join(SITE, id) + path.sep) && existsSync(f) ? send(200, readFileSync(f), /png$/i.test(f) ? 'image/png' : 'image/jpeg') : send(404, ''); }
  if (u.pathname === '/start') { if (/^[\w-]+$/.test(id) && !id.startsWith('_') && isOff(id)) { log('not started, switched off on this card:', id); return send(200, '{"ok":false,"why":"off"}'); }
    if (/^[\w-]+$/.test(id) && existsSync(path.join(SITE, id, 'ultra-game.json'))) { const rid = u.searchParams.get('dev');
      if (rid) { const d = json(DEVF); if (d && d.rid === rid && d.id === id && Date.now() - d.at < 30e3 && Array.isArray(d.args)) dev = {id, rid, args: d.args.map(String), env: d.env || {}, nonet: !!d.nonet, runtime: ''};
        if (d && d.rid === rid && d.runtime) { const t = testRt(id, d.runtime); if (!t) { dev = null; log('test runtime refused for', id); return send(200, '{"ok":false,"why":"runtime"}'); } if (dev) dev.runtime = t; } }
      const q0 = FENCE && u.searchParams.get('q'); asked = q0 && q0.length <= 400 && /^[\w=&%.,:+-]*$/.test(q0) ? {id, q: q0} : null; go(id, u.searchParams.get('beside') === '1'); return send(200, '{"ok":true}'); }
    log('not started, not here:', id.slice(0, 60)); return send(200, '{"ok":false,"why":"gone"}'); }
  send(200, '{}'); });
server.on('error', e => { log('port', PORT, e.message); process.exit(1); }); server.listen(PORT, '127.0.0.1');

// A GAME THAT TOOK TOO MUCH MEMORY (20 Dec 2026): r36-memguard ended it and left a note; the menu is told, so it can say so in place of "closed by itself". The note is taken once
const MEMF = path.join(BGR, 'r36-memory-ended'), tooBig = id => { const j = json(MEMF); try { unlinkSync(MEMF); } catch {} const hit = !!j && j.game === id; if (hit) log('ended for memory', id, j.free + ' MB free,', j.why); return hit; };
// HOW IT ENDED, as a number the menu can say something about: a game that crashed (its program ended by a signal nobody sent on purpose) is not one that was closed. It counted as 0, so the menu was just there again, without a word
// (27 Dec 2026: and its name, for who asks /running: the record of a developer's run said "code 0, faults []" of a SIGSEGV, and only this log had the word)
const signalOf = code => (code > 128 && code < 160 && Object.entries(constants.signals).find(x => x[1] === code - 128)?.[0]) || '';
const endCode = (code, s) => typeof code === 'number' ? code : !s || s === 'SIGTERM' || s === 'SIGINT' || s === 'SIGHUP' ? 0 : 128 + (constants.signals[s] || 0);
const run = id => new Promise(res => { what = id; stopped = ''; log('start', id);
  const e = early && early.id === id ? early : null; if (early && !e) dropEarly(); early = null;
  if (e) lastPid = e.p.pid || 0; if (e && e.done) { log('ended', id, e.code); if (e.code === NOFENCE && fenced(id)) log('fence: could not be put up, so', id, 'was not started'); return res(typeof e.code === 'number' ? e.code : endCode(null, e.code)); }   // (it had already ended while the menu closed)
  child = e ? e.p : spawnGame(id, 0, devFor(id)); lastPid = child.pid || 0; if (id === '_home') { clearTimeout(readyT); readyT = setTimeout(makeReady, READY_MS); readyT.unref(); if (live) { const me = live, p = child; setTimeout(() => { if (live !== me || child !== p || me.judged) return; if (drewSince(me.from)) { me.judged = true; log('menu', me.version, 'stands'); } else { menuBad('it did not draw'); p.kill('SIGKILL'); } }, STANDS).unref(); } }
  const end = (code, s) => { if (!child) return; if (fenced(id) && code > 128 && code < 160) s = Object.entries(constants.signals).find(x => x[1] === code - 128)?.[0] || s, code = s ? null : code;   /* (a fence hands a signal on as 128 and its number) */ child = null; if (orders && fenced(id) && !(early && early.id !== id && fenced(early.id))) { orders.close(); orders = null; } log('ended', id, code ?? s ?? ''); if (code === NOFENCE && fenced(id)) log('fence: could not be put up, so', id, 'was not started'); res(stopped === id && (s || code === 137) ? 0 : endCode(code, s)); };   /* (ended by a signal: its name is written down) */
  child.on('exit', end); child.on('error', er => { log(er.message); end(1); }); });
process.on('SIGTERM', () => { dropReady('the launcher ends'); if (child) child.kill('SIGTERM'); dropEarly(); process.exit(0); });
for (let menuFails = 0, failAt = 0; ;) { const job = next || '_home'; next = null; if (job === 'exit') break; const t0 = Date.now(), code = await run(job);
  const how = FALLS.has(signalOf(code)) ? signalOf(code) : job === '_home' && code && code !== 137 && !next && !live ? 'code ' + code : ''; if (how) await fell(job, how);
  if (job !== '_home') { const mem = tooBig(job); if (watched) { watched.end(mem ? 'ENDED FOR MEMORY' : code ? 'ended by itself, code ' + code : 'closed'); watched = null; } last = {game: job, code: next ? 0 : mem ? code || 1 : code, memory: mem && !next, at: Date.now(), secs: Math.round((Date.now() - t0) / 1e3), ...(signalOf(code) && !next ? {signal: signalOf(code)} : {})};
    // (a new version of the person's AI that did not start: the link puts the last good one back within a moment, and the menu is not shown in between)
    if (code && !next && job === aiGame && stopped !== job) for (let i = 0; i < 30 && !next; i++) await new Promise(r => setTimeout(r, 50)); continue; }
  if (live && !live.judged && !next && Date.now() - live.at < STANDS) menuBad('it ended by itself, code ' + code); if (live && live.gone) { live = null; if (!next || next === '_home') continue; }   // (the system's own menu at once: this end is not counted against it)
  if (!next) { if (code && ++menuFails < 2) { failAt = Date.now(); continue; } if (code && how && Date.now() - failAt < 180e3) try { writeFileSync(OSR + '/run/r36-menu-fell', 'the menu fell twice in a row, ' + how + '\n'); } catch {} break; } }   // (the menu was closed, or failed twice: hand the screen back. Twice within three minutes: menu-mend.sh gives the next start its next help)
dropReady('the launcher ends'); dropEarly(); server.close(); process.exit(0);
