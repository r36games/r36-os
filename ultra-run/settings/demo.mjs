// Checked-against: ultra_settings.mjs (the sections registry, the sheet, toast, the keyboard sheet from ultra_menu.mjs), ultra_video.mjs
// (window.ultraVideo.play: the hardware decoder, mpv where there is none), ultra-run.mjs (host.pad: every button and stick event;
// host.quit ends this program and the launcher shows the home menu again through ultra-run-console.sh) and games/_home/home.mjs
// (KID hides the Store tab the same way). 15 Dec 2026.
// SHOP DEMO: a console on a shop shelf. Turned on in Settings > About > Shop demo with the Parents PIN (set here the first time).
// While it is on: 60 s with no input plays the attract movie full screen (games/_home/attract.mp4, looped; a drawn card where no
// movie can play); any button ends it (inside a game: back to the menu); 3 min with no input starts the console clean (the game
// ends, everything played since the last clean start is thrown away: ultra-run-console.sh keeps state/ on a tmpfs overlay while
// demo mode is on and drops it when this asks); Settings and the Store say "Ask staff" and close. Staff leave it by holding
// L1 + R1 + SELECT for 5 s and typing the PIN. The switch is in demo-mode.json beside the runtime, outside
// state/, so they outlast the clean start and a power off (the console starts straight back in demo mode).
// THE REAL TRAILER: replace games/_home/attract.mp4 (H.264 .mp4, the console's screen size). The one in the repo is a slideshow
// of the menu art made with ffmpeg (proof/s5-demo/make-attract.sh).
import {readFileSync, writeFileSync, renameSync, existsSync} from 'node:fs';
import path from 'node:path';
import * as PROFILES from './profiles.mjs';
import {t} from '../lang/index.mjs';
import {THEME as T} from '../kit/ui/index.mjs';   /* (the console's colours, one place) */

export const ATTRACT_AFTER = +process.env.ULTRA_DEMO_ATTRACT || 60e3, RESET_AFTER = +process.env.ULTRA_DEMO_RESET || 180e3, EXIT_HOLD = 5e3;
export const RESET_MARK = process.env.ULTRA_DEMO_MARK || '/run/ultra-demo-reset';
const L1 = 0x136, R1 = 0x137, SELECT = 0x13a;
const fileOf = HERE => process.env.ULTRA_DEMO_FILE || path.join(HERE, 'demo-mode.json');
export const readDemo = HERE => { try { return {on: false, ...JSON.parse(readFileSync(fileOf(HERE), 'utf8'))}; } catch { return {on: false}; } };
const writeDemo = (HERE, d) => { const f = fileOf(HERE); writeFileSync(f + '.new', JSON.stringify({on: !!d.on})); renameSync(f + '.new', f); };
const ASK_STAFF = () => t('demo.askstaff');

// the staff PIN is the Parents PIN (settings/profiles.mjs, state/profiles.json): one PIN on the console. Asked for, or set (typed
// twice) when there is none yet, and then it is the Parents PIN too; true when it is right
async function staffPin(HERE, keyboard, toast) {
  const st = path.join(HERE, 'state'), ask = async title => { const v = await keyboard({title, value: '', max: PROFILES.PINMAX, mode: '123'}); return v == null ? null : String(v).trim(); };
  if (!PROFILES.hasPin(st)) { const a = await ask(t('demo.setpin')); if (a == null || a === '') return false;
    if (!PROFILES.pinGood(a)) { toast(t('prof.pin4'), T.bad); return false; }
    if (await ask(t('demo.again')) !== a) { toast(t('demo.differ'), T.bad); return false; }
    PROFILES.setPin(st, a); toast(t('demo.pinset')); return true; }
  const a = await ask(t('prof.pintitle')); if (a == null || a === '') return false;
  const r = PROFILES.tryPin(st, a); if (!r.ok) { toast(r.wait ? t('prof.wrongwait', {s: r.wait}) : t('prof.wrongpin'), T.bad); return false; } return true; }

// ---- the Settings section: a row at the end of System and its page ----
export function section(k) {
  const turnOn = async () => { if (!(await staffPin(k.HERE, k.keyboard, k.toast))) return;
    writeDemo(k.HERE, {...readDemo(k.HERE), on: true}); k.log('demo: shop demo turned on');
    k.toast(t('demo.ontoast')); setTimeout(() => k.quit(0), 2500); };
  const page = () => ({title: t('demo.title'), rows: () => [
    k.info(t('demo.shelf'), ''), k.info(t('demo.idle1'), t('demo.idle1v')), k.info(t('demo.idle3'), t('demo.idle3v')),
    k.info(t('demo.locked'), t('demo.lockedv')), k.info(t('demo.leave'), t('demo.leavev')),
    k.info(t('demo.staffpin'), t('demo.staffpinv')), k.action(t('demo.turnon'), turnOn)]});
  return {id: 'demo', under: 'system', row: () => k.sub(t('demo.row'), page, () => readDemo(k.HERE).on ? t('bt.on') : t('bt.off')), page};
}

// ---- demo mode itself, in every program the console runs (the home menu, each game, the Store, Settings) ----
export function mount(c) {
  const {host, toast, log, keyFilters, onDevice} = c, {HERE, G, pad, document} = host, GAME = host.game, cfg = host.cfg || {};
  let on = readDemo(HERE).on, last = performance.now(), touched = false, attract = false, swallow = 0, holdAt = 0, asking = false, leaving = false;
  const isLocked = () => GAME === 'store' || GAME === 'ultra-settings' || !!cfg.storeApp || !!cfg.settingsApp;
  G.ultraDemo = {on: () => on, locked: id => on && (id === 'store' || id === 'ultra-settings'), askStaff: () => toast(ASK_STAFF())};
  const leave = (why, mark) => { if (leaving) return; leaving = true; log('demo:', why); if (mark) try { writeFileSync(RESET_MARK, String(Date.now())); } catch {} setTimeout(() => host.quit(0), mark ? 0 : 2500); };
  // the attract card: drawn under the movie, and alone where no movie can play (the sim, a console with no decoder)
  const u = Math.min(host.screen.w, host.screen.h) / 720, card = document.createElement('canvas'); card.setAttribute('data-ultra-layer', 'demo'); card.setAttribute('data-ultra-top', '1');
  card.width = host.screen.w; card.height = host.screen.h; card.hidden = true; card.setAttribute('style', 'left:0px;top:0px;width:' + host.screen.w + 'px'); document.body.appendChild(card);
  const drawCard = () => { const x = card.getContext('2d'), W = card.width, H = card.height, g = x.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, T.buttonText); g.addColorStop(.55, T.raised); g.addColorStop(1, T.gold); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = T.text; x.font = '700 ' + Math.round(64 * u) + 'px ' + c.FONT; x.fillText('R36 GAMES', W / 2, H * .42);   // i18n-ok
    if (Math.floor(performance.now() / 700) % 2) { x.font = Math.round(26 * u) + 'px ' + c.FONT; x.fillStyle = T.gold; x.fillText(t('demo.press'), W / 2, H * .58); }
    card.__dirty = true; };
  let cardT = 0;
  // (the movie: the games folder's _home first, else the runtime's own games/_home; ultraVideo takes a path under the games folder)
  const movie = [path.join(host.SITE || '', '_home', 'attract.mp4'), path.join(HERE, 'games', '_home', 'attract.mp4')].find(f => existsSync(f)), MOVIE = movie ? '/' + path.relative(host.SITE || '/', movie) : '/_home/attract.mp4';
  const startAttract = () => { if (attract) return; attract = true; log('demo: attract on'); card.hidden = false; drawCard(); cardT = setInterval(drawCard, 700);
    (async () => { while (attract && G.ultraVideo) { const r = await G.ultraVideo.play(MOVIE, {sound: false}); if (!attract || r.skipped) break; if (!r.ok) { log('demo: the movie does not play here (' + r.how + '): the card shows'); break; } } })(); };
  const stopAttract = () => { if (!attract) return; attract = false; clearInterval(cardT); card.hidden = true; card.__dirty = true; if (G.ultraVideo) G.ultraVideo.stop(); log('demo: attract off');
    if (GAME !== '_home') leave('back to the menu from the trailer', false); };
  const input = () => { last = performance.now(); touched = true; if (attract) { swallow = last + 400; stopAttract(); return true; } return performance.now() < swallow; };
  pad.on((type, code, v) => { if (!on) return; if (type === 1 && v) input(); else if (type === 3 && Math.abs(pad.norm ? pad.norm(v) : v / 1800) > .5) input(); });
  keyFilters.unshift(e => { if (!on) return false; if (e.type === 'keydown') return input() || attract; return attract || performance.now() < swallow; });
  // staff exit: L1 + R1 + SELECT held 5 s, then the PIN
  const staffExit = async () => { asking = true; stopAttract();
    const ok = await staffPin(HERE, o => host.keyboard ? host.keyboard(o) : Promise.resolve(null), toast); asking = false; last = performance.now();
    if (!ok) return; writeDemo(HERE, {...readDemo(HERE), on: false}); on = false; toast(t('demo.offtoast')); leave('shop demo turned off by staff', false); };
  const all3 = () => pad.held(L1) && pad.held(R1) && pad.held(SELECT);
  const mounted = () => { try { const st = path.join(HERE, 'state'); return readFileSync('/proc/mounts', 'utf8').split('\n').some(l => l.split(' ')[1] === st && l.split(' ')[2] === 'overlay'); } catch { return false; } };
  let lookAt = 0;   /* (19 Dec 2026: while a game runs and the demo is off, its file is read every 2 s, not 4 times a second) */
  setInterval(() => { const now = performance.now(), was = on; if (on || GAME === '_home' || now >= lookAt) { lookAt = now + 2000; on = readDemo(HERE).on; }
    if (was !== on) log('demo: shop demo', on ? 'on' : 'off');
    if (!on || asking || leaving) { holdAt = 0; return; }
    if (all3()) { holdAt = holdAt || now; if (now - holdAt > EXIT_HOLD) { holdAt = 0; staffExit(); return; } } else holdAt = 0;
    if (onDevice && GAME === '_home' && process.getuid && process.getuid() === 0 && !mounted()) return leave('restarting the menu on a clean overlay', false);
    if (isLocked()) { toast(ASK_STAFF()); return leave('locked in the shop demo: ' + GAME, false); }   // i18n-ok
    if (host.keyboardOpen && host.keyboardOpen()) return;
    const idle = now - last;
    if (idle > RESET_AFTER && (touched || GAME !== '_home')) return leave('3 minutes idle: starting clean', true);   // i18n-ok
    if (idle > ATTRACT_AFTER) startAttract(); }, 250).unref();
  host.onFinish.push(() => { attract = false; clearInterval(cardT); });
  return {on: () => on, attract: () => attract, askStaff: () => toast(ASK_STAFF())};
}
