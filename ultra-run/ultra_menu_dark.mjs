// Checked-against: ultra_settings.mjs (sleepNow, poke, the idle look every 2 s), ultra_video.mjs (G.ultraMedia.movieOn), games/_home/home.mjs (mode 'movie' and 'photo'), ultra_store_client.mjs download (the mark below),
// library_sync.mjs STATE (games[id].phase and at), ultra_newgames.mjs readIncoming, ultra_watch.mjs (want.json of a computer that looks at the screen), the OS's ota-link.mjs (update.json, /run/ultra-updating). 25 Dec 2026.
// THE MENU'S SCREEN GOES OFF BY ITSELF. Two R36 Ultras lay in their menu with the screen on and lost about 15 % an hour. After five minutes without a press the menu's screen goes off, unless something on it or on the way needs it:
// a film or a photo, a download, a sync, an update, a computer that looks at the screen or tests. While one of those holds it, the five minutes start again. Music alone does not hold it: the music goes on in the dark.
import {readFileSync, statSync, existsSync, writeFileSync} from 'node:fs'; import path from 'node:path'; import {readIncoming} from './ultra_newgames.mjs';
export const MENU_MINUTES = 5, FRESH = 60e3, COMING = new Set(['downloading', 'updating', 'checking', 'unpacking', 'starting', 'switching']);
export const MARK = process.env.ULTRA_DOWNLOAD_MARK || '/run/r36-downloading';
let marked = 0; export function markDownload(now = Date.now()) { if (now - marked < 5000) return; marked = now; try { writeFileSync(MARK, String(now)); } catch {} }
const rj = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } }, young = (f, now, ms = FRESH) => { try { return Math.abs(now - statSync(f).mtimeMs) < ms; } catch { return false; } };
/** why the menu's screen has to stay on, or '' */
export function holds({G = globalThis, state = '', run = '/run', now = Date.now(), mark = MARK, lib = process.env.ULTRA_LIBSYNC_STATE || path.join(state, '_library_sync.json')} = {}) {
  try { if (G.ultraMedia?.movieOn?.() || G.ultraVideo?.playing?.() || G.ultraMenuShows?.()) return 'film'; } catch {}   // i18n-ok (a word for the log)
  if (young(mark, now)) return 'download'; if (state && readIncoming(state, now)) return 'sync';
  const L = young(lib, now) && rj(lib); if (L && Object.values(L.games || {}).some(g => g && COMING.has(g.phase) && Math.abs(now - (g.at || 0)) < FRESH)) return 'sync';
  const U = rj(path.join(run, 'r36-link/update.json')); if (existsSync(path.join(run, 'ultra-updating')) || U && ['receiving', 'checking', 'writing', 'ready', 'restarting'].includes(U.stage) && (U.stage === 'ready' || Math.abs(now - (U.at || 0)) < 120e3)) return 'update';   // i18n-ok
  if (young(path.join(run, 'r36-link/screen/want.json'), now, 15e3) || existsSync(path.join(run, 'ultra-bench.lock'))) return 'computer';
  return ''; }
/** the idle look, asked every 2 s: 'off' when the screen should go off now. chosen: Settings > Screen off when idle (minutes, 0: never); menu: Settings > Screen off in the menu */
export function idleLook({idle, chosen = 0, menu = MENU_MINUTES, isMenu = false, isOpen = false, parked = false, held = () => ''}) {
  if (parked) return 'again';   // (the menu waits behind a game: its own time does not run)
  const min = isMenu ? (menu && chosen ? Math.min(menu, chosen) : menu || chosen) : isOpen ? 0 : chosen;
  if (!min || idle <= min * 60000) return ''; if (isMenu && held()) return 'again'; return 'off'; }
