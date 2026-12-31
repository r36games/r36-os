// Checked-against: our notes (27 Dec 2026, when only the restart is left), games/_home/home.mjs (draws the card and presses it), ultra_system.mjs (updateWaits, updateMay, updateOff), ultra_menu_dark.mjs holds, the OS's ota-link.mjs (stage "ready"). 27 Dec 2026.
// "UPDATE READY. RESTARTING IN 10." An update that a computer or the card brought is written and only the restart is left: the menu counts down and restarts. Only at the menu, awake, with nothing played, fetched, installed or typed.
// Whatever gets in the way takes the card off, and it begins again at 10 once that is over. Dismiss: it comes again at the next start or after a day, whichever is first (29 Dec 2026); Settings > Updates can restart at any time.
import {performance} from './ultra_realtime.mjs'; import {existsSync, readFileSync, unlinkSync, writeFileSync} from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import {holds} from './ultra_menu_dark.mjs';
export const FROM = 10;   /* seconds. THE ONE NUMBER for every card that asks once and then confirms itself: take it from here, never a second one */
/** DISMISSED A DAY AGO? Seconds since power-on, never the clock, which jumps when the Wi-Fi sets it; they go on while the console sleeps. at missing: it holds until the next start */
export const DAY = 86400, dayOver = (at, up = os.uptime()) => up - at >= DAY;
/** the note that says "not now", with the second it was said: it lies in memory (/run), so switching off takes it away. A sleep does not */
export const offFile = run => path.join(run, 'r36-link', 'restart-dismissed');
export const isOff = (run, up = os.uptime()) => { try { return !dayOver(+readFileSync(offFile(run), 'utf8'), up); } catch { return false; } }; export const putOff = (run, up = os.uptime()) => { try { writeFileSync(offFile(run), String(Math.floor(up))); return true; } catch { return false; } };
/** what is under way and has to end first, or ''. A computer that only looks at the screen holds nothing */
export function busy({G = globalThis, state = '', run = '/run', now = Date.now(), ...more} = {}) { const h = holds({G, state, run, now, ...more}); if (h && h !== 'computer') return h;
  return existsSync(path.join(run, 'r36-usb-drive')) ? 'drive' : existsSync(path.join(run, 'ultra-bench.lock')) ? 'test' : ''; }   // i18n-ok (words for the log)
// NOBODY IS THERE (29 Dec 2026): a console that lay dark on its charger never went into the version it had ready, because the countdown waits for the light. Dark, with nothing playing and nothing written, it restarts without a countdown;
// on battery too, as long as that is enough to write an update by (power().ok, over 30 %) (29 Dec 2026). Under that it waits for the charger or for the next start. The start after it finds the note and goes dark again. The note lies among the player's things, which go over to the new side; an old one says nothing
const NOTE = state => path.join(state, '_asleep_start.json');
/** A COMPUTER HOLDS THE GAMES DRIVE AND AN UPDATE WAITS (29 Dec 2026): the drive is asked back. The system gives it back when the computer has left it alone for 40 s (usb-drive.sh wanted); until then the restart waits as before. The note lasts a minute, so it is
 *  written again as long as it is wanted */
let askedAt = -1e12; export function askDrive(run = '/run', now = performance.now()) { if (now - askedAt < 20e3 || !existsSync(path.join(run, 'r36-usb-drive'))) return false; askedAt = now; try { writeFileSync(path.join(run, 'r36-usb-drive-asked'), ''); return true; } catch { return false; } }
/** more than this much of the battery, or the charger, before a system is written or gone into: enough for the writing, the restart and a start on trial that has to go back. b: {plugged, pct}, null: no battery on this device */
export const MIN_BATTERY = 30, enoughFor = b => !b || !!b.plugged || b.pct > MIN_BATTERY;
export const quietMay = ({dark, enough, song = false, why = ''}) => !!dark && !!enough && !song && !why;
export const leaveAsleep = (state, now = Date.now()) => { try { writeFileSync(NOTE(state), JSON.stringify({at: now})); return true; } catch { return false; } };
/** once: was this start one that nobody asked for? */
export function cameAsleep(state, now = Date.now()) { let at = 0; try { at = +JSON.parse(readFileSync(NOTE(state), 'utf8')).at || 0; } catch { return false; } try { unlinkSync(NOTE(state)); } catch {} return Math.abs(now - at) < 30 * 60e3; }
/** what the menu itself has in the way, or ''. EVERY PAGE OF THE MENU COUNTS, SETTINGS TOO (29 Dec 2026: with Settings open it never began, and a new system waited until somebody happened to go back).
 *  asked: the person has just said Restart now or Update now. A card, the way into a game, a film or a picture, and words that somebody is searching for do hold it */
export const menuHolds = ({ready, first, mode, going, sheet, undo, shown, settings, words}, asked = false) => !ready || first || mode !== 'home' || going || sheet || !shown && !settings ? 'busy' : asked ? '' : undo ? 'busy' : words ? 'typing' : '';   // i18n-ok (words for the log)
/** THE MENU ONLY, never a game or a film (29 Dec 2026): what of the system's own is in the way, or ''. m: each a look taken only when it is asked for. over: Settings lies on the menu as one of its pages, and that holds nothing back */
export const systemHolds = (m, asked = false, over = false) => m.parked() ? 'parked' : !m.home() ? 'not the menu' : m.going() ? 'going' : m.card() ? 'card' : m.question && m.question() ? 'question' : m.dark() ? 'dark' : !over && m.settings() ? 'settings' : m.keyboard() ? 'typing' : m.power() ? 'power' : asked ? '' : m.arriving() ? 'arriving' : m.busy();   // i18n-ok (words for the log)
/** ANY BUTTON BUT THE CARD'S OWN PUTS IT OFF, as Dismiss does (29 Dec 2026): whoever presses something else is busy with something else. Its own: A, B (R1, L2 and R2 send B's key), up and down */
const OWN = new Set(['Enter', 'e', ' ', 'Backspace', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown']); export const putsOff = key => !OWN.has(key);
/** the clock. look(why, t) ten times a second or less: why '' = it may run. draw(n), hide(why), go(): once, whoever asks for it, dismiss() */
export function makeCount({draw, hide, go, dismiss, from = FROM}) { let at = null, n = 0, last = 0, over = false;
  const end = f => { if (over) return false; over = true; at = null; f(); return true; };
  return {look(why, t) { if (over) return; const slept = at !== null && t - last > 3000; last = t;
      if (why || slept) { if (at !== null) { at = null; hide(why || 'slept'); } return; }   // i18n-ok
      if (at === null) { at = t; n = from; return draw(n); }
      const left = from - Math.floor((t - at) / 1000); if (left <= 0) return void end(go); if (left !== n) draw(n = left); },
    now: () => end(go), dismiss: () => end(dismiss), get counting() { return at !== null; }, get over() { return over; }}; }
