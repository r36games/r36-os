// Checked-against: ultra-run.mjs (its start, reload(), launchGame()), pack/launcher.mjs (spawnGame), r36-keys.py and r36-memguard.c (how a game is found: /proc/<pid>/cmdline), pure.mjs (which parts read nothing while they load). 28 Dec 2026
// A GAME'S PROGRAM, MADE READY BEFORE A GAME IS CHOSEN. On an R36 Ultra 2.5 to 3 of the 4.5 seconds before a game's first line are the program itself: node, our parts, the page model, the canvas, the graphics driver's files.
// They are the same for every game. The launcher starts this one while the menu stands still, at the lowest place in line; it loads those parts and then waits on its input, using nothing. The game that is chosen arrives as one line,
//   {"args": ["<game>", "--site=..", ...], "env": {"NAME": "value", "GONE": null}}
// and from there it is ultra-run.mjs, as if it had been started so. The launcher keeps it only for a start with the same settings of node and the same places (its readyKey), and starts a program of its own whenever anything is different.
// NOTHING HERE MAY DEPEND ON A GAME, A PLAYER OR A SETTING: a part goes into PARTS only when ready_program.test.mjs finds that it reads no more than fixed places while it loads.
//   node [the game's node options] ultra_ready.mjs <room for the game's own line>
import path from 'node:path'; import fs from 'node:fs'; import os from 'node:os'; import {createRequire} from 'node:module'; import {performance} from 'node:perf_hooks';
const HERE = import.meta.dirname, require = createRequire(path.join(HERE, 'ultra-run.mjs'));
export const PARTS = ['ultra_newgames.mjs', 'ultra_remote_apps.mjs', 'ultra_bigfiles.mjs', 'ultra_startwords.mjs', 'ultra_realtime.mjs', 'ultra_sound_watch.mjs', 'ultra_report.mjs', 'ultra_speaker.mjs', 'ultra_gameclock.mjs', 'ultra_progress.mjs', 'ultra_gpucounters.mjs',
  'ultra_framegov.mjs', 'ultra_netcards.mjs', 'ultra_unzip.mjs', 'ultra_page.mjs', 'ultra_pictures.mjs', 'ultra_saves.mjs', 'kit/ui/index.mjs', 'lang/index.mjs', 'settings/profiles.mjs', 'ultra_onetile.mjs', 'ultra_saveplace.mjs', 'ultra_webgl2.mjs', 'ultra_size3d.mjs',
  'ultra_audio.mjs', 'ultra_store.mjs', 'ultra_leave.mjs', 'ultra_coming.mjs', 'ultra_start.mjs', 'kit/governor/index.mjs', 'ultra_later.mjs', 'ultra_loader.mjs', 'ultra_pad.mjs', 'ultra_settings.mjs', 'ultra_look.mjs', 'ultra_play.mjs', 'ultra_poweroff.mjs',
  'kit/shell/one-look.mjs', 'kit/shell/load-card.mjs', 'ultra_update.mjs', 'ultra_people.mjs', 'ultra_takeoff.mjs', 'ultra_rumble.mjs', 'ultra_video.mjs', 'ultra_menu.mjs', 'ultra_system.mjs', 'ultra_netline.mjs', 'ultra_battery.mjs', 'ultra_restart_count.mjs', 'ultra_music.mjs',
  'ultra_stickmenu.mjs', 'ultra_loadback.mjs', 'ultra_playstate.mjs', 'ultra_lights.mjs', 'ultra_kidnet.mjs'];
const tasks = n => { try { for (const t of fs.readdirSync('/proc/self/task')) try { os.setPriority(+t, n); } catch {} } catch {} };
// THE LINE THIS PROGRAM IS KNOWN BY. The buttons' helper and the memory guard look for "ultra-run.mjs <game>" among the running programs, each word ended by a zero, as the kernel keeps it. The words are written over the room that was left for them (padding of its own, so no byte beyond it is touched)
export const rename = words => { let f; try { const s = fs.readFileSync('/proc/self/stat', 'utf8'), a = s.slice(s.lastIndexOf(')') + 2).split(' '), from = Number(a[45]), to = Number(a[46]), room = to - from, b = Buffer.alloc(room), w = Buffer.from(words.join('\0') + '\0');
  if (!(room > 0) || w.length > room) return false; w.copy(b); f = fs.openSync('/proc/self/mem', 'r+'); return fs.writeSync(f, b, 0, room, from) === room; } catch { return false; } finally { if (f !== undefined) fs.closeSync(f); } };
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(import.meta.filename)) {
  // A GAME'S CLOCK BEGINS WITH THE GAME: performance.now() has counted since this program was made ready, which may be an hour ago. Put in place before any part is loaded, so whoever keeps the clock (ultra_realtime.mjs) keeps this one, and all move together
  const now = performance.now.bind(performance), up = process.uptime.bind(process), origin = performance.timeOrigin; let t0 = 0, u0 = 0; performance.now = () => now() - t0; process.uptime = () => up() - u0;
  const begin = () => { t0 = now(); u0 = up(); Object.defineProperty(performance, 'timeOrigin', {value: origin + t0, configurable: true, enumerable: true}); };
  const was = os.getPriority(), oom = v => { try { const w = fs.readFileSync('/proc/self/oom_score_adj', 'utf8').trim(); fs.writeFileSync('/proc/self/oom_score_adj', v); return w; } catch { return '0'; } }; tasks(15); const oomWas = oom('900');   /* (out of memory: this one goes before anything else) */
  let line = '', got = null; const word = new Promise(res => { process.stdin.setEncoding('utf8'); process.stdin.on('data', d => { line += d; const i = line.indexOf('\n'); if (i >= 0 && !got) { got = JSON.parse(line.slice(0, i)); tasks(was); oom(oomWas); res(got); } }); process.stdin.on('end', () => { if (!got) process.exit(0); }); });   // (the launcher has gone: so does this. Asked for while it still loads: from that moment at full speed)
  const breath = () => got ? null : new Promise(r => setImmediate(r));
  try { require(path.join(HERE, 'out', process.arch === 'arm64' ? 'a64' : 'x64', 'ultra_native.node')); if (!globalThis.__r36linkedom) require(fs.existsSync(path.join(HERE, 'vendor', 'linkedom.cjs')) ? path.join(HERE, 'vendor', 'linkedom.cjs') : 'linkedom'); await breath(); require('@napi-rs/canvas'); await breath();
    for (const p of PARTS) if (fs.existsSync(path.join(HERE, p))) { await import('./' + p); await breath(); } } catch (e) { console.error('[ready] not usable:', e.message); if (!got) process.exit(1); }   // i18n-ok
  if (!got) fs.writeSync(1, '[ready] ' + Math.round(performance.now()) + ' ms, ' + Math.round(process.memoryUsage().rss / 1e6) + ' MB\n');   // i18n-ok
  const {args, env = {}} = await word; process.stdin.destroy();
  begin();
  for (const [k, v] of Object.entries(env)) if (v === null) delete process.env[k]; else process.env[k] = String(v);
  const main = path.join(HERE, 'ultra-run.mjs'); process.argv = [process.execPath, main, ...args]; if (!rename([process.execPath, ...process.execArgv, main, ...args])) console.error('[ready] the game is not found by its name');   // i18n-ok
  globalThis.__r36ready = true; await import('./ultra-run.mjs'); }
