// Checked-against: ultra_menu.mjs (a game's own HTML menus drawn as button lists, and the keyboard sheet), the pad service
// ultra-padkeys (each pad button arrives as a fixed key; B and three back buttons all as a space) and /opt/games/index.html
// (the console's menu, which had no settings at all). This is the runtime's own Settings, the same for every game: the
// player's controls, screen, sound, power, network and saved data, kept in state/settings.json (ULTRA_SETTINGS for tests)
// and applied by the runtime to whatever game runs. It opens over a game with SELECT + L1 (the game pauses under it), from
// a game's own pause menu through window.ultraSettings.open(), and from the console's menu as the SETTINGS tile.
// Games read the player's choices with window.ultraSettings.get('display.quality') etc. (kit/MAKING-A-GAME.md, "Settings").
import {ownLayer} from './ultra_over.mjs';
import {performance, setTimeout, clearTimeout, setInterval, clearInterval} from './ultra_realtime.mjs'; import {mountDarkRest, watched} from './ultra_dark_rest.mjs';
import {readFileSync, writeFileSync, renameSync, unlinkSync, existsSync, mkdirSync, readdirSync, statSync, cpSync, rmSync} from 'node:fs'; import {roomIn} from './ultra_room.mjs'; import * as STORE_M from './ultra_storage.mjs';
import {keeper, kept as keptFile} from './ultra_saves.mjs';
import {zoneNow, zoneUnset, zoneName, zoneOffset, zones, canSet, setZone, autoZone, setAuto} from './ultra_zone.mjs';   /* (the time zone the system is really on) */
import {execFileSync, execFile} from 'node:child_process';
import {speaker, restFor} from './ultra_speaker.mjs';   /* (the speaker's amplifier rests when nothing sounds) */
import {makeScanner, wpaJob, nmJob, WPA_LIST} from './ultra_wifiscan.mjs';   /* (one Wi-Fi scan at a time, 10 s, never a loop: 17 Dec) */
import {createHash} from 'node:crypto';
import {networkInterfaces} from './ultra_netcards.mjs'; import {pickRadio} from './ultra_wifi_state.mjs';
import path from 'node:path';
import {drawQR, qr} from './kit/shell/qr.mjs';
import {hostLook, LOOK} from './ultra_look.mjs';   /* (the shared R36 screens) */
import {privacy, setPrivacy, setRatings, stateRoot, devMode, setDevMode} from './ultra_play.mjs';
import {SAVES_ROOT, lockedSaves} from './settings/profiles.mjs';
import {updatesOff} from './ultra_updates_off.mjs';
import {title} from './kit/shell/names.mjs';
import {idleLook, dimsNow, holds, MENU_MINUTES, timeoutWas} from './ultra_menu_dark.mjs'; import {TIMER, UNUSED_AT_FIRST} from './ultra_poweroff.mjs';
import {siteSignedIn, keyToTell} from './ultra_account.mjs';
import './kit/shell/strings.mjs';
// (the languages this build has words for: a language shows only when kit/shell/strings.mjs holds it, 16 Dec 2026)
// (16 Dec, s8: the languages are lang/index.mjs LANGUAGES, the one list: English and Latin American Spanish)
// sizes as a person reads them: whole gigabytes from 10 GB up ("28 GB free of 456 GB"), one decimal under that
export const gb = n => { const g = n / 1e9;   /* (as a card's own label counts, and as a game's page says its size) */ return (g >= 10 ? Math.round(g) : g.toFixed(1)) + ' GB'; };
export const LANG_NAMES = Object.fromEntries(LANGUAGES.map(l => [l.id, l.name]));
export const LANGS = LANGUAGES.map(l => l.id);
const langName = l => LANG_NAMES[l] || LANG_NAMES.en;
// Settings sections that live in a file of their own (settings/<name>.mjs): one line each here. A section's section(kit) gives
// {id, under, row, page} (or a list of them): its page joins PAGES and its row goes at the end of the page named by under. 15 Dec 2026.
import * as transferSection from './settings/transfer.mjs';
import * as bluetoothSection from './settings/bluetooth.mjs';
import * as profilesSection from './settings/profiles.mjs';
import * as demoSection from './settings/demo.mjs';
import * as lightsSection from './settings/lights.mjs'; import {levelOf} from './settings/lights.mjs';
import * as powerSection from './settings/power.mjs';
import * as languageSection from './settings/language.mjs';
import * as accountSection from './settings/account.mjs';
import {t, setLanguage, langId, fromCard, LANGUAGES} from './lang/index.mjs';   /* (every word shown: lang/<language>.mjs) */
import {connectVisual} from './kit/shell/connect.mjs';   /* (the connecting picture: Wi-Fi joins, installs, the cable link) */
import {byPlace} from './ultra_padkind.mjs'; import {face, faceKeys} from './kit/controls/hand.mjs'; import {everyOf} from './ultra_report.mjs'; import {THEME as T} from './kit/ui/index.mjs';   /* (the console's colours, one place) */
const SECTIONS = [languageSection, transferSection, bluetoothSection, accountSection, profilesSection, demoSection, lightsSection, powerSection];

export const BUTTONS = ['A', 'B', 'X', 'Y', 'L1', 'R1', 'L2', 'R2', 'L3', 'SELECT', 'START', 'UP', 'DOWN', 'LEFT', 'RIGHT'];
// (a button as the player reads it: the D-pad's four in the player's language, the rest by what is on that button of the pad in the hand: kit/controls/hand.mjs. A, B, X, Y in this file are jobs, by place)
export const buttonName = b => ['UP', 'DOWN', 'LEFT', 'RIGHT'].includes(b) ? t('set.btn.' + b.toLowerCase()) : face(b);
// (ULTRA_NOWIFI=1: a device with no Wi-Fi, such as a card install on an R36S: no Network page, games never go online)
const NOWIFI = process.env.ULTRA_NOWIFI === '1';
export const CODE = {A: 0x131, B: 0x130, X: 0x133, Y: 0x134, L1: 0x136, R1: 0x137, L2: 0x138, R2: 0x139, L3: 0x13d, SELECT: 0x13a, START: 0x13b, UP: 0x220, DOWN: 0x221, LEFT: 0x222, RIGHT: 0x223};
// (the key ultra-padkeys sends for each button: a game is written against these)
export const KEYOF = {A: 'Enter', B: ' ', X: 's', Y: 'r', L1: 'x', R1: ' ', L2: ' ', R2: ' ', L3: 'r', SELECT: 'c', START: 'Escape', UP: 'PageUp', DOWN: 'PageDown', LEFT: 'ArrowLeft', RIGHT: 'ArrowRight'};   // i18n-ok
// The player's layout: what button b does with Settings > Controls applied (map, then the A/B and X/Y swaps). The one rule
// for every path: the key path below, the full pad (ultra_pad.mjs) and ultra-padkeys.py (same order) for browser games.
export function buttonTarget(c, b) { if (!c) return b; let t = (c.map || {})[b] || b; if (c.swapAB) t = t === 'A' ? 'B' : t === 'B' ? 'A' : t; if (c.swapXY) t = t === 'X' ? 'Y' : t === 'Y' ? 'X' : t; return t; }
// Text size (Settings > Display): Normal, Large, Largest; every system screen and kit/ui multiply their text by textScale().
export const TEXT_SIZES = {100: 'set.text.normal', 125: 'set.text.large', 150: 'set.text.largest'};   /* (word ids: t(TEXT_SIZES[v])) */
export const textScale = (pct = +(globalThis.ultraSettings?.get?.('access.text')) || 100) => pct >= 150 ? 1.5 : pct >= 125 ? 1.25 : 1;
const NAMEOF = Object.fromEntries(Object.entries(CODE).map(([k, v]) => [v, k])), PADKEYS = new Set([...Object.values(KEYOF), 'w']);
// (a game with a "layout", ultra_pad.mjs: the back buttons and the stick click have keys of their own, so R1 never goes back in a menu)
// (26 Dec 2026) THE SAME IN EVERY MENU, whatever the game: on the console's own screens and while a game's menu is up (host.screenUp, ultra_stickmenu.mjs) each button has its own key and does the job of its place, not the player's layout for
// games, and a second button on a key that is already down is a press of its own. A finger resting on a shoulder kept B from being heard at all, and "A = Nothing" for games shut the menu. R1 chooses, L2 is the third action, R2 the second there (the stick grip)
const FULLKEYS = {...KEYOF, R1: 'e', L2: 'q', R2: 'f', L3: null};
export const DEFAULTS = {
  controls: {map: {}, swapAB: false, swapXY: false, deadzone: 0, sens: 100, invertY: false, stickDpad: false, card: 'always', rumble: null, rumbleStrength: 100, turbo: {}, hold: {}},
  display: {brightness: null, quality: 'custom', scale: 'auto', cap: 'auto', perf: false, timeout: MENU_MINUTES},
  sound: {master: 100, music: 100, effects: 100, mute: false, menu: true, mono: false, rest: true},   // menu: the home menu and Store sounds (games/_home/sound.mjs)
  power: {lowWarn: 15, smartCharge: true, offAfter: UNUSED_AT_FIRST, games: {}},   // offAfter: minutes without a press until the console switches itself off, 0 never (ultra_poweroff.mjs)
    // games: each game's power plan when the player chose one (settings/power.mjs)
  network: {name: '', online: 'global', lanHost: ''},
  lights: {mode: 'auto', level: 'off', color: 'purple'},   // level: Settings > Display > Lights (settings/lights.mjs). Off until the owner turns them on (25 Dec 2026: they cost battery and heat); a choice already saved stays
  // 14 Dec: updates (ultra_update.mjs): on = new versions and store games download in the background and go on by themselves
  system: {autoUpdate: true},
  // 13 Dec: what every game reads through kit/player (standard item player-context): text size, colour vision, motion,
  // subtitles, kid mode (auto = the R36S and kid profiles) and language. Games never keep their own copies of these.
  access: {text: 100, colour: 'off', motion: true, subtitles: false, kid: 'off', lang: 'en'}};   /* (0.3.2: kid mode off by default on every device; an old saved auto reads as off) */
const QUALITY = {low: {scale: .65, cap: 30}, balanced: {scale: .8, cap: 'auto'}, high: {scale: 1, cap: 'auto'}};
const clone = o => JSON.parse(JSON.stringify(o));
/** the settings before anybody changed one: DEFAULTS, with automatic updates off on a card that was built with them off */
export const firstSettings = () => { const s = clone(DEFAULTS); s.system.autoUpdate = !updatesOff(); return s; };

// Several programs can hold the settings at once: the home menu waits behind every game (14 Dec). Each wrote the whole file back as it
// had read it, so a switch set in one was undone by the next save in another. A save now takes the file as it is and puts in only what
// this program changed since it last read or wrote it. 15 Dec 2026.
const PARTS = ['display', 'sound', 'power', 'network', 'lights', 'system', 'access'], same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function mergeSettings(disk, S, base) {
  const out = clone(S); for (const k of PARTS) for (const j of new Set([...Object.keys(S[k] || {}), ...Object.keys((disk && disk[k]) || {})])) if (same(S[k][j], base[k][j]) && disk && disk[k] && j in disk[k]) out[k][j] = disk[k][j];
  if (disk && disk.controls && same(S.controls, base.controls)) out.controls = byPlace(disk.controls);
  return out; }

// ---- COMPUTERS (17 Dec: the computer link is standard, cable and home Wi-Fi, trust once with A): the computers this console
// trusts, from the OS app link (link.mjs): RUN/computers.json [{id, name, at}] (never a key), and Forget writes RUN/forget.json {id},
// which link.mjs takes within 2 s. The trust itself stays root's (trusted.json, 0600).
const LINKRUN = () => process.env.R36_LINK_RUN || '/run/r36-link';
export const computersList = (run = LINKRUN()) => { try { const j = JSON.parse(readFileSync(path.join(run, 'computers.json'), 'utf8')); return Array.isArray(j) ? j.filter(c => c && c.id).map(c => ({id: String(c.id), name: String(c.name || '').replace(/[\x00-\x1f]/g, '').slice(0, 40), at: +c.at || 0, build: !!c.build})) : []; } catch { return []; } };
// (27 Dec 2026) does this console take code while it is worked on? link.mjs decides (LIVE) and writes RUN/live-code.json {here}; this only picks the words. No file: an older system, nothing is said
/** the card's version as /etc/r36/version says it, whole: "R36 Games OS for r36-ultra 0.3.15.2" gives 0.3.15.2 (it said 3.15.2, for only three numbers were looked for, 29 Dec 2026). '' for anything else */
export const cardVersion = t => (/(?:^|\s)(\d+(?:\.\d+){2,3}(?:-[\w.]+)?)\s*$/.exec(String(t || '')) || [])[1] || '';
export const liveCodeShut = (run = LINKRUN()) => { try { return JSON.parse(readFileSync(path.join(run, 'live-code.json'), 'utf8')).here === false; } catch { return false; } };
export const forgetComputer = (id, run = LINKRUN()) => { writeFileSync(path.join(run, 'forget.json.new'), JSON.stringify({id})); renameSync(path.join(run, 'forget.json.new'), path.join(run, 'forget.json')); };

export function mountSettings(host) {
  // (u: design units to pixels. 640 x 480 is 0.89, not 0.67: text there stays at the 2.1 mm floor, kit/ui minTextPx; 16 Dec 2026)
  const {document, screen: SCR, keyFilters, G, log, ARG, cfg} = host, GAME = host.game, u = Math.min(SCR.w / 720, SCR.h / 540, 1), FONT = 'Space, "DejaVu Sans", sans-serif';   // i18n-ok
  // (a test run off the screen keeps its settings in its own --state folder: button-mashing tests opened Settings and switched D-pad right
  // off for every later run on the build box, 14 Dec 2026)
  const FILE = process.env.ULTRA_SETTINGS || (ARG.offscreen && ARG.state ? path.join(path.resolve(ARG.state), 'settings.json') : path.join(host.HERE, 'state', 'settings.json')), ROOT = process.env.ULTRA_STATE_ROOT || host.savesRoot || path.join(host.HERE, 'state'), SYSST = stateRoot(host);   /* (ROOT: the playing profile's saves, settings/profiles.mjs; SYSST: the system's state, privacy.json beside the play reports) */
  const V = ARG.verbose ? (...a) => log('settings:', ...a) : () => {}, pad = host.pad, BLS = process.env.ULTRA_BACKLIGHT || '/sys/class/backlight' /* (another folder: tests) */, onDevice = (!ARG.offscreen || !!process.env.ULTRA_BACKLIGHT) && existsSync(BLS);
  // ---- the file ----
  let S = firstSettings(); S.controls = byPlace(null); let carried = false;   /* (the layout goes by place: one kept by the printed letters is carried over once, ultra_padkind.mjs) */
  try { const f = keptFile(FILE, log); for (const k of f ? ['display', 'sound', 'power', 'network', 'lights', 'system', 'access'] : []) Object.assign(S[k], f[k] || {}); if (f && f.display && f.display.timeout === undefined) S.display.timeout = timeoutWas(f.display); S.lights.level = levelOf(f && f.lights); S.controls = byPlace(f && f.controls); carried = !!(f && f.controls && f.controls.by !== 'place'); } catch { S.controls = byPlace(null); }
  let base = clone(S); const onDisk = () => keptFile(FILE);
  const reread = () => { const m = mergeSettings(onDisk(), S, base); for (const k of [...PARTS, 'controls']) S[k] = m[k]; base = clone(S); };
  let saveT = 0, wiped = false; const K = keeper(FILE, {log}), write = how => { clearTimeout(saveT); saveT = 0; if (wiped) return; reread(); try { if (!existsSync(path.dirname(FILE))) mkdirSync(path.dirname(FILE), {recursive: true}); K[how](JSON.stringify(S, null, 1)); } catch (e) { log('settings: could not save', String(e.message || e)); } };
  const flush = () => write('now');   /* (a change is written by the file threads: the volume can be turned in the middle of a drive. At the end of the program, and where the next step reads the file, at once) */
  const save = () => { if (!saveT) saveT = setTimeout(write, 300, 'soon'); };
  if (carried && cfg.home) save();
  if ((!ARG.offscreen || process.env.ULTRA_BOOT_SETTINGS) && fromCard(S.access)) save();   /* (the card's r36-settings.json, lang/index.mjs: saved as a change; a test run off the screen reads only the one it is given) */
  setLanguage(langId(S.access.lang) || 'en');
  const ctlOf = (g, sc = S.controls) => { const a = sc.global || {}, b = (g && sc.games[g]) || {}; return {...DEFAULTS.controls, ...a, ...b, map: {...(a.map || {}), ...(b.map || {})}, turbo: {...(a.turbo || {}), ...(b.turbo || {})}, hold: {...(a.hold || {}), ...(b.hold || {})}}; };
  let ctl = ctlOf(GAME);
  const listeners = [];
  // ---- what each setting does ----
  const target = b => buttonTarget(ctl, b), screenUp = () => (host.screenUp ? host.screenUp() : isOpen() || !!(host.keyboardOpen && host.keyboardOpen())) || !!(CV && CV.open);
  const custom = c => Object.keys(c.map).some(b => c.map[b] !== b) || c.swapAB || c.swapXY || Object.values(c.turbo).some(Boolean) || Object.values(c.hold).some(Boolean);
  let direct = false;   // the runtime makes the pad's keys itself (the player's button layout is in use)
  const effScale = () => S.display.quality !== 'custom' && QUALITY[S.display.quality] ? QUALITY[S.display.quality].scale : S.display.scale;
  const effCap = () => S.display.quality !== 'custom' && QUALITY[S.display.quality] ? QUALITY[S.display.quality].cap : S.display.cap;
  const BL = (() => { try { const d = readdirSync(BLS)[0]; return d ? BLS + '/' + d : null; } catch { return null; } })(), TV = onDevice && !BL;   /* (TV: a device whose screen's light is not ours, a Raspberry Pi on a television: ultra_system.mjs host.dark draws the dark) */
  const blMax = () => { try { return +readFileSync(BL + '/max_brightness', 'utf8') || 255; } catch { return 255; } };
  const blGet = () => { try { return +readFileSync(BL + '/brightness', 'utf8'); } catch { return null; } };
  const blSet = v => { if (!BL || !onDevice) return false; if (host.orders) { const p = Math.round(100 * v / blMax()); if (v > 0) host.orders('brightness', Math.max(5, Math.min(100, p))); return true; } try { writeFileSync(BL + '/brightness', String(Math.max(0, Math.round(v)))); return true; } catch (e) { log('settings: backlight', String(e.message || e)); return false; } };
  const OFFMARK = '/run/ultra-screen-off';
  if (onDevice && existsSync(OFFMARK)) { try { blSet(+readFileSync(OFFMARK, 'utf8')); renameSync(OFFMARK, OFFMARK + '.done'); } catch {} }   /* (a game that ended while the screen was dimmed for idle) */
  let blDone = null;
  // (25 Dec 2026, ultra_speaker.mjs) only on a board whose amplifier was heard hissing
  const SPK = onDevice || process.env.ULTRA_SPEAKER_ROOT ? speaker() : null, restGiven = process.env.ULTRA_SOUND_REST; let restNow = null;
  const quietSpeaker = () => { if (!SPK || !SPK.can) return; const on = S.sound.rest !== false; if (on === restNow) return; const was = restNow; restNow = on; const v = restFor(on, GAME[0] === '_', restGiven); if (v === undefined) delete process.env.ULTRA_SOUND_REST; else process.env.ULTRA_SOUND_REST = v;
    const ok = SPK.set(on); if (GAME[0] === '_') log('speaker rest', on ? 'on' : 'off', ok ? '' : 'not taken'); if (was !== null && host.sound && host.sound.park) { host.sound.park(); host.sound.unpark(); } };   /* (the sound's thread reads it when it starts) */
  const apply = () => {
    ctl = ctlOf(GAME); const was = direct; direct = (!!pad.real || !!ARG.padev || !!ARG.padraw || !!host.fullPad) && (custom(ctl) || !ARG.pad || !!host.fullPad);   /* (also with no pad service at all, e.g. a card install on an R36S: the runtime is then the only thing turning buttons into keys) */ if (was && !direct) releaseAll();
    if (S.display.brightness != null && S.display.brightness !== blDone && !dark) { if (blSet(blMax() * S.display.brightness / 100)) blDone = S.display.brightness; }
    const sc = effScale(), cap = effCap(); host.pace.setRes && host.pace.setRes(sc === 'auto' ? 0 : sc); host.pace.setCap && host.pace.setCap(cap === 'auto' ? 0 : cap);
    if (host.sound && host.sound.setVolumes) { const m = S.sound.mute ? 0 : S.sound.master / 100; host.sound.setVolumes({master: m, music: S.sound.music / 100, effects: S.sound.effects / 100}); if (host.sound.setStereo) host.sound.setStereo({mono: !!S.sound.mono}); }
    quietSpeaker();
    if (setLanguage(langId(S.access.lang) || 'en')) for (const f of [G.ultraSystemRedraw]) if (typeof f === 'function') try { f(); } catch {}   /* (Settings > Language: every screen at once) */
    perf.hidden = !S.display.perf; if (S.display.perf) drawPerf();
    if (cfg.playerName && S.network.name) try { if (G.localStorage.getItem(cfg.playerName) !== S.network.name) G.localStorage.setItem(cfg.playerName, S.network.name); } catch {}
    V('applied', JSON.stringify({direct, scale: sc, cap, vol: host.sound && host.sound.volumes && host.sound.volumes(), brightness: S.display.brightness, online: S.network.online}));
    for (const f of listeners) try { f(view()); } catch (e) { host.fault(e); } };
  const changed = () => { save(); apply(); draw(); };

  // ---- the pad, when the player's own layout is in use: keys made here from the pad's own buttons ----
  const refs = new Map(), downKey = new Map(), latched = new Set(), turbo = new Map(); let arrowX = 0, arrowY = 0, rsY = 0;
  const press = (key, src, on, anew = false) => { if (!key) return; let s = refs.get(key); if (!s) refs.set(key, s = new Set()); const before = s.size; if (anew && on && before && !s.has(src)) { host.sendKey(false, key); host.sendKey(true, key); } on ? s.add(src) : s.delete(src);
    if (!before && s.size) { V('key down', JSON.stringify(key), 'from', src); host.sendKey(true, key); } else if (before && !s.size) { V('key up', JSON.stringify(key), 'from', src); host.sendKey(false, key); } };
  function releaseAll() { for (const [k, s] of refs) if (s.size) host.sendKey(false, k); refs.clear(); downKey.clear(); latched.clear(); turbo.clear(); arrowX = arrowY = rsY = 0; }
  host.sdlDrop = k => direct && PADKEYS.has(k);
  setInterval(() => { for (const [code, t] of turbo) { t.on = !t.on; press(t.key, 'b' + code, t.on); } }, 50).unref();   /* (turbo: ten presses a second while held) */
  const axisKey = (v, prev, neg, posK, src, onAt = .5, offAt = .3) => { const d = v < -onAt ? -1 : v > onAt ? 1 : Math.abs(v) < offAt ? 0 : prev; if (d !== prev) { if (prev) press(prev < 0 ? neg : posK, src, false); if (d) press(d < 0 ? neg : posK, src, true); } return d; };
  pad.on((type, code, v) => {
    if (type === 3) { const a = pad.norm ? pad.norm(v) : Math.max(-1, Math.min(1, v / 1800)); moved(code, a); if (Math.abs(a) > .3) poke();
      if (!direct && !(ctl.stickDpad && host.streamOpen())) return;
      const menuStick = !!host.stickInMenu && host.stickInMenu();   /* (ultra_stickmenu.mjs moves menus with both sticks: no second key from here) */
      if (code === 0 && direct && !host.streamOpen() && !(menuStick && !arrowX)) arrowX = axisKey(a, arrowX, 'ArrowLeft', 'ArrowRight', 'lsx', .4, .25);   /* (the pad service's own stick keys, made here while its copies are dropped) */   // i18n-ok
      if (code === 4 && direct && !host.streamOpen() && !(menuStick && !rsY)) rsY = axisKey(a, rsY, 'w', 's', 'rsy', .4, .25);
      if (code === 1 && ctl.stickDpad && !isOpen()) arrowY = axisKey(a, arrowY, 'PageUp', 'PageDown', 'lsy');   // i18n-ok
      return; }
    const b = NAMEOF[code]; if (!b) return; way(code >= 0x220 && code <= 0x223 && code, v);
    if (v) { used(); if (host.offPress && host.offPress(b.toLowerCase())) { downKey.set(code, null); return; } if (wakes()) { downKey.set(code, null); return; } }
    if (!direct) return;
    if (v && b === 'L1' && pad.held(CODE.SELECT) && !host.filmTakes) { downKey.set(code, null); toggle(); return; }   /* SELECT + L1: Settings */
    if (v) { const sys = screenUp(), n = sys ? b : target(b), key = n === 'NONE' ? null : {...(sys || host.fullPad ? FULLKEYS : KEYOF), ...(sys === 'system' ? {} : host.shoulderKeys)}[n], src = 'b' + code;
      if (sys && latched.has(code)) { latched.delete(code); press(downKey.get(code), src, false); }
      if (!sys && ctl.hold[b]) { if (latched.has(code)) { latched.delete(code); press(downKey.get(code), src, false); downKey.delete(code); } else { latched.add(code); downKey.set(code, key); press(key, src, true); } return; }
      downKey.set(code, key); press(key, src, true, !!sys); if (!sys && ctl.turbo[b] && key) turbo.set(code, {key, on: true}); }
    else { if (latched.has(code)) return; const t = turbo.get(code); if (t) turbo.delete(code); press(downKey.get(code), 'b' + code, false); downKey.delete(code); } });
  // the sticks as the game reads them (only while the stick stream is open: the pad service otherwise sends them as keys)
  host.stickFx = (g, b, x, ui) => { moved(20, g); moved(21, b); moved(22, x); if (Math.abs(g) + Math.abs(b) + Math.abs(x) > .05) poke(); const dz = ctl.deadzone / 100, k = ctl.sens / 100;
    const f = v => { const a = Math.abs(v); return a <= dz ? 0 : Math.sign(v) * Math.min(1, (a - dz) / (1 - dz) * k); };
    g = f(g); b = f(b); x = f(x); if (ctl.invertY) [g, b] = [b, g];
    if (ctl.stickDpad && !ui && !isOpen()) { arrowX = axisKey(x, arrowX, 'ArrowLeft', 'ArrowRight', 'lsx'); x = 0; }   // i18n-ok
    return [g, b, x]; };

  // ---- screen off when idle, the speed readout ----
  // (25 Dec 2026) in the menu after five minutes too, whatever the choice for games says: ultra_menu_dark.mjs. THE PRESS THAT WAKES IT DOES NOTHING ELSE: one press comes twice, as the pad's button and as the pad service's key, and the
  // second one opened what was chosen. So everything that begins in the first moment after the wake is that same press; a key held on goes nowhere until it is let go. A volume button is the OS's (r36-keys.py): it leaves WAKEF
  let lastInput = performance.now(), dark = false, dimmed = false, darkLevel = 0, wokeAt = -1e9; const MENU = GAME === '_home' || !!(cfg.home || cfg.settingsApp || cfg.storeApp), RUN0 = process.env.ULTRA_RUN_ROOT || '/run', WAKEF = path.join(RUN0, 'ultra-wake'), stale = new Set();
  const sameWake = () => performance.now() - wokeAt < 350, wakes = () => poke() || sameWake();
  // THE LAST PRESS, for Auto power off (ultra_poweroff.mjs): a button, a key, a volume button, or a stick that moved. A worn stick that leans to one side is no press, nor is a key that says it is still down
  let usedAt = performance.now(); const leans = {}, used = () => { usedAt = performance.now(); }, moved = (k, a) => { if (Math.abs(a - (leans[k] ??= a)) > .15) { leans[k] = a; used(); } };
  // A CALM MOMENT (ultra_ai.mjs, 27 Dec 2026: a new version never comes in the middle of a bend or a jump): for so long no button went down or up, no direction is held and the sticks that steer or walk are near their middle
  let edgeAt = 0; const ways = new Set(), way = (k, on) => { edgeAt = performance.now(); if (k) on ? ways.add(k) : ways.delete(k); }, calm = ms => performance.now() - Math.max(usedAt, edgeAt) >= ms && !ways.size && [0, 1, 3, 22].every(k => Math.abs(leans[k] || 0) < .3);
  const wakeKey = e => { if (!e.repeat) way(/^(Arrow|Page)/.test(e.key) && e.key, e.type === 'keydown'); if (e.type === 'keydown' && !e.repeat) used(); if (e.type !== 'keydown') { stale.delete(e.key); return false; } if (stale.has(e.key) && e.repeat) return true; stale.delete(e.key); if (!wakes()) return false; stale.add(e.key); return true; };
  const hush = on => { if (host.sound && host.sound.pause && !(on === false && open && !app)) host.sound.pause(on); };   /* (asleep is silent; the sound comes back with the screen) */
  function poke() { lastInput = performance.now(); if (dimmed && !dark) { wokeAt = lastInput; undim(); return true; } if (!dark) return false; dark = false; wokeAt = lastInput; hush(false); if (TV && host.dark) host.dark(false); if (host.orders) host.orders('screen', 1); else blSet(darkLevel); try { renameSync(OFFMARK, OFFMARK + '.done'); } catch {} V('screen on'); REST.up(); return true; }
  setInterval(() => { if ((dark || dimmed) && existsSync(WAKEF)) poke(); if (existsSync(WAKEF)) { used(); try { unlinkSync(WAKEF); } catch {} } }, 250).unref();
  // (it dims to a quarter for a few seconds first; the press that stops it does nothing else, as the one that wakes it)
  const undim = () => { if (!dimmed) return; dimmed = false; blSet(darkLevel); try { renameSync(OFFMARK, OFFMARK + '.done'); } catch {} V('screen bright again'); };
  const dimNow = () => { if (dimmed || dark) return; darkLevel = blGet() || 128; dimmed = true; if (onDevice) try { writeFileSync(OFFMARK, String(darkLevel)); } catch {} blSet(Math.max(blMax() * .05, darkLevel * .25)); V('screen dims'); };
  // (28 Dec 2026) twelve steps of the backlight in half a second, then off as before. A press on the way brings the light back at once
  let fadeT = 0; const fadeOut = from => { clearTimeout(fadeT); let n = 0; const step = () => { if (!dark) return; if (++n >= 12) { if (host.orders) host.orders('screen', 0); else blSet(0); return; } blSet(Math.max(1, from * (1 - n / 12) ** 1.6)); fadeT = setTimeout(step, 42); }; step(); };
  // (it starts from the light as it is: the screen has dimmed to a quarter by then, and a fade from the full level made it flash bright before it went dark. Found by ultra_menu_dark.test.mjs, 28 Dec 2026)
  const sleepNow = () => { if (dark) return; hush(true); if (TV && host.dark) host.dark(true); const lv = dimmed ? darkLevel : blGet(), at = dimmed ? blGet() : lv; dimmed = false; if (lv == null || !onDevice) { V('screen off (no backlight here)'); dark = true; darkLevel = 128; return; } darkLevel = lv || 128; try { writeFileSync(OFFMARK, String(darkLevel)); } catch {} dark = true; REST.look(); fadeOut(Math.min(at || darkLevel, darkLevel)); V('screen off after', S.display.timeout, 'min'); };
  host.onFinish.push(() => { clearTimeout(fadeT); undim(); if (dark) { if (!host.orders) blSet(darkLevel);   /* (the launcher puts the light back itself when a fenced game ends) */ try { renameSync(OFFMARK, OFFMARK + '.done'); } catch {} } flush(); });
  // (dark: the short clocks rest, in the menu and in a game that stands still, unless a computer looks at the screen or something of the console's own is up: ultra_dark_rest.mjs)
  const REST = mountDarkRest(host, () => dark, () => (MENU || !!(host.paused && host.paused())) && !host.parked && !(host.system && host.system.paused && host.system.paused()) && !watched(RUN0));
  everyOf(host)('sleep', () => { const t = performance.now();
    if (dark) return REST.look(); if (host.offWarning && host.offWarning()) { lastInput = t; return; } const o = {idle: t - lastInput, minutes: host.ARG && +host.ARG.step && !MENU ? 0 : S.display.timeout, /* (step mode, a test of a game: its minutes go by in a moment, and the first press after five of them only woke the screen: key_walk.test.mjs) */ parked: !!host.parked, held: () => { const h = holds({state: process.env.ULTRA_STATE_ROOT || path.join(host.HERE || '.', 'state'), run: RUN0}); return host.withOthers && host.withOthers() ? 'online' : h === 'drive' ? '' : MENU || h === 'film' || h === 'computer' ? h : ''; }}, say = idleLook(o); if (!say && dimsNow(o)) dimNow(); else if (say !== 'off') undim();
    if (say === 'again') lastInput = t; else if (say) sleepNow();
    }, 2000);   /* (the low battery warnings are the system layer's, ultra_system.mjs, at Power > Low battery warning) */
  let CV = null; const connect = o => { if (CV) CV.close(); CV = connectVisual({document: {createElement: n => ownLayer(document.createElement(n)), get body() { return document.body; }}, w: SCR.w, h: SCR.h, t}, o); return CV; };   /* (one connecting picture at a time, over everything: the console's own layer as this page is, or it would lie under it, ultra_over.mjs) */
  const mkLayer = (name, w, h, style) => { const c = ownLayer(document.createElement('canvas'), true); c.setAttribute('data-ultra-layer', name); c.setAttribute('data-ultra-top', /^toast/.test(name) ? '2' : '1'); c.width = w; c.height = h; c.hidden = true; c.setAttribute('style', style); document.body.appendChild(c); return c; };
  const perf = mkLayer('perf', Math.round(300 * u), Math.round(34 * u), 'left:' + Math.round(8 * u) + 'px;top:' + Math.round(8 * u) + 'px;width:' + Math.round(300 * u) + 'px'), px = perf.getContext('2d');
  let pShown = host.shown(), pAt = performance.now(), fpsNow = 0;
  const drawPerf = () => { const st = host.status() || {}; px.clearRect(0, 0, perf.width, perf.height); px.fillStyle = 'rgba(0,0,0,.55)'; px.fillRect(0, 0, perf.width, perf.height); px.fillStyle = '#b8ffc8'; px.font = Math.round(18 * u) + 'px ' + FONT; px.textBaseline = 'middle';
    px.fillText(fpsNow.toFixed(0) + ' fps' + (st.temp != null ? '  ' + st.temp + ' C' : '') + (st.battery != null ? '  ' + st.battery + '%' : ''), 8 * u, perf.height / 2); };
  setInterval(() => { const t = performance.now(), n = host.shown(); fpsNow = (n - pShown) * 1000 / Math.max(1, t - pAt); pShown = n; pAt = t; if (S.display.perf) { drawPerf(); V('perf', fpsNow.toFixed(1)); } }, 1000).unref();
  const tst = mkLayer('toast', Math.round(560 * u), Math.round(56 * u), 'left:' + Math.round(80 * u) + 'px;top:' + Math.round(60 * u) + 'px;width:' + Math.round(560 * u) + 'px'), tx = tst.getContext('2d'); let tstT = 0, tall = null;
  // (words too long for two readable lines get a taller box of their own, every line at one readable size)
  function longToast(text, col) { const lay = h => { const c = mkLayer('toast-long', Math.round(560 * u), Math.round(h * u), 'left:' + Math.round(80 * u) + 'px;top:' + Math.round(60 * u) + 'px;width:' + Math.round(560 * u) + 'px'); return c; }; if (!tall) tall = lay(150);
    const q = tall.getContext('2d'), f = 21, room = tall.width - 36 * u, ls = ['']; q.font = Math.round(f * u) + 'px ' + FONT; for (const w of text.split(' ')) { const l = ls[ls.length - 1], n = l ? l + ' ' + w : w; if (l && q.measureText(n).width > room) ls.push(w); else ls[ls.length - 1] = n; }
    const h = Math.min(tall.height, (ls.length * (f + 6) + 22) * u); q.clearRect(0, 0, tall.width, tall.height); q.fillStyle = LOOK.colour.raised; q.fillRect(0, 0, tall.width, h); q.strokeStyle = LOOK.colour.edge; q.lineWidth = 3 * u; q.strokeRect(1.5 * u, 1.5 * u, tall.width - 3 * u, h - 3 * u); q.fillStyle = T.text; q.textAlign = 'center'; q.textBaseline = 'middle';
    ls.forEach((l, i) => q.fillText(l, tall.width / 2, h / 2 + (i - (ls.length - 1) / 2) * (f + 6) * u, room)); tst.hidden = true; tall.hidden = false; clearTimeout(tstT); tstT = setTimeout(() => { tall.hidden = true; }, 9000); }
  function toast(text, col = T.gold) { if (open && UI.shown) { UI.say(text, 6000).now(); return; } if (tall) tall.hidden = true; tx.clearRect(0, 0, tst.width, tst.height); tx.fillStyle = LOOK.colour.raised; tx.fillRect(0, 0, tst.width, tst.height); tx.strokeStyle = LOOK.colour.edge; tx.lineWidth = 3 * u; tx.strokeRect(1.5 * u, 1.5 * u, tst.width - 3 * u, tst.height - 3 * u);
    // (one line at 22 when it fits; otherwise two lines split at the space nearest the middle, smaller until both fit inside the box)
    const room = tst.width - 28 * u, fit = (ls, f) => { tx.font = Math.round(f * u) + 'px ' + FONT; return Math.max(...ls.map(l => tx.measureText(l).width)) <= room; };
    let ls = [text], f = 22; if (!fit(ls, f)) { const sp = [...text.matchAll(/ /g)].map(m => m.index); if (sp.length) { const i = sp.reduce((a, b) => Math.abs(b - text.length / 2) < Math.abs(a - text.length / 2) ? b : a); ls = [text.slice(0, i), text.slice(i + 1)]; f = 20; } }
    while (f > 12 && !fit(ls, f)) f--; if (f < 18 && ls.length > 1) return longToast(text, col); fit(ls, f);
    tx.fillStyle = T.text; tx.textAlign = 'center'; tx.textBaseline = 'middle'; ls.forEach((l, i) => tx.fillText(l, tst.width / 2, tst.height / 2 + (i - (ls.length - 1) / 2) * (f + 2) * u, room)); tst.hidden = false; clearTimeout(tstT); tstT = setTimeout(() => { tst.hidden = true; }, 6000); }

  // ---- online: a game's WebSocket goes where the player chose (the game's own server, one on the local network, or nowhere) ----
  const NWS = G.WebSocket;
  const route = url => { const n = S.network; if (n.online === 'off' || (NOWIFI && !/^wss?:\/\/10\.77\.0\.1:/.test(String(url)))) {   /* (cable play, ultra_net.mjs, works with no Wi-Fi) */ V('online off: not connecting to', String(url).slice(0, 80)); return 'ws://127.0.0.1:9/'; }   // i18n-ok
    if (n.online === 'lan' && n.lanHost) { try { const w = new URL(String(url)), h = n.lanHost.includes(':') ? n.lanHost : n.lanHost + (w.port ? ':' + w.port : ''); const to = 'ws://' + h + w.pathname + w.search; V('online LAN:', to); return to; } catch {} }   // i18n-ok
    return url; };
  if (NWS) { class UWS extends NWS { constructor(url, p) { const to = route(url); super(to, p); const L = G.__ultraNetLine; if (L) { let end = null; this.addEventListener('open', () => { end = L.open(to); }); this.addEventListener('close', () => { if (end) end(); }); } } } Object.defineProperty(G, 'WebSocket', {value: UWS, writable: true, configurable: true}); }   // i18n-ok

  // ---- facts for the pages ----
  const sh = (cmd, args) => { try { return execFileSync(cmd, args, {encoding: 'utf8', timeout: 1500}).trim(); } catch { return ''; } };
  const rd = f => { try { return readFileSync(f, 'utf8').trim(); } catch { return ''; } };
  const rdJ = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
  let VERSION = '?'; try { VERSION = createHash('md5').update(readFileSync(path.join(host.HERE, 'ultra-run.mjs'))).digest('hex').slice(0, 8); } catch {}
  // (the release this console runs: the slot's VERSION on a slot install, INSTALLED.json on a card; else the runtime's own mark)
  const RELEASE = (() => { for (const f of [path.join(host.HERE, '..', 'VERSION'), '/opt/ultra-release/current/VERSION']) { const v = rd(f).split('\n')[0]; if (/^20[\d.]+-\d+$/.test(v)) return v; }
    { const v = cardVersion(rd(process.env.ULTRA_VERSION_FILE || '/etc/r36/version')); if (v) return v; }   // (16 Dec: the card's version, never the runtime's hash)
    for (const f of [path.join(host.HERE, '..', '..', 'ultra-release', 'INSTALLED.json'), '/opt/ultra-release/INSTALLED.json']) { try { const v = JSON.parse(readFileSync(f, 'utf8')).version; if (v) return String(v); } catch {} } return ''; })();
  // (16 Dec: which build this card is: /etc/r36/build.json, written by patch-image.sh: build id, runtime and build commits)
  const BUILD = (() => { const b = rdJ(process.env.ULTRA_BUILD_FILE || '/etc/r36/build.json'); return b && b.build ? b.build + (b.runtime ? '  \u00b7  runtime ' + String(b.runtime).slice(0, 8) : '') + (b.build_commit ? '  \u00b7  build ' + String(b.build_commit).slice(0, 7) : '') : ''; })();
  const SYS = () => G.ultraSystem || null, DEV = () => G.ultraDevice || {};
  // ---- the battery, as the system layer's reader last saw it (ultra_battery.mjs); words for its state, its charger and the right-hand picture ----
  const batNow = () => { const y = SYS(); return y && y.batteryInfo ? y.batteryInfo() : null; };
  const CHARGER = k => t(['wall', 'usb', 'port', 'usbc', 'pd'].includes(k) ? 'bat.k.' + k : 'bat.charger');
  const batState = i => !i || i.state == null ? t('bat.notMeasured') : ({charging: t('bat.charging'), full: t('bat.full'), held: t(i.pct > 81 ? 'bat.over80' : 'bat.held'), hot: t('bat.hot'), weak: t('bat.weak'),
    discharging: i.level === 'critical' ? t('bat.critical') : i.level === 'low' ? t('bat.low') : t('bat.onBattery')})[i.state];
  const batShort = () => { const i = batNow(), st = host.status() || {}, pct = i ? i.pct : st.battery; if (pct == null) return ''; return pct + '%' + (i && i.plugged ? '  \u00b7  ' + (i.state === 'weak' ? t('bat.s.weak') : i.state === 'charging' ? t('bat.s.charging') : i.state === 'held' ? t('bat.s.held') : t('bat.s.full')) : ''); };
  const batWords = i => (i.smart ? ['bat.l.smart', 'bat.l.stops80', 'bat.l.on75'] : ['bat.l.to100', 'bat.l.off80', 'bat.l.longer']).map(k => t(k)).join(' ');   // (each part has its own comma or stop)
  const kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const wifi = () => { try { const lines = readFileSync('/proc/net/wireless', 'utf8').split('\n').slice(2).filter(l => l.trim()), mine = lines.length > 1 ? pickRadio() : '', line = lines.find(l => l.trim().startsWith(mine + ':')) || lines[0]; if (line) { const [nm, rest] = line.split(':'), q = parseFloat(rest.trim().split(/\s+/)[1]);
      const ip = onDevice ? (networkInterfaces()[nm.trim()] || []).find(a => a.family === 'IPv4') : null; if (rd('/sys/class/net/' + nm.trim() + '/operstate') === 'up') return ip ? t('set.wifi.onIp', {n: Math.round(Math.min(100, q * 100 / 70)), ip: ip.address}) : t('set.wifi.onSignal', {n: Math.round(Math.min(100, q * 100 / 70))}); } } catch {} return t('set.off'); };
  const games = () => { const out = []; const seen = new Set(); for (const d of [host.SITE, path.join(host.HERE, 'games')]) { let names = []; try { names = readdirSync(d); } catch {} for (const n of names) { if (seen.has(n) || n === 'ultra-settings') continue;
      try { const j = JSON.parse(readFileSync(path.join(d, n, 'ultra-game.json'), 'utf8')); if (j.menu === false || !existsSync(path.join(host.SITE, n))) continue; seen.add(n); out.push({id: n, name: title(j.name || n.toUpperCase())}); } catch {} } } return out.sort((a, b) => a.name.localeCompare(b.name)); };
  const STC = () => process.env.ULTRA_STORE_CLIENT || 'http://127.0.0.1:' + (process.env.ULTRA_STORE_PORT || 8083);
  const sizeOf = p => { let n = 0, t = 0; const walk = q => { let st; try { st = statSync(q); } catch { return; } if (st.mtimeMs > t) t = st.mtimeMs; if (st.isDirectory()) { for (const e of readdirSync(q)) walk(path.join(q, e)); } else n += st.size; }; walk(p); return [n, t]; };
  const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()); };

  const zoneSay = () => { const z = zoneNow(); return zoneUnset() ? t('Not chosen, the clock is on UTC') : !z ? t('Not known') : zoneName(z) + ', ' + zoneOffset(); };
  const clockNow = () => new Date().toLocaleString(t('set.locale'), {weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit'});
  const setClock = d => { if (!onDevice) { V('clock (not on a device)', d.toISOString()); return; } try { execFileSync('date', ['-u', '-s', '@' + Math.floor(d.getTime() / 1000)], {timeout: 1500}); } catch (e) { V('clock not set', String(e.message).slice(0, 80)); }
    try { writeFileSync(process.env.ULTRA_TIME_SAVED || '/storage/.config/ultra-time-saved', Math.floor(Date.now() / 1000) + '\n'); } catch {} };
  // the speaker: the ALSA softvol control EmuELEC's volume keys also use (R36S: 'Master Playback Volume', 0 to 100); null where there is none
  const spk = () => { if (!onDevice) return null; const t = sh('amixer', ['cget', 'name=Master Playback Volume']), m = t.match(/: values=(\d+)/), x = t.match(/max=(\d+)/); return m ? Math.round(+m[1] * 100 / (x ? +x[1] : 100)) : null; };   /* (as a share of the control's own range: our R36S card's codec is not 0..100) */   // i18n-ok
  // ---- the sheet ----
  // (23 Dec 2026: the shared R36 screens, kit/shell/one-look.mjs, the same as the menu's. Opened from the menu it has the places down its side: EMB says which
  // place it is and what the others do. Only the pad test draws itself, on a layer of its own)
  const c = mkLayer('settings-test', SCR.w, SCR.h, 'left:0px;top:0px;width:' + SCR.w + 'px'), x = c.getContext('2d'); let EMB = null;
  const UI = hostLook(host, {id: 'settings', text: () => textScale(S.access.text), calm: () => S.access.motion === false, sound: k => EMB && EMB.sound && EMB.sound(k)});
  let gating = false, open = false, app = false, stack = [], testT = 0, scope = 'global';
  function isOpen() { return open; }
  const pg = () => stack[stack.length - 1];
  const row = (label, o = {}) => ({label, ...o});
  const USBJ = '/run/ultra-usb.json', USBC = '/storage/.config/ultra-usb.conf';
  const usbNow = () => { try { return JSON.parse(readFileSync(USBJ, 'utf8')); } catch { return null; } };
  const usbConf = () => { const o = {}; try { for (const l of readFileSync(USBC, 'utf8').split('\n')) { const m = /^(\w+)=(.*)$/.exec(l); if (m) o[m[1]] = m[2]; } } catch {} return o; };
  const usbSet = (k, v) => { const o = {...usbConf(), [k]: v}; try { writeFileSync(USBC + '.new', Object.entries(o).map(([a, b]) => a + '=' + b).join('\n') + '\n'); renameSync(USBC + '.new', USBC); } catch {} };
  // the USB cable, automatic (r36s-usb.sh): a small popup over whatever runs when a computer takes the link, then the updater's
  // own states (the USB update tool (ultra-usb-arrived.sh) writes them to the device; r36s-usb.sh carries them in /run/ultra-usb.json)
  { const UPD = {updating: d => t('set.usb.updating', {n: d.pct || 0}), waiting: () => t('set.usb.waiting'), updated: d => t('set.usb.updated', {v: d.version}),
      uptodate: () => t('set.upd.upToDate'), rolledback: () => t('set.usb.failed'), failed: () => t('set.usb.failed')};
    const key = u => [u && u.link === 'computer', u && u.update ? u.update.state + ' ' + u.update.pct + ' ' + u.update.version : ''];
    let was = key(usbNow());   // (a menu or game started mid-link shows nothing old again)
    everyOf(host)('computer', () => { const u = usbNow(), k = key(u);
      if (k[0] && !was[0]) { toast(t('set.usb.connected'), T.lav); V('usb: connected to PC'); }
      else if (k[1] && k[1] !== was[1] && UPD[u.update.state]) { toast(UPD[u.update.state](u.update), T.lav); V('usb update', k[1]); }
      was = k; }, 1000); }
  const choice = (label, get, set, opts, name = v => String(v)) => row(label, {val: () => name(get()), step: d => { const i = opts.findIndex(o => o === get()); set(opts[(Math.max(0, i) + d + opts.length) % opts.length]); changed(); }});
  const onOff = (label, get, set) => row(label, {val: () => get() ? t('set.on') : t('set.off'), step: () => { set(!get()); changed(); }, act: () => { set(!get()); changed(); }});
  // REMOVE IS UNDO (UX Brief 4, 18 Dec): no second press to confirm. An action given an undo key (a forget, a remove, a reset) is done when its Undo
  // window ends: A shows "Removed.  Y  Undo" and the row says "Removed  ·  Y Undo"; Y puts it back, and so does A again on the row. Nothing was done
  // yet, so Undo loses nothing. The same pattern as Remove on Home and the movies and songs (home.mjs removeLater, mediaRemove).
  const PEND = new Map(), UNDO_MS = +(process.env.ULTRA_UNDO_MS || 6000);
  // Y UNDOES THE LAST THING, for six seconds, on every page (our notes rule 4). undoable(words, back, end): back puts it back, end makes it final; the next one makes the one before it final
  let UN = null; const undoable = (words, back, end = () => {}) => { if (UN) UN.end(); const u = UN = {end: () => { clearTimeout(u.t); if (UN === u) UN = null; end(); }, back: () => { clearTimeout(u.t); if (UN === u) UN = null; back(); toast(t('Undone'), T.lav); changed(); }}; u.t = setTimeout(u.end, UNDO_MS); toast(words, T.lav); return u; };
  // (a power off or a restart is not a remove: it gets the same window, worded say = [toast, row], so one stray press is not the end)
  const action = (label, fn, undo = '', why = '', say = null) => row(label, {act: () => { if (!undo) return fn(); const p = PEND.get(undo); if (p) return p.back(); const off = () => PEND.delete(undo);
      PEND.set(undo, undoable(say ? say[0] : t('Removed.  {top}  Undo'), off, () => { off(); try { fn(); } catch (e) { toast(String(e.message || e), T.bad); } changed(); })); changed(); },
    ...(undo ? {val: () => PEND.has(undo) ? (say ? say[1] : t('Removed') + '  \u00b7  ' + t('{top} Undo')) : ''} : {}), why});
  /** every save and setting goes. A question first, that says what goes and what stays; the parent PIN when there is one; and leaving the page is a no (26 Dec 2026: one press did it, six seconds later) */
  const again = () => sub(t('set.reset'), () => { log('settings: factory reset, asked'); const p = {title: t('set.reset'), rows: () => [{text: t('set.reset.goes')}, {text: t('set.reset.stays')}, action(t('Cancel'), () => back()),
    row(t('set.reset.yes'), {act: async () => { if (!(await MADE.find(m => m.askPin).askPin()) || pg() !== p || lockedSaves()) return pg() === p && lockedSaves() ? factoryReset() : undefined; /* (off the account on the website too, while the key is still here; no answer in 4 s: it goes on) */ if (siteSignedIn()) { toast(t('set.reset.starting')); await fetch(STORE() + '/store/signin?out=1&wait=1', {signal: AbortSignal.timeout(4000)}).catch(() => {}); } factoryReset(); }})]}; return p; });
  const text = (label, get, set, o = {}) => row(label, {val: () => get() || t('set.none'), act: () => host.keyboard && host.keyboard({title: label, value: get(), max: o.max || 20, mode: o.mode}).then(v => { if (v != null) { set(String(v).trim()); changed(); } })});
  const info = (label, val) => row(label, {val: typeof val === 'function' ? val : () => val, info: true});
  const sub = (label, make, val) => row(label, {val, act: () => push(make())});
  const push = p => { if (pg()) pg().last = UI.chosen; p.fresh = true; stack.push(p); if (p.test) startTest(); draw(); };
  // controls: what is edited is the chosen scope (all games, or one game; a game's own choices win over all games')
  const cRaw = () => scope === 'global' ? S.controls.global : (S.controls.games[scope] || (S.controls.games[scope] = {}));
  const cGet = k => ctlOf(scope === 'global' ? null : scope)[k];
  const cSet = (k, v) => { cRaw()[k] = v; };
  const rumbleOn = () => { const v = cGet('rumble'); return v == null ? !(G.ultraRumble && G.ultraRumble.available && !G.ultraRumble.available()) : v !== false; };   /* (unset: the measured default) */
  const cSetIn = (k, b, v, dflt) => { const o = {...(cRaw()[k] || {})}; if (v === dflt) delete o[b]; else o[b] = v; cRaw()[k] = o; };
  const scopes = () => ['global', ...(app ? games().map(g => g.id) : [GAME])], scopeName = s => s === 'global' ? t('set.allGames') : ((games().find(g => g.id === s) || {}).name || s);
  // ---- Wi-Fi: the networks in range and joining one (NetworkManager's nmcli, or wpa_supplicant's wpa_cli where that runs the radio, as on the R36 Ultra; ULTRA_WIFI_FAKE=1 is a made-up list for tests). A password is never logged. A join that fails puts the networks the console already knew back in play, so it never ends up offline. ----
  // (prior art, the idea only: ROCKNIX connman patches 0004-0006, GPL-2.0. A WPA3/SAE router joins, PMF on when offered, and a
  // failed join says the password is wrong only when the router got as far as checking it: the handshake was reached or
  // wpa_supplicant shut the network out for a failed login. A router that never answered is "failed", so the person retries.)
  const WPA_JOIN = "I=$1; S=$2; P=$3; T=$(printf \"\\t\"); id=$(wpa_cli -i $I list_networks | awk -F\"$T\" -v s=\"$S\" \"\\$2==s{print \\$1; exit}\"); new=0; if [ -z \"$id\" ]; then id=$(wpa_cli -i $I add_network); new=1; wpa_cli -i $I set_network $id ssid \"\\\"$S\\\"\" >/dev/null; [ -n \"$P\" ] || wpa_cli -i $I set_network $id key_mgmt NONE >/dev/null; fi; back() { [ $new = 1 ] && wpa_cli -i $I remove_network $id >/dev/null; wpa_cli -i $I enable_network all >/dev/null; wpa_cli -i $I reassociate >/dev/null; }; if [ -n \"$P\" ]; then wpa_cli -i $I set_network $id psk \"\\\"$P\\\"\" | grep -q OK || { back; echo secrets; exit; }; wpa_cli -i $I set_network $id key_mgmt WPA-PSK WPA-PSK-SHA256 SAE >/dev/null; wpa_cli -i $I set_network $id ieee80211w 1 >/dev/null; fi; wpa_cli -i $I select_network $id >/dev/null; n=0; hs=0; while [ $n -lt 25 ]; do sleep 1; n=$((n+1)); st=$(wpa_cli -i $I status); echo \"$st\" | grep -qE \"^wpa_state=(4WAY|GROUP)_HANDSHAKE\" && hs=1; if echo \"$st\" | grep -q \"^wpa_state=COMPLETED\" && [ \"$(echo \"$st\" | sed -n \"s/^ssid=//p\")\" = \"$S\" ]; then wpa_cli -i $I enable_network all >/dev/null; wpa_cli -i $I save_config >/dev/null; echo successfully; exit; fi; done; fl=$(wpa_cli -i $I list_networks | awk -F\"$T\" -v i=$id \"\\$1==i{print \\$4}\"); back; if [ -n \"$P\" ] && { [ $hs = 1 ] || echo \"$fl\" | grep -q TEMP-DISABLED; }; then echo secrets; else echo failed; fi";
  // (a program on PATH, found by looking, as `command -v` does: no shell started, which was two forks of this program at the first look; 0.3.6)
  const onPath = c => (process.env.PATH || '/usr/sbin:/usr/bin:/sbin:/bin').split(':').some(d => { try { return !!d && existsSync(path.join(d, c)); } catch { return false; } });
  const wlan = () => pickRadio() || 'wlan0';
  const WIFI = {_b: undefined, get backend() { if (this._b === undefined) this._b = process.env.ULTRA_WIFI_FAKE === '1' ? 'fake' : onPath('nmcli') ? 'nmcli' : onPath('wpa_cli') ? 'wpa' : null; return this._b; }, nets: [], busy: false, msg: ''};   /* (looked for once, the first time the page opens) */
  const wifiShort = () => { const n = WIFI.nets.find(w => w.on); if (n) return n.ssid; if (WIFI.backend === undefined || (!WIFI.nets.length && !WIFI.fail)) wifiScan(); return wifi() === t('set.off') ? t('Not connected') : t('Connected'); };
  // the radio there but not answering (16 Dec, test7 Ultra: RK915 firmware never came up, r36-wifi@ restarting): asked at most every 10 s
  let deadAt = 0, deadV = false; const radioDead = () => { if (process.env.ULTRA_WIFI_DEAD) return true; if (WIFI.backend === 'fake' || !onDevice) return false; if (Date.now() - deadAt < 10000) return deadV; deadAt = Date.now();
    execFile('systemctl', ['show', 'r36-wifi@' + wlan(), '-p', 'NRestarts', '-p', 'ActiveState', '--value'], {encoding: 'utf8', timeout: 1500}, (e, o) => { const [r, st] = String(o || '').trim().split('\n'); deadV = (+r || 0) >= 3 || st === 'failed'; }); return deadV; };   /* (asked in the background: never a wait on the menu's thread, 17 Dec) */   // i18n-ok (systemctl field)
  const FAKE_T0 = Date.now(), radioUp = () => WIFI.backend === 'fake' ? Date.now() - FAKE_T0 >= 1000 * (+process.env.ULTRA_WIFI_RADIO_AFTER || 0)
    : (() => { try { return readdirSync('/sys/class/net').some(n => existsSync('/sys/class/net/' + n + '/wireless')); } catch { return false; } })();
  const wifiRun = (args, ms) => new Promise(res => { if (WIFI.backend === 'fake') return setTimeout(() => res(args[0] === 'list' ? !radioUp() ? '' : [[82, 'WPA2', 'Home Wi-Fi'], [64, 'WPA2', 'Kitchen'], [41, '', 'Open Network'], [28, 'WPA2', 'Next door']].map(([q, sec, n]) => ((WIFI.fakeOn ?? (process.env.ULTRA_WIFI_FAKE_ON ?? 'Home Wi-Fi')) === n && Date.now() - FAKE_T0 >= 1000 * (+process.env.ULTRA_WIFI_FAKE_JOIN_AFTER || 0) ? '*' : '') + ':' + q + ':' + sec + ':' + n).join('\n') : args.includes('wrong') ? 'Error: Secrets were required' : 'successfully activated'), args[0] === 'list' ? +process.env.ULTRA_WIFI_FAKE_MS || 400 : 400);   // i18n-ok (test networks)
    if (WIFI.backend === 'wpa') { const a = args[0] === 'list' ? [WPA_LIST, 'sh', wlan()] : [WPA_JOIN, 'sh', wlan(), args[3], args[5] || '']; if (args[0] !== 'list' && /["\\]/.test(args[3])) return res('failed'); return execFile('sh', ['-c', ...a], {encoding: 'utf8', timeout: ms}, (e, out) => res(String(out || ''))); }
    execFile('nmcli', args[0] === 'list' ? ['-t', '-f', 'IN-USE,SIGNAL,SECURITY,SSID', 'dev', 'wifi', 'list', '--rescan', args[1] ? 'yes' : 'auto'] : args, {encoding: 'utf8', timeout: ms}, (e, out, err) => res(String(out || '') + String(err || '') + (e && !out && !err ? String(e.message) : ''))); });   // i18n-ok
  // (ultra_wifiscan.mjs: one scan at a time, 10 s then its helpers are killed, a press while one runs waits for it, a failure never retried by itself)
  const SCAN = makeScanner({timeoutMs: 10000, job: o => WIFI.backend === 'fake' ? wifiRun(['list', o.hw], o.timeoutMs).then(out => ({ok: true, out, why: ''})) : WIFI.backend === 'wpa' ? wpaJob(wlan)(o) : nmJob()(o)});
  function wifiScan(force = false) { if (!WIFI.backend || WIFI.busy) return; const p = SCAN.scan({force}); if (!p) return; WIFI.busy = WIFI.scanning = true; if (force) { WIFI.msg = t('set.wifi.looking'); draw(); }
    WIFI.done = p.then(r => { if (!r.ok) { WIFI.busy = WIFI.scanning = false; WIFI.fail = true; WIFI.msg = t('set.wifi.couldNotSearch'); log('settings: wifi scan failed', r.why); draw(); return; } const out = r.out; WIFI.scanning = false; const seen = new Map(); for (const l of out.split('\n')) { const m = /^(\*?):(\d+):([^:]*):(.+)$/.exec(l.trim()); if (!m) continue; const ssid = m[4].replace(/\\:/g, ':'), w = {on: m[1] === '*', signal: +m[2], lock: !!m[3] && m[3] !== '--', ssid}; const o = seen.get(ssid); if (!o || w.on || (!o.on && w.signal > o.signal)) seen.set(ssid, w); }
      WIFI.nets = [...seen.values()].sort((a, b) => (b.on - a.on) || b.signal - a.signal).slice(0, 12); WIFI.busy = false; if (force || !WIFI.fail) { WIFI.msg = ''; WIFI.fail = false; } draw(); }); }
  // CHOSEN WHILE THE LIST STILL SEARCHES (up to 10 s, and every opening of the page searches): the choice is kept, a word says so, and it joins when the search ends. The last choice counts; whoever has left the page meanwhile is not called back
  async function wifiJoin(w) { if (w.on) return; if (WIFI.scanning) { const here = open && pg(); WIFI.want = w; WIFI.msg = t('set.wifi.next', {name: w.ssid}); V('wifi join', w.ssid + ' after the search'); draw(); await WIFI.done; if (WIFI.want !== w) return; WIFI.want = null; if (here && (!open || pg() !== here)) return; }
    if (WIFI.busy) return; let pw = '';
    if (w.pre) pw = w.pre; else if (w.lock) { pw = host.keyboard ? await host.keyboard({title: t('Password for ') + w.ssid.slice(0, 18),   /* (a network's name as it is written: capitals and small letters are different names) */ value: '', max: 63, mode: 'password'}) : null; if (pw == null || pw === '') return; }
    // the waiting and the answer are the connecting picture (kit/shell/connect.mjs): A tries again (the password asked again), B goes back
    WIFI.busy = true; WIFI.msg = ''; const cv = connect({kind: 'wifi', name: w.ssid, onRetry: c => { c.close(); wifiJoin(w); }}); draw(); V('wifi join', w.ssid);
    const out = await wifiRun(['dev', 'wifi', 'connect', w.ssid, ...(pw ? ['password', pw] : [])], 45000), ok = /successfully/i.test(out), why = ok ? '' : wifiWhy(out); WIFI.busy = false;
    WIFI.msg = ok ? '' : why === 'password' ? t('Could not join: check the password') : t('Could not join ') + w.ssid; if (ok) cv.ok(); else cv.fail(why || WIFI.msg, {retry: true}); V('wifi join', ok ? 'ok' : 'failed ' + (why || '?')); if (ok && WIFI.backend === 'fake') WIFI.fakeOn = w.ssid; wifiScan(); return ok; }
  // why a join failed, in the picture's words: nmcli and wpa_cli answers (no answer at all: the 45 s ran out)
  function wifiWhy(out) { out = String(out || ''); return /secrets|password|802-11-wireless-security|4-way|WRONG_KEY/i.test(out) ? 'password' : /no network with ssid|not found|NOT_FOUND/i.test(out) ? 'notFound' : !out.trim() || /timeout|timed out|ETIMEDOUT/i.test(out) ? 'noAnswer' : ''; }
  // forget a network: the console stops joining it by itself (nmcli's saved connection, or wpa_supplicant's network entry, saved)
  async function wifiForget(w) { if (WIFI.busy) return; WIFI.busy = true; V('wifi forget', w.ssid);
    if (WIFI.backend === 'fake') { if (wifiNow() && wifiNow().ssid === w.ssid) WIFI.fakeOn = ''; WIFI.forgot = (WIFI.forgot || new Set()).add(w.ssid); }
    else if (WIFI.backend === 'wpa') await new Promise(r => execFile('sh', ['-c', 'I=$1; S=$2; T=$(printf "\\t"); for id in $(wpa_cli -i $I list_networks | awk -F"$T" -v s="$S" "\\$2==s{print \\$1}"); do wpa_cli -i $I remove_network $id >/dev/null; done; wpa_cli -i $I save_config >/dev/null', 'sh', wlan(), w.ssid], {timeout: 8000}, r));
    else await new Promise(r => execFile('nmcli', ['connection', 'delete', 'id', w.ssid], {timeout: 8000}, r));
    WIFI.busy = false; toast(t('Forgot ') + w.ssid, T.lav); wifiScan(); }
  const wifiNow = () => (WIFI.nets.find(w => w.on) || null);
  // BOOT/r36-wifi.json (written on a computer before the first start: {"ssid": "...", "password": "..."}): joined once at the first start,
  // then the file is renamed .imported with the password taken out, so the card never keeps it in the clear. 16 Dec 2026.
  const BOOTDIRS = [process.env.ULTRA_BOOT, '/boot', '/flash', '/media/BOOT', '/mnt/boot'].filter(Boolean);
  async function wifiImport() { if (!WIFI.backend) return null; for (const d of BOOTDIRS) { const f = path.join(d, 'r36-wifi.json'), j = rdJ(f); if (!j || !j.ssid) continue;
      const ok = await wifiJoin({ssid: String(j.ssid), lock: !!j.password, pre: String(j.password || '')});
      try { writeFileSync(f + '.imported', JSON.stringify({ssid: j.ssid, imported: new Date().toISOString(), joined: !!ok}) + '\n'); unlinkSync(f); } catch (e) { V('wifi import: could not tidy', String(e.message || e)); }
      if (ok) { WIFI.imported = String(j.ssid); log('settings: Wi-Fi from the card joined'); } return WIFI.imported || null; } return null; }
  // ---- system update (what the store client knows), storage, starting again like new ----
  // (14 Dec, ultra_update.mjs: the console fetches a new version itself, in the background, and puts it on at power-on or when
  // idle. This page is the player's switch for that, a check on demand, and what changed. The store client on :8083 does the work.)
  const UPD = {busy: null, got: false, s: null}, updNow = () => UPD.busy ? t(UPD.busy) : UPD.got ? updText(UPD.s) : faceKeys(t('set.upd.aToCheck'));   /* (words made at draw time: a language change shows at once) */
  const updText = s => !s || s.online === false ? (NOWIFI ? t('set.upd.viaUsb') : t('set.upd.noConnection'))
    : !s.able ? (s.latest && s.have && s.latest !== s.have ? t('set.upd.vUsb', {v: s.latest}) : t('set.upd.upToDate'))
    : s.skipped || (s.wentBack && s.latest === s.wentBack.version) ? t('set.upd.undone', {v: s.latest})
    : s.line || (s.update ? t('set.upd.available', {v: s.latest}) : t('set.upd.upToDate'));   // (the one line of ultra_update_state.mjs)
  // the count beside Updates (automatic updates off): game updates waiting, plus the system's own (store client /store/badge)
  const GU = {n: 0, at: 0}; const guGet = () => Date.now() - GU.at < 5000 ? null : (GU.at = Date.now(), fetch((process.env.ULTRA_STORE_CLIENT || 'http://127.0.0.1:' + (process.env.ULTRA_STORE_PORT || 8083)) + '/store/badge').then(r => r.json()).then(b => { const n = b.auto === false ? (b.updates || 0) : 0; if (n !== GU.n) { GU.n = n; draw(); } }, () => {}));
  const updGet = (q, say) => fetch((process.env.ULTRA_STORE_CLIENT || 'http://127.0.0.1:' + (process.env.ULTRA_STORE_PORT || 8083)) + '/store/system' + q).then(r => r.json()).then(s => { UPD.s = s; UPD.got = true; UPD.busy = null; if (say) say(s); }, () => { UPD.s = null; UPD.got = true; UPD.busy = null; }).then(draw);
  // whether an update is on its way, for the row Downloads (which has the rest). Looked at every 3 seconds, and only while this page is open
  const LV = {now: null, t: 0}; const liveGet = () => { clearTimeout(LV.t); const on = open && pg() && pg().live; if (!on) { LV.now = null; return; } fetch((process.env.ULTRA_STORE_CLIENT || 'http://127.0.0.1:' + (process.env.ULTRA_STORE_PORT || 8083)) + '/store/live').then(r => r.json()).then(j => j.live, () => null).then(l => { const was = LV.now; LV.now = l; if (!open || !pg() || !pg().live) return;
    if (!was !== !l) { updGet(''); draw(); } LV.t = setTimeout(liveGet, 3000); LV.t.unref && LV.t.unref(); }); };
  let updT = 0; const updWatch = () => { clearInterval(updT); let n = 0; updT = setInterval(() => { if (!open || ++n > 400) return clearInterval(updT); updGet(''); }, 3000); updT.unref && updT.unref(); };
  const updCheck = () => { UPD.busy = 'set.upd.checking'; draw(); updGet('-update', s => { if (s.online === false) return; if (s.skipped) return toast(t('upd.wentBack'), '#ffcf5a'); toast(s.update ? t('set.upd.isAvailable', {v: s.latest}) : t('set.upd.consoleUpToDate'), s.update ? T.lav : '#4be38a'); if (s.update) updWatch(); V('update check', s.latest, s.update); }); };
  // the same card as on the menu (home.mjs upCard), with nothing held back
  const waitsHere = () => { try { return globalThis.ultraSystem.updateWaits(); } catch { return null; } };
  const updInstall = () => { if (!app || !globalThis.ultraUpdateCard) return toast(t('set.upd.closeGame'), '#ffcf5a'); globalThis.ultraUpdateCard(); };
  // the drive a person fills and empties: its room; null while it is not there (then nothing is said about it, least of all "nearly full" of the system's own drive)
  const gamesRoom = () => { const d = SAVES_DRIVE(); try { if (d === '/games' && existsSync('/etc/r36/version') && !/^\S+ \/games /m.test(readFileSync('/proc/mounts', 'utf8'))) return null; } catch {} return roomIn(d); };
  const freeWords = () => { const r = gamesRoom(); return r ? gb(r.free) + t(' free') : ''; };   // (the one number for free room, on every page that says it)
  const lowSpace = () => { const r = gamesRoom(); return !!r && r.free < 300 * 1048576; };
  setTimeout(() => { if (lowSpace()) toast(t('set.storageFull'), T.bad); }, 8000).unref();
  // (factory reset: every save and setting is moved out of the way at once, so a cut half way leaves no half state, then erased with every older copy; the menu starts as on day one. Until 26 Dec 2026 the copies stayed for ever, in hidden folders)
  // (the whole state folder, not the playing profile's: every profile's saves, the profiles and the PIN go too)
  function factoryReset() { if (lockedSaves()) return toast(t('lock.line'), T.bad);   /* (the saves on a locked drive cannot be moved aside: they would be the next player's) */ const to = path.join(host.HERE, 'state-trash', 'factory-' + stamp()), ALL = process.env.ULTRA_STATE_ROOT || path.join(host.HERE, 'state'); try { mkdirSync(to, {recursive: true}); if (!process.env.ULTRA_STATE_ROOT && SAVES_ROOT && existsSync(SAVES_ROOT)) renameSync(SAVES_ROOT, SAVES_ROOT + '-old-' + stamp());   /* (the saves on the games drive: kept beside, as Saves-old-<time>) */
      try { keyToTell(ALL); } catch (er) { V('reset: the website is not told', er.message); }   /* (this console leaves the account's list: its key alone waits here, with nothing else of anybody, until the website has said yes) */
      for (const e of readdirSync(ALL)) if (e !== '_signed_out.json') try { renameSync(path.join(ALL, e), path.join(to, e)); } catch { try { rmSync(path.join(ALL, e), {recursive: true, force: true}); } catch (er) { V('reset: kept', e, er.message); } }
      { const real = !process.env.ULTRA_STATE_ROOT, D = real && SAVES_ROOT && path.dirname(SAVES_ROOT), old = path.basename(SAVES_ROOT || '') + '-old-'; for (const p of [real ? path.dirname(to) : to, ...(D && existsSync(D) ? readdirSync(D).filter(e => e.startsWith(old)).map(e => path.join(D, e)) : [])]) try { rmSync(p, {recursive: true, force: true}); } catch (er) { V('reset: kept', p, er.message); } }
      if (!process.env.ULTRA_STATE_ROOT) try { writeFileSync(path.join(ALL, '.forget-all'), ''); } catch (er) { V('reset: no note', er.message); }   /* (home.sh, before the menu is back: after-reset.py forgets the networks and the paired computers) */
      fetch(STORE() + '/store/signoff').catch(() => {}); wiped = true; log('settings: factory reset'); toast(t('set.reset.starting')); setTimeout(() => host.quit(0), 1200); } catch (e) { toast(t('set.reset.failed'), T.bad); log('settings: reset failed', String(e.message || e)); } }
  // ---- ACCOUNT (15 Dec): signing this console in on r36sgames.com, so Send to my R36 reaches it. The store client on :8083 holds
  // the pairing (/store/signin: the code, the QR address, the outcome; never the token); the sign-in page is on this
  // screen (PAGES.signin), asked about once a second while it is up.
  const STORE = () => process.env.ULTRA_STORE_CLIENT || 'http://127.0.0.1:' + (process.env.ULTRA_STORE_PORT || 8083);
  const ACC = {text: '', si: null, t: 0};
  const accGet = q => fetch(STORE() + '/store/signin' + q).then(r => r.json()).then(j => { ACC.si = j;
    ACC.text = j.status === 'signed-in' || j.status === 'approved' ? t('Signed in') : j.status === 'pending' ? t('Waiting') : j.status === 'again' ? t('Sign in again') : t('acct.guest'); ACC.on = j.status === 'signed-in' || j.status === 'approved'; draw(); }, () => { ACC.on = !!siteSignedIn(); ACC.text = t(ACC.on ? 'Signed in' : 'acct.guest'); if (ACC.si && ACC.si.status === 'starting') ACC.si = {status: 'error'}; draw(); });
  // (the page is left: the code stays good, and this looks a little less often until the phone is done; then a line says who is signed in, wherever the person is)
  const signinWatch = () => { clearInterval(ACC.t); let n = 0; ACC.t = setInterval(() => { const p = pg(), up = !!(open && p && p.signin), st = ACC.si ? ACC.si.status : 'none'; if (/^(starting|clock|pending)$/.test(st)) { if (up) signinKeep(); else if (st === 'pending' && ++n % 3 === 0) accGet(''); return; } if (up && !dark && st === 'expired') return signinKeep();
    clearInterval(ACC.t); if (!up && /^(approved|signed-in)$/.test(st)) { log('settings: signed in while the page was away:', ACC.si.account || ''); toast(ACC.si.account ? t('Signed in as ') + ACC.si.account : t('Signed in'), T.good); } }, 1000); ACC.t.unref && ACC.t.unref(); };
  // THE CODE RENEWS ITSELF while a screen that shows it is on (27 Dec 2026, first start): with five minutes left a new one takes its place, and the store client goes on asking for the one before until it ends, so a phone that has opened it is still let in. Nothing is asked with the screen dark.
  // Both places call it about twice a second: the page in Settings (signinWatch) and the first start (games/_home). now: the person asked for it
  let signNext = 0, signLook = 0; const signinKeep = () => { if (dark) return; const s = ACC.si || {}, n = performance.now(); if (/^(approved|signed-in)$/.test(s.status)) return;
    if (s.status === 'pending' && !(s.left < 300)) { if (n - signLook > 1000) { signLook = n; accGet(''); } return; } if (n < signNext) return; signNext = n + 5000; if (s.status !== 'pending' && s.status !== 'error') ACC.si = {status: 'starting'}; accGet('?start=1' + (s.status === 'pending' ? '&new=1' : '')); };
  /** what the page draws where the code stands: the QR on the left, on the right how, where and the letters; the same in Settings and at first start */
  const signinArt = (g, b, S = {}) => { const s = ACC.si || {}, link = s.uriComplete || s.uri || '', px = S.px || 1, n = qr(link).size + 8, q = Math.floor(Math.min(b.h - 28, b.w * .46) * px / n) * n / px /* (every square a whole number of points, or thin lines run through it) */, qx = Math.round((b.x + 14) * px) / px, qy = Math.round((b.y + (b.h - q) / 2) * px) / px, X = b.x + q + 34, w = b.w - q - 48, k = Math.min(1, (b.h - 28) / 222), line = (l, y, px, col, wt = 400) => { let z = px * (k + 1) / 2; do g.font = wt + ' ' + z + 'px ' + FONT; while (g.measureText(l).width > w && --z > 12); g.fillStyle = col; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(l, X, b.y + 14 + y * k, w); };
    g.fillStyle = '#fff'; g.fillRect(qx, qy, q, q); drawQR(g, link, qx, qy, q); const code = String(s.code || '').toUpperCase();
    line(t('acct.scan'), 32, 22, T.text, 700); line(t('acct.oropen'), 74, 17, T.muted); line(String(s.uri || '').replace(/^https?:\/\//, '').replace(/\/$/, ''), 100, 17, T.text, 700); line(code.length === 6 ? code.slice(0, 3) + ' ' + code.slice(3) : code, 162, 44, T.gold, 700); };
  const signinOpen = fresh => { if (fresh === true || !ACC.si || ACC.si.status !== 'pending') ACC.si = {status: 'starting'}; accGet('?start=1' + (fresh === true ? '&new=1' : '')); signinWatch(); };
  const PAGES = {
    // (16 Dec: the pages in the order a person looks for them; the home menu's look, settings draw() below)
    // (18 Dec, the product review: the first screen was up to 20 rows in one list, with Account and Language each there twice. It is seven
    // now: Wi-Fi, Account, Storage, then four groups. Nothing is gone; a page opened by name (ultraSettings.open, --settings=) opens as before)
    main: () => ({title: t('Settings'), rows: () => [...(NOWIFI ? [] : [sub(t('Wi-Fi'), PAGES.wifi, () => wifiShort())]),
      sub(t('Storage'), PAGES.storage, freeWords),
      sub(t('Display and sound'), PAGES.look, () => S.sound.mute ? t('Muted') : t('Volume ') + S.sound.master + '%'),
      sub(t('Controls'), PAGES.controls),
      ...made('kids'), ...made('easy'), ...made('people'),
      sub(t('System'), PAGES.sys, () => { guGet(); const n = S.system.autoUpdate === false ? GU.n + (UPD.s && UPD.s.update ? 1 : 0) : 0; return n ? n + (n === 1 ? t(' update') : t(' updates')) : RELEASE || ''; })]}),
    look: () => ({title: t('Display and sound'), rows: () => [sub(t('Display'), PAGES.display, () => t('Brightness ') + brightness() + '%'),
      sub(t('Sound'), PAGES.sound, () => S.sound.mute ? t('Muted') : t('Volume ') + S.sound.master + '%'),
      sub(t('Accessibility'), PAGES.access), sub(t('Language'), PAGES.language, () => langName(S.access.lang))]}),
    sys: () => ({title: t('System'), rows: () => [
      sub(t('Updates'), PAGES.updates, () => { guGet(); const n = S.system.autoUpdate === false ? GU.n + (UPD.s && UPD.s.update ? 1 : 0) : 0; return n ? n + (n === 1 ? t(' update') : t(' updates')) : S.system.autoUpdate === false ? t('Automatic off') : t('Automatic'); }),
      sub(t('pw.power'), PAGES.power, () => batShort()),
      ...made('bluetooth'),
      ...(existsSync(LINKRUN()) ? [sub(t('Connected computers'), PAGES.computers, () => { const n = computersList().length; return n ? String(n) : ''; })] : []),
      (NOWIFI ? sub(t('Player'), PAGES.player) : sub(t('Online play'), PAGES.network, () => ({global: 'On', lan: t('This network only'), off: 'Off'})[S.network.online] || 'On')),
      ...(existsSync(USBJ) ? [sub(t('USB'), PAGES.usb, () => { const u = usbNow(); return u && u.online ? t('Online') : u && u.link === 'computer' ? t('Computer') : ''; })] : []),
      ...made('cable'), ...(NOWIFI || canSet() ? [sub(t('Date and time'), PAGES.clock, () => clockNow())] : []),
      ...MADE.filter(m => m.under === 'main' && !GROUPED.includes(m.id)).map(m => m.row()).filter(Boolean),   /* (a section nobody placed: it lands here, never lost) */
      sub(t('About'), PAGES.system, () => RELEASE || '')]}),
    // WI-FI: where it is up to first, then the networks in range, strongest first; A joins (the keyboard asks for the password),
    // A on the joined one (or one the console knows) opens it: its signal, its address, Forget
    wifi: () => { wifiScan(); return {title: t('Wi-Fi'), rows: () => { const n = WIFI.nets, cur = wifiNow();
      return [{...info(cur ? t('Connected to ') + cur.ssid : WIFI.busy && /^Joining/.test(WIFI.msg) ? WIFI.msg : t('Not connected'), ''), sig: cur ? cur.signal : null},
        ...(WIFI.msg && !/^Joining/.test(WIFI.msg) ? [info(WIFI.msg, '')] : []),
        ...(radioDead() ? [info(t('Wi-Fi is not responding'), t('restart the console'))] : []),
        ...(!WIFI.backend ? [info(t('This console has no Wi-Fi'), '')] : n.length ? n.map(w => row(w.ssid, {sig: w.signal, lock: w.lock, val: () => w.on ? t('Connected') : w.lock ? '' : t('Open'), act: () => w.on ? push(PAGES.network1(w)) : wifiJoin(w)})) : [info(WIFI.busy ? t('Looking for networks\u2026') : t('No networks found'), '')]),
        ...(WIFI.backend ? [action(WIFI.scanning ? t('set.wifi.searching') : t(WIFI.fail ? 'set.wifi.again' : 'set.wifi.more'), () => wifiScan(true))] : []), ...below('wifi')]; }}; },
    network1: w => ({title: w.ssid, rows: () => { const ip = !onDevice ? '' : (() => { for (const a of Object.values(networkInterfaces()).flat()) if (a && a.family === 'IPv4' && !a.internal) return a.address; return ''; })();
      return [info(t('Status'), () => wifiNow() && wifiNow().ssid === w.ssid ? t('Connected') : t('Not connected')), {...info(t('Signal'), () => (WIFI.nets.find(o => o.ssid === w.ssid) || w).signal + '%'), sig: w.signal},
        info(t('Security'), w.lock ? t('Password') : t('Open')), ...(ip ? [info(t('Address'), ip)] : []),
        action(t('Forget this network'), () => wifiForget(w), 'wifi:' + w.ssid)]; }}),
    controls: () => ({title: t('Controls'), rows: () => [{text: t('ctl.home')}, {text: t(MADE.some(m => m.id === 'lights' && m.row()) ? 'ctl.mid' : 'ctl.midHome')}, choice(t('Change settings for'), () => scope, v => { scope = v; }, scopes(), scopeName),
      sub(t('Button layout'), PAGES.remap, () => { const n = BUTTONS.filter(b => (cGet('map')[b] || b) !== b).length; return n ? n + t(' changed') : t('Standard'); }),
      onOff(t('Swap {right} and {bottom}'), () => cGet('swapAB'), v => cSet('swapAB', v)), onOff(t('Swap {top} and {left}'), () => cGet('swapXY'), v => cSet('swapXY', v)),
      choice(t('Stick dead zone'), () => cGet('deadzone'), v => cSet('deadzone', v), [0, 5, 10, 15, 20, 25, 30, 40], v => v + '%'),
      choice(t('Stick sensitivity'), () => cGet('sens'), v => cSet('sens', v), [50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200], v => v + '%'),
      onOff(t('Invert right stick up/down'), () => cGet('invertY'), v => cSet('invertY', v)), onOff(t('Left stick as D-pad'), () => cGet('stickDpad'), v => cSet('stickDpad', v)),
      choice(t('Show controls when a game opens'), () => cGet('card') || 'always', v => cSet('card', v), ['always', 'first', 'off'], v => ({always: t('Always'), first: t('First time only'), off: 'Off'})[v]),
      // Rumble is always shown (a player may have fitted a motor). Until they choose, it follows what the console measured at start
      // (rumble.py: off with no motor found, on with one); turning it on plays a 300 ms test buzz at once.
      onOff(t('Rumble'), rumbleOn, v => { cSet('rumble', v); if (v && G.ultraRumble) setTimeout(() => G.ultraRumble(1, 300, {force: true}), 50); }),
      choice(t('Rumble strength'), () => cGet('rumbleStrength'), v => { cSet('rumbleStrength', v); if (rumbleOn() && G.ultraRumble) setTimeout(() => G.ultraRumble(1, 300), 50); }, [25, 50, 75, 100], v => v + '%'),
      sub(t('Turbo buttons'), () => PAGES.flags('turbo', 'Turbo buttons'), () => { const n = BUTTONS.filter(b => cGet('turbo')[b]).length; return n ? n + t(' on') : t('None'); }),
      sub(t('Hold buttons (press once to hold)'), () => PAGES.flags('hold', t('Hold buttons')), () => { const n = BUTTONS.filter(b => cGet('hold')[b]).length; return n ? n + t(' on') : t('None'); }),
      row(t('Test your pad'), {act: () => push(PAGES.test())}),
      action(t('Reset controls to standard'), () => { if (scope === 'global') S.controls.global = {}; else delete S.controls.games[scope]; changed(); }, 'controls:' + scope)]}),
    remap: () => ({title: t('Button layout'), rows: () => [action(t('Reset to the standard layout'), () => { cSet('map', {}); cSet('swapAB', false); cSet('swapXY', false); changed(); }, 'layout:' + scope), ...BUTTONS.map(b => choice(buttonName(b) + t(' does'), () => cGet('map')[b] || b, v => cSetIn('map', b, v, b), [...BUTTONS, 'NONE'], v => v === b ? buttonName(b) + t(' (standard)') : v === 'NONE' ? t('Nothing') : t('what ') + buttonName(v) + t(' does')))]}),
    flags: (k, title) => ({title, rows: () => BUTTONS.map(b => onOff(buttonName(b), () => !!cGet(k)[b], v => cSetIn(k, b, v, false)))}),
    test: () => ({title: t('Test your pad'), test: true}),
    wallpaper: () => ({title: t('wall.title'), rows: () => [{text: t('wall.how')}, action(t('wall.ours'), () => { G.ultraHome.noWallpaper(); back(); })]}),
    display: () => ({title: t('Display'), rows: () => [...(G.ultraHome ? [choice(t('Dim when idle'), () => G.ultraHome.dim(), v => G.ultraHome.setDim(v), [true, false], v => v ? t('On') : t('Off'))] : []), choice(t('Brightness'), () => S.display.brightness, v => { S.display.brightness = v; }, [null, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100], v => v == null ? t('Unchanged (') + Math.round(100 * (blGet() ?? blMax()) / blMax()) + '%)' : v + '%'),
      ...(G.ultraHome && G.ultraHome.wallpaper && G.ultraHome.wallpaper() ? [G.ultraHome.wallpaper() === 'photo' ? sub(t('wall.title'), PAGES.wallpaper, () => t('wall.photo')) : row(t('wall.title'), {val: () => 'R36 Games', act: () => toast(t('wall.how'))})] : []),   /* (28 Dec 2026: the picture behind the menu; it is chosen in Photos) */
      choice(t('Text size'), () => S.access.text, v => { S.access.text = v; }, [100, 125, 150], v => t(TEXT_SIZES[v] || 'set.text.normal')), ...below('display'),
      choice(t('Game picture'), () => S.display.quality, v => { S.display.quality = v; }, ['custom', 'low', 'balanced', 'high'], v => ({custom: t('Set below'), low: t('Smoothest'), balanced: t('Balanced'), high: t('Sharpest')})[v]),
      choice(t('Picture sharpness'), () => effScale(), v => { S.display.quality = 'custom'; S.display.scale = v; }, ['auto', .5, .65, .75, .85, 1], v => v === 'auto' ? t('Automatic') : Math.round(v * 100) + '%'),
      choice(t('Frame rate limit'), () => effCap(), v => { S.display.quality = 'custom'; S.display.cap = v; }, ['auto', 30, 40, 60, 120], v => v === 'auto' ? t('Automatic') : v + ' fps'),
      onOff(t('Frame rate counter'), () => S.display.perf, v => { S.display.perf = v; })]}),
    access: () => ({title: t('Accessibility'), rows: () => [choice(t('Colour vision'), () => S.access.colour, v => { S.access.colour = v; }, ['off', 'red-green', 'blue-yellow', 'mono'], v => ({off: t('Standard'), 'red-green': t('Red-green safe'), 'blue-yellow': t('Blue-yellow safe'), mono: t('Shapes and labels')})[v]),
      onOff(t('Camera shake and flashes'), () => S.access.motion !== false, v => { S.access.motion = v; }), onOff(t('Subtitles'), () => !!S.access.subtitles, v => { S.access.subtitles = v; })]}),
    language: () => ({title: t('Language'), rows: () => [...LANGS.map(l => row(LANG_NAMES[l], {val: () => (langId(S.access.lang) || 'en') === l ? '\u2713' : '', act: () => { S.access.lang = l; changed(); }})),
      ...(LANGS.length < 2 ? [info(t('More languages'), 'come with updates')] : [])]}),
    sound: () => ({title: t('Sound'), rows: () => [choice(t('Volume'), () => S.sound.master, v => { S.sound.master = v; }, [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100], v => v + '%'),
      choice(t('Music'), () => S.sound.music, v => { S.sound.music = v; }, [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100], v => v + '%'),
      choice(t('Game sounds'), () => S.sound.effects, v => { S.sound.effects = v; }, [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100], v => v + '%'),
      onOff(t('Menu sounds'), () => S.sound.menu !== false, v => { S.sound.menu = v; }), onOff(t('Mute'), () => S.sound.mute, v => { S.sound.mute = v; }), ...(SPK && SPK.can ? [onOff(t('Speaker rest'), () => S.sound.rest !== false, v => { S.sound.rest = v; })] : []), ...(existsSync(process.env.ULTRA_TWO_SIDES_FILE || '/etc/r36/headphones-two-sides') ? [onOff(t('Mono audio'), () => !!S.sound.mono, v => { S.sound.mono = v; })] : []),   /* (24 Dec 2026: only with the test switch for left and right, off on every card; without it every sound is one channel already) (headphones: both sides play everything, for one earphone. The speaker always does) */
     
      (spk() == null ? info(t('Speaker'), 'the volume keys set it') : choice(t('Speaker'), () => Math.round(spk() / 10) * 10, v => { if (host.orders) return void host.orders('volume', v); sh('amixer', ['-q', 'cset', 'name=Master Playback Volume', v + '%']); }, [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100], v => v + '%'))]}),
    // POWER (26 Dec 2026: everything about power on one page. The battery's own facts are one step further, behind its row
    power: () => { const iv = setInterval(() => { const p = pg(); if (!open || !p || !p.power) return clearInterval(iv); draw(); }, 5000); iv.unref && iv.unref();
      return {title: t('pw.power'), power: true, rows: () => { const i = batNow(), pct = i ? i.pct : (host.status() || {}).battery;
        return [...(pct != null ? [sub(t('bat.battery'), PAGES.battery, () => pct + '%' + (i ? '  \u00b7  ' + batState(i) : ''))] : []),
          choice(t('pw.timeout'), () => S.display.timeout, v => { S.display.timeout = v; }, [1, 2, 5, 10, 15, 0], minutes), ...powerRows(),
          choice(t('Low battery warning'), () => S.power.lowWarn, v => { S.power.lowWarn = v; }, [0, 10, 15, 20, 25, 30], v => v ? t('At ') + v + '%' : t('set.off')),
          ...below('power'),   /* (Performance, settings/power.mjs: only in a game) */
          ...(SYS() ? [action(t('pw.sleep'), () => { close(); setTimeout(() => SYS().sleep(), 300); }), action(t('pw.restart'), () => SYS().restart()), action(t('pw.off'), () => SYS().powerOff())] : [])]; }}; },
    // BATTERY (0.3.6.2): what the system layer's reader (ultra_battery.mjs) last saw, never a read of its own; the page looks again every
    // 2 s while it is up. Left: the facts and the two choices. Right: the battery picture, the level, and what smart charging does.
    // Charge to 100% is settings.json power.smartCharge false, the one switch r36-keys.py reads (it stops at 80 % and goes on at 75 %).
    battery: () => { const iv = setInterval(() => { const p = pg(); if (!open || !p || !p.battery) return clearInterval(iv); draw(); }, 2000); iv.unref && iv.unref();
      return {title: t('bat.battery'), battery: true, rows: () => { const i = batNow() || {}, st = host.status() || {}, pct = i.pct ?? st.battery;
        return [info(t('bat.level'), pct != null ? pct + '%' : t('bat.notMeasured')), info(t('bat.state'), () => batState(i)),
          info(t('bat.charger'), i.plugged ? CHARGER(i.kind) : t('bat.unpluggedState')),
          info(t('bat.power'), i.watts == null ? t('bat.notMeasured') : Math.abs(i.watts) < .05 ? '0 W' : t(i.watts > 0 ? '{w} W in' : '{w} W out', {w: Math.abs(i.watts).toFixed(1)})),
          info(i.toward === 'full' ? (i.smart ? t('bat.to80time') : t('bat.toFullTime')) : t('bat.left'), () => i.eta != null ? t('bat.about', {t: SYS().batteryEta(i)}) : i.estimating ? t('bat.estimating') : '\u2014'),
          info(t('Battery health'), i.health != null ? t('bat.health', {n: i.health}) : i.unmeasured ? t('bat.notMeasured') : i.healthWord ? (i.healthWord === 'Good' ? t('bat.hw.Good') : i.healthWord) : t('bat.noHealth')),   // i18n-ok
          onOff(t('bat.to100'), () => S.power.smartCharge === false, v => { S.power.smartCharge = !v; }),
          info(t('Temperature'), () => { const n = st.temp != null ? st.temp : Math.round(rd('/sys/class/thermal/thermal_zone0/temp') / 1000); return n ? n + ' \u00b0C' : t('Not measured'); }), ...(i.pct != null ? [{text: batWords(i)}] : [])]; }}; },
    // (a device with no clock battery and no network, e.g. an R36S: the time is set here with left and right, a step at a time;
    // the console saves it every minute and starts from the newest of that and the time a computer wrote on the card)
    clock: () => ({title: t('Date and time'), rows: () => [info(t('Now'), clockNow()),
      ...(!NOWIFI ? [] : [['Year', 'FullYear', 0], ['Month', 'Month', 0], ['Day', 'Date', 0], ['Hour', 'Hours', 0], ['Minute', 'Minutes', 0]].map(([label, f]) => row(t(label), {val: () => { const d = new Date(); return String(d['get' + f]() + (f === 'Month' ? 1 : 0)).padStart(2, '0'); },   // i18n-ok (Date method names; the labels go through t())
        step: dd => { const d = new Date(); d['set' + f](d['get' + f]() + dd); if (f === 'Minutes') d.setSeconds(0); setClock(d); draw(); }}))),   // i18n-ok (Date method name)
      (canSet() ? row(t('Time zone'), {val: zoneSay, act: () => push(PAGES.zoneRegions())}) : info(t('Time zone'), zoneSay))]}),
    // THE TIME ZONE (0.3.10): a part of the world, then a place. The system is set and this clock follows at once. 29 Dec 2026: it sets itself from the Wi-Fi (ultra_zone.mjs); a place chosen here is the person's own and switches that off
    zoneRegions: () => ({title: t('Time zone'), rows: () => [onOff(t('Automatic'), autoZone, v => { setAuto(v).then(z => { log('settings: time zone by itself', v ? 'on' : 'off', z); try { G.ultraStatusChanged?.(); } catch {} draw(); }); }), {text: t('set.zone.auto')}, ...zones().map(([r, l]) => sub(t(r), PAGES.zoneCities(r, l), () => zoneNow().startsWith(r + '/') ? zoneName(zoneNow()) : ''))]}),
    zoneCities: (r, l) => () => ({title: t(r), rows: () => l.map(z => row(zoneName(z), {val: () => z === zoneNow() ? t('In use') : '', act: () => setZone(z).then(ok => { log('settings: time zone', ok || 'not set', z); if (ok) { stack.length = Math.max(1, stack.length - 2); try { G.ultraStatusChanged?.(); } catch {} } else toast(t('Could not set the time zone')); draw(); })}))}),
    // USB (a device whose USB port r36s-usb.sh runs: /run/ultra-usb.json): mode, the movie card as a drive, what is connected
    // COMPUTERS: each trusted computer, the one connected now says so; A opens it: since when, Remove (then "Removed.  Y  Undo", as Forget this network)
    computers: () => ({title: t('Connected computers'), rows: () => { const L = computersList(), now = SYS() && SYS().link ? SYS().link() : null;
      return L.length ? L.map(c => sub(c.name || t('Computer'), PAGES.computer(c), () => now && now.trusted && now.name === c.name ? t('Connected') : ''))
        : [info(t('No computers yet'), ''), info(t('Open the R36 Games app on a computer'), '')]; }}),
    computer: c => () => ({title: c.name || t('Computer'), rows: () => [info(t('Paired'), c.at ? new Date(c.at).toLocaleDateString(t('set.locale'), {day: 'numeric', month: 'short', year: 'numeric'}) : ''), ...(c.build ? [info(t('ai.builds'), '')] : []),
      action(t('Remove'), () => { try { forgetComputer(c.id); toast(t('Removed ') + (c.name || t('Computer')), T.lav); log('settings: forgot a computer'); } catch (e) { toast(String(e.message || e), T.bad); } }, 'pc:' + c.id)]}),
    usb: () => ({title: t('USB'), rows: () => { const u = usbNow(), c = usbConf();
      return [choice(t('Mode'), () => c.USB_MODE || 'auto', v => usbSet('USB_MODE', v), ['auto', 'pc', 'host'], v => ({auto: t('Automatic'), pc: t('Always connect to PC'), host: t('Always host (pads, drives)')})[v]),
        onOff(t('Movie card as a USB drive (read only)'), () => c.USB_DISK === '1', v => usbSet('USB_DISK', v ? '1' : '0')),
        info(t('Now'), () => !u ? t('Starting') : u.link === 'computer' ? (u.online ? t('Online via USB') : t('Connected to a computer')) : u.role === 'host' ? t('Host') : u.role === 'charge' ? 'Charging' : u.role === 'device' ? t('Waiting for the computer') : t('Nothing plugged in')),
        info(t('Connected'), () => (u && u.devices && u.devices.length) ? u.devices.join(', ') : t('Nothing')),
        ...(u && !u.switch ? [info(t('Note'), 'This card cannot switch the port yet (see compat/OTG.md)')] : [])]; }}),
    player: () => ({title: t('Player'), rows: () => [text(t('Player name'), () => S.network.name, v => { S.network.name = v; }, {max: 16})]}),
    network: () => ({title: t('Online play'), rows: () => [info(t('Wi-Fi'), wifi()), text(t('Player name'), () => S.network.name, v => { S.network.name = v; }, {max: 16}),
      choice(t('Online play'), () => S.network.online, v => { S.network.online = v; }, ['global', 'lan', 'off'], v => ({global: t('The game\'s own server'), lan: t('A server on this network'), off: 'Off'})[v]),
      text(t('Local server address'), () => S.network.lanHost, v => { S.network.lanHost = v; }, {max: 32, mode: '123'})]}),
    // (ultra_play.mjs: play reports are silent and on by default; the rating card is asked at most once per game)
    privacy: () => ({title: t('Privacy'), rows: () => [...(G.ultraHome ? [action(t('Clear play history'), () => { G.ultraHome.clearHistory(); toast(t('Play history cleared')); })] : []), onOff(t('Send play reports'), () => privacy(SYSST).reports, v => setPrivacy(SYSST, 'reports', v)),
      onOff(t('Ask me to rate games'), () => privacy(SYSST).ratings, v => setRatings(SYSST, v)),
      info(t('Play reports hold'), t('game, day, time played, number of errors, frame rate, system updates')), info(t('Never sent'), t('names, saves, text, places'))]}),
    saves: () => ({title: t('Saves'), rows: () => { let own = 0; const r = games().filter(g => existsSync(path.join(ROOT, g.id))).map(g => { const [n] = sizeOf(path.join(ROOT, g.id)); own += n; return sub(g.name, () => PAGES.save(g), () => kb(n)); }), more = ST.v ? ST.v.saves - own : 0; if (more >= 1e5) r.push(info(t('stor.moresaves'), mb(more)));
      return r.length ? r : [info(t('No saved games yet'), '')]; }}),
    save: g => ({title: g.name, rows: () => { const p = path.join(ROOT, g.id), [n, tm] = sizeOf(p); const live = g.id === GAME;
      return [info(t('Size'), kb(n)), info(t('Last saved'), tm ? new Date(tm).toLocaleString('en-AU') : '?'),
        action(t('Back up (a copy beside it)'), () => { const to = path.join(host.HERE, 'state-backups', g.id + '-' + stamp()); mkdirSync(path.dirname(to), {recursive: true}); cpSync(p, to, {recursive: true}); toast(t('Backed up: state-backups/') + path.basename(to)); V('backup', to); }),
        action(t('Export (one file to copy off)'), () => { const to = path.join(host.HERE, 'exports', g.id + '-' + stamp() + '.tar.gz'); mkdirSync(path.dirname(to), {recursive: true}); execFileSync('tar', ['czf', to, '-C', ROOT, g.id]); toast(t('Exported: exports/') + path.basename(to)); V('export', to); }),   // i18n-ok (file name)
        live ? info(t('Delete'), 'close the game first') : action(t('Delete this save'), () => { const to = path.join(host.HERE, 'state-trash', g.id + '-' + stamp()); mkdirSync(path.dirname(to), {recursive: true}); renameSync(p, to); V('deleted', p, 'kept as', to); }, 'save:' + p)]; }}),
    // UPDATES: the switch (on by default), a check on demand, install now when one waits, and what changed
    updates: () => { updGet(''); guGet(); setTimeout(liveGet, 0); return {title: t('Updates'), live: true, rows: () => { const s = UPD.s, up = !!(s && s.able && s.dot), news = (s && s.notes) || [];
      return [...(app && globalThis.ultraDownloads ? [row(t('Downloads'), {id: 'downloads', val: () => LV.now ? LV.now.version || '' : '', act: () => { globalThis.ultraSettings.close(); globalThis.ultraDownloads(); }})] : []), onOff(t('Automatic updates'), () => S.system.autoUpdate !== false, v => { S.system.autoUpdate = v; toast(v ? t('Updates download and install by themselves') : t('Updates wait until you check here'), T.lav); }),
        row(t('Check for updates now'), {val: updNow, act: () => updCheck()}),
        ...(waitsHere() ? [row(t('upd.link.now'), {id: 'restart-update', val: () => (waitsHere() || {}).version || '', act: () => app && globalThis.ultraUpdateCard ? globalThis.ultraSystem.restart() : toast(t('set.upd.closeGame'), '#ffcf5a')})] : []),   // (an update that a computer brought and that was dismissed: ultra_restart_count.mjs)
        ...(up ? [row(t('Update'), {val: () => s.latest || '', act: () => updInstall()})] : []),
        info(t('This console'), 'R36 Games ' + ((s && s.have) || RELEASE || VERSION)),
        info(t('Last update'), s && s.last ? s.last.version + '  \u00b7  ' + new Date(s.last.at).toLocaleDateString('en-AU') : s && s.wentBack ? t('went back from ') + s.wentBack.version : t('none yet')),
        info(S.system.autoUpdate !== false ? t('Updates arrive') : t('While off'), S.system.autoUpdate !== false ? t('in the background, never during play') : t('nothing downloads by itself')),
        ...(news.length ? [sub(t("What's new"), PAGES.whatsnew)] : [])]; }}; },
    account: () => { accGet(''); return {title: t('Account'), rows: () => { const on = !!ACC.on, again = !on && !!ACC.si && ACC.si.status === 'again', who = ACC.si && ACC.si.account;
      return [info('r36sgames.com', on ? (who ? t('Signed in as ') + who : t('Signed in')) : ACC.text || t('Checking\u2026')),
        ...(on ? [] : [{text: t(again ? 'acct.again' : 'acct.why')}]), ...(on ? [] : [row(again ? t('Sign in again') : t('Sign in'), {main: true, act: () => push(PAGES.signin())})]),
        ...(on ? [{text: t('acct.for')}, action(t('Sign out'), () => accGet('?out=1'), 'signout', '', [t('acct.outsoon'), t('{top} Undo')])] : []),
        ...(() => { const lib = MADE.find(m => m.id === 'account'), r = lib && lib.row(); return r && r.val() !== t('acct.none') ? [sub(t('acct.library'), lib.page, r.val)] : []; })()]; }}; },
    // (the code and its QR while it waits, then one line that says how it went. The words change by themselves: signinOpen asks once a second)
    signin: () => { signinOpen(); const s = () => ACC.si || {}, st = () => s().status || 'starting', wait = () => st() === 'pending' && s().code, done = () => /^(approved|signed-in)$/.test(st());
      return {title: t('Sign in'), signin: true, get hole() { return wait() ? 250 : 0; }, artKey: () => st() + (s().code || ''), art: signinArt,
        rows: () => wait() ? [{text: t(s().quiet ? 'acct.noanswer' : 'acct.waiting')}, row(t('New code'), {act: () => signinOpen(true)})] : done() ? [{text: s().account ? t('Signed in as ') + s().account : t('Signed in')}, row(t('Done'), {main: true, act: () => back()})]
          : /^(starting|clock)$/.test(st()) ? [{text: t('acct.code')}] : [{text: t(st() === 'denied' ? 'acct.denied' : st() === 'expired' ? 'acct.expired' : 'acct.offline')}, row(st() === 'error' ? t('Retry') : t('New code'), {main: true, act: signinOpen})]}; },
    whatsnew: () => ({title: t("What's new"), rows: () => ((UPD.s && UPD.s.notes) || []).map(l => info(l, ''))}),
    // STORAGE (26 Dec 2026: the storage shown as a picture, and some clean tidy options): the games drive as one bar in coloured parts, then what is on it. A list goes from the biggest down and A removes, with Y Undo. The second card only when one is in.
    // What is free is gamesRoom(), as everywhere; the parts are counted beside the menu (ultra_storage.mjs) and stand there when they are ready
    storage: () => { extGet(); stLook(); return {title: t('Storage'), rows: () => { const r = gamesRoom(), v = ST.v, e = EXT.v, n = k => v ? String(v.rows[k].filter(x => !ST.off.has(x.id || x.path)).length || t('None yet')) : '\u2026';
      const NAME = {games: t('Games'), movies: t('Movies'), media: t('stor.media'), saves: t('Saves'), other: t('stor.other'), used: t('stor.used'), free: t('stor.free')}, INK = {games: LOOK.colour.purple, movies: '#3cd6ff', media: '#4be38a', saves: '#ff9d5c', other: '#8d84a8', used: '#8d84a8'};
      return [...(r ? [{kind: 'drive', id: 'drive', label: gb(r.free) + t(' free of ') + gb(r.total), total: r.total, parts: STORE_M.parts(v, r).map(p => ({label: NAME[p.id], right: mb(p.n), n: p.n, colour: INK[p.id]}))}] : [{text: t('stor.away')}]),
        ...(lockedSaves() ? [info(t('lock.title'), t('lock.how'))] : []),
        ...(lowSpace() ? [info(t('Nearly full'), t('remove a game to make room'))] : []),
        ...['games', 'movies', 'media'].map(k => sub(NAME[k], () => PAGES.stored(k, NAME[k]), () => n(k))),
        sub(t('Saves'), PAGES.saves, () => (!v ? '\u2026' : v.saves ? mb(v.saves) : t('None yet'))),   /* (the bar's own number: every player's saves) */   // i18n-ok
        ...(e ? [info(t('stor.second'), [e.label || '', e.free ? gb(e.free) + t(' free') : ''].filter(Boolean).join('  \u00b7  ')), action(t('Eject the card'), () => extEject())] : []), ...below('storage')]; }}; },
    stored: (k, title) => ({title, rows: () => { if (!ST.v) return [{text: t('Looking\u2026')}]; const l = ST.v.rows[k].filter(x => !ST.off.has(x.id || x.path)); return l.length ? l.map(x => x.stays ? {...info(x.name, mb(x.size)), id: x.id} : row(x.name, {id: x.id || x.path, val: () => mb(x.size), does: t(k === 'games' ? 'home.takeOff' : 'Remove'), act: () => stRemove(k, x)})) : [{text: t('None yet')}]; }}),
    licences: () => ({title: t('Legal and licences'), rows: () => [info('R36 Games OS', '\u00a9 2026 R36 Games'), info(t('Games'), t('each game\u2019s own page names its makers')),   // i18n-ok (product names)
      ...LICENCES.map(([n, l]) => info(n, l))]}),
    system: () => ({title: t('About'), rows: () => { const gr = gamesRoom(), fr = gr ? gb(gr.free) + t(' free of ') + gb(gr.total) : '';
      return [info(t('Console'), devName() + (DEV().screen ? '  \u00b7  ' + DEV().screen.w + ' x ' + DEV().screen.h : '')), info(t('Version'), 'R36 Games OS ' + (RELEASE || VERSION)), ...(BUILD ? [info(t('Build'), BUILD)] : []),   // i18n-ok (product names)
        info(t('Storage'), fr + (lowSpace() ? t('  \u00b7  nearly full') : '')), ...(DEV().ramMB ? [info(t('Memory'), DEV().ramMB + ' MB')] : []),
        // (15 Dec: the crash-report switch is in About; ultra_play.mjs asks once, the store client and the live agent follow it)
        onOff(t('Send crash reports'), () => privacy(SYSST).crashes === true, v => setPrivacy(SYSST, 'crashes', v)), info(t('A crash report holds'), t('game, version, error, log lines')),
        onOff(t('Send play reports'), () => privacy(SYSST).reports, v => setPrivacy(SYSST, 'reports', v)), info(t('A play report holds'), t('game, day, time played, number of errors, frame rate, system updates')),
        onOff(t('Ask me to rate games'), () => privacy(SYSST).ratings, v => setRatings(SYSST, v)), info(t('Never sent'), t('names, saves, text, places')),
        sub(t('Legal and licences'), PAGES.licences),
        // (0.3.8: the devkit; off on every console until its owner turns it on)
        ...(host.door ? [] : [onOff(t('Developer mode'), () => devMode(SYSST), v => setDevMode(SYSST, v))]), info(t('A paired computer can'), t('run and watch games')),
        ...(liveCodeShut() ? [{text: t('Live code comes back in a later version. You can still install a finished game.')}] : []),
        ...below('system'),
        ...(app ? [again()] : [info(t('set.reset'), t('from the home menu'))]),
        action(app ? t('Restart the menu') : t('Restart the menu (ends the game)'), () => { V('restart menu'); if (onDevice) execFile('pkill', ['-f', 'MiniBrowser'], () => {}); host.quit(0); }, 'restart-menu', '', [faceKeys(t('Restarting. A to stop')), faceKeys(t('A to stop'))])]; }})};   // i18n-ok (product names)
  // (the open parts the console is made from, and their licences)
  const LICENCES = [['Linux kernel', 'GPL 2.0'], ['Mesa graphics', 'MIT'], ['Node.js', 'MIT'], ['Skia canvas (napi-rs)', 'MIT'], ['linkedom', 'ISC'], ['mpv player', 'GPL 2.0 or later'], ['GStreamer', 'LGPL 2.1 or later'], ['FFmpeg (libav)', 'LGPL 2.1 or later'],   // i18n-ok (product names)
    ['minimp3', 'CC0'], ['meshoptimizer', 'MIT'], ['three.js (in games)', 'MIT'], ['BlueZ', 'GPL 2.0'], ['wpa_supplicant', 'BSD'], ['DejaVu fonts', 'Bitstream Vera licence'], ['Space Grotesk font', 'SIL Open Font 1.1']];   // i18n-ok (product names)
  const devName = () => ({r36ultra: 'R36 Ultra', r36s: 'R36S', rpi4: 'Raspberry Pi 4', rpi5: 'Raspberry Pi 5'})[DEV().id] || t('R36 Games console');
  const SAVES_DRIVE = () => lockedSaves() && existsSync('/games') ? '/games' : SAVES_ROOT && existsSync(path.dirname(SAVES_ROOT)) ? path.dirname(SAVES_ROOT) : '/';
  // ---- what is on the games drive, and taking something off it ----
  const ST = {v: null, busy: false, off: new Set()}, mb = n => n >= 1e9 ? gb(n) : n > 0 ? Math.max(1, Math.round(n / 1e6)) + ' MB' : '0 MB', LIBR = process.env.ULTRA_LIBRARY || 'http://127.0.0.1:8738', libAsk = (p, body) => fetch(LIBR + p, {...(body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {}), signal: AbortSignal.timeout(25000)}).then(r => r.json());
  const stLook = async () => { if (ST.busy) { ST.again = true; return; } ST.busy = true; const D = SAVES_DRIVE(); try { ST.v = await STORE_M.look({drive: D, saves: SAVES_ROOT || ROOT, games: games().map(g => ({id: g.id, name: g.name, dir: path.join(host.SITE, g.id)})), list: k => libAsk('/library?kind=' + k)});
    const [going, st] = await Promise.all(['/store/removing', '/store/status'].map(p => fetch(STC() + p, {signal: AbortSignal.timeout(4000)}).then(r => r.json()).catch(() => null))), gone = Object.keys((going && going.games) || {}); ST.v.rows.games = ST.v.rows.games.filter(g => !gone.includes(g.id) || ST.off.has(g.id)).map(g => ({...g, stays: !!(st && st.removable && !st.removable.includes(g.id))})); } catch (e) { log('settings: storage', e.message); } ST.busy = false; if (open) draw(); if (ST.again) { ST.again = false; stLook(); } };   // i18n-ok
  // (a game goes by the same door as Remove on its own page, a film or a song by the library's: into the bin of its drive at once, out of the bin when Undo is over, so that the free room is true)
  const stRemove = async (k, x) => { const id = x.id || x.path, no = why => { ST.off.delete(id); toast(why || t('Not removed'), T.bad); draw(); }, put = back => { ST.off.delete(id); back(); stLook(); }, words = x.name + t(' removed.  {top}  Undo'); if (ST.off.has(id)) return; ST.off.add(id); draw(); try {
    if (k === 'games') { const j = await fetch(STC() + '/store/remove-later?id=' + encodeURIComponent(id)).then(r => r.json()); if (!j || j.ok === false || j.error) return no(j && j.error); undoable(words, () => put(() => fetch(STC() + '/store/undo-remove?id=' + encodeURIComponent(id)).catch(() => {})), () => setTimeout(() => stLook().then(() => { ST.off.delete(id); if (open) draw(); }), 2500)); }
    else { const j = await libAsk('/remove', {path: x.path}); if (!j || !j.ok) return no(); undoable(words, () => put(() => libAsk('/restore', {token: j.token}).catch(() => {}).then(stLook)), () => libAsk('/gone', {token: j.token}).catch(() => {}).then(stLook).then(() => ST.off.delete(id))); } } catch { no(); } draw(); };
  // a card in the second slot (the library service, ultra_video.mjs ultraMedia.external/eject)
  const EXT = {v: null, busy: false}; const extGet = () => { const M = G.ultraMedia; if (!M || !M.external || EXT.busy) return; EXT.busy = true; Promise.resolve(M.external()).then(v => { EXT.v = v && v.mounted ? v : null;   /* (no card in the second slot is said as mounted: false) */ }, () => { EXT.v = null; }).then(() => { EXT.busy = false; draw(); }); };
  const extEject = async () => { const M = G.ultraMedia; if (!M || !M.eject) return; const r = await M.eject(); toast(r && r.ok !== false ? t('You can take the card out') : t('The card is busy: close what uses it'), r && r.ok !== false ? '#4be38a' : T.bad); extGet(); };
  // ---- drawing ----
  const rr = (X, Y, W, H, r) => { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r); x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath(); };
  // (the sections in their own files: settings/*.mjs; a page with paint() draws its own picture right of a narrower list, leave() runs when it goes)
  const KIT = {row, info, action, sub, toast, changed: () => changed(), draw: () => draw(), back: () => back(), push: p => push(p), close: () => close(), keyboard: o => host.keyboard ? host.keyboard(o) : Promise.resolve(null), log, u, FONT, HERE: host.HERE, onDevice, quit: n => host.quit(n), choice, S, game: GAME, cfg, CFGDIR: host.CFGDIR, isApp: () => app, sys: () => SYS()};
  const MADE = SECTIONS.flatMap(s => s.sections ? s.sections(KIT) : s.section(KIT));   /* (a section() may give a list of sections) */
  // (18 Dec: the library section is also called account and used to take the Account page's place, so Settings > Account had no Link account
  // and said "Open Multiplayer and connect this console". The Account page is the one with Link account; the library is a row on it)
  for (const m of MADE) if (m.id !== 'account') PAGES[m.id] = m.page; delete PAGES.easy;   /* (a row, no page) */
  const GROUPED = ['kids', 'easy', 'people', 'bluetooth', 'cable', 'account', 'language'], made = id => MADE.filter(m => m.id === id && m.under === 'main').map(m => m.row()).filter(Boolean);   /* (the first screen's groups name their sections; account and language have their own rows there) */
  // THE PIN, once, good for a minute after its last use: only for "Let your AI build on this R36?" while Kids is on (ultra_trust.mjs). Nothing else in Settings asks for it but Kids itself and the reset (28 Dec 2026: the time the console switches off asked too)
  let freeAt = -1e9; const parent = async fn => { const now = performance.now(); if (kidFor() === 'on' && now - freeAt > 60000) { if (host.door) { toast(t('pw.inmenu')); return false; } if (!await MADE.find(m => m.askPin).askPin()) return false; } freeAt = performance.now(); fn(); return true; };
  const minutes = v => !v ? t('Never') : v === 1 ? t('pw.min1') : v === 60 ? t('pw.hour1') : v % 60 ? t('pw.min', {n: v}) : t('pw.hours', {n: v / 60});
  /** the two rows of the console going off by itself (ultra_poweroff.mjs): Settings > Power has both, the home card's Power the timer */
  function powerRows() { const T = SYS() && SYS().sleepTimer; return [choice(t('pw.auto'), () => S.power.offAfter, v => { S.power.offAfter = v; changed(); }, [15, 30, 60, 120, 0], minutes),
    ...(T ? [choice(t('pw.timer'), T.chosen, v => { T.set(v); draw(); }, TIMER, () => T.words())] : [])]; }
  function below(id) { return MADE.filter(m => m.under === id).map(m => m.row()).filter(Boolean); }   /* (a row() may be null: its hardware is not there) */
  const leave = p => { if (p && p.leave) try { p.leave(); } catch (e) { log('settings: leaving', String(e.message || e)); } };
  // ---- drawing: a settings row said as a part of the shared screens ----
  let ROWS = [];
  const partOf = (r, id) => { const v = r.val ? String(r.val() ?? '') : ''; if (r.text) return {kind: 'text', label: r.text}; const o = {id, label: r.label}; if (r.step) return Object.assign(o, {value: v, turn: d => { r.step(d); V('changed', r.label); }, act: r.act, does: t('menu.kb.change')});
    if (v === '\u2713') o.tick = true; else if (r.sig == null || r.info) o.right = v; if (r.info) return Object.assign(o, {info: true, signal: r.sig ?? undefined}); return Object.assign(o, {rightColour: /^(on|yes)$/i.test(v) ? 'on' : 'muted', signal: r.sig ?? undefined, lock: r.lock, icon: r.icon === 'pad' ? 'devices' : r.icon, main: r.main, ...(r.main ? {kind: 'main'} : {}), does: r.does || t('choose'), act: () => { V('pressed', r.label); r.act && r.act(); }}); };
  // (a row keeps its place by its words, the second of the same words by its number)
  const parts = rows => { const n = {}; ROWS = rows.map(r => { const k = r.id || r.text || r.label; n[k] = (n[k] || 0) + 1; return n[k] > 1 ? k + '#' + n[k] : k; }); return rows.map((r, i) => r.kind ? r : partOf(r, ROWS[i])); };
  function draw() { if (!open) return; const p = pg(); if (!p) return; c.hidden = !p.test; if (p.test) { if (UI.shown) UI.hide(); c.__dirty = true; x.fillStyle = T.ink; x.fillRect(0, 0, SCR.w, SCR.h); x.textBaseline = 'middle'; x.textAlign = 'left'; x.fillStyle = T.text; x.font = '700 ' + Math.round(32 * u) + 'px ' + FONT; x.fillText(p.title, 30 * u, 40 * u); drawTest(); x.textAlign = 'right'; x.fillStyle = T.muted; x.font = Math.round(17 * u) + 'px ' + FONT; x.fillText((pad.real ? face('right') + '  ' + t('Hold to go back') : 'START  ' + t('Back')), SCR.w - 24 * u, SCR.h - 22 * u); return; }
    if (!UI.shown) UI.show(EMB ? {places: EMB.places, place: EMB.place, logo: EMB.logo, logoKey: EMB.logoKey, status: EMB.status || null, onPlace: EMB.onPlace, onBack: EMB.onBack, focus: EMB.focus || 'content'} : {places: [], status: null, focus: 'content'});
    const f = p.fresh; p.fresh = false; UI.page({title: p.title, hole: p.hole, art: p.art, artKey: p.artKey ? p.artKey() : '', rows: parts(p.rows()), onBack: p.noBack ? () => {} : stack.length > 1 || !EMB || EMB.back ? back : null}, f ? {fresh: true, row: p.last ?? null} : {}); UI.now(); }
  // (a console with its own picture, ultra_system.mjs deviceArt: the buttons light up on the picture and the sticks move on it; the shoulder buttons, which are on its back edge, sit above it)
  function drawTestArt() { const W = SCR.w, H = SCR.h, Y = SYS(), held = b => pad.held(CODE[b]) || (testKeys.has(FULLKEYS[b]) && !pad.real), top = 118 * u, h = H - top - 96 * u;
    const lit = ['A', 'B', 'X', 'Y', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'SELECT', 'START'].filter(held).map(b => ({A: 'B', B: 'A', X: 'Y', Y: 'X'})[b] || b); if (pad.held(0x13c)) lit.push('FN'); if (held('L3')) lit.push('LS'); if (pad.held(0x13e)) lit.push('RS');
    if (!Y.deviceArt(x, W / 2, top, h, lit, [['LS', pad.axes[0] || 0, pad.axes[1] || 0], ['RS', pad.axes[3] || 0, pad.axes[4] || 0]])) return false;
    [['L2', -2], ['L1', -1], ['R1', 1], ['R2', 2]].forEach(([b, k]) => { const on = held(b), cw = 70 * u, cx = W / 2 + k * 84 * u - (k < 0 ? -1 : 1) * 30 * u; x.fillStyle = on ? T.gold : T.card; rr(cx - cw / 2, 72 * u, cw, 34 * u, 10 * u); x.fill(); x.fillStyle = on ? T.buttonText : T.muted; x.font = '700 ' + Math.round(16 * u) + 'px ' + FONT; x.textAlign = 'center'; x.fillText(b, cx, 90 * u); });
    x.fillStyle = T.muted; x.font = Math.round(15 * u) + 'px ' + FONT; x.textAlign = 'center'; x.fillText(t('set.test.sticks', {lx: (pad.axes[0] || 0).toFixed(2), ly: (pad.axes[1] || 0).toFixed(2), rx: (pad.axes[3] || 0).toFixed(2), ry: (pad.axes[4] || 0).toFixed(2)}), W / 2, H - 62 * u); return true; }
  function drawTest() { if (SYS() && SYS().deviceArt && drawTestArt()) return; const W = SCR.w, held = cd => pad.held(cd), cell = 92 * u, cols = 5, ox = (W - cols * cell) / 2 + 4 * u;
    BUTTONS.forEach((b, i) => { const X = ox + (i % cols) * cell, Y = 100 * u + Math.floor(i / cols) * 70 * u, on = held(CODE[b]) || (testKeys.has(FULLKEYS[b]) && !pad.real);
      x.fillStyle = on ? T.gold : T.card; rr(X, Y, cell - 10 * u, 58 * u, 10 * u); x.fill(); x.fillStyle = on ? T.buttonText : T.muted; x.font = '700 ' + Math.round(18 * u) + 'px ' + FONT; x.textAlign = 'center'; x.fillText(buttonName(b), X + (cell - 10 * u) / 2, Y + 29 * u, cell - 16 * u); });
    const st = [[pad.axes[0], pad.axes[1], t('set.test.left')], [pad.axes[3], pad.axes[4], t('set.test.right')]];
    st.forEach(([ax, ay, nm], i) => { const cx = W * (i ? .7 : .3), cy = 420 * u, r = 80 * u; x.strokeStyle = T.line; x.lineWidth = 3 * u; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke();
      if (ctl.deadzone) { x.strokeStyle = T.raised; x.beginPath(); x.arc(cx, cy, r * ctl.deadzone / 100, 0, 7); x.stroke(); }
      x.fillStyle = T.gold; x.beginPath(); x.arc(cx + ax * r, cy + ay * r, 12 * u, 0, 7); x.fill(); x.fillStyle = T.muted; x.font = Math.round(15 * u) + 'px ' + FONT; x.textAlign = 'center'; x.fillText(nm + '  ' + ax.toFixed(2) + ', ' + ay.toFixed(2), cx, cy + r + 26 * u); });
    const g = host.G.navigator.getGamepads()[0]; if (g) { x.fillStyle = T.muted; x.font = Math.round(17 * u) + 'px ' + FONT; x.textAlign = 'center'; x.fillText(t('set.test.game', {gas: g.buttons[7].value.toFixed(2), brake: g.buttons[6].value.toFixed(2), steer: g.axes[0].toFixed(2)}), W / 2, 600 * u, W - 20 * u); } }
  const testKeys = new Set(); let bHeldAt = 0;
  // ---- keys while the sheet is up ----
  const back = () => { if (pg() && pg().noBack) return; if (stack.length > 1) { leave(stack.pop()); clearInterval(testT); pg().fresh = true; draw(); } else if (EMB && EMB.back) EMB.back(); else if (EMB) { UI.key('b'); UI.now(); } else close(); };
  const onKey = e => { const k = e.key, p = pg(); if (e.type !== 'keydown') { testKeys.delete(k); if (p && p.test) draw(); return false; }   /* (a let-go goes on to the game, so nothing it saw pressed stays held) */
    if (p.test) { testKeys.add(k); if (!pad.real && k === 'Escape') back(); else draw(); return true; }   // i18n-ok
    if (k === 'Escape') { if (!e.repeat) { if (EMB) EMB.onStart(); else close(); } return true; }
    if (k === 'r' || k === 'q') { if (UN && !e.repeat) UN.back(); return true; }   // (Y, and L2 for the stick grip: Undo)
    const b = {PageUp: 'up', ArrowUp: 'up', PageDown: 'down', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'a', e: 'a', ' ': 'b', Backspace: 'b', x: 'b'}[k] || '';   // i18n-ok (e is R1, x is L1: the stick grip)
    if (b && !(e.repeat && (b === 'a' || b === 'b'))) { UI.key(b); if (open && UI.shown) UI.now(); } return true; };
  // (the first in line for every key: wakes the screen, opens the sheet with SELECT + L1 (or F10), and takes every key while it is up)
  keyFilters.unshift(e => { if (wakeKey(e)) return true;
    if (e.type === 'keydown' && !e.repeat && (e.key === 'F10' || e.key === 'f10' || (e.key === 'x' && !direct && (pad.held(CODE.SELECT) || pad.recent([CODE.SELECT], 900))))) { toggle(); return true; }
    return open ? onKey(e) : false; });
  // (the connecting picture, while it is up, is in front: A and B answer a failure; the trust card's keys pass by it)
  keyFilters.unshift(e => { if (!CV || !CV.open) return false; if (wakeKey(e)) return true; if (e.type !== 'keydown') return false; if (e.repeat) return true; const k = e.key;
    return CV.key(k === 'Enter' || k === 'e' ? 'a' : k === ' ' || k === 'Backspace' || k === 'Escape' ? 'b' : ''); });
  // (shop demo, settings/demo.mjs: its own key filter goes in front of this one, so the trailer takes the first press)
  const DEMO = demoSection.mount({host, toast, log, keyFilters, onDevice, FONT});
  // refused, and Settings is a program of its own: it closed in the same moment, so nobody ever saw why. It stays until the words go, or a button is pressed
  function leaveWhenRead() { const up = () => !tst.hidden || !!(tall && !tall.hidden); if (!up()) return host.quit(0); const t0 = performance.now(), go = () => { clearInterval(iv); host.quit(0); }, iv = setInterval(() => { if (!up()) go(); }, 200); keyFilters.unshift(e => { if (e.type === 'keydown' && !e.repeat && performance.now() - t0 > 600) go(); return true; }); }
  function openSheet(o = {}) { if (open || gating) return; if (DEMO.on()) { DEMO.askStaff(); return; }
    open = true; app = !!o.app || !!cfg.settingsApp; scope = !app && S.controls.games[GAME] ? GAME : 'global'; releaseAll(); EMB = o.embed || null; stack = []; if (EMB) { push((PAGES[o.page] || PAGES.main)()); if (EMB.onOpen) EMB.onOpen(); } else { if (G.ultraHome) G.ultraHome.cover(true); push(PAGES.main()); if (o.page && o.page !== 'main' && PAGES[o.page]) push(PAGES[o.page]()); }
    if (!o.page || o.page === 'main') { const m = MADE.find(m => m.opened); if (m) m.opened(); }
    if (!app && host.sound && host.sound.pause) host.sound.pause(true); V('open'); }
  function close() { if (!open) return; open = false; clearInterval(testT); stack.forEach(leave); stack = []; const em = EMB; EMB = null; c.hidden = true; c.__dirty = true; UI.hide(); flush(); if (em) { if (em.onClose) em.onClose(); } else if (G.ultraHome && !app) G.ultraHome.cover(false); if (!app && host.sound && host.sound.pause) host.sound.pause(false); V('closed'); if (app && !em) host.quit(0); }
  function toggle() { open ? close() : openSheet(); }
  // (the pad test page redraws itself 15 times a second and goes back after B is held for a second)
  function startTest() { clearInterval(testT); bHeldAt = 0; testT = setInterval(() => { if (pad.held(CODE.B)) { bHeldAt = bHeldAt || performance.now(); if (performance.now() - bHeldAt > 1000) { bHeldAt = 0; back(); return; } } else bHeldAt = 0; draw(); }, 66); }
  // access.kid SAYS WHETHER KIDS IS ON NOW (settings/profiles.mjs isKid), to a game and to the menu alike. Nothing sets it here. What lies in the settings file is a copy of the switch, kept so that a console that goes back to a
  // runtime from before 0.3.14 is still shut for a child. In a game it is looked at once a second at most: a game may read this in every frame
  const isGame = !(GAME === '_home' || cfg.home || cfg.settingsApp || cfg.storeApp); let kidWas = null, kidAt = 0;
  const kidFor = () => { const n = performance.now(); if (!isGame || kidWas === null || n - kidAt > 1000) { kidAt = n; kidWas = profilesSection.kidModeOn({st: path.join(host.HERE, 'state')}); } return kidWas ? 'on' : 'off'; };
  // access.easy IS THE PLAYER'S OWN (settings/profiles.mjs, the player's page): 'on', 'off', or not there when each game decides. A game hears what it was when the game started, and nothing in the settings file counts for it
  const easyIs = () => profilesSection.easyNow(path.join(host.HERE, 'state')), easyWas = isGame ? easyIs() : null;
  G.ultraKidsChanged = on => { const v = on ? 'on' : 'off'; if (S.access.kid === v) return; S.access.kid = v; changed(); };
  const view = () => ({controls: ctlOf(GAME), display: {...S.display, scale: effScale(), cap: effCap()}, sound: {...S.sound}, power: {...S.power}, network: {...S.network}, lights: {...S.lights}, access: {...S.access, kid: kidFor(), easy: isGame ? easyWas : easyIs()}});
  // (the system layer's door: one value set by its path, e.g. set('sound.master', 60); the screen's brightness in percent)
  const setPath = (p, v) => { const k = String(p).split('.'); if (k.length !== 2 || !S[k[0]] || k[0] === 'controls' || p === 'access.kid' || p === 'access.easy') return false; S[k[0]][k[1]] = v; changed(); return true; };
  const brightness = () => S.display.brightness != null ? S.display.brightness : onDevice && blGet() != null ? Math.round(100 * blGet() / blMax()) : 100;
  const getPath = (o, p) => String(p || '').split('.').filter(Boolean).reduce((a, k) => a == null ? a : a[k], o);
  if (ARG.settings) setTimeout(() => openSheet({page: String(ARG.settings), app: GAME === '_home' || !!cfg.home}), 1500);   /* (tests and pictures: --settings=PAGE opens that page; inside a game as the game's own Settings, so its game rows show) */
  G.ultraSettings = {status: () => { if (open && EMB && UI.shown) { UI.show({}); UI.now(); } } /* (the clock, Wi-Fi, heat or battery read differently: drawn again only when they do) */, parent: f => parent(f), get: p => getPath(view(), p), all: view, on: f => { listeners.push(f); }, open: (page, embed) => openSheet({...(typeof page === 'string' ? {page} : {}), ...(embed ? {embed, app: true} : {})}), close, isOpen, isDark: () => dark /* (29 Dec 2026: the menu asked for it and nobody answered, so it never knew) */,
    textScale: () => textScale(S.access.text), free: freeWords, redraw: () => { if (open) { UI.redraw(); draw(); } },
    setControl: (k, v) => { if (!['invertY', 'sens', 'swapAB', 'swapXY'].includes(k)) return false; (S.controls.games[GAME] = S.controls.games[GAME] || {})[k] = v; changed(); return true; },   /* (a game's own Controls screen, kit/controls: kept for this game only) */
    version: VERSION, release: RELEASE, set: (p, v) => setPath(p, v), languages: () => LANGS.map(l => [l, LANG_NAMES[l]]),
    // (the first start, games/_home: the Wi-Fi step lists and joins networks here, the same code as Settings > Wi-Fi)
    wifi: {able: () => !NOWIFI && !!WIFI.backend, radio: () => !NOWIFI && radioUp() && !radioDead(), dead: () => radioDead(), card: () => (rd(process.env.R36_WIFI_MARK || '/run/r36-wifi-from-card') || '').trim() || null, nets: () => WIFI.nets.map(w => ({...w})), scan: f => wifiScan(!!f), busy: () => WIFI.busy, msg: () => WIFI.msg, current: () => (wifiNow() || {}).ssid || null,
      join: ssid => { const w = WIFI.nets.find(o => o.ssid === ssid); return w ? wifiJoin(w) : Promise.resolve(false); }, imported: () => WIFI.imported || null, importing: () => !!WIFI.importing},
    // (the first start, games/_home: the same code, picture and words as Settings > Account > Sign in. view: {status, code, account}; keep: called while the step is on the screen)
    signin: {on: () => !!siteSignedIn(), view: () => ACC.si || {status: 'starting'}, keep: signinKeep, art: signinArt},
    // (the connecting picture for the menu, games and the cable link: connect({kind: 'link'|'wifi'|'install', name}) -> kit/shell/connect.mjs; trust(true) gives the screen to the trust card)
    connect: o => connect(o || {}),
    _stick: (g, b, x) => host.stickFx(g, b, x, false), _probe: () => ({direct, ctl, scale: effScale(), cap: effCap(), fps: host.pace.fps(), res: G.__res ? G.__res() : null, vol: host.sound && host.sound.volumes && host.sound.volumes(), stages: host.sound && host.sound.stages && host.sound.stages(), bl: blGet(), dark, open, page: pg() && pg().title, pick: ROWS.indexOf(UI.chosen), chosen: UI.chosen})};
  if (host.onResume) host.onResume.push(() => { reread(); apply(); });   /* (back from behind a game: what was set meanwhile counts here too) */
  apply(); if (pad.onReal) pad.onReal(apply);   /* (a pad found after the start: direct keys turn on then) */
  // (16 Dec: BOOT/r36-wifi.json has ONE owner, the system's r36-wifi-import unit at boot (wifi-import.py: the key saved, never logged). The first start only
  // reads the result: the network it joined shows as "Connected to <name>". wifiImport above stays for a card with no such unit, never on ours.)
  if ((GAME === '_home' || cfg.home) && !NOWIFI && !existsSync('/usr/local/lib/r36/wifi-import.py')) { WIFI.importing = true; wifiImport().catch(() => null).then(() => { WIFI.importing = false; }); }
  if (cfg.settingsApp) setTimeout(() => openSheet({app: true, page: process.env.ULTRA_SETTINGS_PAGE || ''}), 50);   /* (ULTRA_SETTINGS_PAGE: a page opened at once, for pictures and tests) */
  else if (GAME === '_home' || cfg.home) { if (!ARG.offscreen || process.env.ULTRA_BOOT_SETTINGS) G.ultraKidsChanged(profilesSection.isKid(path.join(host.HERE, 'state'))); }
  return {paused: () => (open && !app) || dark, isOpen, open: openSheet, close, toast, get: p => getPath(view(), p), set: setPath, flush, brightness, sleep: sleepNow, wake: poke, idle: () => performance.now() - usedAt, calm, used, parent, isDark: () => dark, waking: () => dark || dimmed || sameWake()};   /* (waking: the press going on now only brings the screen back) */
}
