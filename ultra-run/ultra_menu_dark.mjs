// Checked-against: ultra_settings.mjs (sleepNow, poke, the idle look every 2 s), ultra_video.mjs (G.ultraMedia.movieOn), games/_home/home.mjs (mode 'movie' and 'photo'), ultra_store_client.mjs download (the mark below),
// library_sync.mjs STATE (games[id].phase and at), ultra_newgames.mjs readIncoming, ultra_watch.mjs (want.json of a computer that looks at the screen), the OS's ota-link.mjs (update.json, /run/ultra-updating). 25 Dec 2026.
// THE SCREEN GOES OFF BY ITSELF. Two R36 Ultras lay in their menu with the screen on and lost about 15 % an hour. After Settings > Power > Screen timeout (five minutes) without a press the screen goes off, in the menu and in a game, unless something on it or on the way needs it:
// a film or a photo, a download, a sync, an update, a computer that looks at the screen or tests. While one of those holds it, the five minutes start again. Music alone does not hold it: the music goes on in the dark.
import {readFileSync, readdirSync, statSync, existsSync, writeFileSync} from 'node:fs'; import path from 'node:path'; import {readIncoming} from './ultra_newgames.mjs'; import {performance} from './ultra_realtime.mjs';
export const MENU_MINUTES = 5, FRESH = 60e3, COMING = new Set(['downloading', 'updating', 'checking', 'unpacking', 'starting', 'switching']);
export const MARK = process.env.ULTRA_DOWNLOAD_MARK || '/run/r36-downloading';
let marked = 0; export function markDownload(now = Date.now()) { if (now - marked < 5000) return; marked = now; try { writeFileSync(MARK, String(now)); } catch {} }
const rj = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } }, young = (f, now, ms = FRESH) => { try { return Math.abs(now - statSync(f).mtimeMs) < ms; } catch { return false; } };
/** (27 Dec 2026: an update that only waits for the restart holds nothing: after Dismiss the screen and the console go off as ever, and the next start takes it)
 *  why the screen has to stay on, or ''. In a game only a film and a computer count (ultra_settings.mjs) */
export function holds({G = globalThis, state = '', run = '/run', now = Date.now(), mark = MARK, lib = process.env.ULTRA_LIBSYNC_STATE || path.join(state, '_library_sync.json')} = {}) {
  try { if (G.ultraMedia?.movieOn?.() || G.ultraVideo?.playing?.() || G.ultraMenuShows?.()) return 'film'; } catch {}   // i18n-ok (a word for the log)
  if (young(mark, now)) return 'download'; if (state && readIncoming(state, now)) return 'sync';
  const L = young(lib, now) && rj(lib); if (L && Object.values(L.games || {}).some(g => g && COMING.has(g.phase) && Math.abs(now - (g.at || 0)) < FRESH)) return 'sync';
  const U = rj(path.join(run, 'r36-link/update.json')); if (existsSync(path.join(run, 'ultra-updating')) || U && ['receiving', 'checking', 'writing', 'restarting'].includes(U.stage) && Math.abs(now - (U.at || 0)) < 120e3) return 'update';   // i18n-ok
  if (young(path.join(run, 'r36-link/screen/want.json'), now, 15e3) || existsSync(path.join(run, 'ultra-bench.lock'))) return 'computer';
  if (existsSync(path.join(run, 'r36-usb-drive'))) return 'drive';   // (a computer has the games drive: it may be copying films. usb-drive.sh writes it and takes it away. It holds Auto power off, not the screen)   i18n-ok
  return ''; }
// A COMPUTER ON THE CABLE HOLDS THE CONSOLE ON (29 Dec 2026). That cable need not charge: such a port said "no charger" all day.
// There only while a computer has really taken the console on over the data lines (the kernel's own word for the port: configured), not for a cable with nobody at its end, a charger, or another console (usb-drive.sh notes that one). A computer that
// resets the port is gone for a moment: ten seconds count as still there. The screen goes dark as ever; only Auto power off is held, and not on a low battery
let cableAt = -1e12; export const CABLE_REST = 10e3;
export function onComputer({root = process.env.ULTRA_UDC_DIR || '/sys/class/udc', far = process.env.ULTRA_FAR_CONSOLE || '/run/r36-cable', now = performance.now()} = {}) { try { if (existsSync(far)) { cableAt = -1e12; return false; } if (readdirSync(root).some(u => { try { return readFileSync(path.join(root, u, 'state'), 'utf8').trim() === 'configured'; } catch { return false; } })) cableAt = now; } catch {} return now - cableAt < CABLE_REST; }   // i18n-ok
/** what holds Auto power off by way of the power: a charger, or a computer on the cable while the battery is not low. b: {plugged, level}; undefined: not known yet. null: this device has no battery, so it hangs on its plug and counts as on its charger
 *  (29 Dec 2026: a Raspberry Pi switched itself off after its 30 minutes, and such a one comes on again only when somebody pulls the plug and puts it back) */
export const powerHolds = (b, cable) => b === null ? 'mains' : b && b.plugged ? 'charger' : cable && (!b || !b.level || b.level === 'ok') ? 'cable' : '';   // i18n-ok (words for the log)
/** the minutes from a settings file of before 26 Dec 2026, which had two: one for games (never, unless chosen) and one for the menu. One of the two that somebody chose is kept */
export const timeoutWas = d => typeof d.menuOff === 'number' && d.menuOff !== MENU_MINUTES ? d.menuOff : d.screenOff || MENU_MINUTES;
/** it dims a few seconds before it goes dark, so somebody who only looks can stop it: true from then on */
export const dimsNow = ({idle, minutes = MENU_MINUTES, parked = false, held = () => ''}) => { if (!minutes || parked) return false; const ms = minutes * 60000; return idle > ms - Math.min(8000, ms / 3) && !held(); };
/** the idle look, asked every 2 s: 'off' when the screen should go off now. minutes: Settings > Power > Screen timeout, the same everywhere (0: never) */
export function idleLook({idle, minutes = MENU_MINUTES, parked = false, held = () => ''}) {
  if (parked) return 'again';   // (the menu waits behind a game: its own time does not run)
  if (!minutes || idle <= minutes * 60000) return ''; return held() ? 'again' : 'off'; }
