// Checked-against: ultra-browser.sh (the WPE kiosk the console's games run in) and ultra-shim.js (what marks the console
// for the games, paces their frames and reads the pad inside that browser). Neither can run a game without a web page,
// a compositor pass and the browser's per-frame memory block. ultra-run is a runtime for our own browser games on
// the R36 Ultra and R36S: it gives a game's untouched files the browser things games use (WebGL2 through
// ultra_webgl2.mjs straight to the graphics chip, Web Audio through ultra_audio.mjs, keys and the Gamepad API fed from
// the console's pad service, requestAnimationFrame at the panel's rate, fetch from the game's folder, localStorage and
// the part of IndexedDB in ultra_store.mjs, 2D canvases, and layers: 2D canvases marked data-ultra-layer drawn over the
// picture, which is how a game draws its HUD in both a browser and here). It paces frames the way ultra-shim.js does
// (that part is taken from it). Nothing here knows a particular game: what one game needs is in its ultra-game.json
// (and an optional ultra-game.mjs) beside the game or in games/<name>/.
// When it passes on the console it replaces ultra-browser as the console's game screen.
//
// Usage: node ultra-run.mjs <game> [--site=DIR] [--query='qa&live='] [--offscreen] [--size=720x720] [--hz=60] [--autostart=NAME]
//          [--server=http://127.0.0.1:8080] [--pad=http://127.0.0.1:8081/] [--keys='wait:6 W:10 W+LEFT:40'] [--shot=file.png@12,...]
//          [--record=DIR@10@360] [--watch=fatal] [--moments=5,10,20] [--startlimit=15] [--nowatch]   (screen watch: ultra_watch.mjs)
//          [--seconds=70] [--prof] [--report=file.json] [--state=DIR] [--nosound] [--nocache] [--nomenu]
//        node ultra-run.mjs check <game folder>     lists what the game uses that the runtime does not provide yet
//   <game>     a folder under --site (on the console /opt/games, the very build the browser plays)
//   --keys     keys held for seconds once the game is being played, in ultra-press's own wording
//   --prof     adds up the frame's parts (the __P marks of a --prof build) and the time inside graphics calls
import {placeOf, seenLayer, stayingLayers} from './ultra_over.mjs';
import {startWords} from './ultra_startwords.mjs'; import {frameCalls} from './ultra_frames.mjs';
import {performance, setTimeout, clearTimeout, setInterval, clearInterval, setImmediate, resting} from './ultra_realtime.mjs';
import {ownSound, soundEnv, soundWatch, trialsOf} from './ultra_sound_watch.mjs'; import {makeLooks, makeReporter} from './ultra_report.mjs';
import {speaker} from './ultra_speaker.mjs'; import {makeGameClock} from './ultra_gameclock.mjs';
import {createRequire, register, registerHooks, enableCompileCache} from 'node:module';
if (process.env.NODE_TEST_CONTEXT) await import('./test_net_guard.mjs');   // (started by a test: this computer only)
import {MessageChannel} from 'node:worker_threads';
import {write as fsWrite, writeSync, fstatSync, statSync, readFileSync as fsReadFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, openSync, readSync, closeSync, renameSync, unlinkSync, realpathSync, constants as fsK} from 'node:fs';
import {readFile as fsReadFile} from 'node:fs/promises';
import {newsSource} from './ultra_progress.mjs';   // 15 Dec: the loading news reaches games through window.ultraNews, never node in game code
import {kindFirst, padProfile, padReader} from './ultra_padkind.mjs'; import {happened} from './ultra_press.mjs'; import {pathToFileURL, fileURLToPath} from 'node:url';
import {resolveObjectURL} from 'node:buffer';
import {PerformanceObserver, performance as nodeClock} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {createSampler, realSource, fakeSource, gpuMHz, ddrPeakGBs, MEM} from './ultra_gpucounters.mjs';
import {createFrameGovernor, governOn, startFrom, boardOf, boardStart, boardTier, sizesFor} from './ultra_framegov.mjs';
import {networkInterfaces as netCards} from './ultra_netcards.mjs';   /* (25 Dec: node's own waits for the kernel's network lock, and a game's page may ask at any moment) */
import {WholeUnzip} from './ultra_unzip.mjs';
import {pageVersion, idFinder} from './ultra_page.mjs';
import {makePictures} from './ultra_pictures.mjs';
import {read as readSave, writer as saveWriter, swap as swapFile} from './ultra_saves.mjs';   /* (a save outlives a console switched off by its button) */
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import {THEME} from './kit/ui/index.mjs';

const STEPS = [nodeClock.nodeTiming.bootstrapComplete, nodeClock.now()];   // (the start by its steps, all from the process's own beginning: node is up and takes our first line; our own parts are loaded; then the screen, then the game's page)
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ARG = {}, POS = []; for (const a of process.argv.slice(2)) { const m = /^--([a-z]+)(?:=(.*))?$/s.exec(a); if (m) ARG[m[1]] = m[2] === undefined ? '1' : m[2]; else POS.push(a); }
// 16 Dec 2026: --state is the root of every runtime write; modules that keep files beside the runtime (ultra_net, ultra_progress, ultra_pad,
// ultra_settings, ultra_play) read ULTRA_STATE_ROOT, so a --state run (the factory's sandboxed smoke) never writes under HERE/state.
if (ARG.state) process.env.ULTRA_STATE_ROOT = path.resolve(ARG.state);
if (POS[0] === 'check') { const {check} = await import('./ultra_check.mjs'); process.exit(check(POS[1], HERE) ? 0 : 1); }
if (POS[0] === 'prof') { const {profTop} = await import('./ultra_check.mjs'); profTop(POS[1], POS[2] || 30); process.exit(0); }
if (!POS[0]) { console.error('usage: node ultra-run.mjs <game> [options]   or   node ultra-run.mjs check <game folder>'); process.exit(2); }   // i18n-ok
const SITE = path.resolve(ARG.site || (existsSync('/opt/games') ? '/opt/games' : path.join(HERE, '..', 'site'))), GAME0 = POS[0].replace(/[^\w.-]/g, '');
// a renamed game (ultra_newgames.mjs ID_RENAMES): an old id starts the new folder, and the old saves move to the new id once
const {ID_RENAMES, migrateIds} = await import('./ultra_newgames.mjs');
const GAME = ID_RENAMES[GAME0] && !existsSync(path.join(SITE, GAME0)) && !existsSync(path.join(HERE, 'games', GAME0)) ? ID_RENAMES[GAME0] : GAME0;
if (!ARG.state) migrateIds(path.join(HERE, 'state'));
// THE REMOTE DOOR's pin (ultra_remote.mjs pinPack, rule 1): a listed remote control app that came as our signed Store package
// and is a reviewed version is read ONCE here, and from then on every file under the games folder is served from those bytes:
// a file changed on the card afterwards, or another game's file, is never read for it. Every other game: PIN is null, plain reads.
const PIN = Object.prototype.hasOwnProperty.call((await import('./ultra_remote_apps.mjs')).APPS, GAME) && registerHooks && !process.env.ULTRA_ASYNC_HOOKS ? (await import('./ultra_remote.mjs')).pinPack(SITE, GAME, undefined, (...a) => console.log('[ultra]', ...a)) : null;
// BIG FILES ON THE GAMES DRIVE (ultra_bigfiles.mjs, 25 Dec 2026): checked by their sum at every read. Null for a game that has none, and for a pinned app, whose files are all beside it
// Files that are not there before the start: it does not start, and the menu says why. One that goes away or is found changed while it is played: the game closes with its save kept, never a black screen or a hole
const BIGM = PIN || GAME.startsWith('_') ? null : await import('./ultra_bigfiles.mjs'), bigLost = () => { const f = () => { try { log('a file on the games drive cannot be used: the game closes'); quit(BIGM.FILES_GONE); } catch { setTimeout(f, 100); } }; setTimeout(f, 0); };   // (again later: the first files are read before the end of the game can be called)
// A NEWER MENU (ultra_live_menu.mjs, 29 Dec 2026): the launcher laid it out in memory, checked, and says where. It is the menu's own folder only; the games stay where they are. AT: the folder the program that runs here lies in
const LIVE_MENU = GAME === '_home' && process.env.ULTRA_MENU_ROOT && existsSync(path.join(process.env.ULTRA_MENU_ROOT, 'games/_home/ultra-game.json')) ? process.env.ULTRA_MENU_ROOT : '', AT = LIVE_MENU ? path.join(LIVE_MENU, 'games') : SITE;
const BIG = BIGM && BIGM.bigFiles(path.join(AT, GAME), {log: (...a) => console.log('[ultra]', ...a), gone: bigLost});
if (BIG) { const m = existsSync(path.join(AT, GAME, '.coming.json')) ? [] : BIGM.missing(path.join(AT, GAME), {list: BIG.list}); if (m.length) { console.log('[ultra-run] ' + m.length + ' files of ' + GAME + ' are not on the games drive, the first: ' + m[0].rel); process.exit(BIGM.FILES_GONE); }
  const c = new BroadcastChannel(BIGM.LOST); c.onmessage = bigLost; c.unref(); }   // (its workers read too)
const readFileSync = PIN ? (f, e) => (PIN.covers(f) ? PIN.readFileSync(f, e) : fsReadFileSync(f, e)) : BIG ? (f, e) => (BIG.covers(f) ? BIG.readSync(f, e) : fsReadFileSync(f, e)) : fsReadFileSync;
const readFile = PIN ? (f, e) => (PIN.covers(f) ? PIN.readFile(f, e) : fsReadFile(f, e)) : BIG ? (f, e) => (BIG.covers(f) ? BIG.read(f, e) : fsReadFile(f, e)) : fsReadFile;
// the game's own settings: beside the game, else in games/<name>/ here
const CFGDIR = [path.join(AT, GAME), path.join(HERE, 'games', GAME)].find(d => existsSync(path.join(d, 'ultra-game.json'))) || path.join(AT, GAME);
const cfg = existsSync(path.join(CFGDIR, 'ultra-game.json')) ? JSON.parse(readFileSync(path.join(CFGDIR, 'ultra-game.json'), 'utf8')) : {};
// (the next version of the person's AI's game, started by the link: the program before it goes on showing its last picture and its line until this one has read its own files and only wants the screen: ultra_ai.mjs stays())
const AIDIR = path.join(process.env.R36_LINK_RUN || '/run/r36-link', 'ai'), aiNext = () => { try { const n = JSON.parse(readFileSync(path.join(AIDIR, 'now.json'), 'utf8')).next; return n && n.id === GAME && n.held !== null ? n : null; } catch { return null; } }, aiSays = w => { const n = !cfg.home && aiNext(); if (n) try { writeFileSync(path.join(AIDIR, 'next.' + w), String(n.run)); } catch {} };
if (process.env.ULTRA_AFTER_PID || process.env.ULTRA_AFTER_GONE) aiSays('on');
for (const k of String(ARG.off || '').split(',').filter(Boolean)) delete cfg[k];   /* (tests: --off=hud,layers,lights runs the game without those settings, to time each) */
// (the opening controls picture stays on in tests, so it is tested too: scripted presses wait for it to go, playKeys below, and "playing"
// starts after it, ultra_playstate.mjs. It once took the first press and Astral Foundry's speed was measured on its pause menu, 14 Dec.)
const QUERY = '?' + startWords(cfg.query, ARG.query), Q = new URLSearchParams(QUERY);
if (cfg.gl && cfg.gl.discardOnPrefixWrite && process.env.ULTRA_GL_DISCARD === undefined) process.env.ULTRA_GL_DISCARD = cfg.gl.discardOnPrefixWrite === 'all' ? '2' : '1';   // ('all': index lists too, ultra_webgl2.mjs bufferSubData)
if (ARG.counters !== undefined && /^[01]$/.test(Q.get('tiles') || '')) process.env.ULTRA_GL_TILE_SAMPLES = Q.get('tiles');
if (cfg.gl && cfg.gl.tileSamples && process.env.ULTRA_GL_TILE_SAMPLES === undefined) process.env.ULTRA_GL_TILE_SAMPLES = '1';   // (smooth edges joined in the chip: ultra_webgl2.mjs)
if (ARG.counters !== undefined && /^[024]$/.test(Q.get('smooth') || '')) process.env.ULTRA_GL_SMOOTH = Q.get('smooth');
if (cfg.gl && [2, 4].includes(cfg.gl.smooth) && process.env.ULTRA_GL_SMOOTH === undefined) process.env.ULTRA_GL_SMOOTH = String(cfg.gl.smooth);   // (smooth edges on the game's own canvas: ultra_webgl2.mjs)
// a game's saves are the playing profile's (settings/profiles.mjs): /games/Saves/main/<game> for the first, /games/Saves/<id>/<game> for the others
const PROFILES = await import('./settings/profiles.mjs'), SAVES = ARG.state ? null : PROFILES.savesRoot(path.join(HERE, 'state'));
// (who plays, and whether Kids is on: a game's own online doors read it)
const WHODIR = process.env.ULTRA_STATE_ROOT || path.join(HERE, 'state'); globalThis.ultraWho = (({id, kid}) => ({id, kid}))(PROFILES.who(WHODIR));
// THE START DOOR: whoever asked (the menu, an invitation, a link, a computer, a phone, a game that starts another), a game that Kids hides does not start.
// (--warmshaders: the console prepares a game's graphics by itself, off the screen and with nobody there; shader-warm.sh, the only one that says so: no start from a game, a menu or a computer passes a word on to this line)
if (!PROFILES.OURS.includes(GAME) && !(ARG.warmshaders && ARG.offscreen) && PROFILES.hiddenNow(cfg, CFGDIR, WHODIR, [path.join(HERE, 'state'), '/opt/r36/state'])) { console.log('[ultra-run] not started, Kids is on: ' + GAME); process.exit(PROFILES.HIDDEN); }   // i18n-ok
const ONESAVE = ARG.state ? null : await import('./ultra_onetile.mjs').catch(() => null), WANTED = path.resolve(ARG.state || path.join(SAVES, ONESAVE ? ONESAVE.saveFolder(SAVES, path.dirname(CFGDIR), GAME, {log: m => console.log('[ultra-run] ' + m)}) : GAME));   /* (an added newer version of a built-in game plays on that game's save) */
const {savePlace, aside, teller, LOCKED, FULL} = await import('./ultra_saveplace.mjs'), {t: WORDS} = await import('./lang/index.mjs'), PLACE = savePlace(WANTED, {log: m => console.log('[ultra-run] ' + m)}), STATE = PLACE.dir;   // (a locked games drive: the game opens and plays, and says once that it cannot save)
let cardFull = false; const noSave = teller(() => { const s = globalThis.ultraSystem; if (!s || !s.toast) return false; s.toast(WORDS(cardFull ? 'save.full' : ASIDE ? 'save.aside' : 'save.locked'), null, 8000); log(ASIDE && !cardFull ? 'told: saved on the console meanwhile' : 'told: nothing can be saved'); return true; }); let ASIDE = !!PLACE.aside; if (!PLACE.saves || ASIDE) noSave.cannot();
if (ONESAVE && PLACE.saves && !ASIDE && ONESAVE.twoSaves(SAVES, GAME)) teller(() => { const s = globalThis.ultraSystem; if (!s || !s.toast) return false; s.toast(WORDS('save.two'), null, 8000); ONESAVE.toldTwo(SAVES, GAME); log('told: two saves'); return true; }).cannot();   // (once, while the game loads: ultra_onetile.mjs)
// 16 Dec 2026: node keeps each module's compiled code on disk (keyed on its source, so a changed file is compiled again) and the next
// launch skips that work: BLACKLINE on a 600 MHz Pi 4 reached its code 0.56 s sooner (5.53 -> 4.97 s). The game modules are loaded
// after this line, so they are all covered; NODE_COMPILE_CACHE, when set, chooses the folder instead.
if (!process.env.NODE_COMPILE_CACHE && enableCompileCache) try { enableCompileCache(path.join(path.dirname(STATE), '.compile-cache')); } catch {}
const PROF = !!ARG.prof; if (PROF) process.env.ULTRA_GLPROF = '1';
// SOUND DEVICE BUFFER PER GAME (15 Dec 2026). The device asked SDL for a short buffer and the sound ran dry 2 to 4 times in 18 min of
// Toddler Drive whenever a frame ran long; a 2048-frame buffer ran dry 0 times in 18 min (card/hour-toddler-drive-20261215-1201).
// (24 Dec 2026) On the console neither this number nor a game's bufferMs reaches the card: SDL 2 has no such setting (SDL 3 has) and the mixer's own 4096 frames, 85 ms, are what every game gets (native/ultra_sound.h).
// Real-time priority for the sound thread made it worse (22): rejected. Each game's ultra-game.json can set "audio": {"bufferMs": N}
// (rhythm, music, menus and shooters ask for less); the default is 2048 frames (85 ms at 24 kHz). An SDL_AUDIO_DEVICE_SAMPLE_FRAMES
// already in the environment (a trial) wins.
if (process.env.SDL_AUDIO_DEVICE_SAMPLE_FRAMES === undefined) {
  const ms = +((cfg.audio || {}).bufferMs), rate = +process.env.ULTRA_AUDIO_RATE || 24000;
  process.env.SDL_AUDIO_DEVICE_SAMPLE_FRAMES = String(ms > 0 ? Math.max(256, Math.min(8192, Math.round(ms * rate / 1000))) : 2048);
}
// (24 Dec 2026) after 3 s of silence the sound card is let go, so the speaker's amplifier can go off (native/ultra_sound.h). "audio": {"rest": 0} in a game's ultra-game.json turns that off, another number is the seconds
if (process.env.ULTRA_SOUND_REST === undefined && (cfg.audio || {}).rest !== undefined && +cfg.audio.rest >= 0) process.env.ULTRA_SOUND_REST = String(+cfg.audio.rest);
// (25 Dec 2026) the graphics driver's patch set (zenith 008, 013, 019) builds values a game sends straight into its shaders. A value that moves, like a day's light, made a new shader in every picture, about 30 ms each, up to 64 for one shader: on an Ultra with an
// empty shader store Surf Break's bench stood at 4 pictures a second for 15 s, then was suddenly good. At most one such version: none of that, the settled chip time the same, the pictures the same to the last dot. Read when the driver loads, so it stands before that; the stored shaders stay good
process.env.PAN_INLINE_MAXV ??= '1';
// (23 Dec 2026) why sound breaks up, in every report, and three trials a measured run may ask for: ?snd=core,big,rt (ultra_sound_watch.mjs). Never for a player's own start
const SNDTRY = ARG.counters !== undefined ? trialsOf(Q.get('snd')) : []; soundEnv(SNDTRY, process.env);
// OUT OF MEMORY, THE GAME GOES FIRST (16 Dec 2026: a game and the menu filled the R36 Ultra's 982 MB until sshd stalled): a game raises its
// own oom_score_adj to 800, the menu to 0 (both start at the launcher's -500, r36-home.service); keys and the test ssh sit lower still
if (!ARG.offscreen) { try { writeFileSync('/proc/self/oom_score_adj', cfg.home || GAME === '_home' ? '0' : '800'); } catch {} }
if (ARG.offscreen) { process.env.SDL_VIDEODRIVER = process.env.SDL_VIDEODRIVER || 'offscreen'; process.env.SDL_AUDIODRIVER = process.env.SDL_AUDIODRIVER || 'dummy'; }
// THE LOG NEVER HOLDS THE GAME (15 Dec 2026). Node writes a log that goes to a file at once, on the game's own thread, and the log lies on the memory
// card: in a traced hour of Toddler Drive nearly every freeze over 120 ms was this one write waiting for the card (up to 1.3 s; 5.4 s while a copy
// was running). The lines are handed to a worker thread instead, in order, one write at a time; what is left goes out when the program ends
// (exit, a crash, SIGTERM through quit(), and before execve). Past 4 MB waiting (a card that has stopped) new lines are dropped and counted,
// and the count is written as a line of its own once the card takes writes again. Only a SIGKILL loses what is still waiting.
const logFlush = (() => { const all = [];
  for (const [fd, st] of [[1, process.stdout], [2, process.stderr]]) { try { if (!fstatSync(fd).isFile()) continue; } catch { continue; }
    let q = [], size = 0, cur = null, at = 0, lost = 0;
    const next = () => { if (!cur) { if (!q.length) return; cur = Buffer.from(q.join('')); q = []; size = 0; at = 0; }
      fsWrite(fd, cur, at, cur.length - at, null, (e, n) => { if (!cur) return; at += n || 0; if (e || at >= cur.length) cur = null; next(); }); };
    st.write = (c, enc, cb) => { const t = typeof c === 'string' ? c : Buffer.from(c).toString(); if (size < 4e6) { if (lost) { q.push('[ultra-run] log: ' + lost + ' lines dropped while the card was slow\n'); lost = 0; } q.push(t); size += t.length; } else lost++; if (!cur && q.length === 1) setImmediate(() => { if (!cur) next(); });   // i18n-ok
      const f = typeof enc === 'function' ? enc : cb; if (f) setImmediate(f); return true; };
    all.push(() => { const b = q.join('') + (lost ? '[ultra-run] log: ' + lost + ' lines dropped while the card was slow\n' : ''); q = []; lost = 0; size = 0; if (b) try { writeSync(fd, b); } catch {} }); }   // i18n-ok
  const flush = () => { for (const f of all) f(); }; process.on('exit', flush); process.on('uncaughtExceptionMonitor', flush); return flush; })();
const log = (...a) => console.log('[ultra-run]', ...a);
const NODEMOD = process.getBuiltinModule('node:module'), execve = typeof process.execve === 'function' ? process.execve.bind(process) : null;   // (kept here: ultra_plain.mjs takes both from the game's code)

const require = createRequire(import.meta.url);
const native = require(path.join(HERE, 'out', process.arch === 'arm64' ? 'a64' : 'x64', 'ultra_native.node'));
// (FAST START, 16 Dec 2026: linkedom and its parsers as one file, vendor/linkedom.cjs from tools/bundle-linkedom.sh: 1.3 s to load on the
// Ultra instead of 2.7 s for the 200-odd files of node_modules/linkedom; the package is the fallback)
// (BOOT SPEED, 18 Dec 2026: started from the console's startup snapshot, home.sh --snapshot-blob, vendor/snapshot-entry.cjs, linkedom is
// already in the heap: globalThis.__r36linkedom)
const {parseHTML, NodeFilter} = globalThis.__r36linkedom || require(existsSync(path.join(HERE, 'vendor', 'linkedom.cjs')) ? path.join(HERE, 'vendor', 'linkedom.cjs') : 'linkedom');
const NC = require('@napi-rs/canvas');
// (a fonts/ folder beside the runtime is loaded first: a card install on another firmware may have no DejaVu Sans in the system; the Ultra has none there)
if (existsSync(path.join(HERE, 'fonts'))) try { NC.GlobalFonts.loadFontsFromDir(path.join(HERE, 'fonts')); } catch (e) { console.error('[ultra-run] fonts', e.message); }
// (the brand's own face, for the r36sgames.com mark on every screen: without it the mark fell back to DejaVu Sans and no longer matched the boot picture)
try { NC.GlobalFonts.registerFromPath(path.join(HERE, 'kit', 'shell', 'brand', 'space-700.woff2'), 'Space'); NC.GlobalFonts.registerFromPath(path.join(HERE, 'kit', 'shell', 'brand', 'space-400.ttf'), 'Space'); } catch (e) { console.error('[ultra-run] brand face', e.message); }
const {makeContext, setPixelSource, setSystemLayers, fixCalls, WebGL2RenderingContext, WebGLRenderingContext} = await import('./ultra_webgl2.mjs');
const {makeAudio} = await import('./ultra_audio.mjs');
const {makeIndexedDB} = await import('./ultra_store.mjs');
const leave = await import('./ultra_leave.mjs');

// ---- the screen ----
// (full screen, the window takes the panel's own size: 720x720 on the R36 Ultra, 640x480 on an R36S; --size is for windows and off-screen runs)
// the graphics thread: GL calls are handed to a second thread that owns the context and does the swap (--gfxthread=0|1, ULTRA_GFX_THREAD, or "gl": {"thread": false} in a game's settings)
const GFXTHREAD = (ARG.gfxthread ?? process.env.ULTRA_GFX_THREAD ?? (cfg.gl && cfg.gl.thread === false ? '0' : '1')) === '1';   /* (on unless switched off: measured on the console 11 Dec 2026, BLACKLINE 43 to 59 and DUSTLINE 34 to 42 frames a second unpaced) */
// (with it on, the driver's own second thread is switched off: measured the same or a little faster without it, and one core fewer is kept busy; ULTRA_KEEP_GLTHREAD=1 leaves the driver's setting alone)
if (GFXTHREAD && process.env.ULTRA_KEEP_GLTHREAD !== '1') process.env.mesa_glthread = 'false';
// under a Wayland compositor (the Ultra's sway: for_window [title="^ultra-run$"] fullscreen enable) the compositor makes the
// window full screen; asking SDL for it too made SDL leave full screen while closing, and sway showed the menu and the game
// side by side for a moment at every game's end (console proof 12 Dec 2026: SDL full screen = split, compositor = clean).
// ULTRA_SDL_FULLSCREEN=1 asks SDL again (a compositor without that rule).
const WM_FULL = process.env.SDL_VIDEODRIVER === 'wayland' && process.env.ULTRA_SDL_FULLSCREEN !== '1';
const [SW, SH] = String(ARG.size || cfg.size || '720x720').split('x').map(Number);
if (process.env.ULTRA_AFTER_PID || process.env.ULTRA_AFTER_GONE) aiSays('ready');
// FAST GAME START (0.3.7, 17 Dec 2026): the launcher (pack/launcher.mjs) starts a game's node while the menu is still closing, with
// ULTRA_AFTER_PID=<the menu's pid>. Everything above (node, the modules, linkedom, the canvas, the GL layer) loads meanwhile; the screen,
// the sound and the pad are taken only here, once that program has gone (15 s at most, then on anyway, as before the change).
// (ULTRA_AFTER_GONE=<file>, 24 Dec: the same wait inside the OS's game-fence.sh, where the menu's process cannot be seen: the file is made when it has gone)
if (process.env.ULTRA_AFTER_PID || process.env.ULTRA_AFTER_GONE) { const pid = +process.env.ULTRA_AFTER_PID || 2, told = process.env.ULTRA_AFTER_GONE, t0 = Date.now(); delete process.env.ULTRA_AFTER_PID; delete process.env.ULTRA_AFTER_GONE;
  const gone = () => { if (told) return existsSync(told); try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };
  while (pid > 1 && !gone() && Date.now() - t0 < 15e3) await new Promise(r => setTimeout(r, 4));
  log('fast start: loaded beside the closing menu, waited ' + (Date.now() - t0) + ' ms for it to go'); }   // i18n-ok
const [scrW, scrH, glRenderer, glVersion, glExt, scrHz] = native.open(SW, SH || SW, !ARG.offscreen && !ARG.window && !WM_FULL, GFXTHREAD); STEPS.push(nodeClock.now());
// (HAND: the link starts this as the next version of the person's AI's game, with the picture and the place the last one was left at. From the first moment of its window that picture stands on it, as it was, with the same line: ultra_stage.mjs, ultra_ai.mjs)
const HAND = cfg.home || ARG.devrun || (ARG.offscreen && !ARG.ai) ? null : (n => n && n.held === true ? n : null)(aiNext()); let STAGE = null, firstDraw = null, HELD = null;
const stageOf = async (o = {}) => STAGE || (STAGE = (await import('./ultra_stage.mjs')).makeStage({W: scrW, H: scrH, createCanvas: NC.createCanvas, words: k => WORDS(STAGEWORDS[k]), calm: () => { const S = globalThis.ultraSettings; return S && S.get ? S.get('access.motion') === false : !!o.calm; }, big: () => { const S = globalThis.ultraSettings; return S && S.textScale ? S.textScale() : o.big || 1; }}));
const STAGEWORDS = {ai: 'ai.name', yes: 'ai.yes', no: 'trust.no', play: 'ai.play'};
if (HAND) try { HELD = JSON.parse(readFileSync(path.join(AIDIR, 'held.json'), 'utf8')); const {startPixels} = await import('./ultra_start.mjs'), picture = startPixels(GAME, scrW, scrH, path.join(AIDIR, 'held.rgba')); if (picture) { if (HELD.lang) (await import('./lang/index.mjs')).setLanguage(HELD.lang); await stageOf(HELD); STAGE.take(HELD.stage); STAGE.stand(picture);
  firstDraw = (await import('./ultra_webgl2.mjs')).wordsFirst(native.gl, {w: scrW, h: scrH}); firstDraw.draw(STAGE.layers()); native.swap(); log('on screen: the picture that stood'); } } catch (e) { log('the picture that stood:', e.message); }
else if (!cfg.home && (!ARG.offscreen || process.env.ULTRA_START_FILE)) { const {showStart} = await import('./ultra_start.mjs'); showStart(native, scrW, scrH, GAME, log); }   /* (the loading card as the menu left it, for every game: the first thing on the new screen) */
const screen0 = {renderer: glRenderer, version: glVersion, extensions: glExt, w: scrW, h: scrH};
// THE SCREEN MUST BE THE PANEL (16 Dec 2026: an A/B logged "screen 1024x768" on the 720x720 Ultra panel: SDL had run off screen, the fps
// were not the console's). On a console (not --offscreen, not --window) the screen SDL gives must be the panel device.json names; if not,
// one plain SCREEN MISMATCH line says so (never a silent off-screen run). It does not stop the run until the Ultra proves what
// SDL reports there (16 Dec: the r2 and stock logs both say 1024x768 with Panfrost drawing; the panel offers only 720x720).
if (!ARG.offscreen && !ARG.window) { let panel = ''; try { panel = String(JSON.parse(readFileSync(process.env.ULTRA_PANEL_FILE || '/etc/r36/device.json', 'utf8')).screen || ''); } catch {}
  const m = /^(\d+)x(\d+)$/.exec(panel); if (m && (scrW !== +m[1] || scrH !== +m[2])) { console.log('[ultra-run] SCREEN MISMATCH: SDL gave ' + scrW + 'x' + scrH + ' (' + (process.env.SDL_VIDEODRIVER || 'no SDL_VIDEODRIVER') + '), the panel is ' + panel + ': the run goes on, its frame times are not those of the console'); globalThis.ultraScreenMismatch = true; } }
let hz = +(ARG.hz || 0) || (scrHz > 20 ? scrHz : 60);
log('screen', scrW + 'x' + scrH, hz + ' Hz', glRenderer, '|', glVersion);

// ---- the page the game expects: its own index.html, parsed, with no scripts run ----
const pageAt = f => readFileSync(path.join(AT, GAME, f), 'utf8');
let PAGE = cfg.page || 'index.html', rawHtml = pageAt(PAGE); STEPS.push(nodeClock.now()); log('start by steps, ms: ' + ['first line', 'parts loaded', 'screen open', 'first game file'].map((n, i) => n + ' ' + Math.round(STEPS[i])).join(', '));   // i18n-ok
// (a page that only sends the browser on, <meta http-equiv="refresh" content="0;url=game/index.html">: the page it names is the game's)
for (let n = 0; n < 3; n++) { const m = /<meta\b(?=[^>]*http-equiv=["']?refresh)[^>]*content=["']?\s*0?\s*;\s*url=['"]?([^"'>?#]+)/i.exec(rawHtml.replace(/<noscript[\s\S]*?<\/noscript>/gi, '')); if (!m || /^([a-z]+:|\/)/i.test(m[1])) break;
  const to = path.posix.join(path.posix.dirname(PAGE), decodeURIComponent(m[1].trim())); if (to.startsWith('..') || to === PAGE || !existsSync(path.join(AT, GAME, to))) break; log('the page sends on to', to); PAGE = to; rawHtml = pageAt(PAGE); }
const PAGEDIR = path.posix.dirname(PAGE) === '.' ? '' : path.posix.dirname(PAGE) + '/', BASE = 'http://ultra.local/' + GAME + '/' + PAGEDIR + QUERY, PAGEURL = pathToFileURL(path.join(AT, GAME, PAGE)).href;
// the page's scripts, run as a browser runs them once the page is set up (runPage, at the end of this file): classic files
// and classic inline scripts in page order, then deferred files and modules, module files and inline modules alike. The
// import map is honoured. A data block (<script type="application/..">) stays in the page for the game to read; a script
// element stays too, without its text, so a script can find itself (script[data-main], document.currentScript).
// Only the page's module FILES are run, as before 14 Dec 2026, when the page was written for the console's browser kiosk
// (it loads /ultra-shim.js: BLACKLINE and DUSTLINE, whose other scripts belong to that kiosk), when ultra-game.json names
// "entries" (those files and nothing else), or when it says "pageScripts": false ("pageScripts": true runs them all).
const SCRIPT_RE = /<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, attrOf = (a, k) => { const m = new RegExp('(?:^|\\s)' + k + '(?:\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))|(?=\\s|/|$))', 'i').exec(a); return m ? m[1] ?? m[2] ?? m[3] ?? '' : null; };
const pageScripts = []; for (const m of rawHtml.matchAll(SCRIPT_RE)) if (m[1] !== undefined) { const type = (attrOf(m[1], 'type') || '').trim().toLowerCase(), src = attrOf(m[1], 'src') || '';
  pageScripts.push({type, src, text: src ? '' : m[2], defer: attrOf(m[1], 'defer') !== null && !!src, skip: attrOf(m[1], 'nomodule') !== null, kind: type === 'module' ? 'module' : !type || /^(text|application)\/(x-)?(java|ecma)script$/.test(type) ? 'classic' : 'data'}); }
const importMap = {}; for (const sc of pageScripts) if (sc.type === 'importmap') try { Object.assign(importMap, JSON.parse(sc.text).imports || {}); } catch {}
const allScripts = cfg.pageScripts ?? !(cfg.entries || pageScripts.some(sc => /(^|\/)ultra-shim\.js/.test(sc.src)));
const entries = cfg.entries ? cfg.entries.map(src => ({kind: 'module', src})) : pageScripts.filter(sc => !sc.skip && (allScripts ? sc.kind !== 'data' && (sc.src || sc.text.trim()) : sc.type === 'module' && sc.src));
if (allScripts) entries.sort((a, b) => (a.kind === 'module' || a.defer) - (b.kind === 'module' || b.defer));   /* (a stable sort: page order is kept inside each half) */
const inlineModules = {}; for (const sc of entries) if (sc.kind === 'module' && !sc.src) inlineModules[sc.url = PAGEURL + '?inline=' + pageScripts.indexOf(sc)] = sc.text;
const LOADER = entries.some(sc => /(^|\/)shell\/ultra-load\.mjs(\?|$)/.test(sc.src || ''));   /* (27 Dec 2026: the page STARTS the shared loader, which then goes on with the menu's card. Its file alone, lying in the folder, says nothing: Hill 17 and Gulf had it and never started it, so the system kept its own card back and the screen stood still for 10 s) */
let scriptN = 0; const html = rawHtml.replace(SCRIPT_RE, (all, attrs) => attrs === undefined ? all : pageScripts[scriptN++].kind === 'data' && pageScripts[scriptN - 1].type !== 'importmap' ? all : '<script' + attrs + '></script>');
const dom = parseHTML(html), document = dom.document;
// (an element asked for by id is found once and kept: the page library walks the whole page for every getElementById,
// 12 to 34 millionths of a second on a desktop and 20 to 40 times that on a handheld's core, and a game that writes
// ten readouts a frame asks ten times a frame; the kept element is checked to still be in the page under that id)
const pageV = pageVersion(document);   /* (ultra_page.mjs, 19 Dec 2026: an id that is not on the page is not walked for again until an element joins it) */
{ const find = idFinder(document, pageV), qs = document.querySelector.bind(document);
  document.getElementById = find;
  document.querySelector = sel => /^#[\w-]+$/.test(sel) ? document.getElementById(sel.slice(1)) : qs(sel); }
const defineProp = Object.defineProperty;   /* (kept: an old library, Box2dWeb, puts its own in its place, which drops plain values) */
let readyState = 'loading', currentScript = null;   // (the page's, as a script asks document for them)
const G = globalThis, def = (k, v) => defineProp(G, k, {value: v, writable: true, configurable: true, enumerable: true});
if (process.env.ULTRA_WHOLE_UNZIP !== '0') def('DecompressionStream', WholeUnzip);   // (25 Dec: a squeezed file comes in one piece; node's own calls this thread for every 16 KB of it. ULTRA_WHOLE_UNZIP=0: node's own)   // i18n-ok
if (process.env.ULTRA_LOADLOG) G.__ultraLoadEv = (stage, done, of) => console.log('[ultra-load-e] ' + Math.round(process.uptime() * 1000) + ' ms ' + stage + ' ' + done + ' ' + of + (process.env.ULTRA_LOADLOG === 'x' ? ' ' + JSON.stringify(G.ultraLoader && G.ultraLoader.progress && G.ultraLoader.progress()) : ''));   // (tests only) every load event the bar counts
if (process.env.ULTRA_LOADLOG) G.__ultraLoadLog = (p, shown) => console.log('[ultra-load-p] ' + Math.round(process.uptime() * 1000) + ' ms ' + (100 * p).toFixed(1) + ' ' + (100 * shown).toFixed(1));   // (tests only) every change of the load bar: its work and what it shows
// STEP MODE (0.3.8, tests): --step=N plays N frames one after another as fast as they finish, each a whole refresh of game
// time on a clock of its own (performance.now and Date.now move one refresh a frame, from 0), Math.random from --seed (default 1),
// the GPU finished inside each frame, so the same scene gives the same pictures and its counters and CPU time per frame can be
// compared run to run. --stepshots=K keeps every K-th picture in --stepdir (default .). The pattern (a host stepping a game one
// frame at a time and reading each picture back) is jsgamelauncher's createHostSession (MIT); no code was copied.
const RNOW = performance.now.bind(performance), STEP = Math.max(0, +ARG.step || 0); let VT = 0;
if (STEP || ARG.seed) { let a = (+ARG.seed || 1) >>> 0; Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
if (STEP) { const D0 = Date.UTC(2026, 0, 1); performance.now = () => VT; Date.now = () => D0 + Math.round(VT); }
if (process.env.ULTRA_BT) G.__bt = name => console.log('[ultra-bt] ' + name + ' ' + Math.round(process.uptime() * 1000) + ' ms');   // (16 Dec, tests only) the game's load steps, timed from process start

// window events (keys, resize): a plain list, capture listeners first
const winL = new Map();
const addL = (type, fn, opt) => { if (typeof fn !== 'function') return; const l = winL.get(type) || (winL.set(type, []), winL.get(type)), cap = opt === true || !!(opt && opt.capture); if (!l.some(x => x.fn === fn && x.cap === cap)) { l.push({fn, cap, once: !!(opt && opt.once)}); l.sort((a, b) => b.cap - a.cap); } };
const remL = (type, fn) => { const l = winL.get(type); if (l) { const i = l.findIndex(x => x.fn === fn); if (i >= 0) l.splice(i, 1); } };
const fire = e => { const l = winL.get(e.type); if (l) for (const x of [...l]) { if (x.once) remL(e.type, x.fn); try { x.fn.call(G, e); } catch (err) { fault(err); } if (e._stop) break; } const h = G['on' + e.type]; if (typeof h === 'function' && !e._stop) h.call(G, e); return !e.defaultPrevented; };
// (it extends the engine's own Event so the engine's own parts, such as its WebSocket, accept the events they make with
// the page's Event; the fields a page sets or reads are plain properties of each event)
const NativeEvent = globalThis.Event;
class UEvent extends NativeEvent { constructor(type, init = {}) { super(type, init); const own = {type, ...init, defaultPrevented: false, _stop: false, target: init.target || G, currentTarget: G, eventPhase: 0, _path: [], timeStamp: performance.now()};   /* (eventPhase and _path: the page library writes them when a page dispatches an event on an element) */
    for (const k in own) defineProp(this, k, {value: own[k], writable: true, configurable: true, enumerable: true}); }
  preventDefault() { this.defaultPrevented = true; } stopPropagation() { this._halt = true; } stopImmediatePropagation() { this._stop = true; } }
for (const k of ['target', 'currentTarget', 'eventPhase']) defineProp(UEvent.prototype, k, {value: k === 'eventPhase' ? 0 : null, writable: true, configurable: true});   /* (the page library deletes these after each element an event reaches, and writes them again for the next) */
const KEYCODE = {Backspace: 8, Tab: 9, Enter: 13, Escape: 27, ' ': 32, PageUp: 33, PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40};   // (what older games read instead of key)
class KeyboardEvent extends UEvent { constructor(type, init = {}) { const n = init.keyCode || KEYCODE[init.key] || (String(init.key || '').length === 1 ? init.key.toUpperCase().charCodeAt(0) : 0); super(type, {key: '', code: '', keyCode: n, which: n, repeat: false, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...init}); } }
let faults = 0; const faultList = [];
function fault(err) { faults++; const m = String(err && (err.stack || err.message) || err); if (faultList.length < 20) faultList.push(m); console.error('[ultra-run] FAULT', m.slice(0, 1200)); }
process.on('uncaughtException', fault); process.on('unhandledRejection', e => { if (!(e && e.__ultraRefusal)) fault(e); });
let playAt = 0;   // when the game was first being played (the settings file says how to tell)

// local storage, kept in a file between runs (garage setup, chosen car)
const storeFile = path.join(STATE, 'localStorage.json');
// (a change is written half a second later, whole, to a new file that then takes the old one's place; and at once when
// the program ends or the page reloads: 11 Dec 2026, a car chosen in BLACKLINE's garage was lost because the game reloads
// its page 60 ms after saving and the delayed write never ran)
const stores = []; let saveBad = !PLACE.saves, wroteSave = false;   /* (saveBad: the last write did not reach the card, so nobody is told "Saved") */   /* (wroteSave: this run saved something, so the menu can say "Saved") */
// (20 Dec 2026: written by ultra_saves.mjs. Half a second after a change it goes to the card off the game's thread, and is told to stay there; the one before is kept; one that cannot be read is put aside, never written over in silence)
const saveLog = (...a) => console.error('[ultra-run]', ...a), saveMs = [];
const mkStore = (file, first) => { let d = first || {}, t = 0, dirty = false, W = null; if (file) { const r = readSave(file, {log: saveLog}); if (r.from !== 'none') d = r.data; const mk = (f, ok) => saveWriter(f, () => { dirty = false; return JSON.stringify(d); }, {ok, log: m => { dirty = true; saveBad = true; saveLog(m); if (LOCKED(m) || FULL(m)) { cardFull = !LOCKED(m);
    // (the kernel locked the drive in the middle of play: from here on this game saves on the system drive, beginning with what it holds now)
    const to = LOCKED(m) && f === file ? aside(path.dirname(file), {log: saveLog}) : ''; if (to) { ASIDE = true; W = mk(path.join(to, path.basename(file)), existsSync(path.join(to, path.basename(file)))); queueMicrotask(() => W.now()); } noSave.cannot(); } }, wrote: ms => { wroteSave = true; saveBad = !PLACE.saves; if (ms) saveMs.push(Math.round(ms)); }}); W = mk(file, r.ok); }
  const flush = () => { if (t) { clearTimeout(t); t = 0; } if (W && (dirty || W.busy)) W.now(); };   // (at once: the end of a game, the menu, power off)
  const save = () => { dirty = true; if (W && !t) t = setTimeout(() => { t = 0; W.soon(); }, 500); };
  const st = {getItem: k => k in d ? d[k] : null, setItem: (k, v) => { v = String(v); if (d[k] === v) return; d[k] = v; save(); }, removeItem: k => { if (k in d) { delete d[k]; save(); } }, clear: () => { d = {}; save(); }, key: i => Object.keys(d)[i] ?? null, get length() { return Object.keys(d).length; }};
  stores.push({flush, all: () => d}); return st; };
const STORE_BASE = 'http://127.0.0.1:' + +(ARG.storeport || process.env.ULTRA_STORE_PORT || 8083);   /* (the store client; the page gets it as window.ultraStore) */
// sessionStorage lives as long as the page does, a reload included: it is handed to the next start in a file that start removes
const sessionFile = path.join(STATE, 'sessionStorage.json');
let sessionFirst = null; if (existsSync(sessionFile)) { if (ARG.reloaded) try { sessionFirst = JSON.parse(readFileSync(sessionFile, 'utf8')); } catch {} try { unlinkSync(sessionFile); } catch {} }
const sessionApi = mkStore(null, sessionFirst), sessionStore = stores[stores.length - 1];
const saveNow = () => { for (const st of stores) st.flush(); return !saveBad; };   // (what is waiting to be saved, on the card now: ultra_system.mjs powerScreen)

let WD = null;   /* (the frame watchdog, ultra_watchdog.mjs, started below with the frame loop) */
let CLOCK = null;   /* (the game's own clock and timers: ultra_gameclock.mjs, made as its page starts) */
let quitting = false, asked = false, lastKept = false;   /* (asked: the player left with the console's back-to-menu buttons, which is never a failure) */
// THE GAME IS TOLD THAT IT CLOSES, as a page is by a browser: many games save on exactly that, and lost up to a minute of play (26 Dec 2026). What fails in there is the game's own and is not a crash of it.
// What it still does by itself has LEAVE_MS; the menu tells no game, and one that is not playing yet has nothing to save.
const LEAVE_MS = 150; let away = false; const isGame = !cfg.home && !cfg.settingsApp && !cfg.storeApp;
const bye = () => { if (away || !playAt || !isGame) return false; away = true; if (CLOCK) CLOCK.leave();   /* (before it is told: what it sets now is waited for, what ran before is not) */ const was = faults, tell = f => { try { f(); } catch (e) { log('while closing:', String(e && e.message || e)); } };
  tell(() => fire(new UEvent('beforeunload'))); tell(() => document.dispatchEvent(new UEvent('visibilitychange', {target: document}))); tell(() => fire(new UEvent('visibilitychange', {target: document}))); tell(() => fire(new UEvent('pagehide'))); faults = was; return true; };
const stay = () => { if (!away || quitting) return; away = false; try { document.dispatchEvent(new UEvent('visibilitychange', {target: document})); fire(new UEvent('pageshow')); } catch (e) { fault(e); } };   /* (it did not close after all) */
const quit = (code = 0) => { if (quitting) return; quitting = true; for (const st of stores) st.flush();   /* (the save first: what comes after takes time) */ if (bye()) { for (const st of stores) st.flush(); const t0 = RNOW();   /* (the wall clock: in step mode the other one stands still from here on, and the run never ended. 29 Dec 2026) */ let said = false; const go = () => { const w = RNOW() - t0; if (w < LEAVE_MS || w < SAVE_MS && stillSaving()) { if (w > 500 && !said) { said = true; log('leaving: it is still saving'); try { host.system.toast(globalThis.ultraT('sys.saving'), null, SAVE_MS); if (gl && gl.__hasCopy()) present(); } catch {} } return void setTimeout(go, 40); } if (said) log('leaving: saved after ' + Math.round(w) + ' ms'); leaveNow(code); }; go(); } else leaveNow(code); };
// WHAT IT IS STILL WRITING IS FINISHED (26 Dec 2026): Blackline packs ten minutes of driving when it is left. Its bites of work, a save that waits for a timer, the game's own database: Quit waits for them, ten seconds at most
const SAVE_MS = 10000, stillSaving = () => { try { return !!(CLOCK && CLOCK.busy()) || !!(G.indexedDB && G.indexedDB.busy && G.indexedDB.busy()); } catch { return false; } };
const leaveNow = code => { for (const st of stores) st.flush(); if (WD) WD.off(); if (saveMs.length) log('saves', JSON.stringify({writes: saveMs.length, longestMs: Math.max(...saveMs)})); log('pictures', JSON.stringify({...PICS.stats, ahead: PICS.ahead()}));   /* (how its pictures went: kept as files until sent, let go, read again, and bytes unpacked and never sent) */
  if (!cfg.home && !ARG.offscreen && !code) try { lastKept = leave.keepLast(gl, native, scrW, scrH, GAME); } catch (e) { log('last picture:', e.message); }   /* (ultra_leave.mjs: what the menu shrinks into the tile) */
  finish(code); };
// location.reload(): the game starts again from its saved settings, as a page does. The program is replaced in place (same
// process id, same log), so whatever started it still owns it. Test options that press keys are not repeated
// (--rekeys and --reauto name what the next start gets instead). Where the engine cannot do this the program ends with code 3.
const keepAll = () => { for (const f of [() => host.settings.flush(), () => LATER.atExit(), () => host.endFilm && host.endFilm()]) try { f(); } catch {} };   /* (the program is replaced, not ended: what is still on its way to the card is written first. Each may not be there yet) */
const reload = () => { if (quitting) return; const n = (+ARG.reloaded || 0) + 1;
  if (!execve || (n > 4 && performance.now() < 3000)) return quit(3);
  quitting = true; log('the page asked to reload: starting again (' + n + ')');
  for (const st of stores) st.flush();
  try { writeFileSync(sessionFile, JSON.stringify(sessionStore.all())); } catch {}
  try { native.aClose(); native.close(); } catch {}
  const args = process.argv.slice(1).filter(a => !/^--(prekeys|autostart|keys|reloaded|rekeys|reauto)(=|$)/.test(a));
  if (ARG.rekeys) args.push('--prekeys=' + ARG.rekeys); if (ARG.reauto) args.push('--autostart=' + ARG.reauto); args.push('--reloaded=' + n);
  if (ARG.keys) args.push('--keys=' + ((keysLeft ?? ARG.keys) || 'wait:0.1'));
  keepAll(); logFlush(); try { execve(process.execPath, [process.execPath, ...process.execArgv, ...args], process.env); } catch (e) { console.error('[ultra-run] could not start again', e); process.exit(3); } };   // i18n-ok
// launchGame(game, query): another game in the same program, as reload() does (same process id, so the launcher still owns it).
// The Play together lobby uses it to start the room's game on every console (ultra_net.mjs, ultraNet.go).
const launchGame = (game, query = '') => { if (quitting) return; game = String(game).replace(/[^\w.-]/g, '');
  // (a console that puts a fence round its games: only the launcher can, so it is asked to start this one, and it ends this program as for any start)
  if (process.env.ULTRA_LAUNCHER_STARTS === '1' && game && ARG.server) { log('asking the launcher to start', game); return void nodeFetch(ARG.server + '/start?game=' + encodeURIComponent(game) + '&q=' + encodeURIComponent(query)).then(r => r.json()).then(j => { if (!j.ok) { log('the launcher did not start', game, j.why || ''); quit(98); } }).catch(() => quit(3)); }
  if (!execve || !game) return quit(3);
  quitting = true; log('starting', game, 'in this program');
  for (const st of stores) st.flush();
  try { native.aClose(); native.close(); } catch {}
  const args = process.argv.slice(1).filter(a => !/^--(prekeys|autostart|keys|reloaded|rekeys|reauto|query|net[a-z]*)(=|$)/.test(a));
  const at = args.indexOf(POS[0]); args.splice(at < 0 ? 1 : at, 1, game); args.push('--query=' + query);
  const si = args.findIndex(a => a.startsWith('--state=')); if (si >= 0) args[si] = '--state=' + path.join(path.dirname(path.resolve(ARG.state)), game);   /* (tests: the game's own state folder beside the lobby's) */
  if (ARG.netkeys) args.push('--prekeys=' + ARG.netkeys);
  keepAll(); logFlush(); try { execve(process.execPath, [process.execPath, ...process.execArgv, ...args], process.env); } catch (e) { console.error('[ultra-run] could not start', game, e); process.exit(3); } };   // i18n-ok
const location = {search: QUERY, pathname: '/' + GAME + '/' + PAGEDIR, hash: '', origin: 'http://ultra.local', protocol: 'http:', host: 'ultra.local', hostname: 'ultra.local',
  get href() { return BASE; }, set href(v) { log('leaving for', v); quit(0); }, reload: () => reload(), replace: () => quit(0), assign: () => quit(0), toString: () => BASE};

// ---- pictures and 2D canvases (Skia through @napi-rs/canvas) ----
const fileOf = u => { const url = new URL(u, BASE); if (url.protocol === 'file:') return fileURLToPath(url); return path.join(SITE, decodeURIComponent(url.pathname)); };
// first-picture hold: files the game is still reading (pictures, models, baked light) are counted, and the first picture is
// not shown until none has been in flight for 150 ms (at most 10 s from start). A game that draws before its textures have
// arrived shows black surfaces on the console for 1-5 s (strike's buildings, DUSTLINE's terrain, 12 Dec 2026); this keeps
// the kiosk menu up instead, for every game. ULTRA_FIRST_HOLD=0 switches it off.
let loadsOut = 0, loadsEnd = 0, card = null;   /* (card: the loading card, ultra_progress.mjs) */ const HOLD = process.env.ULTRA_FIRST_HOLD !== '0';
const VISUAL = /\.(jpe?g|png|webp|gif|ktx2?|basis|glb|gltf|bin|hdr|exr|dds)(\?|$)|^data:image|^blob:/i;   /* (pictures and models only: sounds and data never hold the screen) */
const tracked = (p, name = '') => { if (!VISUAL.test(String(name))) return p; loadsOut++; const done = () => { loadsOut--; loadsEnd = performance.now(); }; p.then(done, done); return p; };
const holdFirst = () => HOLD && performance.now() < 10000 && (loadsOut > 0 || performance.now() - loadsEnd < 150);
// the same hold for every new scene (a race, a level, a map loaded from a menu): while a burst of files is in flight the last
// picture stays on screen and the game's frames keep running unseen, so its textures arrive and its new shaders compile before
// anything is shown (DUSTLINE's terrain was black for 3 s at every race start on the console, 12 Dec). Never more than 4 s
// without a new picture, so a game that streams files all the time is never held for long (the watch's frozen rule is 5 s).
let lastShownAt = 0;
const holdScene = () => HOLD && (loadsOut > 0 || performance.now() - loadsEnd < 150) && performance.now() - lastShownAt < 4000;
// (a new game is played while the rest of it is still arriving, ultra_coming.mjs; null for a game that is whole)
const COMING = GAME.startsWith('_') ? null : (await import('./ultra_coming.mjs')).coming(path.join(AT, GAME), GAME, {log, ...(BIG ? {there: f => BIG.covers(f) ? BIG.here(f) : existsSync(f)} : {})});
const bytesOf = u => { if (card && !card.done) card.file(); return tracked(bytesOf0(u), u); };
const bytesOf0 = async u => { u = String(u); if (u.startsWith('data:')) { const i = u.indexOf(','); return /;base64/.test(u.slice(0, i)) ? Buffer.from(u.slice(i + 1), 'base64') : Buffer.from(decodeURIComponent(u.slice(i + 1))); }
  if (u.startsWith('blob:')) { const b = resolveObjectURL(u); if (!b) throw new Error('no such blob'); return Buffer.from(await b.arrayBuffer()); }
  const f = fileOf(u); if (COMING) await COMING(f); return readFile(f).catch(atRoot(u)); };
// (a page in a subfolder reads its files from there, as a browser does; a game fitted to this runtime before 14 Dec 2026 asked
// from the game's own folder, so a file that is not beside the page is looked for there too; and so
// is one asked for from the top of the site, /ball.png, by a game written to have a site of its own)
const atRoot = u => async e => { if ((!PAGEDIR && u[0] !== '/') || /^([a-z]+:|\/\/)/i.test(u)) throw e; return readFile(path.join(AT, GAME, decodeURIComponent(u.split(/[?#]/)[0]))).catch(() => { throw e; }); };
// (20 Dec 2026, 0.3.10: the page's Image is ultra_pictures.mjs now. Only in games: the Store draws its covers on a 2D page, where a picture unpacked late is unpacked as it is first seen)
const ISAPP = !cfg.home && !cfg.settingsApp && !cfg.storeApp, ISGAME = ISAPP && !GAME.startsWith('_') && !['connect', 'together', 'studio'].includes(GAME), LATEPICS = ISGAME && process.env.ULTRA_PICTURES_LATE === '1', LETGO = ISGAME && process.env.ULTRA_LETGO !== '0';
const PICS = makePictures({NC, bytesOf, again: u => { if (/^(blob|data):/.test(u)) throw new Error('no bytes kept'); try { return readFileSync(fileOf(u)); } catch (e) { return readFileSync(path.join(AT, GAME, decodeURIComponent(u.split(/[?#]/)[0]))); } }, log, fault, late: LATEPICS, letGo: LETGO}), UImage = PICS.Image;
const backOf = PICS.back;
// A GAME MADE BEFORE 28 DEC 2026 NAMES THE BUTTONS BY THEIR OLD LETTERS (ultra_oldwords.mjs): on its own canvases the words are changed as they are written. What this program draws over a game asks face() itself and is left alone.
// ULTRA_OLDWORDS=0 switches the whole exchange off, the controls picture of an old game with it: every letter is drawn as the game wrote it.
const OLD = await (async () => { if (!ISGAME || process.env.ULTRA_OLDWORDS === '0') return null; const M = await import('./ultra_oldwords.mjs'), dir = path.join(AT, GAME); if (M.saysItself(f => readFileSync(path.join(dir, f), 'utf8'))) return null; let o = {}; try { o = JSON.parse(readFileSync(new URL('./oldwords.json', import.meta.url), 'utf8'))[GAME] || {}; } catch {}
  const its = ['/' + GAME + '/']; try { its.push(realpathSync(dir).replace(/\\/g, '/') + '/'); } catch {}
  const drawnBy = () => { for (const l of String(new Error().stack).split('\n').slice(3)) if (its.some(d => l.includes(d)) && !/\/ultra-run\/(?:ultra[-_][\w-]+)\.mjs/.test(l)) return l; return ''; }; o = {...o, by: drawnBy};
  if (process.env.ULTRA_WORDS_LOG) { const had = new Set(), count = {texts: 0, shapes: 0}; setInterval(() => { log('words-count', count.texts + ' texts ' + count.shapes + ' shapes in 5 s'); count.texts = count.shapes = 0; }, 5000).unref?.(); o = {...o, count, seen: (t, n) => { const k = t + '\u0001' + n; if (had.has(k) || !/(^|[^\p{L}\p{N}])[ABXY]($|[^\p{L}\p{N}'’])/u.test(t)) return; had.add(k); log('words', JSON.stringify([t, n, (/\/([\w./-]+\.m?js)/.exec(drawnBy().split('/' + GAME).pop()) || [])[1] || ''])); }}; }   /* (for a check: every text that holds such a letter, before and after) */
  return {o, dress: M.dress, text: M.oldWords(b => (G.ultraPad && G.ultraPad.faces || {})[b] || b, o)}; })();
const fromGame = () => { for (const l of String(new Error().stack).split('\n').slice(1)) { if (/ultra-run\.mjs|node_modules|node:/.test(l) && !l.includes('/' + GAME + '/')) continue; return l.includes('/' + GAME + '/') || !l.includes(HERE); } return true; };
const wrap2d = (ctx, el) => { Object.defineProperty(ctx, 'canvas', {value: el, configurable: true, enumerable: true});   /* (the page's canvas, as in a browser: a texture made from ctx.canvas was handed Skia's own canvas and the graphics call crashed, GLASSWAKE 14 Dec 2026) */   // i18n-ok
  const di = ctx.drawImage.bind(ctx); ctx.drawImage = (s, ...r) => { el.__dirty = true; return di(backOf(s), ...r); }; const cp = ctx.createPattern.bind(ctx); ctx.createPattern = (s, r) => cp(backOf(s), r);
  for (const k of ['fillRect', 'clearRect', 'strokeRect', 'fill', 'stroke', 'fillText', 'strokeText', 'putImageData']) { const f = ctx[k].bind(ctx); ctx[k] = (...a) => { el.__dirty = true; return f(...a); }; }   /* (a layer is sent to the chip again only after something was drawn on it) */
  if (OLD && fromGame()) OLD.dress(ctx, OLD.text, OLD.o);
  return ctx; };
setPixelSource((...a) => PICS.source(...a));

// ---- page elements: what the game asks of them beyond what linkedom gives ----
const ElP = dom.Element.prototype, CvP = Object.getPrototypeOf(document.createElement('canvas')), InP = Object.getPrototypeOf(document.createElement('input'));
// Sizes: there is no layout here, so an element is as wide and high as its own style says (px, %, vw, vh), else as its
// parent (the page itself is the screen); a hidden one is 0. A canvas is its set size. Before 11 Dec 2026 every element read
// 0 and games fell back to their own guess (320x240).
const lenOf = (el, k) => { const v = el.style && el.style[k]; if (!v) return null; const m = /^\s*(-?[\d.]+)\s*(px|%|vw|vh)?\s*$/.exec(String(v)); if (!m) return null; const n = +m[1];
  return m[2] === '%' ? n / 100 * sizeOf(el.parentElement, k) : m[2] === 'vw' ? n / 100 * scrW : m[2] === 'vh' ? n / 100 * scrH : n; };
const shown = el => { for (let e = el; e && e.nodeType === 1; e = e.parentElement) if (e.hidden || (e.style && e.style.display === 'none')) return false; return true; };
const sizeOf = (el, k) => { if (!el || el.nodeType !== 1) return k === 'width' ? scrW : scrH; if (el.localName === 'canvas') return k === 'width' ? el.width : el.height;
  const v = lenOf(el, k); if (v !== null) return Math.max(0, v); return sizeOf(el.parentElement, k); };
const rectOf = el => { if (!shown(el)) return {left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0};
  const w = sizeOf(el, 'width'), h = sizeOf(el, 'height'), x = el.localName === 'canvas' ? 0 : +(lenOf(el, 'left') || 0), y = el.localName === 'canvas' ? 0 : +(lenOf(el, 'top') || 0);
  return {left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, x, y, toJSON() { return this; }}; };
Object.assign(ElP, {getBoundingClientRect() { return rectOf(this); }, getClientRects() { return shown(this) ? [rectOf(this)] : []; }, scrollIntoView() {}, focus() {}, blur() {}, setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => false,
  requestFullscreen: () => Promise.resolve(), animate: () => ({cancel() {}, finished: Promise.resolve(), onfinish: null}), scrollTo() {}});
for (const k of ['offsetWidth', 'clientWidth', 'scrollWidth']) Object.defineProperty(ElP, k, {get() { return shown(this) ? Math.round(sizeOf(this, 'width')) : 0; }, configurable: true});
for (const k of ['offsetHeight', 'clientHeight', 'scrollHeight']) Object.defineProperty(ElP, k, {get() { return shown(this) ? Math.round(sizeOf(this, 'height')) : 0; }, configurable: true});
for (const [k, s] of [['offsetLeft', 'left'], ['offsetTop', 'top']]) Object.defineProperty(ElP, k, {get() { return Math.round(+(lenOf(this, s) || 0)); }, configurable: true});
Object.defineProperty(ElP, 'offsetParent', {get() { for (let e = this; e && e.nodeType === 1; e = e.parentElement) if (e.hidden) return null; return document.body; }, configurable: true});
{ const d = Object.getOwnPropertyDescriptor(ElP, 'innerText'); Object.defineProperty(ElP, 'innerText', {get: d && d.get || function () { return this.textContent; }, set(v) { this.textContent = v; }, configurable: true}); }   /* (the page library can read it but not write it) */
/* (linkedom itself calls an element's on-event property, e.g. the game's button.onclick, when an event is dispatched) */
let glCanvas = null, gl = null;
Object.defineProperties(CvP, {
  width: {get() { return this.__w ?? (+this.getAttribute('width') || 300); }, set(v) { v = Math.max(1, v | 0); if (v === this.width && this.__w !== undefined) return; this.__w = v; if (this.__c) this.__c.width = v; this.__dirty = true; if (this.__gl) this.__gl.__resize(); }, configurable: true},
  height: {get() { return this.__h ?? (+this.getAttribute('height') || 150); }, set(v) { v = Math.max(1, v | 0); if (v === this.height && this.__h !== undefined) return; this.__h = v; if (this.__c) this.__c.height = v; this.__dirty = true; if (this.__gl) this.__gl.__resize(); }, configurable: true},
  clientWidth: {get() { return this.width; }, configurable: true}, clientHeight: {get() { return this.height; }, configurable: true}});
CvP.__back = function () { if (!this.__c) this.__c = NC.createCanvas(this.width, this.height); return this.__c; };
CvP.getContext = function (type, attrs) {
  if (type === '2d') return this.__2d || (this.__2d = wrap2d(this.__back().getContext('2d'), this));
  // (WebGL 1, for older games: the same chip calls, which read GLSL 1 shaders too. A game that already draws asks for it only to look what is there)
  const one = type === 'webgl' || type === 'experimental-webgl'; if (one && gl && gl.canvas !== this) return null;
  if (one || type === 'webgl2') { if (this.__gl && this.__one !== one) return null; this.__one = one; if (!this.__gl) { this.__gl = gl = makeContext(native, this, attrs || {}, screen0, one); if (+process.env.ULTRA_LONGLOG) traceGl(gl); watchBuilds(gl); fixCalls(gl); glCanvas = this; } return this.__gl; }
  return null; };
CvP.toDataURL = function (...a) { return this.__back().toDataURL(...a); };
CvP.transferControlToOffscreen = undefined;
for (const k of ['value', 'min', 'max', 'step']) Object.defineProperty(InP, k, {get() { const v = this['__' + k]; return v !== undefined ? v : (this.getAttribute(k) ?? ''); }, set(v) { this['__' + k] = String(v); }, configurable: true});
Object.defineProperty(InP, 'valueAsNumber', {get() { return +this.value; }, set(v) { this.value = v; }, configurable: true});
InP.stepUp = function (n = 1) { const s = +this.step || 1, mx = this.max === '' ? Infinity : +this.max; this.value = Math.min(mx, +(+this.value + s * n).toFixed(6)); };
InP.stepDown = function (n = 1) { const s = +this.step || 1, mn = this.min === '' ? -Infinity : +this.min; this.value = Math.max(mn, +(+this.value - s * n).toFixed(6)); };
// A script the game adds to its page itself (map tiles and data files written as scripts, SLIPSTREAM): once its file is read
// and it is in the page it is run, then its load event fires; a file that is not there, or on another server, fires error.
const runClassic = (code, el, filename) => { const was = currentScript; currentScript = el; try { vm.runInThisContext(code, {filename, importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER}); } finally { currentScript = was; } };
const liveScript = el => { defineProp(el, 'src', {configurable: true, enumerable: true, get: () => el.getAttribute('src') || '', set: v => { el.setAttribute('src', v); if (!el.__src) { el.__src = true; run(); } }});
  const run = async () => { let ok = false; try { const code = String(await bytesOf(el.src)); for (let i = 0; !el.isConnected; i++) { if (i > 600) return; await new Promise(res => setTimeout(res, 100)); }
      if (el.type === 'module') await import(pathToFileURL(fileOf(el.src)).href); else try { runClassic(code, el, new URL(el.src, PAGEURL).href); } catch (e) { fault(e); } ok = true; }
    catch (e) { log('a script the game added could not be loaded:', el.src, String(e && e.message || e)); }   // i18n-ok
    el.dispatchEvent(new UEvent(ok ? 'load' : 'error', {target: el})); };
  return el; };
{ const ce = document.createElement.bind(document); document.createElement = (tag, ...r) => String(tag).toLowerCase() === 'img' ? new UImage() : String(tag).toLowerCase() === 'script' ? liveScript(ce(tag, ...r)) : ce(tag, ...r); document.createElementNS = (ns, tag) => document.createElement(tag); }
const defDoc = (k, v) => { try { Object.defineProperty(document, k, typeof v === 'function' && v.length === 0 && k !== 'exitFullscreen' ? {get: v, configurable: true} : {value: v, configurable: true, writable: true}); } catch {} };
defDoc('styleSheets', () => []); defDoc('hidden', () => away); defDoc('visibilityState', () => away ? 'hidden' : 'visible'); defDoc('fullscreenElement', () => null); defDoc('webkitFullscreenElement', () => null);
defDoc('readyState', () => readyState); defDoc('currentScript', () => currentScript); defDoc('hasFocus', (_doc) => true);
// (pointer lock: there is no mouse to hold, so it answers as the standard says a refused one does: pointerlockerror on the
// document and a promise that is rejected. The refusal is the runtime's own, so a game that never looks at it has no fault)
defDoc('pointerLockElement', () => null); defDoc('exitPointerLock', (_doc) => undefined);
ElP.requestPointerLock = function () { const e = new Error('no mouse on this console'); e.name = 'NotSupportedError'; e.__ultraRefusal = true; setTimeout(() => document.dispatchEvent(new UEvent('pointerlockerror', {target: document})), 0); const p = Promise.reject(e); p.catch(() => {}); return p; };   // i18n-ok
defDoc('activeElement', () => document.body); defDoc('exitFullscreen', () => Promise.resolve()); defDoc('fonts', () => ({ready: Promise.resolve(), load: () => Promise.resolve([])}));

// ---- files: the game's fetches are read from its own folder; the console's game server answers /status and takes /beacon ----
const TYPES = {'.json': 'application/json', '.mjs': 'text/javascript', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.wav': 'audio/wav', '.webp': 'image/webp', '.png': 'image/png', '.html': 'text/html'};
const SERVER = ARG.server || '';
const nodeFetch = G.fetch, NodeRequest = G.Request;
const serverGet = p => new Promise(res => { if (!SERVER) return res(null); const rq = http.get(SERVER + p, {timeout: 1500}, r => { const b = []; r.on('data', d => b.push(d)); r.on('end', () => res(Buffer.concat(b))); }); rq.on('error', () => res(null)); rq.on('timeout', () => { rq.destroy(); res(null); }); });
// THIS CONSOLE'S OWN SERVICES (a GET to 127.0.0.1 or localhost: the launcher's /menu, the store client's /store/state) go by node:http.
// fetch's first request sets up its connection pool on the caller's thread: 17 ms of the home's list on a PC, a few tenths of a second
// on the console's chip, before the menu's first picture (0.3.6). Anything else, a body, a Request object: fetch, as before.
const NOBODY = new Set([101, 204, 205, 304]);
const localGet = (url, init) => new Promise((res, rej) => { let h = {}; try { h = init && init.headers ? Object.fromEntries(new Headers(init.headers)) : {}; } catch {}
  const rq = http.get(url, {headers: h, signal: init && init.signal || undefined}, r => { const b = []; r.on('data', d => b.push(d)); r.on('error', e => rej(new TypeError('fetch failed', {cause: e})));
    r.on('end', () => { try { res(new Response(NOBODY.has(r.statusCode) ? null : Buffer.concat(b), {status: r.statusCode, statusText: r.statusMessage || '', headers: Object.entries(r.headers).filter(([, v]) => typeof v === 'string')})); } catch (e) { rej(e); } }); });
  rq.on('error', e => rej(e && e.name === 'AbortError' ? e : new TypeError('fetch failed', {cause: e}))); });
// (step 3 of the fence, off unless the launcher asks: the account is not in a fenced game's program, the store service answers for it. ultra_door_client.mjs)
const DOOR = process.env.ULTRA_GAME_DOOR && !cfg.home && !cfg.settingsApp && !cfg.storeApp ? await import('./ultra_door_client.mjs').then(m => ({base: m.BASE, ...m.doorApis(m.makeDoor(process.env.ULTRA_GAME_DOOR))})) : null;
if (DOOR) { PROFILES.inAGame(); await import('./ultra_play.mjs').then(m => m.askOutside(DOOR.tell)); }
const ORDERS = DOOR && process.env.ULTRA_GAME_ORDERS ? await import('./ultra_door_client.mjs').then(m => m.makeOrders(process.env.ULTRA_GAME_ORDERS)) : null;   // (volume, brightness, the screen off and on, sleep: the launcher turns them)
const isLocalGet = (input, url, init) => (typeof input === 'string' || input instanceof URL) && url.protocol === 'http:' && /^(127\.0\.0\.1|localhost)$/.test(url.hostname)
  && (!init || ((!init.method || /^get$/i.test(init.method)) && init.body == null));
// A MODULE'S OWN ADDRESS (25 Dec 2026, Gulf had no sound on a console): fetch(new URL('assets/x.ogg', import.meta.url)) is a web address on the site and a file: address here, which no fetch opens. One that lies inside this game's own folder,
// links and ".." followed, is that file of the game and is read as any other; every other file: address stays refused
const GAMEDIRS = (() => { const g = path.join(AT, GAME), l = [g]; try { const r = realpathSync(g); if (r !== g) l.push(r); } catch {} return l; })(), within = (d, f) => f.startsWith(d + path.sep);
const ownFile = u => { let f, real; try { f = path.resolve(fileURLToPath(new URL(u))); } catch { return null; } try { real = realpathSync(f); } catch { real = f; } const d = GAMEDIRS.find(d => within(d, f)); return d && GAMEDIRS.some(d => within(d, real)) ? '/' + GAME + '/' + path.relative(d, f).split(path.sep).map(encodeURIComponent).join('/') : null; };
const ufetch = async (input, init) => {
  let u = typeof input === 'string' ? input : input && input.url ? input.url : String(input);
  if (/^file:/i.test(u)) { const p = ownFile(u); if (!p) { if (!missingSaid.has(u)) { missingSaid.add(u); log('not this game\'s file:', u); } throw new TypeError('fetch failed'); } u = input = p; }   // i18n-ok
  if (u.startsWith('blob:') || u.startsWith('data:')) return new Response(await bytesOf(u));
  if (DOOR && u.startsWith(DOOR.base + '/')) return DOOR.fetch(u, init);
  const url = new URL(u, BASE);
  if (url.host !== 'ultra.local') return isLocalGet(input, url, init) ? localGet(url, init) : nodeFetch(input, init);
  if (url.pathname === '/beacon') { if (ARG.verbose) log('beacon', url.search.slice(0, 400)); serverGet('/beacon' + url.search); return new Response(null, {status: 204}); }
  if (url.pathname === '/status') { const b = await serverGet('/status'); return new Response(b || JSON.stringify({battery: 80, plugged: false, temp: 60, limit: 95, hz}), {status: 200, headers: {'content-type': 'application/json'}}); }
  const f = path.join(SITE, decodeURIComponent(url.pathname));
  try { if (COMING) try { await tracked(COMING(f), f); } catch (e) { log('not here yet', url.pathname); return new Response('still on its way', {status: 503}); }   // i18n-ok
    const b = await tracked(readFile(f).catch(atRoot(u)), f); return new Response(b, {status: 200, headers: {'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'content-length': String(b.length)}}); }
  catch (e) { if (e && e.big) return new Response('not usable on the games drive', {status: 503});   // i18n-ok
    if (!missingSaid.has(url.pathname)) { missingSaid.add(url.pathname); log('missing file', url.pathname); } return new Response('not found', {status: 404}); } };   /* (named once each: the factory precheck reads these lines, a file the game asks for and does not have, 16 Dec 2026) */
const missingSaid = new Set();
class URequest extends NodeRequest { constructor(u, i) { super(typeof u === 'string' ? new URL(u, BASE).href : u, i); } }

// ---- the rest of what a page has ----
const sound = makeAudio(process.env.ULTRA_AUDIO_TRACE ? (await import('./native/audio-replay.mjs')).traceNative(native, process.env.ULTRA_AUDIO_TRACE) : native);   // (ULTRA_AUDIO_TRACE: native/audio-replay.mjs)
// HEADPHONES IN OR OUT, at any moment: r36-keys.py writes 1 or 0 to this file as it switches the path (the speaker needs one channel, headphones get left and right). No file: the speaker
if (!ARG.nosound) { const HF = process.env.ULTRA_HEADPHONES_FILE || '/run/r36-headphones'; let was = null, said = -1e9; const look = () => { let v = '0'; try { v = fsReadFileSync(HF, 'utf8').trim(); } catch {} if (v !== was) { if (was !== null && v === '1' && !host.parked && performance.now() - said > 5000 && globalThis.ultraSystem) { said = performance.now(); globalThis.ultraSystem.toast(globalThis.ultraT('sys.toast.phones')); } was = v; sound.setStereo({headphones: v === '1'}); } };   /* (put in while it is on: one line for a moment) */
  if (!ARG.offscreen || process.env.ULTRA_HEADPHONES_FILE) { look(); setInterval(look, 100).unref(); } }
const SOUNDS = ARG.nosound || ARG.offscreen ? null : soundWatch({trials: SNDTRY, amp: speaker(), menu: GAME[0] === '_', log, ms: 1000 * (+process.env.SDL_AUDIO_DEVICE_SAMPLE_FRAMES || 2048) / (+process.env.ULTRA_AUDIO_RATE || 24000)});
// (a browser's window has an on-event property for every event, so a module may write a bare `onresize = f`; and an element's id is
// a name on the window, so a script may write `world` for <canvas id=world>. Both are made here once; nothing is asked per frame)
for (const k of 'resize keydown keyup keypress load unload beforeunload pagehide pageshow blur focus error unhandledrejection message popstate hashchange storage online offline orientationchange visibilitychange pointerdown pointermove pointerup pointercancel mousedown mousemove mouseup click dblclick contextmenu wheel scroll touchstart touchmove touchend touchcancel gamepadconnected gamepaddisconnected'.split(' ')) if (!(('on' + k) in G)) def('on' + k, null);
class Stub { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }
const pads = {open: false, list: [], none: []};
for (const [k, v] of Object.entries({
  window: G, self: G, top: G, parent: G, document, location, ULTRA: 1, ultraStore: STORE_BASE, ultraSaveNow: saveNow, innerWidth: scrW, innerHeight: scrH, outerWidth: scrW, outerHeight: scrH, devicePixelRatio: +Q.get('res') || 1, isSecureContext: false,   // i18n-ok
  navigator: {userAgent: 'ultra-run (R36 Ultra) AppleWebKit', platform: 'Linux aarch64', maxTouchPoints: 0, language: 'en-AU', languages: ['en-AU'], hardwareConcurrency: 4, onLine: true, webdriver: false,   // i18n-ok
    getGamepads: () => { const l = pads.open ? (pads.refresh && pads.refresh(), pads.list) : pads.none; if (!pads.extra || !pads.extra.length) return l;   /* (players 2+: ultra_pad.mjs mountExtraPads; the list is made again only when a pad comes or goes) */
      if (pads.joined && pads.joinedFor === l && pads.joinedV === pads.extraV) return pads.joined; pads.joinedFor = l; pads.joinedV = pads.extraV; return pads.joined = [l[0] || null, ...pads.extra]; }, vibrate: p => !!G.ultraRumble && G.ultraRumble(1, Array.isArray(p) ? p[0] || 0 : +p || 0), wakeLock: undefined},
  localStorage: mkStore(storeFile), sessionStorage: sessionApi, screen: {width: scrW, height: scrH, availWidth: scrW, availHeight: scrH, orientation: {type: 'landscape-primary', angle: 0, lock: () => Promise.reject(new Error('no')), unlock() {}, addEventListener() {}}},
  matchMedia: q => ({matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}}),
  getComputedStyle: el => ({visibility: 'visible', display: el && el.hidden ? 'none' : 'block', overflowY: 'visible', getPropertyValue: () => ''}),
  addEventListener: addL, removeEventListener: remL, dispatchEvent: fire, Event: UEvent, CustomEvent: UEvent, KeyboardEvent, PointerEvent: UEvent, MouseEvent: UEvent, ProgressEvent: UEvent,
  Image: UImage, HTMLImageElement: UImage, HTMLCanvasElement: CvP.constructor, HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node,
  Path2D: NC.Path2D, DOMMatrix: NC.DOMMatrix, DOMPoint: NC.DOMPoint, DOMRect: NC.DOMRect, ImageData: NC.ImageData, NodeFilter, WebGL2RenderingContext, WebGLRenderingContext, indexedDB: ARG.nocache ? undefined : makeIndexedDB(path.join(STATE, 'idb'), e => fault(e)),
  MutationObserver: Stub, ResizeObserver: Stub, IntersectionObserver: Stub, fetch: ufetch, Request: URequest,
  AudioContext: ARG.nosound ? undefined : sound.AudioContext, webkitAudioContext: undefined, DelayNode: ARG.nosound ? undefined : sound.DelayNode, ConvolverNode: ARG.nosound ? undefined : sound.ConvolverNode, StereoPannerNode: ARG.nosound ? undefined : sound.StereoPannerNode, PannerNode: ARG.nosound ? undefined : sound.PannerNode, alert: m => log('alert', m), confirm: () => true, prompt: () => null, open: () => null, focus() {}, blur() {}, scrollTo() {},
  history: {replaceState() {}, pushState() {}, back() {}, state: null, length: 1}, requestIdleCallback: f => G.setTimeout(() => f({timeRemaining: () => 5, didTimeout: false}), 1), cancelIdleCallback: t => G.clearTimeout(t),
})) def(k, v);
// (20 Dec 2026, ultra_worker.mjs: a game's own code on another core. Off unless the game asks for it)
if (ISGAME && !PIN /* (a pinned remote control app has no Worker: a thread reads its files by itself, not from the reviewed bytes) */ && (cfg.workers === true || process.env.ULTRA_WORKERS === '1') && process.env.ULTRA_WORKERS !== '0') { const {makeWorker} = await import('./ultra_worker.mjs'), {roomsShut} = await import('./ultra_kidnet.mjs'); def('Worker', makeWorker({plain: process.env.ULTRA_PLAIN_GAME === '1', shut: () => roomsShut(host), fileOf, textOf: async u => String(await bytesOf0(u)), root: path.join(AT, GAME), base: String(BASE), log, fault}).Worker); def('crossOriginIsolated', true); }   // i18n-ok
for (const k of 'Input Button Select TextArea Div Span Image Script Style Anchor Body Form Label Template Dialog'.split(' ')) { const n = 'HTML' + k + 'Element'; if (!(n in G) && dom[n]) def(n, dom[n]); }   // (element classes a game tests with instanceof)   // i18n-ok
for (const e of document.querySelectorAll('[id]')) { const id = e.id; if (id && !(id in G)) Object.defineProperty(G, id, {configurable: true, enumerable: false, get: () => document.getElementById(id) || undefined, set: v => def(id, v)}); }

// ---- frame parts (a --prof build's marks) and time inside graphics calls ----
const parts = {}; let partNow = null, partAt = 0;
G.__P = PROF ? name => { const t = performance.now(); if (partNow) parts[partNow] = (parts[partNow] || 0) + t - partAt; partNow = name === 'idle' ? null : name; partAt = t; } : () => {};

// ---- frame pacing: taken from ultra-shim.js (an even rhythm of whole screen refreshes; see the notes there) ----
let status = {battery: null, plugged: false, temp: null, limit: null}; const onStatus = [];
const newStatus = s => { status = s; for (const f of onStatus) f(s); };
{ const poll = () => SERVER && WD && WD.ask && WD.ask(SERVER + '/status') ? null : ufetch('/status').then(r => r.json()).then(newStatus).catch(() => {}); setInterval(poll, 3000).unref(); poll(); }
// (both pacers take the player's settings live: setCap(fps) holds a frame rate, setRes(share) a fixed sharpness; 0 gives the game's own back)
// ONE LOCKED RATE (coordinator ruling 16 Dec 2026): a game's rate never hops in play. Once the console is known (ultraDevice,
// below) LOCK is the game's one rate there, kit/governor lockedRate: quality.json tiers.<tier>.fps 60 only with a measured p99
// under 16.6 ms, else 30. Both pacers then hold it (fixed) and never move it (the old 40/30/24 hopping, heat steps included);
// ?fps=N and the player's own Settings cap still win. ?pace=adaptive (tests and A/B only) leaves the old moving pacer.
let LOCK = 0; const ADAPTIVE = (Q.get('pace') || process.env.ULTRA_PACE || '') === 'adaptive';
const capOf = f => +f || +Q.get('fps') || (STEP ? hz : ADAPTIVE ? 0 : LOCK), resOf = r => +r || +Q.get('res') || (Q.get('exp') ? 1 : 0);
// A new sharpness resizes the canvas, which clears it, so it is applied at the start of the game's own next render and never
// between two: a title or pause menu over a 3D scene drawn once stayed black behind its menu (KICKBACK, 14 Dec 2026, 3 runs in
// 3). The game's render is stood in for only while a change waits, then put back. A game that draws without calling __r.render
// (it kept the function, or draws itself) is seen to draw and gets the change at its next frame, as before.
let waiting = null;
const sharpen = (R, res, done) => {
  if (waiting && waiting.R === R) { waiting.res = res; if (gl && gl.__drawn()) waiting.apply(); return; }
  if (gl) gl.__drawn();   /* (asked and cleared: only what is drawn from here on counts, not a picture still held back) */
  const render = R.render; if (typeof render !== 'function') { done(res); R.setPixelRatio(res); return; }
  const w = waiting = {R, res, apply() { if (waiting === w) waiting = null; if (w.done) return; w.done = true; if (R.render === stand) { if (own) R.render = render; else delete R.render; } done(w.res);
    const t = R.getRenderTarget ? R.getRenderTarget() : null;   /* (a first pass into a texture: the canvas is resized with the canvas bound, then the pass goes on) */
    if (!t) return R.setPixelRatio(w.res); const face = R.getActiveCubeFace(), mip = R.getActiveMipmapLevel(); R.setRenderTarget(null); R.setPixelRatio(w.res); R.setRenderTarget(t, face, mip); }};
  const own = Object.hasOwn(R, 'render'), stand = function (...a) { w.apply(); return render.apply(this, a); }; R.render = stand; };
// THE ONE KEEPER OF THE PICTURE'S SIZE at a locked rate (ultra_framegov.mjs; the player's own fixed sharpness wins). It starts from what it learned last time, beside its saves; written at the end of a run only when it changed. In play it only counts:
// it chooses when a level opens (the menu's event 'ultra-level-opens', sent before the game builds the level) and holds that until the next one. A game without that menu has one opening, its start
const SHARPF = path.join(STATE, 'sharpness.json'), sharpMem = (() => { try { return JSON.parse(readFileSync(SHARPF, 'utf8')) || {}; } catch { return {}; } })(), sharpWas = sharpMem.res;
let GOV = createFrameGovernor({start: startFrom(sharpWas), cuts: false}), govCuts = false, govLast = 0, govAt = 0, govRun = -1, govStart = .7, govLeast = .7, govSaid = 0;
addL('ultra-level-opens', () => { if (GOV.open()) log('a level opens', JSON.stringify(GOV.values())); if (GOV.changed() && govCuts && typeof G.ultraGovern === 'function') try { G.ultraGovern({...GOV.values(), opening: true}); } catch (e) { fault(e); } });
const HOT = () => status.temp != null && status.limit != null && status.temp >= status.limit - 4, COOL = () => status.temp == null || status.limit == null || status.temp <= status.limit - 11;
const sharpSteps = [];   // [ms into the drive, sharpness] of each change, for the report
const SHARPT = process.env.ULTRA_SHARP_STEPS ? process.env.ULTRA_SHARP_STEPS.split(',').map(x => x.split(':').map(Number)) : null;   // (tests only: SECONDS:SHARE,... steps the picture at set times, to time the frames around a step)
const paceOld = () => { let fixed = +Q.get('fps'), fixedRes = +Q.get('res') || (Q.get('exp') ? 1 : 0); const H = new Uint16Array(16);
  const base = () => Math.max(1, Math.round(hz / 60));   /* (the fastest rhythm tried is 60 a second: every refresh of a 60 Hz screen, every second one at 120 Hz) */
  let slot = 1000 / hz, floorN = base(), N = floorN + 1, res = fixedRes || .7, shown = 0, ticks = 0, last = 0, first = 0, pt = 0, count = 0, late = 0, jsSum = 0, lateShare = 0, ready = 0, hold = 0, resHold = 0, shedAt = 0, began = 0, trial = false; const wait = [0, 0, 0, 0, 0, 0], tryAt = [0, 0, 0, 0, 0, 0];
  const fix = () => { if (fixed) N = Math.max(1, Math.round(1000 / fixed / slot)); }; fix();
  onStatus.push(s => { if (!ARG.hz && s.hz > 20 && s.hz < 400 && Math.abs(1000 / s.hz - slot) > .01) { hz = s.hz; slot = 1000 / s.hz; floorN = base(); if (N < floorN) N = floorN; fix(); }
    const t = performance.now(); if (fixed || t < shedAt) return;
    if (HOT()) { shedAt = t + 6000; if (!fixedRes && res > .65) res = Math.max(.65, res - .1); else if (floorN < base() + 2) { floorN++; if (N < floorN) N = floorN; } }
    else if (COOL() && floorN > base()) { shedAt = t + 10000; floorN--; } });
  const judge = t => { if (!began) began = t; if (t - began < 8000) { H.fill(0); return; }
    lateShare = late / count; const js = jsSum / count; let n = 0; ready = 15; for (let i = 0; i < 16; i++) { n += H[i]; if (n >= count * .9) { ready = i; break; } }
    H.fill(0); if (SHARPT) { const at = playAt ? (t - playAt) / 1000 : 0; for (const [s, r] of SHARPT) if (at >= s) res = r; return; }
    if (fixed) return;   /* (a locked rate: the size is the keeper's, GOV) */
    if (trial) { trial = false; if (lateShare > .15) { wait[N] = Math.min(120000, (wait[N] || 4000) * 2); tryAt[N] = t + wait[N]; N++; } else wait[N] = 0; return; }
    if (lateShare > .15) { if (!fixedRes && res > .65 && js < N * slot * .7) { res = Math.max(.65, res - .1); resHold = t + 20000; } else if (N < base() + 3) { N++; hold = t + 8000; } }
    else if (ready < N && N > floorN && t > hold && t > tryAt[N - 1]) { N--; trial = true; }
    else { if (!fixedRes && res < 1 && lateShare < .03 && COOL() && ready < N && t > resHold) { res = Math.min(1, res + .05); resHold = t + 8000; } } };
  G.__res = () => shown || (waiting ? res : 0);
  return {slot: () => slot, fps: () => 1000 / (N * slot), late: () => lateShare, ready: () => ready * slot, js: ms => { jsSum += ms; }, turn: () => {}, stat: () => null, locked: () => !!fixed, sizeFixed: () => !!fixedRes,
    setCap: f => { fixed = capOf(f); if (fixed) fix(); else N = Math.max(floorN, N); }, setRes: r => { fixedRes = resOf(r); res = fixedRes || .7; }, on: t => {
    ticks += pt ? Math.max(1, Math.round((t - pt) / slot)) : 1; pt = t;
    const probe = G.__uprobe;
    if (!first && (!probe || probe())) first = ticks;
    if (ticks - last < N || !first) return false;
    if (last && ticks - last < 50) { count++; if (ticks - last > N) late++; H[Math.min(15, first - last)]++; if (count >= (trial ? 24 : 60)) { judge(t); count = late = 0; jsSum = 0; } }
    { const R = G.__r, want = fixed && !fixedRes && !SHARPT ? GOV.res() : res; if (R && want !== shown) sharpen(R, want, v => { shown = v; if (playAt && sharpSteps.length < 60) sharpSteps.push([Math.round(t - playAt), v]); }); }
    last = ticks; first = 0; return true; }}; };
// The steady pacer (11 Dec 2026). A rate that hops is felt more than a lower one that holds, so:
//  - it falls at once: more than 15 % of the last 60 frames late and the next slower rhythm is taken that frame;
//  - it moves up only on proof: for `up` ms without a break, 90 % of whole turns (game code, drawing ahead, the copy and
//    layers, the hand-over of the picture) fitted the faster slot with room to spare, measured, not hoped;
//  - a rate that failed rests 30 s before it may be tried again, twice as long after each further failure (5 min at
//    most), back to 30 s once it has held for a minute;
//  - nothing is judged in menus, while loading or in the first seconds of play (a menu's light frames proved nothing
//    and a loading screen's long ones cost the drive its rate before it began);
//  - sharpness that had to be given back within 30 s of being raised is not raised that far again for a while.
// A game may set its own numbers under "pace" in its settings; ?pace=old (or ULTRA_PACE=old) is the shim's pacer.
const paceSteady = () => { let fixed = +Q.get('fps'), fixedRes = +Q.get('res') || (Q.get('exp') ? 1 : 0); const RING = 60, ring = new Uint8Array(RING);
  const P = {up: 10000, room: .92, sure: .90, fall: .15, rest: 30000, restMax: 300000, settle: 8000, start: 1,   /* (11 Dec 08:50, console: 12-frame judging and a 97 % margin held 24 fps; a full 60-frame window and the old pacer's 90 % hold more) */ ...(cfg.pace || {})};
  const base = () => Math.max(1, Math.round(hz / 60));
  let slot = 1000 / hz, floorN = base(), N = floorN + P.start, res = fixedRes || .7, shown = 0, ticks = 0, last = 0, first = 0, pt = 0, count = 0, late = 0, jsSum = 0, fit = 0, easy = 0, turns = 0, turnSum = 0, lateShare = 0, turnAvg = 0,
    ri = 0, rl = 0, rn = 0, goodSince = 0, winAt = 0, heldSince = 0, quiet = 0, resHold = 0, resUpAt = 0, resCap = 1, resCapUntil = 0, resWait = 0, shedAt = 0, playT = 0, playChk = 0, isPlay = false;
  const rest = new Float64Array(12), tryAt = new Float64Array(12), stat = {changes: 0, ms: {}, log: []};
  const fix = () => { if (fixed) N = Math.max(1, Math.round(1000 / fixed / slot)); }; fix();
  const clear = t => { ring.fill(0); ri = rl = rn = 0; count = late = fit = easy = turns = 0; jsSum = turnSum = 0; goodSince = 0; winAt = t; };
  const setN = (n, t, why) => { if (n === N) return; if (playT) { stat.changes++; if (stat.log.length < 60) stat.log.push([+((t - playT) / 1000).toFixed(1), Math.round(1000 / (n * slot)), why]); } N = n; heldSince = t; clear(t); };
  onStatus.push(s => { if (!ARG.hz && s.hz > 20 && s.hz < 400 && Math.abs(1000 / s.hz - slot) > .01) { hz = s.hz; slot = 1000 / s.hz; floorN = base(); if (N < floorN) N = floorN; fix(); }
    const t = performance.now(); if (fixed || t < shedAt) return;
    if (HOT()) { shedAt = t + 6000; if (!fixedRes && res > .65) res = Math.max(.65, res - .1); else if (floorN < base() + 2) { floorN++; if (N < floorN) setN(floorN, t, 'heat'); } }
    else if (COOL() && floorN > base()) { shedAt = t + 10000; floorN--; } });
  const drop = t => { lateShare = rl / rn; const js = count ? jsSum / count : 0;
    if (!fixedRes && res > .65 && js < N * slot * .7 && t > resHold) { res = Math.max(.65, res - .1); resHold = t + 20000; if (t - resUpAt < 30000) { resCap = res; resWait = Math.min(P.restMax, (resWait || P.rest / 2) * 2); resCapUntil = t + resWait; } clear(t); quiet = t + 1000; return; }
    if (N >= base() + 3) { clear(t); return; }
    rest[N] = rest[N] && t - heldSince < 60000 ? Math.min(P.restMax, rest[N] * 2) : P.rest; tryAt[N] = t + rest[N]; setN(N + 1, t, 'fall'); quiet = t + 1000; };
  const judge = t => { lateShare = late / count; turnAvg = turns ? turnSum / turns : 0; const sure = turns ? fit / turns : 0, roomy = turns ? easy / turns : 0, ok = lateShare <= .03 && sure >= P.sure;
    if (ok) { if (!goodSince) goodSince = winAt; } else goodSince = 0;
    if (ok && N > floorN && t - goodSince >= P.up && t > tryAt[N - 1]) { setN(N - 1, t, 'up'); return; }
    if (!fixedRes && res < 1 && lateShare <= .03 && roomy >= P.sure && COOL() && t > resHold && (res + .05 <= resCap + 1e-6 || t > resCapUntil)) { res = Math.min(1, res + .05); resHold = t + 8000; resUpAt = t; }
    count = late = fit = easy = turns = 0; jsSum = turnSum = 0; winAt = t; };
  G.__res = () => shown || (waiting ? res : 0);
  return {slot: () => slot, fps: () => 1000 / (N * slot), late: () => lateShare, ready: () => turnAvg, js: ms => { jsSum += ms; },
    turn: ms => { turns++; turnSum += ms; if (ms <= (N - 1) * slot * P.room) fit++; if (ms <= N * slot * .75) easy++; },
    stat: () => ({changes: stat.changes, seconds: Object.fromEntries(Object.entries(stat.ms).map(([k, v]) => [k, +(v / 1000).toFixed(1)])), log: stat.log}),
    setCap: f => { fixed = capOf(f); if (fixed) fix(); }, locked: () => !!fixed, sizeFixed: () => !!fixedRes, setRes: r => { fixedRes = resOf(r); res = fixedRes || .7; },
    on: t => {
    ticks += pt ? Math.max(1, Math.round((t - pt) / slot)) : 1; pt = t;
    const probe = G.__uprobe;
    if (!first && (!probe || probe())) first = ticks;
    if (ticks - last < N || !first) return false;
    if (t > playChk) { playChk = t + 250; const p = playing(); if (p !== isPlay) { isPlay = p; playT = p ? t : 0; clear(t); } }
    if (last && ticks - last < 50 && isPlay && t - playT > P.settle) { const k = Math.round(1000 / (N * slot)); stat.ms[k] = (stat.ms[k] || 0) + (ticks - last) * slot;
      if (!fixed && t > quiet) { const isLate = ticks - last > N ? 1 : 0; if (!winAt) winAt = t; count++; late += isLate; rl += isLate - ring[ri]; ring[ri] = isLate; ri = (ri + 1) % RING; if (rn < RING) rn++;
        if (rn >= RING && rl > RING * P.fall) drop(t); else if (count >= 60) judge(t); } }
    { const R = G.__r, want = fixed && !fixedRes ? GOV.res() : res; if (R && want !== shown) sharpen(R, want, v => { shown = v; }); }
    last = ticks; first = 0; return true; }}; };
// (11 Dec 09:10: the steady pacer held 24 to 30 fps on the console where the shim's pacer holds 40 and tries 60: off until fixed; ?pace=steady)
const pace = (Q.get('pace') || process.env.ULTRA_PACE || '') === 'steady' ? paceSteady() : paceOld();
// window.__defer(fn): the game's draw-ahead runs as its own task after the frame's turn (as in the shim)
let sim = 0, simLast = 0, lag = 0;
G.__defer = f => { const asked = performance.now(); if (CLOCK) CLOCK.bite(); setImmediate(() => { if (CLOCK) CLOCK.bite(); const a = performance.now(); lag += a - asked; try { f(); } catch (e) { fault(e); } finally { G.__P('idle'); simLast = performance.now() - a; sim += simLast; } }); };

// ---- garbage collections (count and pause) ----
const gcs = {n: 0, max: 0, sum: 0, major: 0, list: []};
// Long-frame tracer (ULTRA_LONGLOG=<ms>, tests only): every GL call's time is added up by name for the frame; a frame
// longer than <ms> in play is logged with its costliest calls, the collections in it and the seconds since play began.
const LONG = +process.env.ULTRA_LONGLOG || 0, lf = {calls: new Map(), gc: 0, n: 0};
// first-play builds (16 Dec, BLACKLINE 1.8.17): every shader program and every new texture the game makes in the first 2 s after it is
// playing, timers included, is counted for the report's earlyPlay.builds (uf_standard warm-builds: none). Each is a first-use cost
// (a compile, an upload) that belongs behind the loading card: BLACKLINE's props arriving in the first drive frames made a 77 ms frame.
const builds = {programs: 0, textures: 0, first: []};   // (ULTRA_BUILDSTACK=1: each of the first ones also carries who made it)
const BSTACK = process.env.ULTRA_BUILDSTACK === '1';
function watchBuilds(g) { for (const [k, kind] of [['createProgram', 'programs'], ['createTexture', 'textures']]) { const f = g[k]; if (typeof f !== 'function') continue;
  g[k] = function () { if (!playAt) { if (card && !card.done) { if (card.old) card.file(); } else { const L = G.ultraLoader; if (L && L.read && L.read()) present(); } } if (playAt && performance.now() - playAt < 2000) { builds[kind]++; if (builds.first.length < 12) builds.first.push([Math.round(performance.now() - playAt), k, ...(BSTACK ? [new Error().stack.split('\n').slice(2, 8).map(l => l.trim().replace(/^at /, '').replace(/\(?file:\/\/.*\/games\//, '').replace(/\(?file:\/\/[^ ]*\//, '')).join(' < ')] : [])]); } return f.apply(this, arguments); }; } }
function traceGl(g) { for (const k of Object.keys(Object.getPrototypeOf(g)).concat(Object.keys(g))) { const f = g[k]; if (typeof f !== 'function' || k.startsWith('__')) continue;
  g[k] = function () { const a = performance.now(); try { return f.apply(this, arguments); } finally { const d = performance.now() - a; if (d > .05) { const e = lf.calls.get(k) || [0, 0]; e[0]++; e[1] += d; lf.calls.set(k, e); } } }; } }
const longFrame = d => { if (LONG && playAt && d > LONG && lf.n < 40) { lf.n++; const top = [...lf.calls].sort((x, y) => y[1][1] - x[1][1]).slice(0, 5).map(([k, v]) => k + 'x' + v[0] + '=' + v[1].toFixed(1)).join(' ');
  log('LONG', d.toFixed(1), 'ms at', ((performance.now() - playAt) / 1000).toFixed(1), 's gc', lf.gc.toFixed(1), '|', top); } lf.calls.clear(); lf.gc = 0; };
new PerformanceObserver(l => { for (const e of l.getEntries()) { gcs.n++; gcs.sum += e.duration; lf.gc += e.duration; if (e.duration > gcs.max) gcs.max = e.duration; if (e.detail && e.detail.kind !== 1) gcs.major++; if (playAt) gcs.list.push([+(e.startTime - playAt).toFixed(0), +e.duration.toFixed(2), e.detail ? e.detail.kind : 0]); } }).observe({entryTypes: ['gc']});

// ---- frames ----
const rafQ = frameCalls(); let rafRuns = 0, ft = -1, go = true, frames = 0, js = 0, worst = 0, work = 0, t0 = performance.now(), shownFrames = 0;
const early = [];   // warm-start (15 Dec): each frame's time in the first 5 s after playing (uf_standard warm-start: none over 50 ms)
/* first-play: start */
// (20 Dec 2026) the first 30 s of play as the player sees them: the longest wait between two shown frames, and when each wait over 50 ms came. earlyPlay counts the work inside frames, so it
// said 20 ms where Quoll Jungle stood still for 50 to 78 ms between frames, 1.6 s after he stepped onto the beach.
const firstPlay = (windowMs = 30000) => { const r = {windowMs, playedMs: 0, frames: 0, maxMs: 0, over50: 0, slow: []};
  return {r, shown(now, before, began) { const at = now - began, gap = now - before; if (at > windowMs) return; r.playedMs = Math.round(at); r.frames++; if (gap > r.maxMs) r.maxMs = +gap.toFixed(1); if (gap > 50) { r.over50++; if (r.slow.length < 40) r.slow.push([+((before - began) / 1000).toFixed(2), Math.round(gap)]); } }}; };
/* first-play: end */
const first30 = firstPlay();
const gapMs = []; let gapLast = 0;   // (16 Dec) the time between shown frames once the drive has started: the pacing the player sees
// THE FRAME'S LIMIT (0.3.8, ultra_gpucounters.mjs): on for tests (--counters, --counters=fake on a PC) and ?ultrastats. Each frame:
// our code (the game's JS, then drawing), the hand-off (swap), and the Mali's own counters (vertex/tiler, fragment, memory).
// The counters are switched on only for this run, by the OS's root-only r36-gpu-counters, and off again at the end.
const LIMITS = ARG.counters || Q.has('ultrastats') ? (() => { const fake = ARG.counters === 'fake' || process.env.ULTRA_GPUC_FAKE === '1';
  const sw = arg => () => execFileSync(process.env.ULTRA_GPUC_SWITCH || '/usr/local/sbin/r36-gpu-counters', [arg], {stdio: 'ignore', timeout: 3000});
  const source = fake ? fakeSource(() => ({frag: .45, tiler: .2, vertex: .15, mem: .3})) : realSource(native, existsSync(process.env.ULTRA_GPUC_SWITCH || '/usr/local/sbin/r36-gpu-counters') ? {enable: sw('on'), disable: sw('off')} : {});
  if (!source.ok) log('frame limits: GPU counters off:', source.why, '(our code and the hand-off are still split)'); else log('frame limits: counters', source.fake ? 'fake' : 'on', source.cores ? source.cores + ' core(s)' : '');
  const peakGBs = ddrPeakGBs(f => readFileSync(f, 'utf8'), d => readdirSync(d)); log('frame limits: memory peak from', peakGBs.source);
  return createSampler({source, onStuck: why => log('frame limits: GPU counters off:', why), mhz: gpuMHz(f => readFileSync(f, 'utf8')), mem: {...MEM, peakGBs}, now: RNOW}); })() : null;
let limLast = 0, stepN = 0, stepAt = 0, limRec = null;   /* (limRec: this frame's record from LIMITS.frame, for the devkit's frame line) */
const frameMs = [], frameAt = [];   // (frameAt, tests only: when each began, ms after the drive did; in the report with ULTRA_RAW=1)   // every frame's game-code time once the drive has started (for the report)
const total = {frames: 0, js: 0, sim: 0, gl: 0, glCalls: 0, ms: 0};
def('requestAnimationFrame', cb => rafQ.ask(cb)); def('cancelAnimationFrame', id => rafQ.cancel(id));
const shots = (ARG.shot || '').split(',').filter(Boolean).map(s => { const [f, at] = s.split('@'); return {f, at: +String(at).replace(/^s/, '') || 0, launch: /^s/.test(at), done: false}; });   /* (FILE@5: five seconds into play; FILE@s5: five seconds after launch, for menus) */
// ---- layers: 2D canvases in the page marked data-ultra-layer, drawn over the picture at the screen's own sharpness ----
// A layer is placed by its inline style, as a browser would place it: left/right/top/bottom/width in px, % or vw/vh.
// (spent, 20 Dec 2026: each data() is a fresh copy of the layer, 1.7 MB for a HUD at the Ultra's size. The graphics side copies it as it is sent, so it is handed back there and then; left to Node, they stood in memory until a full clean-up.)
const layerList = []; let layerScan = -1e9, layerSeen = 0;   /* (the list is made again only when the page changed, looked at every 0.4 s as before, and every 5 s whatever happens. -1e9: the first look is at the first picture, however soon that comes) */
// SYSTEM LAYERS: pictures of the runtime's own, on canvases that are never in the page, drawn after every layer a page has
// (ultra_webgl2.mjs setSystemLayers). The remote door's questions are drawn on one (ultra_remote.mjs askOnScreen). A page has
// no name for them; and so that a page which swaps the methods all canvases and lists share does not get hold of one either,
// the canvas maker's own calls are taken here, as the runtime starts and before any game's code is loaded, and used from then on.
// (ultra_remote.mjs)
const systemLayers = []; let systemChanged = false;
const SYS = (() => { const apply = Reflect.apply, def = Object.defineProperty, desc = Object.getOwnPropertyDescriptor, up = Object.getPrototypeOf, hr = process.hrtime.bigint.bind(process.hrtime), mk = NC.createCanvas;
  const find = (o, k) => { for (let p = o; p; p = up(p)) { const d = desc(p, k); if (d) return d; } return {}; }, c0 = apply(mk, NC, [1, 1]), getContext = find(c0, 'getContext').value, x0 = apply(getContext, c0, ['2d']);
  return {apply, def, mk, getContext, data: find(c0, 'data').value, fillRect: find(x0, 'fillRect').value, fillText: find(x0, 'fillText').value, now: () => Number(hr() / 1000000n),
    put: {fillStyle: find(x0, 'fillStyle').set, font: find(x0, 'font').set, textAlign: find(x0, 'textAlign').set, textBaseline: find(x0, 'textBaseline').set}}; })();
const systemLayer = () => { const {apply, def} = SYS, canvas = apply(SYS.mk, NC, [scrW, scrH]), ctx = apply(SYS.getContext, canvas, ['2d']); let taken = 0;
  // (taken: when the screen's own drawing last asked for this picture, which it does only as it draws it: the picture has then really been shown)
  const l = {el: null, canvas, top: 99, tex: 0, dirty: true, style: null, vis: true, x: 0, y: 0, w: scrW, h: scrH, scale: 1, pixels: () => { if (!taken) taken = SYS.now(); return apply(SYS.data, canvas, []); }};
  def(systemLayers, systemLayers.length, {value: l, writable: true, enumerable: true, configurable: true}); systemChanged = true;
  const put = (k, v) => { const f = SYS.put[k]; if (f) apply(f, ctx, [v]); else ctx[k] = v; };
  return {w: scrW, h: scrH,
    fill(color) { put('fillStyle', color); apply(SYS.fillRect, ctx, [0, 0, scrW, scrH]); },
    text(t, x, y, font, color) { put('font', font); put('fillStyle', color); put('textAlign', 'center'); put('textBaseline', 'middle'); apply(SYS.fillText, ctx, [t, x, y]); },
    touch() { l.dirty = true; taken = 0; systemChanged = true; },
    /** when the screen last drew this picture, by a clock taken at start that only goes forward (0: not shown since it was last changed) */
    shownAt: () => taken,
    remove() { const n = systemLayers.length; let at = -1; for (let i = 0; i < n; i++) if (systemLayers[i] === l) at = i; if (at < 0) return;
      for (let i = at; i < n - 1; i++) def(systemLayers, i, {value: systemLayers[i + 1], writable: true, enumerable: true, configurable: true}); systemLayers.length = n - 1; systemChanged = true; }}; };
const cssLen = (v, full) => { if (v == null || v === '') return null; const m = /^(-?[\d.]+)(px|%|vw|vh)?$/.exec(String(v).trim()); if (!m) return null; const n = +m[1]; return m[2] === '%' ? n * full / 100 : m[2] === 'vw' ? n * scrW / 100 : m[2] === 'vh' ? n * scrH / 100 : n; };
const scanLayers = () => { const t = performance.now();
  if (t - layerScan > 400 && (layerSeen !== pageV() || t - layerScan > 5000)) { layerScan = t; layerSeen = pageV(); const found = [...document.querySelectorAll('canvas[data-ultra-layer]')]; if (isGame) for (const c of stayingLayers()) if (!found.includes(c)) found.push(c); layerList.length = 0; for (const c of found) layerList.push(c.__layer || (c.__layer = {el: c, top: placeOf(c, isGame),   /* (26 Dec: over a game the console's own come last, ultra_over.mjs) (20 Dec: an order, as the system layer always wrote it: 1 the Settings sheet, 2 the keyboard and messages, 3 power and sleep; it was only yes or no, so the sheet covered the keyboard) */ tex: 0, dirty: true, style: null, vis: false, pixels: () => c.__back().data(), spent: LETGO || cfg.home ? /* (the menu too since 23 Dec 2026: its page is one layer of the whole screen, 2 MB a drawing) */ b => { try { if (b.byteLength === b.buffer.byteLength) b.buffer.transfer(0); } catch {} } : null})); } };
// (true when a layer was drawn on, shown or hidden since the last picture: a paused game's menu still reaches the screen)
const layersChanged = () => { if (systemChanged || STAGE && !stageOff && STAGE.moves()) return true; scanLayers(); for (const l of layerList) { const v = seenLayer(l.el); if (v !== l.vis || (v && (l.el.__dirty === true || l.style !== null && l.el.getAttribute('style') !== l.style))) return true;   /* (moved: shown again where it is now, nothing sent again) */ } return false; };
// --clean (18 Dec 2026, Store and home art): a clean picture of the game, every 2D layer (HUD, prompts, menus drawn by the kit) left off,
// so a capture shows the world only; also window.__ultraClean for a game that draws its HUD in its own picture to read
const CLEAN = ARG.clean === '1'; if (CLEAN) globalThis.__ultraClean = true;
const layersNow = () => { if (card && !card.done && card.list) return card.list(); const LC = isGame && G.ultraLoader && G.ultraLoader.S, only = LC && LC.up && !LC.see;   /* (nothing of the game's own is drawn over the loading card: its title came one picture early and lay on the card, 27 Dec 2026) */ scanLayers(); for (const l of layerList) l.vis = false; if (CLEAN) { systemChanged = false; return []; }
  const out = [];
  for (const l of layerList) { const c = l.el; if (!seenLayer(c) || only && !l.top && !/^ultra-loader(-|$)/.test(c.id)) continue;
    const st = c.getAttribute('style') || ''; if (st !== l.style || l.w !== c.width || l.h !== c.height) { l.style = st; l.w = c.width; l.h = c.height; const S = c.style, w = cssLen(S.width, scrW) ?? c.width, sc = w / c.width, h = c.height * sc, L = cssLen(S.left, scrW), R = cssLen(S.right, scrW), T = cssLen(S.top, scrH), B = cssLen(S.bottom, scrH);
      l.scale = sc; l.x = Math.round(L != null ? L : R != null ? scrW - R - w : (scrW - w) / 2); l.y = Math.round(T != null ? T : B != null ? scrH - B - h : (scrH - h) / 2); }
    if (c.__dirty !== false) { c.__dirty = false; l.dirty = true; c.__back(); }
    l.vis = true; out.push(l); }
  if (STAGE && !stageOff) { for (const l of STAGE.layers()) out.push(l); for (const t of STAGE.old()) gl.deleteTexture ? native.gl.deleteTexture(t) : 0; }   /* (the line while your AI builds: over the game, under what is the console's own) */
  if (out.some(l => l.top)) out.sort((a, b) => a.top - b.top);   /* (a layer marked data-ultra-top, such as the keyboard sheet, is drawn over the others) */
  systemChanged = false; return out; };   /* (the system's own layers are not in this list: the screen's drawing takes them itself, after these) */   // i18n-ok
setSystemLayers(() => systemLayers);   // (once, here, before any game's code: the screen's drawing takes the system's layers itself)
const savePng = f => { const w = glCanvas.width, h = glCanvas.height, px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, 0x1908, 0x1401, px);   /* (the canvas's own picture; layers are added below when it is screen-sized) */
  const c = NC.createCanvas(w, h), x = c.getContext('2d'), im = x.createImageData(w, h);
  for (let y = 0; y < h; y++) im.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255; x.putImageData(im, 0, 0);
  const full = NC.createCanvas(scrW, scrH), fx = full.getContext('2d'); fx.drawImage(c, 0, 0, scrW, scrH); for (const l of layersNow()) if (!l.fx) fx.drawImage(l.el.__back(), l.x, l.y, l.w * l.scale, l.h * l.scale); else if (l.el.__back().getContext) { fx.globalAlpha = l.fx.a; fx.drawImage(l.el.__back(), l.x, l.y); fx.globalAlpha = 1; } for (let i = 0; i < systemLayers.length; i++) { const l = systemLayers[i]; fx.drawImage(l.canvas, l.x, l.y, l.w * l.scale, l.h * l.scale); }
  writeFileSync(f, /\.jpg$/.test(f) ? full.toBuffer('image/jpeg', 93) : full.toBuffer('image/png')); log('shot', f, w + 'x' + h, 'shown at', scrW + 'x' + scrH); return full; };
// present(): the picture to the screen. Called after a frame that drew on the canvas, or by the game itself the moment
// its picture is complete (window.ultraPresent(), so the picture need not wait for the rest of the frame's code).
let layersOn = null, DEVICE = null, watch = null;   // layersOn: the context that has the layers and the watch's probe. The load screen (kit/shell/ultra-load.mjs) makes a context before the game's own renderer does; set once, they stayed on the load screen's, so the game's HUD and menus never reached the screen (BLACKLINE, 13 Dec 2026)
let devFrame = null;   /* (OS 0.3.8 devkit runs only: ultra_devkit.mjs's per-frame record, after the frame is shown) */
// (devkit runs: the runtime's own cost of a frame, timed apart: present (the swap, gl.__present), input (keys and pad poll), audio
// (sound.poll, the tick before), loop (the rest of the tick: pacing, scheduling, bookkeeping))
const devCost = {present: 0, input: 0, audio: 0};
// (ULTRA_PRESS_LOG=1, for press_shown.test.mjs: when a button arrives and when a picture is really handed to the screen. A picture a test asks for is put together from the layers, so it looks right even when the screen never got it)
const PRESSLOG = process.env.ULTRA_PRESS_LOG === '1';
// (stagePush: the last picture and the line while the new version draws nothing yet: it loads. The console's own layers are drawn with them)
let stageOff = false; const stagePush = () => { if (!STAGE || !STAGE.moves()) return; if (gl) { if (layersOn !== gl) { layersOn = gl; if (watch && gl.__setProbe) gl.__setProbe(watch.probe); } gl.__setLayers(layersNow); gl.__present(); } else if (firstDraw) { firstDraw.draw(STAGE.layers()); native.swap(); } };
let ownOver = false; const present = () => { if (!gl) return; askedAt = -1e9; if (PRESSLOG) log('shown', performance.now().toFixed(0), layersChanged() ? 'changed' : 'same'); if (layersOn !== gl) { layersOn = gl; gl.__setLayers(layersNow); if (watch && gl.__setProbe) gl.__setProbe(watch.probe); }
  for (const s of shots) if (!s.done && (s.launch || playAt) && performance.now() - (s.launch ? 0 : playAt) >= s.at * 1000) { s.done = true; savePng(s.f); break; }   /* (one a frame: a long list must not hold up what it is a picture of) */
  if (card && !card.done && card.wait && card.wait()) { const own = systemLayers.length > 0 || layerList.some(l => l.top >= 100 && seenLayer(l.el)); if (own || ownOver) { ownOver = own; gl.__present(); } return; }   /* (the picture that stood goes on standing, stagePush draws it; only something of the console's own is shown at once) */
  if (!shownFrames ? holdFirst() : holdScene()) return;   /* (first-picture and new-scene holds, above) */
  if (card && !card.done) { card.end(); gl.__setLayers(layersNow); layersOn = gl; }
  { const LC = isGame && G.ultraLoader && G.ultraLoader.S; if (LC && LC.final && LC.up && gl.__dirty()) LC.drew = true; }
  if (devFrame) { const a = performance.now(); gl.__present(); devCost.present += performance.now() - a; } else gl.__present(); if (!shownFrames++) { let up = ''; try { up = ', ' + readFileSync('/proc/uptime', 'utf8').split(' ')[0] + ' s since power-on'; } catch {} log('on screen: first picture' + up); }   /* (0.3.6: beside ultra-splash's last picture time, /run/r36-splash-end) */ lastShownAt = performance.now(); };
def('ultraPresent', present);
def('ultraLeave', () => { asked = true; quit(0); });   /* (a game that says itself that it leaves, as from the card of one that could not start: the menu says no second time that it did not start) */
{ const {startPixels} = await import('./ultra_start.mjs'); def('ultraStartPicture', (w, h) => startPixels(GAME, w, h)); }   /* (the load screen goes on from the picture the menu left: kit/shell/ultra-load.mjs) */
// window.ultraDevice: what this console is, so a game can size itself to it (docs: kit/MAKING-A-GAME.md, "Detect the device").
// Facts only, read once from the system; gl limits are read on first use, from the game's own context (null until it has one).
{ const rdf = f => { try { return readFileSync(f, 'utf8').replace(/\0/g, '').trim(); } catch { return ''; } };
  const model = rdf('/proc/device-tree/model'), cores = (() => { try { return require('node:os').cpus().length; } catch { return 0; } })();
  const mhz = Math.round((+rdf('/sys/devices/system/cpu/cpu0/cpufreq/scaling_max_freq') || 0) / 1000);
  const ram = Math.round((+((rdf('/proc/meminfo').match(/MemTotal:\s+(\d+)/) || [])[1] || 0)) / 1024);
  const sysDev = ((rdf('/proc/mounts').split('\n').find(l => / \/storage /.test(l)) || rdf('/proc/mounts').split('\n').find(l => / \/ /.test(l)) || '').split(' ')[0] || '').replace('/dev/', '').replace(/p\d+$/, '');
  const storage = sysDev && rdf('/sys/block/' + sysDev + '/device/type') === 'MMC' ? 'emmc' : /^mmcblk/.test(sysDev) ? 'sd' : sysDev ? 'disk' : 'unknown';
  const card = path.join(process.env.R36_OS_ROOT || '/', 'etc/r36'), onCard = existsSync(path.join(card, 'version')), board = boardOf((() => { try { return JSON.parse(rdf(path.join(card, 'device.json'))); } catch { return null; } })());
  const id = board ? board : /R36 ?Ultra|r36ultra/i.test(model) || (scrW === 720 && scrH === 720) ? 'r36ultra' : (scrW === 640 && scrH === 480 && (/rk3326|Rockchip/i.test(model) || onCard)) ? 'r36s' : ARG.offscreen ? 'offscreen' : 'other';
  let limits = null; const L = {maxTexture: 0x0D33, maxCubeTexture: 0x851C, maxRenderbuffer: 0x84E8, maxTextureUnits: 0x8872, maxVertexAttribs: 0x8869,
    maxVertexUniformVectors: 0x8DFB, maxFragmentUniformVectors: 0x8DFD, maxVaryingVectors: 0x8DFC, maxSamples: 0x8D57, maxDrawBuffers: 0x8824, max3dTexture: 0x8073, maxArrayLayers: 0x88FF, maxUniformBlockSize: 0x8A30};
  const dev = {id, model, screen: {w: scrW, h: scrH, aspect: +(scrW / scrH).toFixed(3), hz}, cpu: {cores, mhz}, ramMB: ram, storage,
    gpu: {renderer: glRenderer, version: glVersion, driver: /Mali-G31/.test(glRenderer) && !/Panfrost/i.test(glRenderer) ? 'mali-blob' : /Panfrost/i.test(glRenderer) ? 'panfrost' : 'other',
      extensions: String(glExt || '').split(/\s+/).filter(Boolean)},
    get online() { return process.env.ULTRA_NOWIFI !== '1' && (() => { try { return Object.entries(netCards()).some(([n, a]) => n !== 'lo' && a.some(x => x.family === 'IPv4' && !x.internal)); } catch { return false; } })(); },
    clockTrusted: existsSync('/sys/class/rtc/rtc0') || process.env.ULTRA_NOWIFI !== '1'};
  Object.defineProperty(dev.gpu, 'limits', {enumerable: true, get() { if (!limits && gl) { limits = {}; for (const [k, v] of Object.entries(L)) try { limits[k] = gl.getParameter(v); } catch { limits[k] = null; }
      limits.highpFragment = (() => { try { const f = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT); return !!f && f.precision > 0; } catch { return null; } })(); } return limits; }});
  dev.gpu.has = e => dev.gpu.extensions.includes(e) || dev.gpu.extensions.includes('GL_' + e);
  // the pad's own four buttons are read by their PLACE (ultra_padkind.mjs, 28 Dec 2026). swapAB: this kernel sends the R36S's A and B the other way round (EmuELEC's); our own card says 0 in ULTRA_PAD_SWAP_AB.
  // It is about the console's own pad only: a PlayStation or Xbox pad has a profile of its own
  dev.pad = {swapAB: process.env.ULTRA_PAD_SWAP_AB ? process.env.ULTRA_PAD_SWAP_AB === '1' : id === 'r36s'};
  // the sticks' raw range: the R36S's ADC sticks report 0 to 18, resting at 9 (evtest, 12 Dec 2026 run-3); they are turned
  // into the Ultra's units (-1800 to 1800, resting at 0) as they are read, so every reader (keys, Gamepad API, Settings) is the same
  if (id === 'r36s' && !process.env.ULTRA_PAD_RANGE) dev.pad.axisRange = [0, 18];   /* (0..18: EmuELEC's pad driver; our own R36S card's kernel 6.12 driver gives -1800..1800 and says so in ULTRA_PAD_RANGE) */
  DEVICE = dev;
  { const rj = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } }, {lockedRate, tierOf: tierIn} = await import('./kit/governor/index.mjs');
    const Q0 = rj(path.join(CFGDIR, 'quality.json'));
    // (a game measured or priced to hold more than 0.7 says so: quality.json tiers.<tier>.res. Its first start is then sharp, not after 20 s of climbing; what has held here before still wins)
    // (a Raspberry Pi: its own sizes, start and tier; the Ultra's figures were read for it by way of 'pc')
    const own = board ? boardTier(Q0, id) : tierIn(Q0, id).tier || {}, sizes = sizesFor(id, scrW, scrH), sameTv = !board || !sharpMem.h || sharpMem.h === scrH; LOCK = board ? lockedRate({tiers: {pc: own}}, id) : lockedRate(Q0, id); const r0 = own.res, floors = {...own.govern}; if (board) { delete floors.res; if (floors.lines > 0) floors.res = floors.lines / scrH; }
    govStart = board ? boardStart(sizes, scrH, sharpMem, own.lines) : startFrom(sharpWas === undefined ? r0 : sharpWas); govLeast = board ? boardStart(sizes, scrH, null, own.lines) : .7; pace.setCap(0); if (LIMITS) LIMITS.setBudget(1000 / pace.fps());
    govCuts = governOn(id, ARG.govern, !ARG.offscreen && (/rk3326|px30|rockchip|r36/i.test(model) || onCard)) && !cfg.home && !cfg.settingsApp && !cfg.storeApp && !STEP;
    GOV = createFrameGovernor({budgetMs: 1000 / pace.fps(), floors, sizes, start: govStart, cuts: govCuts, rests: sameTv ? sharpMem.rests : null, onSlow: x => log('too slow as it is', JSON.stringify(x))}); if (govCuts) log('frame governor on, budget', (1000 / pace.fps()).toFixed(1), 'ms (what is drawn changes; the rate and the clocks never do)'); log('locked rate', LOCK, ADAPTIVE ? '(adaptive pacer asked: not held)' : ''); }
  def('ultraTheme', THEME);   /* (the console's colours, kit/ui THEME: the home menu and Studio read them) */
  def('ultraDevice', dev); if (ARG.device) setTimeout(() => log('device', JSON.stringify(dev)), 2500).unref(); }   /* (--device: print it, for tests) */
// POWER (16 Dec merge): settings/power.mjs, mounted below, is the console's one clock writer; main's kit/governor clock plan is not run
// here. clocks stays null, so window.ultraPower.idle is a no-op door the shell may still call.
let clocks = null;
{ let ns = null; def('ultraNews', () => ns || (ns = newsSource())); }   // one turn per start
def('ultraPower', {idle: on => { if (clocks) clocks.idle(on); }, get state() { return clocks ? clocks.state() : null; }});
const KEYS = {Return: 'Enter', Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown', Space: ' ', Escape: 'Escape', PageUp: 'PageUp', PageDown: 'PageDown', Home: 'Home', Backspace: 'Backspace', Tab: 'Tab'};   // i18n-ok
// keys: the game's settings file may rename keys (keymap) and its own module may take keys first (host.keyFilters)
// HOME WHILE A GAME LOADS goes straight back to the menu: there is nothing to pause yet, and the home card could not be seen (the loading card,
// or a game with no picture of its own yet, is what the screen shows), so the press looked ignored (14 Dec)
const stillLoading = () => !cfg.home && !cfg.settingsApp && !cfg.storeApp && (card && !card.done || !card && !shownFrames || !!(G.ultraLoader && G.ultraLoader.S && !G.ultraLoader.S.done));
// (systemKey: ONE reader of the runtime's own that takes keys before every filter, for a question on a system layer. It is not in
// the list of filters, so nothing that walks or changes that list is handed it.)
let systemKey = null; const systemKeys = f => { systemKey = f; return () => { if (systemKey === f) systemKey = null; }; };
const keyFilters = [], KEYMAP = cfg.keymap || {}; let uiActive = () => false, homeKeyAt = -1e9;   /* (true while a menu is up: the stick then moves through it instead of steering) */
const uiNav = () => uiActive() || !!(G.__uiNav && G.__uiNav());
// shoulderKeys (ultra-game.json, e.g. {"R1": "v"}): in this game that button has a key of its own; without it B, R1, L2 and R2 all send a game the space key (ultra_settings.mjs KEYOF)
const SHOULDER = cfg.shoulderKeys || null;
// HOLD START (0.3.6): START held one second on its own is the way home in every game, the same path as the Home key below
// (the home card; with no system layer, back to the menu). START reaches a game as Escape, so a game sees START ON RELEASE:
// the press is held back while START is down, and a release before the second gives the game a whole press then (down, and
// up 60 ms later), the same for a game that reads keys or the pad's button 9 (ultra_pad.mjs hears holdStart.onTap). A hold that
// went home gives the game nothing. SELECT held as START goes down, or pressed while it is held, is the old SELECT + START
// (kept one more release as the fallback): START then goes straight through as before and the combo goes home.
// Not in the home menu, Settings or the Store (START is their own: the Store tab), nor while the Settings sheet or the keyboard
// is up (START acts at once there, as before); a game's own menus are part of the game and hold START too. ULTRA_HOLD_START=0 switches it off.
const HOLD_MS = 1000, holdStart = {pending: false, fired: false, pass: false, at: 0, tapAt: -1e9, sel: false, onTap: []};
holdStart.on = () => !cfg.home && !cfg.settingsApp && !cfg.storeApp && process.env.ULTRA_HOLD_START !== '0' && !(host.keyboardOpen && host.keyboardOpen()) && !(host.settings && host.settings.isOpen && host.settings.isOpen());
const selHeld = () => holdStart.sel || !!(host.pad && host.pad.held && host.pad.held(0x13a));
const ring = f => { try { if (host.system && host.system.holdRing) host.system.holdRing(f); } catch (e) { fault(e); } };
const goHome = () => { homeKeyAt = performance.now(); if (stillLoading()) { asked = true; return quit(0); } if (host.onHome && host.onHome()) return; asked = true; return quit(0); };
const passKey = (down, key) => { holdStart.pass = true; try { sendKey(down, key); } finally { holdStart.pass = false; } };
// (29 Dec 2026, ultra_press.mjs: a tap while the game stood still for seconds counted as held. The pad's own events say when START went down and up; no pad, a keyboard: when it is read)
const startWhen = () => { const n = performance.now(), w = host.pad && host.pad.when && host.pad.when(0x13b); return w && n - w.down < 60e3 ? w : {down: n, up: 0}; };
// true when the START key was taken here
const startGate = (down, repeat) => { const H = holdStart;
  if (down) { if (repeat) return H.pending || H.fired; if (!H.on() || selHeld()) return false; H.pending = true; H.fired = false; H.at = startWhen().down; return true; }
  if (H.fired) { H.fired = false; return true; }
  if (!H.pending) return false;
  H.pending = false; ring(null); const w = startWhen(); if (w.up && w.up - w.down >= HOLD_MS) { log('hold START: home, held while the game stood'); goHome(); return true; } H.tapAt = performance.now(); for (const f of H.onTap) try { f(); } catch (e) { fault(e); } passKey(true, 'Escape'); setTimeout(() => passKey(false, 'Escape'), 60);   // i18n-ok
  return true; };
setInterval(() => { const H = holdStart; if (!H.pending) return; const t = performance.now() - H.at;
  if (selHeld()) { H.pending = false; H.fired = true; ring(null); return; }   /* (SELECT + START: the combo's own way home) */
  if (t >= HOLD_MS) { pollKeys(); if (!H.pending) return;   /* (what waits to be read comes first: the button may have been let go long ago) */ H.pending = false; H.fired = true; ring(null); log('hold START: home'); goHome(); return; }
  if (t > 200) ring((t - 200) / (HOLD_MS - 200)); }, 30).unref();   /* (the ring shows after a fifth of a second: a tap never flashes it) */
// (the menu says when a button was last pressed, at most once a second: background work holds still while somebody uses it, the OS's hold.sh)
let pressAt = 0; const notePress = !cfg.home || ARG.offscreen && !process.env.R36_BG_RUN ? () => {} : () => { const n = performance.now(); if (pressAt && n - pressAt < 1000) return; pressAt = n; try { writeFileSync((process.env.R36_BG_RUN || '/run') + '/r36-last-press', readFileSync('/proc/uptime', 'utf8').split('.')[0] + '\n'); } catch {} };
let loadB = null;   // (ultra_loadback.mjs: B twice leaves a game that still loads)
const sendKey = (down, key, repeat = false) => { if (PRESSLOG && down) log('press', performance.now().toFixed(0), key); if (down) notePress(); if (key === 'c') holdStart.sel = down; if (down && !repeat && host.offPress && host.offPress({Enter: 'a', ' ': 'b', Backspace: 'b'}[key] || key)) return; if (host.filmTakes && host.filmTakes(down, key, repeat)) return; if (key === 'Escape' && !holdStart.pass && startGate(down, repeat)) return; if (loadB && loadB(down, key, repeat)) return; if (KEYMAP[key] !== undefined) key = KEYMAP[key]; const e = new KeyboardEvent(down ? 'keydown' : 'keyup', {key, code: key === ' ' ? 'Space' : key.length === 1 ? 'Key' + key.toUpperCase() : key, repeat, bubbles: true, target: document.body || G});   // i18n-ok
  if (down && key === 'Home') { if (holdStart.pending) { holdStart.pending = false; holdStart.fired = true; ring(null); } homeKeyAt = performance.now(); if (stillLoading()) { asked = true; return quit(0); } if (host.onHome && host.onHome()) return; asked = true; return quit(0); }   /* SELECT + START on the console: the home card (ultra_system.mjs); with no system layer, back to the console's menu */   // i18n-ok
  if (systemKey) { try { if (systemKey(e)) return; } catch (err) { fault(err); } }   /* (the system's own question is on screen: it takes every key, before any filter) */
  for (let i = 0; i < keyFilters.length; i++) { try { if (keyFilters[i](e)) return; } catch (err) { fault(err); } }
  // (a key goes to the page's body first and up to its document, then to the window, as in a browser: a game may listen on any of them)
  const at = document.body; if (at) { try { at.dispatchEvent(e); } catch (err) { fault(err); } e.target = at; if (e._halt || e._stop) return; }
  fire(e); };
// (host.sdlDrop: while the player's own button layout is in use the runtime makes the pad's keys itself from the pad, so the
// pad service's copies of those keys are dropped here; host.pad.pump reads the pad every tick for that)
let polling = false; const pollKeys = () => { if (polling) return; polling = true; try { if (host.pad && host.pad.pump) host.pad.pump(); const ev = native.poll(); if (host.parked) return; for (let i = 0; i < ev.length;) { if (ev[i] === 'q') { i++; quit(0); } else { const name = ev[i + 2], k = KEYS[name] || (name.length === 1 ? name.toLowerCase() : name); i += 4; if (host.sdlDrop && k !== 'Home' && host.sdlDrop(k)) continue; sendKey(!!ev[i - 3], k, !!ev[i - 1]); } } } finally { polling = false; } };   /* (never inside itself: a press that asks for what waits may come from the pads' own reader) */
def('ultraReadKeys', () => pollKeys());   // (for the menu's own long press: everything that waits is read before it says held)   // i18n-ok
// STANDING STILL UNDER THE HOME CARD, SETTINGS AND A DARK SCREEN (26 Dec 2026: Blackline drove on at 29 pictures a second under the card, its lap clock counting). Until 0.3.14 only a game with a copy of its picture was held, and only its
// pictures. Now every game is: one that draws straight to the screen draws one more picture, into a copy, and then stands (ultra_webgl2.mjs __keep); its clock and timers stop with it (ultra_gameclock.mjs), so nothing jumps afterwards.
// A game that must go on says so: window.ultraGoesOn (true, or a function that answers). One with an open line to others keeps its clock and timers, for its room would drop it: there it is as before 0.3.14. The menu and Settings are no games: also as before.
let asksHold = () => false, stopped = false, sinceAsk = -1;   // (sinceAsk: how many pictures it had made when it was asked to stand: it makes one more, in which a game that looks sees the card)
 const goesOn = () => { try { const f = G.ultraGoesOn; return typeof f === 'function' ? !!f() : !!f; } catch (e) { fault(e); return false; } };
const withOthers = () => { try { return !!(G.ultraNet && G.ultraNet.inRoom) || !!(host.lines && host.lines.size); } catch { return false; } };
const standStill = () => { if (quitting) return; /* (it is being left: ultra_gameclock.mjs leave has the timers) */ const on = asksHold() && !!gl, all = on && ISGAME && !!CLOCK && shownFrames > 0 && !withOthers(), was = stopped;
  if (gl && ISGAME) gl.__keep(all && !goesOn());
  sinceAsk = !on ? -1 : sinceAsk < 0 ? rafRuns : sinceAsk; stopped = on && gl.__hasCopy() && !(ISGAME && (goesOn() || rafRuns === sinceAsk && rafQ.length)); if (CLOCK && !away && CLOCK.hold(all && !goesOn() && (stopped || !rafQ.length)) && !CLOCK.held) { gapLast = limLast = govLast = 0; govRun = -1; } if (stopped !== was) log(stopped ? 'the game stands still' : 'the game goes on'); };
const G0 = performance.now(); let nextAt = 0, paused = () => stopped, busyAt = 0;   /* (busyAt: the last tick that had a frame to run; 2 s after it the loop wakes every other refresh: an idle menu used 15 % of the processor at one tick a refresh) */
// A LAYER OVER A PAGE THAT STANDS STILL (20 Dec 2026, the first start of 0.3.10 on the R36 Ultra: each letter of the Wi-Fi password showed up to 20 s later). A canvas of the screen's own size is drawn straight to the
// screen and no copy of it is kept, so a changed layer (the keyboard, a question, a notice) can only be shown with a new picture of the page. A page that moves makes one by itself; a still one is asked: window.ultraFrame
// (the menu), else its ultraSystemRedraw, else it is told its size again, as a browser would after a change. Asked again after a quarter of a second if no picture came
let askedAt = -1e9; const askPage = t => { if (t - askedAt < 250) return; askedAt = t; const f = G.ultraFrame || G.ultraSystemRedraw; try { if (typeof f === 'function') f(); else G.dispatchEvent(new Event('resize')); } catch (e) { fault(e); } };
// (one wait at a time; host.tickNow, below: the next tick at once, for a button pressed in the dark, where the loop comes round once a second: ultra_dark_rest.mjs)
let tickT = 0; const nextTick = ms => { clearTimeout(tickT); tickT = setTimeout(tick, ms); };
function tick() {
  if (quitting) return;
  if (WD) WD.beat();
  const t = performance.now(), r0 = RNOW();
  if (!STEP && t < nextAt - .25) { nextTick(Math.max(0, Math.ceil(nextAt - t - .9))); return; }   /* (a timer may fire a little early: one tick a refresh) */
  if (devFrame) { const a = performance.now(); try { pollKeys(); } catch (e) { fault(e); } devCost.input += performance.now() - a; } else try { pollKeys(); } catch (e) { fault(e); }
  // (the runtime's own Settings sheet pauses the game: its frames wait, and the last picture is shown again with the sheet
  // over it, only when the sheet changed; a game whose canvas is the screen itself has no kept picture and is not paused)
  standStill(); if (paused() || !rafQ.length) { if (gl && layersChanged()) { if (gl.__hasCopy()) present(); else askPage(t); } }
  else if (rafQ.length) {
    if (t !== ft) { ft = t; go = pace.on(t); if (go) frames++; }
    if (go) { rafRuns++; const a = performance.now(), ra = RNOW(), sw = gl ? gl.__swapMs() : 0; const gt = CLOCK ? CLOCK.at(t) : t; rafQ.run(gt, fault); G.__P('idle'); const d = performance.now() - a; js += d; pace.js(d + simLast - (gl ? gl.__swapMs() - sw : 0));   /* (a game that shows its own picture, window.ultraPresent, waits for the chip inside its frame: not game code) */ if (d + simLast > worst) worst = d + simLast; longFrame(d + simLast); if (playAt) { frameMs.push(d + simLast); frameAt.push(a - playAt); if (gapLast) { gapMs.push(a - gapLast); first30.shown(a, gapLast, playAt); } gapLast = a; } if (playAt && a - playAt < 5000) early.push(d + simLast);
      const rb = RNOW(), still = !!gl && !gl.__dirty(); let shown = false; if (gl && (gl.__dirty() || (gl.__hasCopy() && layersChanged()))) { present(); shown = true; } if (STEP && gl) gl.finish(); pace.turn(performance.now() - t + simLast);
      if (LIMITS && shown) { const re = RNOW(), sp = gl.__last ? gl.__last() : [0, 0, 0]; limRec = LIMITS.frame({frameMs: STEP ? re - r0 : limLast ? re - limLast : re - r0, jsMs: rb - ra + simLast, drawMs: sp[0] + sp[1], swapMs: STEP ? sp[2] + (re - rb - sp[0] - sp[1] - sp[2]) : sp[2]}); limLast = re; }
      // (a game that shows its picture itself, window.ultraPresent, hands it over inside its own frame: that wait is not its code. still: only a layer over the picture changed, as on a result page: nothing the keeper could cut, 26 Dec, Room Raider)
      const ownSwap = gl && !shown ? gl.__swapMs() - sw : 0; if ((shown && !still || ownSwap > 0) && pace.locked() && ISAPP && !STEP) { const re = RNOW(), sp = gl.__last ? gl.__last() : [0, 0, 0]; GOV.frame(limRec || {frameMs: govLast ? re - govLast : re - r0, jsMs: rb - ra + simLast - ownSwap, drawMs: shown ? sp[0] + sp[1] : 0, swapMs: shown ? sp[2] : ownSwap}, !!playAt && playing() && !stillLoading(), {cool: COOL(), hot: HOT(), sizeFixed: pace.sizeFixed() || !G.__r, sinceStart: govAt ? r0 - govAt : null, follows: rafRuns === govRun + 1}); govLast = re; govAt = r0; govRun = rafRuns;
        if (!govSaid && govCuts && playAt && !G.__r && !pace.sizeFixed() && playing() && performance.now() - playAt > 8000) { govSaid = 1; log('this game has no size to change: it draws at', scrW + 'x' + scrH, 'whatever that costs (it never gave its renderer: window.__r)'); } }
      if (devFrame) { const all = performance.now() - t; devFrame(t, d + simLast, {present: devCost.present, input: devCost.input, audio: devCost.audio, loop: Math.max(0, all - d - devCost.present - devCost.input)}, limRec); devCost.present = devCost.input = devCost.audio = 0; } limRec = null;
      if (STEP && !stepAt && (() => { try { return started(); } catch { return false; } })()) { stepAt = VT; let a = (+ARG.seed || 1) >>> 0; Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
      if (STEP && stepAt) { stepN++; if (ARG.stepshots && stepN % (+ARG.stepshots || 1) === 0) try { savePng(path.join(ARG.stepdir || '.', 'step-' + String(stepN).padStart(5, '0') + '.png')); } catch (e) { fault(e); } if (stepN >= STEP) quit(0); } } }   /* (a game that has not shown its picture itself: shown now, as a browser would after the frame) */
  if (devFrame) { const a = performance.now(); try { sound.poll(); } catch (e) { fault(e); } devCost.audio += performance.now() - a; } else try { sound.poll(); } catch (e) { fault(e); }
  if (STEP) { VT += pace.slot(); setImmediate(tick); return; }   /* (step mode: the next frame at once, one refresh later on its own clock) */
  const slot = pace.slot(), now = performance.now(); if (go && ft === t) work += now - t;
  if (rafQ.length || go && ft === t) busyAt = now;
  const at = Math.max(now, nextAt + .01) - G0, wait = (Math.floor(at / slot) + 1) * slot - (now - G0) + (now - busyAt > 2000 ? slot : 0);   /* (18 Dec: the grid has its own fixed start G0, not the report's t0 that moved every 5 s; and the next line is never the one this tick was for: a wake just before its line ran twice in one refresh and was counted as a refresh, dev/pacing/tickbench.mjs) */
  nextAt = now + wait; let rest = wait; if (dueAt && wait >= 5) { closeWindow(); rest = nextAt - performance.now(); } else if (REPORT.open || LOOKS.open) { turnAt = now; if (REPORT.turn(wait) || LOOKS.turn(wait)) rest = nextAt - performance.now(); } nextTick(Math.max(resting(), 0, Math.floor(rest)));   /* (dark and at rest: once a second, a picture then only if something on it changed, so that the first thing seen on waking is right) */
}
// the report every 5 seconds, in the shim's own fields, to the console's game server log (and kept for --report)
// (inPlay: how much of the time since play began the game said it was being played; its signal drops on a title, pause or menu)
const LIVE_CODE = (() => { try { return readFileSync(path.join(CFGDIR, '.code'), 'utf8').trim() || null; } catch (e) { return null; } })();   /* (15 Dec: the game's git short hash, written by the script that ships it; live telemetry merges play into power.json only on the same code) */
const reports = [], inPlay = {n: 0, on: 0, wn: 0, won: 0};
const {makeLater, keepCode} = await import('./ultra_later.mjs'), LATER = makeLater({log}), LIVEF = process.env.ULTRA_LIVE_FILE || '/run/ultra-live.json'; process.on('exit', () => LATER.atExit());
if (ARG.report) setInterval(() => { if (!playAt || quitting) return; const on = playing() ? 1 : 0; inPlay.n++; inPlay.wn++; inPlay.on += on; inPlay.won += on; }, 250).unref();
// (23 Dec 2026) A window is marked by what it HOLDS: play closes the running one as it starts (cut 'play', playing false, with its own frames and ms), so
// "playing": true never holds the end of a load again (a large game: play from 8.64 s, its first "playing" window ran from 5 s). Pause needs no cut: "playing" means
// play has begun and stays true, and "play" is the share of the window really played. A run that ends before one whole window of play reports the part it has ('end').
// (26 Dec 2026, ultra_report.mjs) closeWindow only takes the numbers, all at one moment; these pieces do the rest, one after a picture that left time for it
const WINS = new WeakMap();
const REPORT = makeReporter({wrong: e => fault(e), steps: [
  ['limits', r => { const w = WINS.get(r); if (w && w.length) r.lim = LIMITS.window(w); WINS.delete(r); }],
  ['sound', (r, last) => { if (!r.snd || !SOUNDS) return; if (last) return void SOUNDS.add(r.snd); let on = true; REPORT.stop = () => { on = false; }; return SOUNDS.later(r.snd, () => on); }],
  ['hand', (r, last) => { if (!last && WD && WD.report && WD.report({report: r, file: LIVEF, head: liveHead()})) return true; }],
  ['log', r => { log(JSON.stringify(r)); }],
  ['live', r => { LATER.put(LIVEF, JSON.stringify({...liveHead(), ...r})); }],   /* (22 Dec 2026, ultra_later.mjs: the same file, whole at every moment; 15 Dec: the live telemetry agent reads this RAM file, ultra-live-agent.py) */]});
const LOOKS = makeLooks({wrong: e => fault(e)});
const liveHead = () => ({game: GAME, code: LIVE_CODE, at: Date.now(), faults, lastFault: faultList.length ? faultList[faultList.length - 1].slice(0, 300) : null});
const closeWindow = cut => { const t = performance.now(), k = frames || 1, u = G.__ufast ? G.__ufast.stats() : null, R = G.__r, gp = PROF ? native.glprof() : [0, 0];
  const r = {fps: +(frames * 1000 / Math.max(1, t - t0)).toFixed(1), jsms: +((js + sim) / k).toFixed(2), work: +((work + sim) / k).toFixed(2), worst: +worst.toFixed(0), cap: +pace.fps().toFixed(0), late: Math.round(pace.late() * 100), ready: Math.round(pace.ready()), lag: +(lag / k).toFixed(2),
    res: G.__res ? +G.__res().toFixed(2) : 1, ucalls: u ? Math.round(u[0] / k) : 0, utris: u ? Math.round(u[1] / k) : 0, gc: gcs.n, gcmax: +gcs.max.toFixed(1), glms: +(gp[0] / 1e6 / k).toFixed(2), glcalls: Math.round(gp[1] / k), temp: status.temp, playing: !!playAt, rep: REPORT.last()};
  if (cut) { r.cut = cut; r.frames = frames; r.ms = Math.round(t - t0); }
  if (inPlay.wn) { r.play = +(inPlay.won / inPlay.wn).toFixed(2); inPlay.wn = inPlay.won = 0; }
  { const g = native.gstat(); r.draws = Math.round(g[0] / k); r.tris = Math.round(g[1] / k); if (g[2]) { r.gsync = +(g[3] / k).toFixed(2); r.gwait = +(g[4] / k).toFixed(2); r.swait = +(g[5] / k).toFixed(2); r.gbusy = +(g[6] / k).toFixed(2); } }
  // (23 Dec 2026) size: what the 3D is really drawn at, whatever the canvas says; full: passes over all of it a picture; res, above, is the share the runtime asked for (0: the game did not hand its renderer over, so nobody here lowered it)
  if (gl && gl.__size3d) { const z = gl.__size3d(); if (z) { r.size = z.w + 'x' + z.h; r.screen = innerWidth + 'x' + innerHeight; r.full = +(z.small / k).toFixed(1); } }
  if (gl && gl.__times) { const pt = gl.__times(); r.lay = +(pt[0] / k).toFixed(2); r.draw = +(pt[1] / k).toFixed(2); r.swap = +(pt[2] / k).toFixed(2); }
  if (LIMITS) { const w = LIMITS.cut(); if (w.length) { WINS.set(r, w); r.lim = null; } }
  if (govCuts) r.gov = GOV.level();
  { const q = sound && sound.stats && sound.stats(); if (q && q.length > 7) r.snd = {gap: Math.round(q[4] * 1e3), mix: +(q[5] * 1e3).toFixed(1), lock: +(q[6] * 1e3).toFixed(1), late: q[7], ...(q.length > 19 && {held: q[18], heldMB: +(q[19] / 1e6).toFixed(1)}), ...ownSound(q)}; }   // (23 Dec) why sound breaks up: longest wait between two calls for sound, longest mix, longest hold of its lock (ms), calls later than the queue can bear, and (24 Dec) our own writer's breaks and near misses; then ultra_sound_watch.mjs: the thread's own wait for a core, its page faults, its core and the cause
  if (PROF) { r.parts = {}; for (const p in parts) { r.parts[p] = +(parts[p] / k).toFixed(2); parts[p] = 0; } }
  if (playAt) { total.frames += frames; total.js += js + sim; total.gl += gp[0] / 1e6; total.glCalls += gp[1]; total.ms += t - t0; if (PROF) { total.parts = total.parts || {}; for (const p in r.parts) total.parts[p] = (total.parts[p] || 0) + r.parts[p] * k; } }
  reports.push(r); REPORT.add(r);
  if (ARG.verbose) ufetch('/beacon?fps=' + r.fps + '&jsms=' + r.jsms + '&worst=' + r.worst + '&ucalls=' + r.ucalls + '&utris=' + r.utris + '&res=' + r.res + '&cap=' + r.cap + '&late=' + r.late + '&ready=' + r.ready + '&lag=' + r.lag + '&gc=' + r.gc + '&gcmax=' + r.gcmax + (r.temp != null ? '&temp=' + r.temp : '') + (G.__ubeacon ? G.__ubeacon() : '') + '&page=/' + GAME + '/fast').catch(() => {});   /* (only on a run that asks: no launcher listens to it, and the request was made on the game's thread) */
  frames = 0; js = 0; worst = 0; sim = 0; work = 0; lag = 0; t0 = t; gcs.n = 0; gcs.max = 0; dueAt = 0; REPORT.took('take', performance.now() - t); if (cut) { REPORT.stop && REPORT.stop(); REPORT.end(); } };
let dueAt = 0, turnAt = 0; setInterval(() => { const n = performance.now(); if (dueAt) closeWindow(); else if (n - t0 >= 5000) dueAt = n; if (n - turnAt > 1000) for (let i = 0; i < 6 && REPORT.turn(1e9); i++); }, 1000).unref();   // (due: the next picture that leaves time ends the window. None did for a second, a pause or the menu over it: it is done here, the pieces too)

// ---- no pad service (a card install on an R36S): the Gamepad API is filled from the raw pad itself, the same shape the
// Ultra's service gives (sticks as axes 0-3, L2/R2 as buttons 6/7; the face buttons arrive as keys, so they are not
// repeated here and a game reading both never acts twice). "pad": false in a game's settings switches it off.
// A game with a "layout" (kit/controls) gets the full pad instead, ultra_pad.mjs below: both sticks and every button apart.
const FULLPAD = !!(cfg.layout && cfg.layout.type);
if (!ARG.pad && cfg.pad !== false && !FULLPAD) {
  const stick = {id: 'pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({length: 17}, () => ({pressed: false, touched: false, value: 0}))};
  const dz = v => Math.abs(v) < .12 ? 0 : v;
  Object.defineProperty(pads, 'open', {get: () => !!(host.pad && host.pad.real), configurable: true});
  pads.list = [stick];
  pads.refresh = () => { const a = host.pad.axes, h = host.pad.held; if (host.stickMenu && host.stickMenu()) { stick.axes.fill(0); } else { stick.axes[0] = dz(a[0]); stick.axes[1] = dz(a[1]); stick.axes[2] = dz(a[3] || a[2]); stick.axes[3] = dz(a[4] || 0); }
    for (const [i, c] of [[6, 0x138], [7, 0x139]]) { const on = h(c); stick.buttons[i].pressed = stick.buttons[i].touched = on; stick.buttons[i].value = on ? 1 : 0; } stick.timestamp = performance.now(); };
}
// ---- the sticks: ultra-padkeys sends "gas brake steer" on port 8081 while a game holds the line open (as in the shim) ----
if (ARG.pad && FULLPAD) {   /* (the line is held open so the pad service sends no stick keys; what it says is not used: the full pad reads the sticks themselves) */
  const hold = () => { if (quitting) return; let gone = false; const lost = () => { if (gone) return; gone = true; setTimeout(hold, 1500).unref(); }; const rq = http.get(ARG.pad, r => { r.resume(); r.on('end', lost); r.on('error', lost); }); rq.on('error', lost); }; hold(); }
let padLine = null;   /* (a devkit replay sends this line itself, ultra_devkit.mjs padService; padLine.mine: what the service says is then left unread) */
if (ARG.pad && cfg.pad !== false && !FULLPAD) {   /* ("pad": false in a game's settings: the game reads keys only, and the pad service then sends the stick as keys itself) */
  const stick = {id: 'Ultra right stick', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({length: 17}, () => ({pressed: false, touched: false, value: 0}))};   // i18n-ok
  const set = (b, v) => { b.value = v; b.pressed = b.touched = v > .5; }, RAW = Q.get('stick') === 'raw', EXPO = .3, GEXP = 1.4, ped = [{v: 0, e: GEXP}, {v: 0, e: 1}]; let sx = 0, sui = false, navDir = 0, navAt = 0;
  G.__ustickRaw = RAW; G.__ustickEnv = Q.get('stick') === 'env'; G.__utrace = Q.get('trace') === '1';
  const out = p => RAW ? p.v : p.v <= 0 ? 0 : Math.pow(Math.max(0, Math.min(1, p.v)), p.e);
  pads.list = [stick];
  pads.refresh = () => { set(stick.buttons[7], out(ped[0])); set(stick.buttons[6], out(ped[1])); if (host.stickMenu && host.stickMenu()) { set(stick.buttons[7], 0); set(stick.buttons[6], 0); sui = true; } else sui = uiNav(); stick.axes[0] = sui ? 0 : RAW ? sx : sx * (1 - EXPO + EXPO * sx * sx); stick.timestamp = performance.now(); };
  const navKey = d => sendKey(true, d < 0 ? 'ArrowLeft' : 'ArrowRight');   // i18n-ok
  const nav = x => { const d = x < -.55 ? -1 : x > .55 ? 1 : Math.abs(x) < .3 ? 0 : navDir; if (d !== navDir) { navDir = d; if (d) { navKey(d); navAt = performance.now() + 420; } } };
  setInterval(() => { if (navDir && performance.now() > navAt) { if (uiNav()) { navKey(navDir); navAt = performance.now() + 170; } else navDir = 0; } }, 50).unref();
  const take = padLine = (g, b, x) => { const ui = uiNav();
        if (host.stickFx) [g, b, x] = host.stickFx(g, b, x, ui);   /* (the player's stick settings: dead zone, sensitivity, up/down swapped, stick as D-pad) */
        ped[0].v = g; ped[1].v = b; sx = x; sui = ui; if (ui && !host.stickMenu) nav(x); else navDir = 0; };
  const connect = () => { if (quitting) return; const rq = http.get(ARG.pad, r => { pads.open = true; let buf = ''; r.setEncoding('utf8');
      r.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line.startsWith('data:')) continue; const v = line.slice(5).trim().split(' '); if (!take.mine) take(+v[0] || 0, +v[1] || 0, +v[2] || 0); } });
      r.on('end', lost); r.on('error', lost); });
    rq.on('error', lost); let gone = false; function lost() { if (gone) return; gone = true; pads.open = false; ped[0].v = ped[1].v = 0; sx = 0; navDir = 0; setTimeout(connect, 1500).unref(); } };
  connect(); }

// ---- scripted keys (ultra-press's wording), pictures, the end ----
// (16 Dec) key names match in any case: "Enter" in a key walk was sent as the letter key "enter" and never left the title
const keyName = k => ({ENTER: 'Enter', LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', SPACE: ' ', ESC: 'Escape', PGUP: 'PageUp', PGDN: 'PageDown', BACKSPACE: 'Backspace', TAB: 'Tab', HOME: 'Home'}[k.toUpperCase()] || k.toLowerCase());   // i18n-ok
// pad buttons by name (tests): the key the console's pad service (ultra-padkeys MAP) sends for that button, and its
// button code, which is marked as just pressed so the shared space key is told apart as a real press would be
const PADB = {A: ['Enter', 0x131], B: [' ', 0x130], X: ['s', 0x133], Y: ['r', 0x134], L1: ['x', 0x136], R1: [' ', 0x137], L2: [' ', 0x138], R2: [' ', 0x139], SELECT: ['c', 0x13a], START: ['Escape', 0x13b], DUP: ['PageUp', 0x220], DDOWN: ['PageDown', 0x221], DLEFT: ['ArrowLeft', 0x222], DRIGHT: ['ArrowRight', 0x223]};   // i18n-ok
if (cfg.home) Object.assign(PADB, {R1: ['e', 0x137], L2: ['q', 0x138], R2: ['f', 0x139]});   /* (a test's PAD_ press in the menu: each button has its own key there, as on the console: ultra_settings.mjs FULLKEYS) */   // i18n-ok
const PADNAME = {0x131: 'A', 0x130: 'B', 0x133: 'X', 0x134: 'Y', 0x136: 'L1', 0x137: 'R1', 0x138: 'L2', 0x139: 'R2', 0x13a: 'SELECT', 0x13b: 'START', 0x13d: 'L3', 0x220: 'UP', 0x221: 'DOWN', 0x222: 'LEFT', 0x223: 'RIGHT'};
// LS(x,y) and RS(x,y), -1..1 of the stick's travel, down positive, through the device's own steps (the R36S reads 0 to 18)
const STICK = /^(LS|RS)\((-?[\d.]+),(-?[\d.]+)\)$/, tilt = (which, x, y) => { const q = DEVICE && DEVICE.id === 'r36s' ? 9 : 1800, raw = v => Math.round(Math.round(v * .78 * q) * 1800 / q); host.pad.feed(3, which === 'LS' ? 0 : 3, raw(x)); host.pad.feed(3, which === 'LS' ? 1 : 4, raw(y)); };
let keysLeft = null;   // the --keys steps not yet played: a reload hands them to the next start (13 Dec: On the Wing's back-to-map reload left a sim run with no keys and no end)
async function playKeys(spec, main) { const sleep = s => STEP ? new Promise(r => { const until = VT + s * 1000, go = () => (VT >= until ? r() : setImmediate(go)); go(); }) : new Promise(r => setTimeout(r, s * 1000));   /* (step mode: waits in the game clock) */
  const steps = spec.split(/\s+/).filter(Boolean);
  for (const [n, step] of steps.entries()) { if (main) keysLeft = steps.slice(n + 1).join(' '); const [what, secs] = step.split(':'); if (what === 'wait') { await sleep(+secs); continue; }
    // (17 Dec, 0.3.7 preflight) steps that wait on the game, not the clock: a walk of fixed waits pressed ENTER before BLACKLINE's
    // menu took input when the build box was busy, so the load-bar test never reached play. "ready": the game's load is done
    // (ultra-load ready). "KEY@play": press KEY, let the game draw 15 frames, again, until it is in play (a press also closes its opening
    // controls picture, as a player's would); the game's own pace sets the gaps. One deadline for the whole wait: 60 s, then a fault.
    if (what === 'ready') { try { await waitFor(() => G.__ultraLoad && G.__ultraLoad.readyMs != null, 60000); } catch (e) { fault(new Error('key walk: the game never finished loading')); return; } continue; }
    if (/@play$/i.test(what)) { const k = keyName(what.slice(0, -5)), inPlay = () => host.playState ? host.playState() === 'play' : rawPlaying(), end = performance.now() + 60000;
      while (!inPlay()) { if (performance.now() > end) { fault(new Error('key walk: ' + what + ' never reached play')); return; }
        sendKey(true, k); const r0 = rafRuns; await waitFor(() => rafRuns - r0 >= 2, 60000).catch(() => {}); sendKey(false, k);
        const r1 = rafRuns; await waitFor(() => inPlay() || rafRuns - r1 >= 15, 60000).catch(() => {}); }
      continue; }
    for (let i = 0; i < 200 && host.pictureUp && host.pictureUp(); i++) await sleep(.05);   /* (the opening controls picture would take this press) */
    const all = what.split('+'), sticks = all.map(k => STICK.exec(k)).filter(Boolean), raw = FULLPAD ? all.map(k => /^PAD_/.test(k) && PADB[k.slice(4)]).filter(Boolean) : [];
    for (const m of sticks) tilt(m[1], +m[2], +m[3]); for (const b of raw) host.pad.feed(1, b[1], 1);
    const ks = all.filter(k => !STICK.test(k) && !(FULLPAD && /^PAD_/.test(k) && PADB[k.slice(4)])).map(k => { const b = /^PAD_/.test(k) && PADB[k.slice(4)]; if (b && host.pad.mark) host.pad.mark(b[1]); return b ? b[0] : keyName(k); }); for (const k of ks) sendKey(true, k); await sleep(+secs || .1); for (const k of ks) sendKey(false, k); for (const b of raw) host.pad.feed(1, b[1], 0); for (const m of sticks) if (!STICK_HELD(steps[n + 1], m[1])) tilt(m[1], 0, 0); } }
const STICK_HELD = (next, which) => !!next && next.split(':')[0].split('+').some(k => k.startsWith(which + '('));   /* (a stick moves straight from one tilt to the next) */
function finish(code) {
  try { if (clocks) clocks.restore(); } catch {}   /* (the power plan's clocks back before the menu: the SIGKILL below skips exit) */
  if (playAt && !total.ms) try { closeWindow('end'); } catch (e) { console.error(e); }
  try { if (REPORT.stop) REPORT.stop(); REPORT.end(); } catch (e) { console.error(e); }   /* (29 Dec 2026: a window that closed a few pictures ago has its line still on the way) */
  const drove = playAt ? (performance.now() - playAt) / 1000 : 0, sorted = [...frameMs].sort((a, b) => a - b), pct = p => sorted.length ? +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(2) : 0;
  const out = {faults, faultList, sound: SOUNDS ? SOUNDS.total() : null, droveSeconds: +drove.toFixed(1), reportMs: REPORT.cost(), looksMs: LOOKS.cost(), playShare: inPlay.n ? +(inPlay.on / inPlay.n).toFixed(2) : null, qa: null, frames: total.frames, fps: total.ms ? +(total.frames * 1000 / total.ms).toFixed(1) : 0, codeMsPerFrame: total.frames ? +(total.js / total.frames).toFixed(3) : 0,
    glMsPerFrame: total.frames ? +(total.gl / total.frames).toFixed(3) : 0, glCallsPerFrame: total.frames ? Math.round(total.glCalls / total.frames) : 0, frameMs: {p50: pct(.5), p85: pct(.85), p99: pct(.99), max: pct(1)}, pacing: (() => { const g = [...gapMs].sort((x, y) => x - y), q = p => g.length ? +g[Math.min(g.length - 1, Math.floor(g.length * p))].toFixed(1) : 0; return {frames: g.length, p50: q(.5), p99: q(.99), max: q(1), over50: gapMs.filter(x => x > 50).length, low1fps: q(.99) ? +(1000 / q(.99)).toFixed(1) : 0, medFps: q(.5) ? +(1000 / q(.5)).toFixed(1) : 0}; })(), firstPlay: first30.r, earlyPlay: {windowMs: 5000, frames: early.length, maxMs: early.length ? +Math.max(...early).toFixed(1) : 0, over50: early.filter(x => x > 50).length, builds: {windowMs: 2000, ...builds}},
    playStates: playState ? playState.states() : null,
    parts: total.parts ? Object.fromEntries(Object.entries(total.parts).map(([k, v]) => [k, +(v / total.frames).toFixed(3)])) : null,
    gc: {count: gcs.list.length, longestMs: gcs.list.reduce((m, g) => Math.max(m, g[1]), 0), totalMs: +gcs.list.reduce((m, g) => m + g[1], 0).toFixed(1), major: gcs.list.filter(g => g[2] !== 1).length}, rssMB: Math.round(process.memoryUsage().rss / 1048576), pace: pace.stat(), reports, renderer: glRenderer};
  if (ISAPP && playAt) { out.governor = GOV.report(); GOV.open(); }   /* (what this run showed is chosen now, for the next start) */
  if (LIMITS) { try { LIMITS.setBudget(1000 / pace.fps()); out.limits = LIMITS.summary(); if (govCuts) out.limits.governor = {steps: GOV.report().steps}; if (STEP) out.limits.step = {frames: stepN, seed: +ARG.seed || 1};
    if (ARG.frames) writeFileSync(ARG.frames, LIMITS.frames().map(f => JSON.stringify(f)).join('\n') + '\n'); } catch (e) { console.error(e); } try { LIMITS.close(); } catch {} }
  try { if (watch) out.screen = watch.finish(); } catch (e) { console.error(e); }
  for (const st of stores) st.flush();
  if (ISAPP && !pace.sizeFixed() && (GOV.held() !== sharpWas || GOV.rests().length) && (sharpWas !== undefined || GOV.held() > govLeast || GOV.rests().length)) try { writeFileSync(SHARPF + '.new', JSON.stringify({res: GOV.held(), h: scrH, rests: GOV.rests()})); renameSync(SHARPF + '.new', SHARPF); } catch {}
  try { for (const f of host.onFinish) f(); } catch (e) { console.error(e); }   /* (the settings: the screen is lit again if it was dimmed for idle) */
  try { if (host.report) out.qa = host.report(); } catch (e) { out.qa = String(e); }
  { const how = asked || !code ? 'menu' : 'error'; for (const f of host.onDone || []) try { f(out, how); } catch (e) { console.error(e); } }   /* (ultra_play.mjs: the play report and the rating rule) */
  if (sharpSteps.length) out.sharpSteps = sharpSteps; if (process.env.ULTRA_RAW) out.raw = {playAtMs: Math.round(playAt), uptimeAtPlay: playAt ? Math.round(process.uptime() * 1000 - (performance.now() - playAt)) : 0, frameMs: frameMs.map(x => +x.toFixed(2)), frameAt: frameAt.map(x => Math.round(x)), gap: gapMs.map(x => +x.toFixed(1)), gc: gcs.list};
  if (ARG.report) try { writeFileSync(ARG.report, JSON.stringify(out, null, 1)); } catch (e) { console.error(e); }
  log('done', JSON.stringify({...out, reports: undefined, faultList: out.faultList.map(f => f.slice(0, 200))}));
  // (98: it ended by itself before anybody could play, and nobody asked it to: the menu says it did not start, instead of just being there again)
  const never = !playAt && !cfg.home && !cfg.settingsApp && !cfg.storeApp && !ARG.offscreen && !ARG.seconds && !STEP;
  const end = () => { try { native.aClose(); native.close(); } catch {} if (!cfg.home && !ARG.offscreen) leave.gone(); process.exit(asked ? 0 : code || (faults ? 1 : never ? 98 : 0)); };
  if (lastKept) { try { sound.park(); } catch {} leave.wakeMenu(wroteSave && !saveBad).then(ok => { log('menu under the game:', ok ? 'drawn' : 'not ready', 'at', Date.now()); if (!ok) return end();
    if (ok !== 'aside') leave.gone(); logFlush(); process.kill(process.pid, 'SIGKILL'); });   /* (everything is saved and the menu is drawn: freeing the graphics one by one took 0.5 s with the game's window still up) */
  } else end(); }
process.on('SIGINT', () => quit(0)); process.on('SIGTERM', () => { asked = true; let told = 0; const go = () => { const n = performance.now(); if (!quitting && (host.ai && host.ai.stays() || told && (n - told < LEAVE_MS || n - told < SAVE_MS && stillSaving()))) { if (!told) { told = n; for (const st of stores) st.flush(); bye(); } setTimeout(go, 15); } else quit(0); }; go(); });   /* (stays: it holds its last picture for the version that comes, which is still reading its files; 2.5 s at most. Its game is told and saves at once meanwhile, so it goes the moment the other is ready) */

// ---- start: the game's own module files, untouched ----
// (a module the page made itself, import(URL.createObjectURL(blob)): the loader runs beside this thread and asks it for the text)
const hookData = {site: pathToFileURL(SITE).href + '/', own: LIVE_MENU ? pathToFileURL(LIVE_MENU).href + '/' : '', real: (() => { try { return pathToFileURL(realpathSync(path.join(AT, GAME))).href + '/'; } catch { return ''; } })(), inline: inlineModules, imports: Object.fromEntries(Object.entries(importMap).map(([k, v]) => [k, new URL(v, PAGEURL).href]))};
if (registerHooks && !process.env.ULTRA_ASYNC_HOOKS) {
  // in this thread, no round trips (ultra_loader.mjs syncHooks); a blob's text is read as its address is made, so a blob module can be loaded
  const blobText = new Map(), mk = URL.createObjectURL;
  if (!PIN) URL.createObjectURL = b => { const u = mk.call(URL, b); try { if (b && /javascript|ecmascript|module/.test(b.type || '')) b.text().then(t => blobText.set(u, t)); } catch {} return u; };
  const {syncHooks} = await import('./ultra_loader.mjs');
  registerHooks(syncHooks({...hookData, fs: {readFileSync}}, blobText, () => { if (card && !card.done) card.file(1); else { const L = G.ultraLoader; if (L && L.read && L.read()) present(); } }));
  // (a pinned remote control app: no module it made itself, none from the network, none of another game's; asked first, before the hooks above)
  if (PIN) registerHooks({load(url, context, next) { if (!PIN.mayLoad(url, HERE)) throw new Error('not in the reviewed copy of this app: ' + String(url).slice(0, 80)); return next(url, context); }});
} else {
const blobAsk = new MessageChannel(); blobAsk.port1.on('message', async u => { if (u && u.read) { if (card && !card.done) card.file(u.read); return; } let text = null; try { text = await resolveObjectURL(u).text(); } catch {} blobAsk.port1.postMessage({u, text}); }); blobAsk.port1.unref();
register('./ultra_loader.mjs', import.meta.url, {transferList: [blobAsk.port2], data: {port: blobAsk.port2, ...hookData}});
}
// (a selector is looked up once and the element kept: finding it again on every check cost about a tenth of the frame
// on the console, measured 11 Dec 2026; it is looked up again only if the element has left the page)
const elCache = new Map();
const el = sel => { if (!sel) return null; let e = elCache.get(sel); if (!e || !e.isConnected) { e = document.querySelector(sel); if (e) elCache.set(sel, e); } return e || null; };
const visible = sel => { const e = el(sel); return !!e && e.offsetParent !== null; };
const rawPlaying = () => cfg.playing ? visible(cfg.playing) : true; let playState = null;
const playing = () => playState ? playState.playing() : rawPlaying();   /* (ultra_playstate.mjs: not while the opening controls picture is up) */
const host = {oldText: OLD ? OLD.text : undefined, bye, stay, saveNow, stillSaving, withOthers, native, NC, document, el, cfg, game: GAME, pace, keyFilters, sendKey, fire, KeyboardEvent, playing, visible, present, quit, log, fault, screen: {w: scrW, h: scrH}, ARG, Q, status: () => status, every: LOOKS.every, G};
host.holdStart = holdStart;   /* (HOLD START above; ultra_pad.mjs hears its taps) */
// the pad as a finger, for a game that listens only for touch or the mouse (ultra_pointer.mjs)
if (cfg.pointer) (await import('./ultra_pointer.mjs')).makePointer(host);
// ---- the pad itself, read only (Linux input events), beside the keys its service sends: which button a shared key
// came from (the keyboard sheet's B against the back buttons), and SELECT + START held as the way out on a device whose
// pad service sends no Home key. Found by what it has (a south button and START), never by name; absent on a desktop.
// It also tells listeners (host.pad.on) every button and stick event, for the player's own button layout, and keeps the
// sticks' raw travel (axes, -1 to 1) for the pad test screen. --padev="SECS:CODE:VALUE,..." feeds made-up events (tests).
host.pad = (() => { const downAt = new Map(), wentDown = new Map(), wentUp = new Map(), held = new Set(), subs = [], axes = [0, 0, 0, 0, 0, 0]; let both = 0, span = 1800;   /* (span: the sticks' range; the Ultra's pad reports -1800 to 1800, another pad's larger range is learned from the travel seen) */
  const norm = v => Math.max(-1, Math.min(1, v / span));
  const tell = (type, code, v) => { if (type === 3 && code < 6) { if (Math.abs(v) > span) span = Math.abs(v); axes[code] = norm(v); } for (const f of subs) try { f(type, code, v); } catch (e) { fault(e); } };
  const extra = {on: f => subs.push(f), at: c => downAt.get(c) || 0, held: c => held.has(c), /* when it really went down and up (ultra_press.mjs) */ when: c => wentDown.has(c) ? {down: wentDown.get(c), up: wentUp.get(c) || 0} : null, axes, norm, feed: (type, code, v) => { if (type === 1) { if (v) { downAt.set(code, performance.now()); held.add(code); } else held.delete(code); } tell(type, code, v); }};
  // THE LINK PAD (OS 0.3.8 devkit): input from a paired computer comes through a uinput twin of this pad (devkit-pad.py, named
  // LINKPAD). It is never taken for the pad itself or for a second player: its events are read here, beside the pad's, the same way.
  const LINKPAD = 'r36-link-joypad', nameOf = d => { try { return readFileSync('/sys/class/input/' + d + '/device/name', 'utf8').trim(); } catch { return ''; } };
  const findLink = () => { try { for (const d of readdirSync('/sys/class/input')) if (d.startsWith('event') && nameOf(d) === LINKPAD) return '/dev/input/' + d; } catch {} return null; };
  const find = () => { try { for (const d of readdirSync('/sys/class/input')) { if (!d.startsWith('event') || nameOf(d) === LINKPAD) continue; let bits = 0n; try { bits = BigInt('0x' + readFileSync('/sys/class/input/' + d + '/device/capabilities/key', 'utf8').trim().split(/\s+/).map(w => w.padStart(16, '0')).join('')); } catch { continue; }
      if (bits >> 0x130n & 1n && bits >> 0x13bn & 1n) return '/dev/input/' + d; } } catch {} return null; };
  let marked = false; const recent = (codes, ms) => { const t = performance.now(); let best = 0, at = 0; for (const c of codes) { const a = downAt.get(c) || 0; if (a > at && t - a < ms) { at = a; best = c; } } return best; };
  const mark = c => { marked = true; downAt.set(c, performance.now()); };   /* (tests: a scripted PAD_ button counts as pressed on the pad) */
  // (read without waiting, on a timer and at every tick: a waiting read would hold the program open at exit until the next button press)
  // The pad is looked for again every second until it opens, and opened again if it goes away (read error other than
  // "nothing yet"): on a card boot (R36S, EmuELEC) the program can start before the pad's device is ready, and a pad that
  // shows up late must still drive the game. pad.real turns true then, and listeners on host.pad.onReal hear it.
  const OURS = {kind: 'r36', ab: !!(DEVICE && DEVICE.pad.swapAB), range: DEVICE && DEVICE.pad.axisRange}, idOf = d => { const g = n => { try { return readFileSync('/sys/class/input/' + d + '/device/' + n, 'utf8').trim(); } catch { return ''; } }; let keys; try { keys = BigInt('0x' + g('capabilities/key').split(/\s+/).map(w => w.padStart(16, '0')).join('')); } catch {}
    return {name: nameOf(d), vendor: g('id/vendor'), keys, ...(g('id/bustype') === '0019' ? {kind: 'r36'} : {})}; };   /* (0019: soldered to the board, so it is the console's own) */
  // window.ultraPad: the pad in the hand, for the words on the screen (kit/controls/hand.mjs face): its kind, what is on each of the four, and a number that grows when another one is picked up
  const shows = {v: 1, kind: '', faces: {}, n: 0}, take = o => { const p = padProfile({...OURS, ...o}); if (p.kind !== shows.kind) { shows.kind = p.kind; shows.faces = p.faces; if (shows.n++ && typeof G.ultraSystemRedraw === 'function') try { G.ultraSystemRedraw(); } catch (e) { fault(e); } } return padReader(p); }, linkRead = padReader(padProfile({kind: 'r36'}));
  // (a board without buttons, a Raspberry Pi: the menu keeps which pad it had last, state/_pad.json, so the first picture after a start names the pad that is about to be picked up)
  const bare = !!boardOf(DEVICE), PADF = path.join(process.env.ULTRA_STATE_ROOT || path.join(HERE, 'state'), '_pad.json'), padWas = () => { try { return JSON.parse(readFileSync(PADF, 'utf8')).kind; } catch { return ''; } }, padIs = k => { if (!bare || !cfg.home || k === padWas()) return; try { mkdirSync(path.dirname(PADF), {recursive: true}); writeFileSync(PADF, JSON.stringify({kind: k})); } catch (e) { log('the pad was not noted:', e.message); } };
  let read = take({kind: process.env.ULTRA_PAD_KIND || kindFirst(!bare, bare ? padWas() : '')}); def('ultraPad', Object.freeze({v: 1, get kind() { return shows.kind; }, get faces() { return shows.faces; }, get n() { return shows.n; }}));   /* (to read only: the console's own question, host.systemFaces, goes by shows itself) */
  const buf = Buffer.alloc(24 * 32), realSubs = []; let fd = -1, dev = null;
  const open = () => { if (ARG.offscreen || fd >= 0) return fd >= 0; dev = find(); if (!dev) return false;
    try { fd = openSync(dev, fsK.O_RDONLY | fsK.O_NONBLOCK); } catch { fd = -1; return false; }
    { const id = idOf(path.basename(dev)); read = take({kind: process.env.ULTRA_PAD_KIND || '', ...id}); padIs(shows.kind); }
    if (!api.real) { api.real = true; log('pad found ' + dev, shows.kind); for (const f of realSubs) try { f(); } catch (e) { fault(e); } } return true; };
  let lfd = -1; const openLink = () => { if (ARG.offscreen || lfd >= 0) return; const d = findLink(); if (!d) return; try { lfd = openSync(d, fsK.O_RDONLY | fsK.O_NONBLOCK); log('link pad ' + d); } catch { lfd = -1; } };
  const pump = () => { pumpOne(() => fd, () => { fd = -1; held.clear(); }); if (lfd >= 0) pumpOne(() => lfd, () => { lfd = -1; held.clear(); }, 'link'); };
  const pumpOne = (get, drop, from = 'console') => { const x = get(); if (x < 0) return; for (;;) { let n = 0; try { n = readSync(x, buf, 0, buf.length, null); } catch (e) { if (e && e.code !== 'EAGAIN') { try { closeSync(x); } catch {} drop(); } return; } if (n < 24) return;
    for (let i = 0; i + 24 <= n; i += 24) { const type = buf.readUInt16LE(i + 16); if (type !== 1 && type !== 3) continue;
      if (host.parked) continue;   /* (parked behind a game: the game's presses are not the menu's) */
      const at = happened(buf, i); (from === 'link' ? linkRead : read)(type, buf.readUInt16LE(i + 18), buf.readInt32LE(i + 20), (type, code, v) => heard(type, code, v, from, at)); } } };
  const heard = (type, code, v, from, at = performance.now()) => {
      if (type === 1) { if (v === 2) return; if (v) { wentDown.set(code, at); wentUp.delete(code); } else wentUp.set(code, at); if (v) { globalThis.ultraPressedOn = from; downAt.set(code, performance.now()); held.add(code); } else held.delete(code); both = held.has(0x13a) && held.has(0x13b) ? both || at : 0; }
      tell(type, code, v); };
  const api = {live: () => api.real || marked, recent, mark, pump, reset: () => { held.clear(); downAt.clear(); wentDown.clear(); wentUp.clear(); both = 0; }, real: false, node: () => dev, onReal: f => realSubs.push(f), raw: (type, code, v) => read(type, code, v, (t, c, x) => heard(t, c, x, 'console')), kind: () => shows.kind, faces: () => shows.faces, ...extra};
  if (ARG.offscreen) return api;
  open(); openLink(); LOOKS.every('pad', () => { if (fd < 0) open(); openLink(); }, 1000);
  setInterval(pump, 20).unref();
  setInterval(() => { if (both && performance.now() - both > 1600) { pump(); if (!both) return; both = Infinity; if (performance.now() - homeKeyAt < 1500) return; if (stillLoading()) { asked = true; return quit(0); } if (host.onHome && host.onHome()) return; asked = true; quit(0); } }, 250).unref();   /* (a pad service that sends Home, as the R36 Ultra's does after 1 s, has ended the game before this) */
  return api; })();
// ---- PARKED: the home menu waits behind a game instead of ending, so leaving the game shows it at once (ultra_run_launcher.py
// with tools/bootspeed/launcher_keep_home_patch.py). SIGUSR2: let the sound card go, take no pad presses, say so in
// /run/ultra-run-parked.<pid>; the launcher then stops the process (SIGSTOP). SIGCONT: presses that came in meanwhile are
// read and dropped, the sound comes back, the menu hears window.ultraOnResume(). Only for the home menu ("home": true).
host.onResume = [];
if (cfg.home && !ARG.offscreen) { const PF = (process.env.ULTRA_PARK_DIR || '/run') + '/ultra-run-parked.' + process.pid;
  process.on('SIGUSR2', () => { if (host.parked) return; host.parked = true; try { sound.park(); } catch (e) { fault(e); }
    try { if (G.ultraOnPark && G.ultraOnPark() && gl) gl.__present(); } catch (e) { fault(e); }   /* (asleep on a whole picture, never half way through a fade) */
    try { writeFileSync(PF, String(Date.now())); } catch {} log('parked'); });
  // (while it waits the menu is let run once, under the game, to leave the menu itself as its last picture instead of the starting
  // picture: whatever ends a game, the menu is what shows. SETTLE written before SIGCONT means that; it stays parked)
  const SETTLE = (process.env.ULTRA_PARK_DIR || '/run') + '/ultra-run-settle.' + process.pid;
  process.on('SIGCONT', () => { if (!host.parked) return;
    if (existsSync(SETTLE)) { try { unlinkSync(SETTLE); } catch {} try { if (G.ultraOnSettle) G.ultraOnSettle(); if (gl) { gl.__present(); gl.readPixels(0, 0, 1, 1, 0x1908, 0x1401, new Uint8Array(4)); } } catch (e) { fault(e); } try { writeFileSync(PF, String(Date.now())); } catch {} log('settled'); return; }
    try { host.pad.pump(); } catch {} try { native.poll(); } catch {} host.pad.reset && host.pad.reset();
    host.parked = false; try { unlinkSync(PF); } catch {} try { sound.unpark(); } catch (e) { fault(e); } log('resumed');
    for (const f of [...host.onResume, G.ultraOnResume]) if (typeof f === 'function') try { f(); } catch (e) { fault(e); } }); }
/** (ultra_ai.mjs) the whole screen as it stands, to a file, for the program that comes next: false until the game stands still with a copy of its picture */
let kept = null; host.keepScreen = (file, game) => { const words = () => STAGE ? STAGE.layers() : [], end = () => { stageOff = false; if (gl) gl.__setProbe(watch ? watch.probe : null); }; if (!file) { if (kept) end(); kept = null; return false; } if (!gl) return false;
  if (cfg.home) { if (!kept) { kept = {}; stageOff = true; leave.keepNext(gl, native, scrW, scrH, game, file, words, p => { end(); if (kept) kept.p = p; }); if (typeof G.ultraFrame === 'function') G.ultraFrame(); } const p = kept.p; if (p) kept = null; return p || false; }   /* (the menu draws straight on the screen: from its next picture. No file: it is not wanted any more) */
  if (!stopped) return false; stageOff = true; try { return leave.keepLast(gl, native, scrW, scrH, game, file, words); } finally { end(); } };   /* (the picture without the line that stands on it, while the person goes on seeing the line; the watch gets its look at each picture back) */
host.createCanvas = NC.createCanvas; host.stageOf = stageOf; host.HELD = HELD; host.HAND = HAND; host.gameLayers = () => layerList.filter(l => l.vis && l.top < 100 && l.el.__back).map(l => ({c: l.el.__back(), x: l.x, y: l.y, w: l.w * l.scale, h: l.h * l.scale}));
host.streamOpen = () => pads.open; host.sound = sound; host.HERE = HERE; host.SITE = SITE; if (LIVE_MENU) { def('ultraSite', SITE); log('a newer menu:', path.basename(LIVE_MENU)); }   /* (the menu finds the games by this, not beside itself) */ host.STATE = ARG.state ? STATE : null;   /* (16 Dec: a given --state holds every file the run writes, pad calibration too) */ host.shown = () => shownFrames; host.starting = () => stillLoading() || (!!cfg.home && !G.ultraMenuUp);   /* (still starting: helpers that fork wait. The menu sets ultraMenuUp at its first real picture, 0.3.6) */ host.wantsFrames = () => rafQ.length > 0; host.onFinish = [];
// a devkit run (OS 0.3.8: the console's link started this program for a paired computer in developer mode): ultra_devkit.mjs
if (ARG.devrun && ARG.replay && !FULLPAD) { const {buttonTarget} = await import('./ultra_settings.mjs'); host.keyPad = {own: SHOULDER, line: padLine, stickKeys: cfg.pad === false, target: b => buttonTarget(host.settings ? host.settings.get('controls') : null, b)}; }
if (ARG.devrun && !ARG.offscreen) devFrame = (await import('./ultra_devkit.mjs')).mountDevkit(host, {glNow: () => gl}).frame;
if (FULLPAD) { host.fullPad = true; host.device = DEVICE; const m = await import('./ultra_pad.mjs'); m.mountFullPad(host, pads); host.pad.on((type, code, v) => { if (type === 3) host.padAxis(code, host.pad.norm(v)); else { const n = PADNAME[code]; if (n) host.padButton(n, v); } }); log('full pad: layout', cfg.layout.type); }   // i18n-ok
if (!ARG.offscreen) (await import('./ultra_pad.mjs')).mountExtraPads(host, pads, () => host.pad.node && host.pad.node());   /* (other pads, Bluetooth or USB: players 2, 3, 4) */
host.orders = ORDERS; host.door = DOOR; host.gl = () => gl; host.ARG = ARG; host.launchGame = launchGame; host.onDone = []; host.playStarted = () => playAt; host.rafRuns = () => rafRuns;
// the pad's rumble motor (ultra_rumble.mjs, merged from the R36S card 12 Dec): window.ultraRumble(strength, ms) and each pad's vibrationActuator
let warmRumble = null;
{ const m = await import('./ultra_rumble.mjs'); warmRumble = m.mountRumble(host, {native: ARG.offscreen && !process.env.ULTRA_RUMBLE_SYS ? null : native, refresh: !!cfg.home}).warm; for (const p of [...pads.list, ...pads.none]) if (p) { if (!p.vibrationActuator) p.vibrationActuator = host.rumbleActuator; if (!p.hapticActuators) p.hapticActuators = host.rumbleHaptics; } pads.actuator = host.rumbleActuator; }
// movies (ultra_video.mjs, 12 Dec): window.ultraVideo.play(url) on the hardware H.264 decoder, software only where it is missing
{ const m = await import('./ultra_video.mjs'); m.mountVideo(host); if (cfg.home) m.mountMedia(host); }   /* (the Media app's player, window.ultraMedia: the home menu only) */
let menu = null;
{ const m = await import('./ultra_menu.mjs'); m.mountKeyboard(host); if (!ARG.nomenu && cfg.menus) menu = m.mountMenu(host); uiActive = () => host.keyboardOpen() || (!!menu && menu.active()); }
if (cfg.hud || cfg.layers) { host.menuActive = () => !!menu && menu.active(); const m = await import('./ultra_readouts.mjs'); m.mountReadouts(host); }
host.menuActive = host.menuActive || (() => !!menu && menu.active());
// the runtime's own Settings (ultra_settings.mjs): the player's controls, screen, sound, power, network and saves, for every game
if (SAVES) host.savesRoot = SAVES;   /* (Settings > Saves shows the playing profile's) */
host.CFGDIR = CFGDIR;   /* (settings/power.mjs reads the game's factory/power.json beside its ultra-game.json) */
host.holds = []; const held = () => { for (const f of host.holds) if (f()) return true; return false; };   /* (a question that came up by itself: ultra_ai.mjs askCard) */
if (!ARG.nosettings) { const m = await import('./ultra_settings.mjs'); const s = m.mountSettings(host); asksHold = () => s.paused() || held(); host.settings = s;
  // THE SYSTEM LAYER (ultra_system.mjs): the one overlay service: home card, status bar, volume and brightness bar, battery and heat warnings, pictures and recordings, sleep, powering off
  if (!ARG.nosystem) { host.savePng = f => savePng(f); host.device = DEVICE; host.quitAsked = () => { asked = true; quit(0); }; if (!ARG.offscreen) host.warmMenu = leave.warmMenu;
    try { const y = (await import('./ultra_system.mjs')).mountSystem(host); host.system = y; asksHold = () => s.paused() || y.paused() || held(); }
    catch (e) { log('system layer not mounted (the game runs without it):', String(e && e.message || e)); } } }
host.later = LATER;   /* (the file threads, for what is written in the middle of play: ultra_later.mjs) */
host.paused = () => paused(); host.tickNow = () => { if (!STEP) { nextAt = 0; nextTick(0); } }; host.faults = () => faultList;
if (warmRumble && !cfg.home) warmRumble();   /* (the motor's thread starts while the game loads, if the player has Rumble on: ultra_rumble.mjs) */
// the screen watch and recorder (ultra_watch.mjs): every run sees what the screen shows; --record=DIR@FPS@PX, --watch=fatal
// 12 Dec: off unless a job asks (it reads back every frame: DUSTLINE 24 -> 17.6 fps on the Ultra, strike halved in the sim)
host.showAgain = () => { if (!gl || host.parked) return; if (gl.__hasCopy()) gl.__present(); else if (typeof G.ultraSystemRedraw === 'function') G.ultraSystemRedraw(); };   /* (the menu draws on the screen itself and keeps no copy: it draws its picture again) */   /* (a page that stands still, as Settings does, is put on the screen once more so that it can be read back) */
if (!ARG.nowatch && (ARG.record || ARG.live || ARG.watch || ARG.startlimit || ARG.moments || process.env.ULTRA_RECORD || process.env.ULTRA_WATCH)) { const m = await import('./ultra_watch.mjs'); watch = m.mountWatch(host, {native, scrW, scrH}); }
// THE MENU AND EVERY GAME ANSWER A PAIRED COMPUTER'S ASK FOR THE SCREEN (GET /v1/screen, 20 Dec 2026: only a program started by the devkit did, so the last game's picture stayed up). Nothing is loaded or read back until
// somebody asks: one look at a small file twice a second. ULTRA_LINK_SCREEN=0 switches it off. (Its folder comes up after the menu does, as the link waits for the menu: a menu that looked only for the folder gave no picture until a game had been opened, 24 Dec)
else if (!ARG.nowatch && (!ARG.offscreen || process.env.ULTRA_LINK_SCREEN || process.env.ULTRA_LINK_RUN) && process.env.ULTRA_LINK_SCREEN !== '0' && (process.env.ULTRA_LINK_SCREEN || existsSync(process.env.ULTRA_LINK_RUN || '/run/r36-link') || existsSync(process.env.ULTRA_LINK_PROG || '/usr/local/lib/r36/link.mjs'))) { const W = path.join(process.env.ULTRA_LINK_SCREEN || (process.env.ULTRA_LINK_RUN || '/run/r36-link') + '/screen', 'want.json');   // (ULTRA_LINK_RUN, ULTRA_LINK_PROG: tests)
  const look = setInterval(() => { let at = 0; try { at = statSync(W).mtimeMs; } catch {} if (Date.now() - at > 3000) return; clearInterval(look);
    import('./ultra_watch.mjs').then(m => { watch = m.mountWatch(host, {native, scrW, scrH, asked: true}); if (gl && layersOn === gl && gl.__setProbe) gl.__setProbe(watch.probe); }).catch(e => log('screen for a computer:', e.message)); }, 500); look.unref(); }
host.watchFor = () => { if (watch || ARG.nowatch || !mountW) return watch; watch = mountW(host, {native, scrW, scrH, asked: true}); if (gl && layersOn === gl && gl.__setProbe) gl.__setProbe(watch.probe); return watch; };   /* (a person's own AI is connected: ultra_ai.mjs) */
if (ARG.padev) log('pad-script-start');   /* (tools that time pictures against --padev count from this line: the presses are set here, before the game loads) */
if (ARG.padraw) for (const part of String(ARG.padraw).split(',')) { const [s, c, v] = part.split(':').map(Number); setTimeout(() => host.pad.raw(c >= 0x100 ? 1 : 3, c, v), s * 1000).unref(); }   /* (what a pad's driver sends, before it is read: ULTRA_PAD_KIND says which pad. --padev feeds jobs, as this program knows them) */
if (ARG.padev) for (const part of String(ARG.padev).split(',')) { const [s, c, v] = part.split(':').map(Number); setTimeout(() => { if (c === 116) { sendKey(!!v, 'Power'); if (host.powerKey) host.powerKey(!!v); return; }   /* (the power button, as a console sends it: once as a plain key and once to its own reader, ultra_system.mjs) */   // i18n-ok
  host.pad.feed(c >= 0x100 ? 1 : 3, c, v); }, s * 1000).unref(); }
// the sticks in menus (ultra_stickmenu.mjs): the console's own screens, and a game's menus, never play
host.shoulderKeys = SHOULDER; host.asks = () => !!systemKey; { const m = await import('./ultra_stickmenu.mjs'); m.mountStickMenu(host); }
  // (not in a run whose keys are a script: they are meant for the game, whenever they come. --loadkeys: keys from now on, while it loads, to test this)
if (!cfg.home && !cfg.settingsApp && !cfg.storeApp) {
  if (!(ARG.prekeys || ARG.keys || ARG.autostart || ARG.rekeys || ARG.netkeys)) { const {mountLoadBack} = await import('./ultra_loadback.mjs'); loadB = mountLoadBack(host, {loading: stillLoading, text: () => WORDS('load.back'), leave: () => { asked = true; quit(0); }, card: () => card && !card.done ? card : null, pad: () => host.pad, log}); if (ARG.loadkeys) playKeys(ARG.loadkeys); } }
{ const m = await import('./ultra_playstate.mjs'); playState = m.mountPlayState(host, rawPlaying); }
if (ARG.pilot) { const m = await import(pathToFileURL(path.resolve(ARG.pilot)).href); m.mount(host); }   /* (tests: kit/controls/pilot.mjs plays the real pad and measures what the game does) */
if (cfg.lights || (host.device && host.device.id === 'r36ultra')) { const m = await import('./ultra_lights.mjs'); m.mountLights(host); }   /* (on the R36 Ultra every game gets window.ultraLights, set() and release(): kit/MAKING-A-GAME.md) */
// PER-GAME POWER (settings/power.mjs): Saver, Balanced or Full ceilings on processor, graphics and memory; Saver in menus and pauses
{ const m = await import('./settings/power.mjs'); host.power = m.mountPower(host); }
// THE MENU FIRST (18 Dec 2026, boot speed: the menu within 3 s of the loading screen). The home menu's first picture needs none of the
// trust card, the rating card or the library sync (its daemon, My games, the account's playing call), so in the menu these start once
// the menu is up (window.ultraMenuUp, set with home.mjs's ready line), in this order, instead of before its page loads. Its tiles of
// games still downloading fill in then (home.mjs asks window.ultraLibrary every second). Every other program: at once, as before.
const MENU_FIRST = GAME === '_home' || !!cfg.home; let menuQ = Promise.resolve();
const menuUpNow = () => new Promise(r => { const t0 = performance.now(), k = () => G.ultraMenuUp || performance.now() - t0 > 20e3 ? r() : setTimeout(k, 50); k(); });
const menuFirst = f => { if (!MENU_FIRST) return f(); menuQ = menuQ.then(menuUpNow).then(f).catch(e => log('after the menu:', String(e && e.message || e))); };
// TRUST THIS COMPUTER? (ultra_trust.mjs): the card the app link (the OS's link.mjs) asks for when a computer's app pairs over the cable, in every program
if (!ARG.offscreen || ARG.trust) await menuFirst(async () => { try { const m = await import('./ultra_trust.mjs'); host.trust = m.mountTrust(host); } catch (e) { console.error('[ultra-run] trust card', e); } });   // i18n-ok
// YOUR AI AT WORK ON THIS R36 (ultra_ai.mjs, flow 24): its line, its question, Show my AI. Without a computer that builds here: one look for a small file twice a second
let mountW = null; if ((!ARG.offscreen || ARG.ai) && !ARG.devrun) await menuFirst(async () => { try { const m = await import('./ultra_ai.mjs'); const AIN = path.join(process.env.R36_LINK_RUN || '/run/r36-link', 'ai', 'now.json'); host.ai = m.mountAi(host); const w = setInterval(() => { if (!existsSync(AIN)) return; clearInterval(w); import('./ultra_watch.mjs').then(q => { mountW = q.mountWatch; }).catch(e => log('ai: no pictures:', e.message)); }, 500); w.unref(); } catch (e) { console.error('[ultra-run] ai', e); } });   // i18n-ok
// PLAY REPORTS AND RATINGS (ultra_play.mjs): a silent report per game session, queued for the store client to send; the one
// small rating card on the home menu after a normal quit. Settings > Privacy turns either off. Off in tests unless --playreport.
if (!ARG.noplay && (!ARG.offscreen || ARG.playreport)) await menuFirst(async () => { try { const m = await import('./ultra_play.mjs');
  if (GAME === '_home') m.mountRating(host); else if (!cfg.home && !cfg.settingsApp && !cfg.storeApp && !['store', 'ultra-settings', 'together'].includes(GAME)) await m.mountPlay(host); } catch (e) { console.error('[ultra-run] play reports', e); } });   // i18n-ok
// PLAY WITH (18 Dec, ultra_people.mjs): the console that pressed hosts, the one that took the invite joins; the room code goes back in
// state/_hosted.json for the invite. Only a game with ultraNet, only a fresh _netstart.json for this game.
if (GAME !== '_home' && !cfg.home) { const SD = ARG.state ? path.dirname(STATE) : path.join(HERE, 'state'), NF = path.join(SD, '_netstart.json'); let ns = null; try { ns = JSON.parse(readFileSync(NF, 'utf8')); } catch {}
  if (ns && ns.game === GAME && Date.now() - ns.at < 60e3) { try { renameSync(NF, NF + '.used'); } catch {} const until = Date.now() + 60e3;
    const go = () => { const N = globalThis.ultraNet; if (!N) { if (Date.now() < until) setTimeout(go, 500); else log('play with: no ultraNet in this game'); return; }
      Promise.resolve(ns.role === 'host' ? N.host({game: GAME, maxPlayers: 2, where: ns.where === 'lan' ? 'lan' : 'online'}) : N.join(ns.code)).then(room => { const code = (room && room.code) || (N.room && N.room.code) || ns.code;
        log('play with:', ns.role, code); if (ns.role === 'host' && DOOR) DOOR.tell('hosted', code); else if (ns.role === 'host') writeFileSync(path.join(SD, '_hosted.json'), JSON.stringify({code, game: GAME, to: ns.to, toName: ns.toName || '', where: ns.where, at: Date.now()})); })
        .catch(e => log('play with: failed', e && e.message)); };
    setTimeout(go, 500); } }
// LIVE SYNC (18 Dec, ultra_mygames.mjs live): a new version of this open game was saved to the account: the toast "New version ready"
// for 4 s, and "Reload new version" first on the hold START menu (a normal quit keeps the save; the store's after-quit queue installs it
// and starts it again). Never forced, never on A (A is every game's main button). Read every 2 s from state/_reload.json.
if (GAME !== '_home' && !cfg.home && !cfg.settingsApp && (!ARG.offscreen || ARG.livesync)) { const RF = path.join(ARG.state ? path.dirname(STATE) : path.join(HERE, 'state'), '_reload.json'), T0 = Date.now(); let asked = null;
  LOOKS.every('newer', () => { let j = null; try { j = JSON.parse(readFileSync(RF, 'utf8')); } catch {} if (!j || j.id !== GAME || !(j.at > T0) || asked === j.at) return; asked = j.at;
    try { if (globalThis.ultraSystem) { ultraSystem.reloadReady && ultraSystem.reloadReady(true); ultraSystem.toast('New version ready', null, 4000); } } catch {} log('live sync: new version', j.version || '', 'of the open game: Reload new version on hold START');   // i18n-ok
  }, 2000); }
// NEW GAMES (ultra_newgames.mjs): no notice over the picture (18 Dec); the home menu's NEW labels and NEWEST GAME tile (window.ultraNewGames),
// and a game's NEW mark cleared at its first launch. Off in tests (--offscreen) unless --notices; --newgames=DIR is the state folder.
if (!ARG.nonotices && (!ARG.offscreen || ARG.notices)) { const m = await import('./ultra_newgames.mjs'); const NG = path.resolve(ARG.newgames || (ARG.state ? path.dirname(STATE) : path.join(HERE, 'state')));
  let allowed = () => true; try { const s = await import('./ultra_store_client.mjs'); allowed = m.allowedOn(s.deviceLayout()); } catch {}
  const scan = (via = 'update') => m.scanNew(SITE, NG, {allowed, via, index: path.join(NG, '_games-index.json')});   /* (the game index: one stat while nothing changed, 0.3.6) */
  if (GAME !== '_home' && m.markLaunched(NG, GAME)) log('new game opened for the first time:', GAME);   // i18n-ok
  def('ultraNewGames', {redraw: null, fresh: () => m.freshList(NG), isNew: id => !!m.freshList(NG)[id], updated: () => m.updatedList(NG), scan: via => scan(via), since: t => Object.values(m.freshList(NG)).filter(x => x.at >= t).length});
  m.watchNew(host, NG, {scan: GAME === '_home' ? () => scan() : null}); }
// YOUR LIBRARY (library_sync.mjs): the menu starts the background sync (it pauses itself while a game plays) and shows the games
// still downloading (window.ultraLibrary); the account hears what is playing (playing.json: a game when it starts, none when the
// menu comes back). Off in tests unless --library. Nothing waits on the network here.
if (!ARG.offscreen || ARG.library) await menuFirst(async () => { try { const L = await import('./library_sync.mjs');
  // (and My games from the website, ultra_mygames.mjs through the store client: mine, opened, shows the connecting picture)
  const MY = await import('./ultra_mygames.mjs').catch(() => null), myDir = path.join(HERE, 'state');
  if (GAME === '_home') { if (!ARG.offscreen) L.ensureDaemon(); def('ultraLibrary', {pending: () => Object.values(L.status().games || {}).filter(g => g && g.tile && (g.phase === 'downloading' || g.phase === 'waiting' || g.phase === 'full')).concat(MY ? MY.pendingOf(myDir).map(g => Object.assign({}, g, {mine: true})) : []), account: () => L.signedIn()}); }
  if (L.signedIn() && !ARG.offscreen && !cfg.settingsApp && !cfg.storeApp && !['store', 'ultra-settings', 'together'].includes(GAME)) L.tellPlaying(WHODIR, GAME === '_home' ? null : GAME).catch(() => {});
} catch (e) { log('library:', e.message); } });
// window.ultraNet (ultra_net.mjs): only for a game whose settings say it plays together ("multiplayer") and the lobby ("net")
{ const m = await import('./ultra_kidnet.mjs'); m.guardRooms(host); }   // (a game's own line to the rooms server is asked too: with Kids on no room is opened or joined but at the cable)
if (cfg.multiplayer || cfg.net) { const m = await import('./ultra_net.mjs'); m.mountNet(host); }
// window.ultraRemote (ultra_remote.mjs): UDP, TCP, TLS and a video picture for the few remote control apps on its own list, after the person's yes; no other game gets the name
if (PIN) { host.PIN = PIN; host.systemLayer = systemLayer; host.systemKeys = systemKeys; host.systemFaces = host.pad && host.pad.faces; const m = await import('./ultra_remote.mjs'); await m.mountRemote(host); }
// window.ULTRA_ACCOUNT (ultra_account.mjs): who is playing on this console, for the shell's online flow (PLATFORM.md)
if (cfg.connect) { const m = await import('./ultra_account.mjs'); def('ultraConnect', m.connectApi()); }   // (the Connect screen: find, pair, choose who plays)
// (only to a game that carries the shell's online flow or says it reads the account: DUSTLINE plays together and never asked who, 24 Dec 2026)
if (cfg.multiplayer && (cfg.account || ['shell/online.mjs', 'kit/shell/online.mjs', 'ward-platform.mjs'].some(f => existsSync(path.join(AT, GAME, f))))) { try { const m = await import('./ultra_account.mjs'); const a = globalThis.ultraWho.kid ? (await import('./ultra_kidnet.mjs')).cableAccount() : DOOR ? await DOOR.account() : m.forGame(); if (a) def('ULTRA_ACCOUNT', a); }   // (Kids on: play over the cable from the game's own menu, and nothing else)
  catch (e) { log('account:', e.message); } }
// window.ultraProgress (ultra_account.mjs progressApi): achievements, scores and ghosts to the site, for every game
if (!cfg.home && !cfg.settingsApp && !cfg.storeApp) { try { const m = await import('./ultra_account.mjs'); def('ultraProgress', DOOR ? DOOR.progress : m.progressApi()); } catch (e) { log('progress:', e.message); } }
// window.ultraCloud (ultra_account.mjs cloudApi): cloud saves, stats and friends' playing, for every game; the shell and kit/modules/r36state call it (16 Dec)
if (!cfg.home && !cfg.settingsApp && !cfg.storeApp) { try { const m = await import('./ultra_account.mjs'); def('ultraCloud', DOOR ? DOOR.cloud : m.cloudApi()); } catch (e) { log('cloud:', e.message); } }
if (cfg.adapter) { const m = await import(pathToFileURL(path.join(CFGDIR, cfg.adapter)).href); await m.mount(host); }
// the one loading card for a game shell that draws its own loading screen (ultra_loader.mjs ownLoading: old shell copies, 18 Dec 2026): while the console's card stands, what that shell reports moves its pills on (27 Dec); later, between two levels, it is that card
if (!cfg.home && !cfg.settingsApp && !cfg.storeApp) try { const {drawCard} = await import('./kit/shell/load-card.mjs'); def('__ultraCard', (x, W, H, o) => card && !card.done && card.old ? card.old(x.canvas, o.shown) : drawCard(x, W, H, o)); } catch (e) { log('loading card:', e.message); }
if (HAND) try { let endAt = 0, soon = 0; if (STAGE && STAGE.stands) { card = (await import('./ultra_stage.mjs')).holdCard({log, again: () => present(), up: () => { clearInterval(soon); if (firstDraw) firstDraw.end(); firstDraw = null; if (host.ai) host.ai.up(); else { STAGE.drop(); STAGE.go(); } }, loading: () => { const L = G.ultraLoader; if (!L || !L.S) return false; if (!L.S.done) { endAt = 0; return true; } endAt = endAt || performance.now(); return performance.now() - endAt < 500 && !!document.querySelector('canvas[id^="ultra-loader"]'); }});   /* (it is done in the frame the game first draws in, and goes in the next one) */
    soon = setInterval(() => { try { if (!card.done) stagePush(); } catch (e) { clearInterval(soon); log('the last picture:', e.message); } }, 33); soon.unref(); }
  const p = JSON.parse(readFileSync(path.join(AIDIR, 'place.json'), 'utf8')); { const same = p.id === GAME; if (same && p.value != null) { def('ultraHere', p.value); log('starts where the last version was left', JSON.stringify(p.value).slice(0, 200)); }
    const {HANDS} = await import('./ultra_stage.mjs'); def('ultraArrive', {hands: HELD && HELD.from === 'game' && HELD.hands < HANDS.off ? 'on' : 'off', first: !same || !HELD || HELD.from === 'menu', before: same && p.seen || null, look: HAND.look || null}); } } catch (e) { if (e.code !== 'ENOENT') log('the last version:', e.message); }   // i18n-ok
if (!card && !cfg.home && !cfg.settingsApp && !cfg.storeApp && (!ARG.offscreen || process.env.ULTRA_START_FILE)) try {
  const {startWords, startPixels} = await import('./ultra_start.mjs'), m = await import('./ultra_progress.mjs'), {readPlayer} = await import('./kit/shell/player.mjs'), who = readPlayer({G}), left = startWords(GAME), words = left || m.cardWords({id: GAME, cfg, dir: path.join(AT, GAME), kid: who.kid !== false, text: who.text || 1});
  if (!LOADER || !startPixels(GAME, scrW, scrH)) card = await m.mountProgress({native, NC, W: scrW, H: scrH, words, stateDir: STATE, still: who.motion === false, log, getGl: () => gl});   /* (a page that starts the shared loader: the menu's card stands already, and is that loader's a moment later) */
  def('ultraCardOn', {words, get shown() { return card ? card.take() : 0; }, get t0() { return card ? card.t0 : performance.now(); }}); } catch (e) { log('loading card:', e.message); }
// THE FRAME WATCHDOG (ultra_watchdog.mjs, 17 Dec 2026: Settings > Wi-Fi > Look again, hot and frozen): no frame tick for 5 s ends
// the helpers the menu started (Wi-Fi scans) and starts the loop again; 12 s and the program exits non-zero, so the launcher starts the
// menu again. The menu only (ULTRA_WATCHDOG=0 off).
if (GAME === '_home' || cfg.home) { if (process.env.ULTRA_WATCHDOG !== '0') WD = (await import('./ultra_watchdog.mjs')).startWatchdog({name: GAME, stallMs: +process.env.ULTRA_WATCHDOG_MS || 5000, exitMs: +process.env.ULTRA_WATCHDOG_EXIT_MS || 12000, log, restart: () => nextTick(0)}); }
// A GAME THAT HANGS IS ENDED AND THE MENU COMES BACK (ultra_hung.mjs, 26 Dec 2026): 10 s without a turn in play, 60 s while loading and until it has been played (playAt, the line "playing"). ULTRA_WATCHDOG=0 off, 1 in a run without a screen too (tests)
else if (process.env.ULTRA_WATCHDOG !== '0' && (process.env.ULTRA_WATCHDOG === '1' || !ARG.offscreen && !STEP)) WD = (await import('./ultra_hung.mjs')).watchGame({id: GAME, version: String(cfg.version || ''), dir: STATE, logs: [process.env.ULTRA_LOG, path.join(HERE, 'log.txt'), '/root/ultra-run.log'].filter(Boolean),
  playMs: +process.env.ULTRA_HUNG_MS || undefined, loadMs: +process.env.ULTRA_HUNG_LOAD_MS || undefined, said: newStatus, state: () => ({loading: stillLoading() || !playAt, card: !!playAt && !playing(), played: playAt ? (performance.now() - playAt) / 1000 : 0, size: (sharpSteps.length ? sharpSteps.at(-1)[1] : 1) * 100, cuts: GOV.level(), fps: pace.fps()})});
// (26 Dec 2026) A SIGN OF LIFE, once a second from the loop that also hears the buttons: which program, and the kernel's clock. A game that hangs hears none of its buttons, the power button neither, and nobody else knew.
// r36-keys.py reads it: 5 s without one, and START held, power tapped and power held do there what they do here
if (!ARG.offscreen) try { const fd = openSync(process.env.ULTRA_ALIVE_FILE || '/run/ultra-alive', 'w'), beat = () => { try { writeSync(fd, (process.pid + ' ' + (Number(process.hrtime.bigint() / 1000000n) / 1000).toFixed(3)).padEnd(31) + '\n', 0); } catch {} }; beat(); LOOKS.every('alive', beat, 1000); } catch {}
nextTick(0);
// (23 Dec 2026) a measured run may ask for the chip's own facts and trials: ?chip=read,order,pages (ultra_chip.mjs). Never for a player's own start
const chipGo = ARG.counters !== undefined && Q.get('chip') ? (await import('./ultra_chip.mjs')).startChip(Q.get('chip'), {log}) : null;
log('loading', GAME, 'from', SITE, QUERY, 'settings', existsSync(path.join(CFGDIR, 'ultra-game.json')) ? CFGDIR : 'none');
const tLoad = performance.now();
// (behaviour QA, ?uqa=1 only, 17 Dec 2026) a game with no recorder of its own but a window.r36state is recorded from that state (ultra_uqa_bridge.mjs)
if (Q.get('uqa') === '1') try { const {watchRecorder} = await import('./ultra_uqa_bridge.mjs'); watchRecorder({log, win: G, giveUpMs: 60000}); } catch (e) { log('uqa: bridge:', e.message); }
// A classic script runs in the page's own global scope, so what it declares at its top (THREE) is there for the next. One that
// throws is a fault and the next still runs, as in a browser; a module file that throws ends the game, as it always has here.
const runPage = async () => { if (ISGAME && !STEP) { CLOCK = makeGameClock(); for (const k of ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance']) Object.defineProperty(G, k, {value: CLOCK[k], writable: true, enumerable: true, configurable: true}); }   /* (from here on the bare names are the game's: ultra_realtime.mjs) */
  const els = [...document.querySelectorAll('script')]; let threw = null;
  for (const sc of entries) { const at = sc.src || 'the page'; if (sc.src && /^(https?:)?\/\//i.test(sc.src)) { log('not loaded, a script from another server:', sc.src); continue; }   // i18n-ok
    if (sc.kind === 'module') { readyState = 'interactive'; await import(sc.url || new URL(sc.src, PAGEURL).href); continue; }
    try { const f = sc.src ? fileOf(sc.src) : ''; runClassic(sc.src ? readFileSync(f, 'utf8') : sc.text, els[pageScripts.indexOf(sc)] || null, sc.src ? pathToFileURL(f).href : PAGEURL); }
    catch (e) { threw = e; fault(e); log('a page script failed:', at); } }   // i18n-ok
  readyState = 'interactive'; document.dispatchEvent(new UEvent('DOMContentLoaded', {target: document})); fire(new UEvent('DOMContentLoaded'));
  readyState = 'complete'; document.dispatchEvent(new UEvent('readystatechange', {target: document})); fire(new UEvent('load'));
  if (threw && !rafQ.length && !gl && !entries.some(sc => sc.kind === 'module')) throw new Error('no page script asked for a frame after the fault above'); };
if (process.env.ULTRA_PLAIN_GAME === '1' && ISGAME) { (await import('./ultra_plain.mjs')).shutNode({here: HERE, dir: path.join(AT, GAME), log}); }   /* (step 2 of the fence, off unless the launcher asks) */
try { await runPage(); }
catch (e) { fault(e); log('the game could not start'); quit(1); }   /* (the console's launcher then shows the menu again with this fault's first line) */
if (ISGAME && !STEP) keepCode({playing, parked: () => !!host.parked, played: () => playAt ? performance.now() - playAt : 0, flush: () => NODEMOD.flushCompileCache(), log});
log('game files loaded after', Math.round(performance.now() - tLoad), 'ms');
if (menu) menu.loaded();
if (watch) watch.loaded();
if (ARG.kbd) setTimeout(() => host.keyboard({title: ARG.kbd}).then(v => log('keyboard gave', JSON.stringify(v))), 1500);   /* (tests: --kbd=TITLE opens the keyboard sheet) */
// (tests and pictures: --connect=link|wifi|install|fail plays the connecting picture, kit/shell/connect.mjs, from 1.5 s after load:
//  link 0-3 s connecting, 3-5 s the trust step, 5 s connected; wifi 4 s connected; fail 3 s wrong password with Try again; install 0 to 100 % over 6 s)
if (ARG.connect) setTimeout(() => { const k = String(ARG.connect), S = G.ultraSettings; if (!S || !S.connect) return log('connect: no settings layer');
  const c = S.connect({kind: k === 'fail' ? 'wifi' : k, name: k === 'install' ? 'BLACKLINE' : k === 'link' ? 'My computer' : 'Home Wi-Fi', onRetry: () => log('connect: retry')}), at = (s, f) => setTimeout(() => { f(); log('connect: ' + c.state.state); }, s * 1000).unref();   // i18n-ok (test names)
  log('connect: ' + c.state.state);
  if (k === 'link') { at(3, () => c.trust(true)); at(5, () => { c.trust(false); c.ok(); }); }
  else if (k === 'wifi') at(4, () => c.ok()); else if (k === 'fail') at(3, () => c.fail('password', {retry: true}));
  else for (let i = 1; i <= 12; i++) at(i / 2, () => c.progress(i / 12)); }, 1500);
function waitFor(f, ms = 60000) { return new Promise((res, rej) => { const a = RNOW(); const go = () => { let v = false; try { v = f(); } catch {} if (v) res(v); else if (RNOW() - a > ms) rej(new Error('timed out waiting for the game')); else setTimeout(go, 100); }; go(); }); }   /* (a function, so a key walk that begins higher up in this file has it: with `ready` as its first step it had not. By the real clock: in step mode the game's own clock runs through a minute while the first file is still being read) */
if (ARG.prekeys) playKeys(ARG.prekeys);   /* (tests: keys from the moment the game has loaded, to walk its menus) */
// (tests: --evalat="40:return window.dustQA.finish()|50:..." runs page code at those seconds after load, e.g. a game's own ?qa hooks)
if (ARG.evalat) for (const part of String(ARG.evalat).split('|')) { const i = part.indexOf(':'); setTimeout(() => { try { log('evalat', JSON.stringify(new Function(part.slice(i + 1)).call(G))); } catch (e) { fault(e); } }, +part.slice(0, i) * 1000).unref(); }
// --autostart=NAME (tests): the buttons the settings file lists under that name are pressed in turn, each once it can be
// (16 Dec, problem book L6) a canvas menu has no buttons to click: an autostart entry given as a STRING is a key walk in
// --prekeys form ("wait:2 ENTER wait:1 ENTER"), pressed through the pad like a player would.
if (ARG.autostart && typeof (cfg.autostart || {})[ARG.autostart] === 'string') { log('autostart: keys', cfg.autostart[ARG.autostart]); playKeys(cfg.autostart[ARG.autostart]); }
else if (ARG.autostart) { const steps = (cfg.autostart || {})[ARG.autostart] || []; for (const sel of steps) { try { await waitFor(() => { const b = document.querySelector(sel); return b && !b.disabled && b.offsetParent !== null; }, sel === steps[0] ? 60000 : 5000); } catch { log('autostart: never saw', sel); continue; } await new Promise(r => setTimeout(r, 300)); log('autostart: pressing', sel); document.querySelector(sel).click(); } }
// A measured run starts its clock and its keys once the opening controls picture has been and gone: a game whose "playing" element is already
// there on its title (Vesper's #hud) started 3 s early and had the picture in the middle of its measurement (14 Dec). No picture in 8 s: there is none.
let soon = 0; const picDue = ARG.report && FULLPAD && Q.get('card') !== '0' && (Q.get('card') === '1' || !(Q.has('qa') || Q.has('save')));
const started = () => { if (!playing()) { soon = 0; return false; } if (!picDue || (G.ultraControls && G.ultraControls.intro && G.ultraControls.intro.shown)) return true; if (!soon) soon = performance.now(); return performance.now() - soon > 8000; };
waitFor(started, 1e9).then(() => { try { if (frames || performance.now() - t0 >= 1) closeWindow('play'); } catch (e) { fault(e); } playAt = t0 = performance.now(); log('playing'); if (chipGo) setTimeout(chipGo, 6000); log('pieces', JSON.stringify({late: LATEPICS, let_go: LETGO, malloc: process.env.MALLOC_ARENA_MAX === '2'}));   /* (which of the 0.3.10 memory parts this run had) */   /* (FAST START: with NODE_COMPILE_CACHE set (home.sh) the code compiled so far is kept on the card; a killed program never writes it at exit. 22 Dec 2026: no longer 6 s into the drive, where it was the slowest picture of the run: ultra_later.mjs keepCode, below) */ if (watch) watch.playing(); if (ARG.keys) playKeys(ARG.keys, true).then(() => { if (!ARG.seconds) quit(0); }); });
if (ARG.seconds) { const t0 = performance.now(); setTimeout(() => { const late = picDue && playAt ? Math.min(12000, playAt - t0) : 0; setTimeout(() => quit(0), Math.max(0, late)); }, +ARG.seconds * 1000); }   // (a measured run gets back what the picture took)
