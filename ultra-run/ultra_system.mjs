// Checked-against: ultra-run.mjs (Home key ended the game at once; savePng only for --shot; pad listeners), ultra_settings.mjs
// (the Settings sheet, its toast, screen-off when idle, the low battery warning), r36-keys.py (writes /run/ultra-level, the bar now drawn here), ultra-lights.py
// (the stick lights service, UDP 8083 and its mode file), ultra-padkeys.py (SELECT + START held 1 s sends Home; BTN_MODE 0x13c is
// not mapped), r36s-keys.py (FN on the R36S is BTN_MODE), the home menu (games/_home/home.mjs). 12 Dec 2026.
// THE SYSTEM LAYER every program gets (a game, the home menu, Settings): what a console does between its games.
//   HOME     the home action (Home key from the pad service, SELECT + START held, or the FN button where the profile says so)
//            opens one card over the game: Resume, Restart, Settings, Quit. Home again quits.
//   LIGHTS   the lights button (profile) steps the stick lights through their modes with a toast; the choice is kept in
//            settings.json and in the lights service's own file, so it holds across restarts.
//   PICTURE  SELECT + R1 tapped keeps a picture of the screen in /games/Screenshots (state/screenshots off a console);
//            held one second it starts a screen recording there (ffmpeg kmsgrab, the profile's record command), again stops it.
//   STATUS   statusBar(ctx, right, midY, scale): THE status bar (time, battery % and state from ultra_battery.mjs, the bolt breathing only while charging on a menu,
//            Wi-Fi, External storage, the song playing from /run/ultra-now-playing). The home menu and the home card both draw it.
//   LEVELS   the volume and brightness bar a button change shows over any program: r36-keys.py writes /run/ultra-level
//            ("volume 62"); this layer shows it 1.5 s (was ultra_levels.mjs).
//   WARNINGS battery at the player's warning level (15 % unless changed) and at 5 %, each once a discharge, then powering off at 2 %; Charging, Charger too
//            weak and Unplugged (cards with the battery picture: batteryCard, a toast; never over the whole screen, play goes on); the console
//            at 75 C says so and caps the CPU until it is back under 68 C.
//   POWER    window.ultraSystem.powerOff() / sleep(): a full "Powering off" screen, saves flushed, then the profile's own
//            command. A battery at the profile's floor while unplugged does the same by itself. Where the profile gives the
//            power button to the runtime (powerKey: the system's own handler is set to ignore it), a tap turns the screen off (no sleep mode, 17 Dec; a profile with power.sleep set would sleep to RAM)
//            (sound paused, saves flushed, /sys/power/state; the game carries on where it was on wake; screen off where the
//            kernel cannot suspend) and a hold of one second is Powering off.
// Per-device behaviour is the EXPERIENCE profile below, chosen by window.ultraDevice.id and overridden by "experience" in the
// device file (/opt/ultra-device.json or ULTRA_DEVICE_FILE). No device is named anywhere else in this file.
import {ownLayer} from './ultra_over.mjs';
import {performance, setTimeout, clearTimeout, setInterval, clearInterval} from './ultra_realtime.mjs';
import {readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, readdirSync, openSync, readSync, closeSync, statSync, constants as fsK} from 'node:fs';
import {execFile, spawn} from 'node:child_process';
import dgram from 'node:dgram';
import path from 'node:path';
import os from 'node:os';
import {THEME as T, sunsetLine} from './kit/ui/index.mjs';   /* (the console's colours, one place) */
import {t} from './lang/index.mjs';
import {hostLook} from './ultra_look.mjs';   /* (the shared R36 screens: the card over a held game) */
import {happened, twoWays} from './ultra_press.mjs'; import {TIMER, powerOff as offClocks, drawWarning, timerFile} from './ultra_poweroff.mjs'; import {holds, onComputer, powerHolds} from './ultra_menu_dark.mjs';
import {readWifi, wifiMachine, testState} from './ultra_wifi_state.mjs';
import {netLine, radioUp} from './ultra_netline.mjs';
import {startBattery, spanParts, atEmpty, dcPortHint} from './ultra_battery.mjs';
import {follow} from './ultra_zone.mjs';
import {readIncoming, readReady} from './ultra_newgames.mjs';   /* (games arriving: the arrow in the top line) */   /* (THE battery reader: async, one timer, events) */

const RESTART = ['re', 'boot'].join('');   // (systemctl's verb, as in ultra_update.mjs)
const B = {A: 0x131, B: 0x130, R1: 0x137, SELECT: 0x13a, START: 0x13b, FN: 0x13c};
export const LIGHT_MODES = ['auto', 'off', 'red', 'yellow', 'green', 'cyan', 'blue', 'purple', 'white', 'heartbeat', 'rainbow', 'battery'];
export const LIGHT_NAMES = Object.defineProperties({}, Object.fromEntries(LIGHT_MODES.map(m => [m, {enumerable: true, get: () => t('sys.light.' + m)}])));   /* (read at draw time: a language change shows at once) */
const LIGHT_RGB = {off: '#3a3c44', red: '#ff4d4d', yellow: '#ffce41', green: '#4be38a', cyan: '#3cd6ff', blue: '#4d7dff', purple: '#b56bff', white: T.text, heartbeat: T.gold};
export const EXPERIENCE = {
  default: {fn: null, lights: null, shot: [B.SELECT, B.R1], criticalBattery: 2, hot: 75, cool: 68, wifi: true, powerKey: false, power: {off: ['systemctl', 'poweroff'], sleep: null /* (17 Dec 2026: no sleep mode; a tap of power turns the screen off, never sleep to RAM) */},
    record: ['ffmpeg', '-y', '-loglevel', 'error', '-device', '/dev/dri/card0', '-f', 'kmsgrab', '-framerate', '30', '-i', '-', '-vf', 'hwdownload,format=bgr0,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-crf', '28', '-an']},
  // the R36 Ultra: stick lights (ultra-lights service), the middle button steps them, the pad service sends Home
  r36ultra: {art: 'r36ultra', fn: 'lights', lights: {port: 8083, file: '/var/lib/ultra-lights-mode'}, powerKey: true},
  // an R36S card (EmuELEC): no lights, no radio; FN is the home button
  r36s: {art: 'r36s', fn: 'home', wifi: false}};
export function experienceOf(id, file = process.env.ULTRA_DEVICE_FILE || '/opt/ultra-device.json') {
  let over = {}; try { over = JSON.parse(readFileSync(file, 'utf8')).experience || {}; } catch {}
  return {...EXPERIENCE.default, ...(EXPERIENCE[process.env.ULTRA_EXPERIENCE || id] || {}), ...over};
}
// the brand mark: R36 GAMES, as on r36sgames.com (kit/shell/brand/pad.svg, the pixel pad, and the word with GAMES in gold).
// The pad is drawn cell by cell from the SVG's 20 x 16 grid (no Path2D needed); no website font on the console, so the loader's fallback.
export const BRAND = {name: 'R36 Games', get store() { return t('sys.brand.store'); }, get together() { return t('sys.brand.together'); }, gold: '#ffce41', ink: '#0b0b18', text: '#faf8ff', lav: '#b9a2ff'};
// the brand mark: the purple handheld and r36sgames.com (kit/shell/brand/logo.mjs, one source with the loader, the boot film and the site;
// 16 Dec: back from release 2026.12.15-3, the approved mark, in place of the pixel pad)
import {title} from './kit/shell/names.mjs'; import {faceKeys} from './kit/controls/hand.mjs';
import {drawHandheld, drawWord as wordOf, drawLogo as logoOf, wordWidth, handheld} from './kit/shell/brand/logo.mjs';
import {arrow, follow as moveTo, whole, wholeStill} from './kit/shell/progress-look.mjs'; import {everyOf} from './ultra_report.mjs'; import {askDrive, busy, enoughFor, isOff, putOff, quietMay, systemHolds} from './ultra_restart_count.mjs';
// drawPad keeps its old box (w wide, 0.8 w tall from top): the handheld fills its height, centred
export function drawPad(x, left, top, w) { const h = w * .8 * 1.1; drawHandheld(x, left + w / 2 - h * .83 / 2, top + w * .4 - h / 2, h); }
// the word: r36sgames.com; returns its width
export function drawWord(x, left, midY, size, col = BRAND.text) { return wordOf(x, left, midY, size, col); }
// the header logo: handheld then word, left aligned at (left, midY), h tall; returns the width it took
export function drawLogo(x, left, midY, h) { return logoOf(x, left, midY, h * 1.15); }
// the boot and loading mark: the handheld centred on (cx, cy), r about half its width; word true adds r36sgames.com under it
export function drawMark(x, cx, cy, r, word = true) {
  const h = r * 2.4; drawHandheld(x, cx - h * .83 / 2, cy - h / 2, h);
  if (word) { const px = r * .56; drawWord(x, cx - wordWidth(x, px) / 2, cy + h / 2 + r * .5, px); } }

export function mountSystem(host) {
  const every = everyOf(host);
  const {document, screen: SCR, keyFilters, G, log, ARG, cfg, pad} = host, u = Math.min(SCR.w, SCR.h) / 720, W = SCR.w, H = SCR.h, FONT = 'Space, "DejaVu Sans", sans-serif';   // i18n-ok (the menu's letters: until 29 Dec 2026 a message, a level and the battery card had others)
  const X = experienceOf(host.device ? host.device.id : 'default'), SET = host.settings, onDevice = !ARG.offscreen && existsSync('/sys/class/backlight');
  const V = ARG.verbose ? (...a) => log('system:', ...a) : () => {};
  let bat = null;   /* (the battery as the status bar and the warnings last read it: ultra_battery.mjs, every 2 s, async) */
  const isShell = !!(cfg.home || cfg.settingsApp || cfg.storeApp);   /* (the menu, Settings and the store are home already: no pause card over them) */
  const NAME = title(cfg.name || String(host.game || '').toUpperCase());
  const mk = (name, w, h, style, top = '2') => { const c = ownLayer(document.createElement('canvas'), true); c.setAttribute('data-ultra-layer', name); c.setAttribute('data-ultra-top', top); c.width = w; c.height = h; c.hidden = true; c.setAttribute('style', style); document.body.appendChild(c); return c; };
  const redraw = c => { c.__dirty = true; for (const f of [G.ultraSystemRedraw, G.ultraNewGames && G.ultraNewGames.redraw]) if (typeof f === 'function') try { f(); } catch {} };   /* (a program that draws only on change is asked for a frame) */
  const rr = (x, X0, Y, w, h, r) => { x.beginPath(); x.moveTo(X0 + r, Y); x.arcTo(X0 + w, Y, X0 + w, Y + h, r); x.arcTo(X0 + w, Y + h, X0, Y + h, r); x.arcTo(X0, Y + h, X0, Y, r); x.arcTo(X0, Y, X0 + w, Y, r); x.closePath(); };
  const rainbow = (x, x0, x1) => { const g = x.createLinearGradient(x0, 0, x1, 0); ['#ff4d4d', '#ffce41', '#4be38a', '#3cd6ff', '#b56bff'].forEach((c, i) => g.addColorStop(i / 4, c)); return g; };

  // ---- sounds: the standard menu set (games/_home/sounds), decoded once; silent where it is missing ----
  const snd = {}; let AC = null;
  if (!ARG.nosound && G.AudioContext) try { AC = new G.AudioContext();
    for (const [k, f] of [['move', 'move-04'], ['open', 'open'], ['close', 'close'], ['go', 'go'], ['edge', 'edge']]) { const p = path.join(host.SITE, '_home', 'sounds', f + '.wav'); if (!existsSync(p)) continue;
      const b = readFileSync(p); Promise.resolve(AC.decodeAudioData(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))).then(d => { snd[k] = d; }, () => {}); } } catch { AC = null; }
  const play = k => { if (!AC || !snd[k]) return; try { const s = AC.createBufferSource(), g = AC.createGain(); g.gain.value = .5; s.buffer = snd[k]; s.connect(g); g.connect(AC.destination); s.start(); } catch {} };

  // ---- the toast: one short line with an optional colour chip (lights). It must never cover a game's own readouts: by default it
  // is a strip under 40 px tall at the very top, in the middle; a game that draws there says where a toast may go instead, as the
  // toast's middle in fractions of the screen: "safeArea": {"toast": [0.5, 0.92]} in its ultra-game.json, or ultraSystem.safeArea({toast: [x, y]}) while it runs ----
  const TW = 380, TH = 36; let safe = {...(cfg.safeArea || {})};
  const tc = mk('sys-toast', Math.round(TW * u), Math.round(TH * u), 'top:' + Math.round(3 * u) + 'px;width:' + Math.round(TW * u) + 'px'), tx = tc.getContext('2d'); tx.scale(u, u); let toastT = 0;
  const placeToast = () => { const a = Array.isArray(safe.toast) && safe.toast.length === 2 ? safe.toast : null; tc.setAttribute('style', a ? 'left:' + Math.round(Math.max(0, Math.min(W - TW * u, a[0] * W - TW * u / 2))) + 'px;top:' + Math.round(Math.max(0, Math.min(H - TH * u, a[1] * H - TH * u / 2))) + 'px;width:' + Math.round(TW * u) + 'px' : 'top:' + Math.round(3 * u) + 'px;width:' + Math.round(TW * u) + 'px'); if (tc.__layer) tc.__layer.style = null; };
  // (one line when it fits; a longer text goes on two lines split at the space nearest the middle, never past the strip's edges)
  function toast(text, chip = null, ms = 1800) { placeToast(); tx.clearRect(0, 0, TW, TH); tx.textBaseline = 'middle'; const room = TW - 36 - (chip ? 24 : 0);
    const fit = (ls, fs) => { tx.font = '700 ' + fs + 'px ' + FONT; return Math.max(...ls.map(l => tx.measureText(l).width)) <= room; };
    let lines = [text], fs = 16;
    if (!fit(lines, fs)) { const sp = [...text.matchAll(/ /g)].map(m => m.index); if (sp.length) { const i = sp.reduce((a, b) => Math.abs(b - text.length / 2) < Math.abs(a - text.length / 2) ? b : a); lines = [text.slice(0, i), text.slice(i + 1)]; fs = 15; } }
    while (fs > 9 && !fit(lines, fs)) fs--; fit(lines, fs);
    const tw = Math.min(room, Math.max(...lines.map(l => tx.measureText(l).width))), total = tw + (chip ? 24 : 0), pw = Math.min(TW, total + 36), x0 = TW / 2 - total / 2;
    tx.fillStyle = 'rgba(16,17,22,.94)'; rr(tx, TW / 2 - pw / 2, 0, pw, TH, lines.length > 1 ? 12 : TH / 2); tx.fill();
    if (chip) { tx.fillStyle = chip === 'rainbow' ? rainbow(tx, x0, x0 + 16) : chip; tx.beginPath(); tx.arc(x0 + 8, TH / 2, 8, 0, 7); tx.fill(); }
    tx.fillStyle = T.text; tx.textAlign = 'left'; lines.forEach((l, i) => tx.fillText(l, x0 + (chip ? 24 : 0), TH / 2 + 1 + (i - (lines.length - 1) / 2) * (fs + 1), tw));
    tc.hidden = false; redraw(tc); clearTimeout(toastT); toastT = setTimeout(() => { tc.hidden = true; redraw(tc); }, ms); V('toast', text); }

  // ---- the picture that was just taken, small, under its line: seen, and gone by itself. It is in Photos (a press is the game's, so nothing here takes one) ----
  let shotC = null, shotT = 0; function shotSeen(im) { const w = Math.round(132 * u), h = Math.round(w * im.height / im.width), e = Math.max(2, Math.round(2 * u)); if (!shotC) shotC = mk('sys-shot', w, h, 'left:' + Math.round((W - w) / 2) + 'px;top:' + Math.round(46 * u) + 'px;width:' + w + 'px'); const g = shotC.getContext('2d'); g.fillStyle = T.gold || '#ffd23c'; g.fillRect(0, 0, w, h); g.drawImage(im, e, e, w - 2 * e, h - 2 * e); shotC.hidden = false; redraw(shotC); clearTimeout(shotT); shotT = setTimeout(() => { shotC.hidden = true; redraw(shotC); }, 2400); }

  // ---- HOLD START (ultra-run.mjs holdStart): a small pill at the bottom middle while START is held, a ring filling to the
  // second and "Hold for the menu"; holdRing(null) hides it. Drawn only when the share moves on by a step, so it costs little ----
  const RW = 250, RH = 40, hr = mk('sys-hold', Math.round(RW * u), Math.round(RH * u), 'left:' + Math.round(W / 2 - RW * u / 2) + 'px;top:' + Math.round(H - (RH + 14) * u) + 'px;width:' + Math.round(RW * u) + 'px', '3'), hx = hr.getContext('2d'); hx.scale(u, u); let hrStep = -1;
  function holdRing(f) { if (f == null) { if (!hr.hidden) { hr.hidden = true; hrStep = -1; redraw(hr); } return; }
    const step = Math.round(Math.max(0, Math.min(1, f)) * 24); if (step === hrStep && !hr.hidden) return; hrStep = step;
    hx.clearRect(0, 0, RW, RH); hx.fillStyle = 'rgba(16,18,24,.94)'; rr(hx, 0, 0, RW, RH, RH / 2); hx.fill();
    const cx = RH / 2 + 2, cy = RH / 2, r = 12; hx.lineWidth = 4; hx.strokeStyle = 'rgba(255,255,255,.2)'; hx.beginPath(); hx.arc(cx, cy, r, 0, 7); hx.stroke();
    hx.strokeStyle = T.gold || '#ffd23c'; hx.beginPath(); hx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + step / 24 * Math.PI * 2); hx.stroke();
    hx.fillStyle = T.text; hx.font = '700 16px ' + FONT; hx.textBaseline = 'middle'; hx.textAlign = 'left'; hx.fillText(t('sys.hold.home'), cx + r + 12, cy + 1, RW - cx - r - 24);
    if (hr.hidden) { hr.hidden = false; V('hold ring'); } redraw(hr); }

  // ---- the stick lights: the player's mode, kept, and told to the lights service ----
  const sock = X.lights ? dgram.createSocket('udp4') : null; if (sock) { sock.unref(); sock.on('error', () => {}); }
  const batteryMode = () => { const st = bat || {}; return st.plugged ? (st.battery >= 98 ? 'green' : 'heartbeat') : st.battery == null ? 'white' : st.battery <= 15 ? 'red' : st.battery <= 40 ? 'yellow' : 'green'; };
  const lightsMode = () => { const m = SET && SET.get('lights.mode'); if (SET && SET.get('lights.level') === 'off') return 'off'; return LIGHT_MODES.includes(m) ? m : 'auto'; };
  const chipOf = m => m === 'rainbow' ? 'rainbow' : m === 'battery' ? LIGHT_RGB[batteryMode()] || '#4be38a' : LIGHT_RGB[m] || null;
  let lightsTold = '';
  const tellLights = () => { if (!X.lights) return; const m = lightsMode();
    if (m !== lightsTold) { lightsTold = m; if (onDevice || process.env.ULTRA_LIGHTS_FILE) try { const f = process.env.ULTRA_LIGHTS_FILE || X.lights.file; writeFileSync(f + '.new', m + '\n'); renameSync(f + '.new', f); } catch (e) { V('lights file', e.message); } }
    if (m !== 'auto' && sock) sock.send(m === 'battery' ? batteryMode() : m, +(process.env.ULTRA_LIGHTS_PORT || X.lights.port), '127.0.0.1'); };
  function setLights(m, quiet = false) { if (!X.lights || !LIGHT_MODES.includes(m)) return false; if (SET) { SET.set('lights.level', m === 'off' ? 'off' : 'on'); if (m !== 'off') SET.set('lights.mode', m); }   /* (Off is one thing, from the button or from Settings: the light that was chosen is kept for when they go on again) */
    host.lightsLocked = m !== 'auto'; tellLights(); if (!quiet) toast(t('sys.toast.lights', {name: LIGHT_NAMES[m]}), chipOf(m)); log('lights', m); return true; }
  const stepLights = (d = 1, quiet = false) => setLights(LIGHT_MODES[(LIGHT_MODES.indexOf(lightsMode()) + d + LIGHT_MODES.length) % LIGHT_MODES.length], quiet);
  if (X.lights) { host.lightsLocked = lightsMode() !== 'auto'; tellLights(); setInterval(tellLights, 2000).unref(); }   /* (again every 2 s: the service falls back to its idle mode when nobody speaks) */

  // ---- pictures and recordings of the screen: /games/Screenshots on a console (the card's games partition), state/screenshots elsewhere ----
  const shotDir = () => process.env.ULTRA_SHOTS || (onDevice && existsSync('/games') ? '/games/Screenshots' : path.join(host.HERE, 'state', 'screenshots'));
  const shotName = ext => { const d = new Date(), p = n => String(n).padStart(2, '0'); return (host.game || 'screen') + '-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + ext; };
  let shotAt = 0;
  function screenshot() { const now = performance.now(); if (now - shotAt < 1200 || !host.savePng || !host.gl()) return null; shotAt = now;
    const dir = shotDir(), f = path.join(dir, shotName('.png'));
    try { mkdirSync(dir, {recursive: true}); const was = tc.hidden; tc.hidden = true; if (shotC) shotC.hidden = true; const im = host.savePng(f); tc.hidden = was; toast(t('sys.toast.shotSaved'), null, 2400); if (im) shotSeen(im); play('go'); return f; } catch (e) { log('screenshot failed', e.message); toast(t('sys.toast.shotFailed')); return null; } }
  // a recording: the profile's record command (ffmpeg reading the screen itself through kmsgrab, so the game pays no readPixels)
  // with the file name added; stopped by "q" on its input so the file is closed properly. A red dot sits top left while it runs.
  const rec = {p: null, f: null, at: 0}, rdot = mk('sys-rec', Math.round(22 * u), Math.round(22 * u), 'left:' + Math.round(6 * u) + 'px;top:' + Math.round(6 * u) + 'px;width:' + Math.round(22 * u) + 'px', '3');
  { const g = rdot.getContext('2d'); g.fillStyle = '#ff3b3b'; g.beginPath(); g.arc(rdot.width / 2, rdot.height / 2, rdot.width * .36, 0, 7); g.fill(); }
  const recShown = on => { rdot.hidden = !on; redraw(rdot); };
  function recordStop(why = '') { if (!rec.p) return null; const p = rec.p, f = rec.f; rec.p = null; recShown(false); try { p.stdin.end('q'); } catch {} setTimeout(() => { try { p.kill('SIGINT'); } catch {} }, 3000).unref();
    if (!why) { toast(t('sys.toast.recSaved')); play('go'); } log('recording stopped', f, why); return f; }
  function recordStart() { const cmd = (process.env.ULTRA_RECORD ? JSON.parse(process.env.ULTRA_RECORD) : X.record); if (!cmd || rec.p || going) return null;
    if (!onDevice && !process.env.ULTRA_RECORD) { toast(t('sys.toast.recConsole')); return null; }
    const dir = shotDir(), f = path.join(dir, shotName('.mp4')); try { mkdirSync(dir, {recursive: true}); } catch {}
    let p; try { p = spawn(cmd[0], [...cmd.slice(1), f], {stdio: ['pipe', 'ignore', 'pipe']}); } catch (e) { toast(t('sys.toast.recFailed')); log('record failed', e.message); return null; }
    let err = ''; p.stderr.on('data', b => { err = (err + b).slice(-400); }); p.stdin.on('error', () => {});
    p.on('error', e => { log('record failed', e.message); }); p.on('exit', c => { if (rec.p === p) { rec.p = null; recShown(false); toast(t('sys.toast.recStopped'), T.bad); log('recording ended by itself', c, err.trim()); } });
    rec.p = p; rec.f = f; rec.at = performance.now(); recShown(true); toast(t('sys.toast.recording'), '#ff3b3b', 2600); log('recording', f); return f; }
  const recordToggle = () => rec.p ? recordStop() : recordStart();
  host.onFinish.push(() => recordStop('quit'));

  // ---- THE FULL SCREENS (16 Dec 2026), in the power-on film's own pictures:
  // splash/splash-720x720.png is the film's last picture (the handheld over r36sgames.com, also the menu's first picture) and
  // splash/off-720x720.png the power-off picture the system's r36-splash shows last (the same handheld, the sun gone down).
  //   off    the screen eases into the handheld, "Shutting down" comes up under the word, the sun goes down and the word with it; the
  //          last picture here is exactly the off picture, so r36-splash's own copy of it (then its fade to dark) shows no change at all
  //   empty  the battery picture in red, "Battery empty", what happens and what to do, then the same way down to the off picture
  // On a screen of another shape the square picture sits in the middle on the film's own edge colour.
  const full = mk('sys-full', W, H, 'left:0px;top:0px;width:' + W + 'px', '70'), fx = full.getContext('2d'); let going = null, goT = 0;
  const NIGHT = '#0b0b18', PIC = {rest: null, off: null}, ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t), span = (t, a, b) => ease((t - a) / (b - a));
  try { const ld = host.NC.loadImage;   /* (the copy the runtime has, never loaded again: under a second name, a linked node_modules, the library takes the newer copy's Path2D for the only one and refuses the older one: the logo that stopped a game, 26 Dec) */
    for (const [k, f] of [['rest', 'splash-720x720.png'], ['off', 'off-720x720.png']]) { const p = path.join(host.HERE, 'splash', f); if (existsSync(p)) ld(readFileSync(p)).then(i => { PIC[k] = i; }, () => {}); } } catch {}
  const S0 = Math.min(W, H), PX = (W - S0) / 2, PY = (H - S0) / 2, q = S0 / 720;   /* (the square picture's place and scale) */
  const pic = (img, a) => { if (!img || a <= 0) return; fx.globalAlpha = a; fx.drawImage(img, PX, PY, S0, S0); fx.globalAlpha = 1; };
  // the battery as every system screen draws it (the charging picture's design): lav outline, the sunset or a colour filling it, a bolt
  function batteryArt(c, cx, cy, bw, pct, fillCol = null, bolt = false) { const bh = bw * .474, r = bh * .22, lw = Math.max(2, bw * .033), x0 = cx - bw / 2 - bw * .03, y0 = cy - bh / 2;
    c.strokeStyle = T.lav; c.lineWidth = lw; rr(c, x0, y0, bw, bh, r); c.stroke(); c.fillStyle = T.lav; rr(c, x0 + bw + lw * .9, cy - bh * .19, lw * 1.8, bh * .38, lw * .6); c.fill();
    const g0 = lw * 2.1, iw = bw - 2 * g0, ih = bh - 2 * g0, fw = Math.max(0, Math.min(1, pct / 100)) * iw;
    if (fw > 0) { if (fillCol) c.fillStyle = fillCol; else { const g = c.createLinearGradient(x0 + g0, 0, x0 + g0 + iw, 0); T.sunset.forEach((k, i) => g.addColorStop(i / 2, k)); c.fillStyle = g; }
      rr(c, x0 + g0, y0 + g0, Math.max(fw, ih * .5), ih, Math.min(ih * .22, fw / 2)); c.fill(); }
    if (bolt) { const s = bh * .36, bx = x0 + bw / 2; c.beginPath(); [[.12, -.95], [-.55, .14], [-.06, .14], [-.16, .95], [.55, -.16], [.06, -.16]].forEach(([u, v], i) => c[i ? 'lineTo' : 'moveTo'](bx + u * s, cy + v * s)); c.closePath();
      c.fillStyle = T.text; c.fill(); c.strokeStyle = T.ink; c.lineWidth = lw * .5; c.stroke(); } }
  function drawFull() { const tt = performance.now() - going.at, cx = W / 2; fx.clearRect(0, 0, W, H); fx.textAlign = 'center'; fx.textBaseline = 'middle';
    if (going.kind !== 'empty') { const inA = span(tt, 0, 320), down = span(tt, 520, 1350), word = going.up ? 1 - span(tt, going.ms - 400, going.ms - 50) : 1 - span(tt, 1100, 1450);
      fx.globalAlpha = inA; fx.fillStyle = NIGHT; fx.fillRect(0, 0, W, H); fx.globalAlpha = 1;
      pic(PIC.rest, inA * (1 - down)); pic(PIC.off, inA * down);
      if (!PIC.rest) { fx.globalAlpha = inA * (1 - down * .6); drawMark(fx, cx, PY + 300 * q, 70 * q, false); fx.globalAlpha = 1; }
      fx.globalAlpha = Math.min(span(tt, 160, 520), word); fx.fillStyle = T.lav; fx.font = '700 ' + Math.max(22, Math.round(26 * q)) + 'px ' + FONT; fx.fillText(t(going.kind === 'restart' ? 'up.s.restarting' : 'Shutting down'), cx, PY + (going.up ? 616 : 640) * q); if (going.up) { fx.font = '400 ' + Math.max(19, Math.round(22 * q)) + 'px ' + FONT; fx.fillText(t('up.s.dark'), cx, PY + 660 * q); } fx.globalAlpha = 1; }
    else { const inA = span(tt, 0, 300), down = span(tt, going.ms - 700, going.ms), cy = PY + 300 * q;
      fx.globalAlpha = inA; fx.fillStyle = NIGHT; fx.fillRect(0, 0, W, H); fx.globalAlpha = inA * (1 - down);
      const glow = fx.createRadialGradient(cx, cy, 10 * q, cx, cy, 300 * q); glow.addColorStop(0, 'rgba(255,90,106,.20)'); glow.addColorStop(1, 'rgba(255,90,106,0)'); fx.fillStyle = glow; fx.fillRect(0, 0, W, H);
      batteryArt(fx, cx, cy, 270 * q, 4, T.bad);
      fx.fillStyle = T.text; fx.font = '700 ' + Math.round(40 * q) + 'px ' + FONT; fx.fillText(t('Battery empty'), cx, PY + 452 * q);
      fx.fillStyle = T.muted; fx.font = Math.round(24 * q) + 'px ' + FONT; if (going.saved) fx.fillText(t('Your games are saved.'), cx, PY + 512 * q); fx.fillText(t('Plug in to play again.'), cx, PY + 548 * q);
      fx.globalAlpha = 1; pic(PIC.off, inA * down); }
    redraw(full); }
  // AN UPDATE GOING ON, over the whole screen (25 Dec 2026): the console's little screen fills with light as the work goes on, the bar under it moves with it, one line says what is happening (kit/shell/progress-look.mjs whole).
  // o: {pct, line, sub, grey} as whoever does the work says it, called again when it has moved; no number, no bar. done: called once it is at 100 and the buttons have lit up (lit: at that moment, for the sound)
  let updT = 0, UPS = null; const calmly = () => { try { return G.ultraSettings.get('access.motion') === false; } catch { return false; } };
  function updating(on, o = {}) { if (!on) { UPS = null; clearInterval(updT); updT = 0; if (going && going.kind === 'update') { going = null; full.hidden = true; redraw(full); } return; }
    if (going && going.kind !== 'update') return; if (!going) { going = {kind: 'update'}; UPS = {f: moveTo({calm: calmly()}), was: '', lit: 0}; full.hidden = false; log('updating screen'); } UPS.o = o; UPS.at = performance.now(); UPS.f.to(o.pct); updDraw(); if (!updT) { updT = setInterval(updDraw, 50); updT.unref && updT.unref(); } }
  function updDraw() { if (!UPS) return; const o = UPS.o, at = performance.now(), p = UPS.f.at(at), slow = calmly(); if (o.done && !UPS.lit && UPS.f.still && p === 100) { UPS.lit = at; if (o.lit) o.lit(); } const age = UPS.lit ? at - UPS.lit : 0, lights = UPS.lit && !slow ? Math.max(0, 1 - age / 900) : 0;
    const k = JSON.stringify([p == null ? '' : Math.round(p * 4) / 4, o.line, o.sub, o.grey, Math.round(lights * 15)]); if (k !== UPS.was) { UPS.was = k; if (!UPS.still) { UPS.still = document.createElement('canvas'); UPS.still.width = W; UPS.still.height = H; wholeStill(UPS.still.getContext('2d'), W, H); } fx.globalAlpha = 1; fx.drawImage(UPS.still, 0, 0); whole(fx, W, H, p, {line: o.line, sub: o.sub, grey: o.grey, lights}); redraw(full); }   /* (nothing moved: nothing is drawn) */
    if (UPS.lit && age > (slow ? 500 : 1200)) { updating(false); o.done(); } else if (!UPS.lit && at - UPS.at > 300e3 && !o.stay) updating(false); }
  function powerScreen(kind, quiet = false) { if (going && going.kind !== 'update') return; if (going) { UPS = null; clearInterval(updT); updT = 0; }   /* (power held switches it off from any screen, an update's too: what is written so far waits in the spare place) */ const up = kind === 'restart' && !quiet && waiting !== null /* (into a new system: the sentence about the dark needs time to be read) */, ms = kind === 'empty' || up ? 4200 : 1500, MED = G.ultraMedia, film = () => !!(MED && MED.movieOn && MED.movieOn()); const lightBack = () => { if (SET && SET.isDark && SET.isDark()) SET.wake(); }; if (!quiet) lightBack();   /* (the light is put back: it is what the next start finds. quiet: nobody is there, so only at the very end, and no sound) */ if (film()) MED.movieCmd(['quit']);   /* (its place is kept, and the screen is ours again) */
    going = {kind, ms, up, at: performance.now()}; try { if (host.bye) host.bye(); going.saved = !host.saveNow || host.saveNow() !== false; } catch (e) { log('save', e.message); }   /* (24 Dec: the saves are on the card before the words say so) */ recordStop('power'); closeCard(true); if (SET && SET.isOpen()) SET.close(); full.hidden = false; if (!quiet) play('close'); drawFull(); goT = setInterval(drawFull, 33);
    if (host.sound && host.sound.pause) setTimeout(() => host.sound.pause(true), 400);
    log('power', kind); SET && SET.flush && SET.flush();
    const t0 = performance.now(), wait = f => { const late = performance.now() - t0 - ms; if ((host.stillSaving && host.stillSaving() || film()) && late < 10000) return void setTimeout(wait, 50, f); if (late > 200) log('power: saved after ' + Math.round(late) + ' ms'); try { if (host.saveNow) host.saveNow(); } catch {} f(); };   /* (what a game is still writing is finished first, as when it is left: ultra-run.mjs quit) */
    setTimeout(wait, ms, () => { clearInterval(goT); drawFull(); if (quiet) lightBack(); const cmd = kind === 'restart' ? X.power.restart || [X.power.off[0], RESTART] : X.power.off; SET && SET.flush && SET.flush();
      if (onDevice && !process.env.ULTRA_POWER_DRY) execFile(cmd[0], cmd.slice(1), e => { if (e) { log('power command failed', e.message); if (host.stay) host.stay(); going = null; full.hidden = true; redraw(full); toast(t('sys.toast.powerFailed')); OFF.failed(); } });
      else { log('power (not on a device): would run', cmd.join(' ')); if (!ARG.holdpower) setTimeout(() => { if (host.stay) host.stay(); going = null; full.hidden = true; redraw(full); if (host.sound && host.sound.pause) host.sound.pause(false); OFF.failed(); }, 1500); } }); }
  // ---- the battery card: one small card under the status bar, in the sheets' colours, with the battery picture and the exact percent.
  // Charging (the charger went in: the sunset fills it, a bolt), Fully charged, and the low battery warnings in red with what to do. ----
  const BW = 360, BH = 96, bc = mk('sys-battery', Math.round(BW * u), Math.round(BH * u), 'top:' + Math.round(62 * u) + 'px;width:' + Math.round(BW * u) + 'px'), bx = bc.getContext('2d'); bx.scale(u, u); let bcT = 0;
  const heldSay = pct => t(pct > 81 ? 'bat.over80' : 'bat.charged80');   // (98 % and "stops at 80 %" cannot both be how it stands: above it, it does not charge at all)
  function batteryCard(kind, pct, ms = 2600, sub = '') { const low = kind === 'low' || kind === 'now', weak = kind === 'weak';
    bx.clearRect(0, 0, BW, BH); bx.fillStyle = T.sheet; rr(bx, 0, 0, BW, BH, 22); bx.fill(); bx.strokeStyle = low ? 'rgba(255,90,106,.55)' : weak ? 'rgba(255,154,90,.6)' : T.line; bx.lineWidth = 2; bx.stroke();
    if (!low && !weak) { bx.save(); rr(bx, 0, 0, BW, BH, 22); bx.clip(); sunsetLine(bx, 0, 0, BW, 3); bx.restore(); }
    batteryArt(bx, 70, BH / 2, 84, pct, low ? (kind === 'now' ? T.bad : T.orange) : weak ? T.orange : kind === 'full' || kind === 'held' ? T.good : null, kind === 'charging' || weak);
    bx.textAlign = 'left'; bx.textBaseline = 'middle'; bx.fillStyle = T.text; bx.font = '700 30px ' + FONT; bx.fillText(pct + '%', 134, 36);
    bx.fillStyle = low ? '#ffb4bc' : weak ? '#ffc9a6' : T.muted; bx.font = '21px ' + FONT; bx.fillText(sub || {charging: t('Charging'), full: t('Fully charged'), held: heldSay(pct), weak: t('bat.weak'), low: t('Low battery: plug in soon'), now: t('Plug in now')}[kind], 134, 70, BW - 150);
    bc.hidden = false; redraw(bc); clearTimeout(bcT); bcT = setTimeout(() => { bc.hidden = true; redraw(bc); }, ms); log('battery card', kind, pct); }
  // ---- what the status bar and the warnings read, from the kernel (the game server's /status where there is none) ----
  const PS = process.env.ULTRA_POWER_SUPPLY || '/sys/class/power_supply', TZ = process.env.ULTRA_THERMAL || '/sys/class/thermal';
  const rd = f => { try { return readFileSync(f, 'utf8').trim(); } catch { return null; } };
  // the console's own temperature only: a sim or a build computer never reads its host's (16 Dec: the sim said "Console is hot (78 C)" from the build computer)
  const realConsole = !!process.env.ULTRA_THERMAL || (!ARG.offscreen && (existsSync('/etc/r36/device.json') || existsSync(PS + '/battery')));
  // (what the status bar shows of it: whole degrees, changed only when it has moved by a full one, or crossed the point where the guard below steps in. No read of its own: it sees each one the guard takes)
  let warmth = null; const seeHeat = v => { const n = v == null ? null : Math.round(v); if (n === warmth || (n != null && warmth != null && Math.abs(v - warmth) < 1 && (n >= X.hot) === (warmth >= X.hot))) return; warmth = n; setTimeout(statusChanged, 0); };
  function tempNow() { if (!realConsole) return null; let t = null; try { for (const z of readdirSync(TZ)) if (z.startsWith('thermal_zone')) { const raw = rd(TZ + '/' + z + '/temp'); if (raw && Number.isFinite(+raw)) t = Math.max(t ?? -1e9, +raw / 1000); } } catch {}
    seeHeat(t); /* (the sensors' own reading only: none, none shown) */ if (t == null) { const st = host.status() || {}; t = st.temp ?? null; } return t == null ? null : Math.round(t); }
  // A COMPUTER ON THE CABLE OR THE HOME WI-FI: the OS's app link (link.mjs) keeps /run/r36-link/state.json {up, trusted, name, transport}
  // (transport cable|wifi since 17 Dec: on Wi-Fi the computer has a little wave beside it, and the toast says over Wi-Fi)
  // (no file, or up false: no icon). The header shows a little computer, an outline while it is not trusted, filled once it is; when
  // it comes up or becomes trusted, a toast says who: "Connected to NAME", or "A computer is connected" when the link has no name yet.
  const LINKF = process.env.ULTRA_LINK_STATE || path.join(process.env.R36_LINK_RUN || '/run/r36-link', 'state.json');
  // GAMES ARRIVING (18 Dec): <state>/_incoming.json, from a computer (link.mjs) or the account (ultra_mygames.mjs); looked at once a second
  const INCROOT = process.env.ULTRA_INCOMING_DIR || process.env.ULTRA_STATE_ROOT || path.join(host.HERE || '.', 'state');
  const arriving = () => readIncoming(INCROOT) || readReady();   /* (games on their way come first; else how far the first start's own work is) */
  let syncSig = JSON.stringify(arriving());
  follow(); every('clock', () => { if (follow()) try { globalThis.ultraStatusChanged?.(); } catch {} }, 5000);   /* (the zone may be chosen in another program, or by a computer: this clock goes with the system's) */
  every('coming', () => { const s = JSON.stringify(arriving()); if (s === syncSig) return; syncSig = s; try { globalThis.ultraStatusChanged?.(); } catch {} }, 1000);
  // (18 Dec) no Wi-Fi of its own, the internet through the Ultra on the cable (the OS's usb-drive.sh writes /run/r36-internet-via): "Connected through Ultra"
  const viaRead = () => { const v = rd(process.env.R36_INTERNET_VIA || '/run/r36-internet-via'); return v ? {up: true, trusted: false, via: String(v).split('\n')[0].replace(/[\x00-\x1f]/g, '').slice(0, 30) || 'Ultra'} : null; };   // i18n-ok (device name)
  const linkRead = () => { try { const j = JSON.parse(readFileSync(LINKF, 'utf8')); return j && j.up ? {up: true, trusted: !!j.trusted, name: j.name ? String(j.name).replace(/[\x00-\x1f]/g, '').slice(0, 40) : '', wifi: j.transport === 'wifi'} : viaRead(); } catch { return viaRead(); } };
  let link = linkRead(), linkSig = JSON.stringify(link);
  const linkSay = () => link ? (link.via ? t('Connected through ') + link.via : link.name ? t(link.wifi ? 'sys.link.namedWifi' : 'sys.link.named', {name: link.name}) : t('sys.link.anon')) : '';
  // (0.3.7) THE DESKTOP APP'S UPDATE over the link (the OS's ota-link.mjs writes RUN/update.json): "Updating, don't switch off" on the
  // whole screen from the app's first call (receiving, checking, writing, restarting: the desktop src/ota.rs stages); failed takes it away
  const UPDF = path.join(path.dirname(LINKF), 'update.json'); let linkUpd = '';
  // "ready" (27 Dec 2026): the spare side is written and only the restart is left. The whole screen is given back, and the menu counts down and restarts (ultra_restart_count.mjs; games/_home/home.mjs draws it). This only says that it waits:
  // the file is not rewritten while it waits, so its age says nothing
  let waiting = null; const RUNL = path.dirname(path.dirname(UPDF)), updateWaits = () => waiting !== null ? {version: waiting, off: isOff(RUNL)} : null;
  // what keeps the countdown back, or '': the menu itself, awake, nothing over it, nothing under way. over: Settings lies on the menu as one of its pages, and that holds nothing back (29 Dec 2026)
  // Games being MADE READY after an update (readReady, the OS's shader-warm.sh) hold nothing back: that job pauses for heat and presses and can take hours, and nothing on the screen says so (29 Dec 2026: an Ultra with a new system ready stood three minutes in its menu without a word). A restart ends it safely: a game it was busy with begins again, those it had done stay done
  const underWay = () => { const h = busy({G, state: STATE0, run: RUNL}); if (h === 'drive') askDrive(RUNL); return h; };   // (asked only while an update waits)
  const updateMay = (asked = false, over = false) => systemHolds({parked: () => host.parked, home: () => cfg.home, going: () => going, card: () => open, question: () => api.asked(), dark: () => SET && SET.isDark && SET.isDark(), settings: () => SET && SET.isOpen && SET.isOpen(),
    keyboard: () => host.keyboardOpen && host.keyboardOpen(), power: () => OFF.warning(), arriving: () => readIncoming(INCROOT), busy: () => underWay()}, asked, over);
  // the screen is dark and nobody is there: may it go into the waiting version now, without a countdown (on the charger only)
  const enoughNow = () => { const i = BAT.info(); return i ? enoughFor(i) : !BAT.waiting() && enoughFor(bat && {plugged: bat.plugged, pct: bat.battery}); };   // (a console whose number is not known yet waits; a device without a battery has enough)
  const updateAsleep = () => cfg.home && !host.parked && !going && !open && quietMay({dark: SET && SET.isDark && SET.isDark(), enough: enoughNow(), song: !!nowPlaying(), why: OFF.warning() || readIncoming(INCROOT) || underWay()});
  every('update', () => { let ph = '', far = {}; try { const j = far = JSON.parse(readFileSync(UPDF, 'utf8')); ph = j.stage === 'ready' || Date.now() - (j.at || 0) < 120e3 ? j.stage : ''; } catch {}
    if ((ph === 'ready') !== (waiting !== null)) { waiting = ph === 'ready' ? String(far.version || '') : null; log('update over the link: ' + (waiting !== null ? waiting + ' waits for the restart' : 'none waits')); }   // i18n-ok
    const on = ['receiving', 'checking', 'writing', 'restarting'].includes(ph), part = on && far.total > 0 ? Math.min(1, far.done / far.total) : 0, pct = {receiving: 20 * part, checking: 20, writing: 20 + 40 * part}[ph] ?? 60, key = on ? ph + Math.round(pct * 2) : ''; if (key === linkUpd) return; const was = linkUpd; linkUpd = key;   // (the same scale as an update over Wi-Fi: this side ends at 60, the new side's start picture goes on from there)
    try { if (on) updating(true, {pct, line: t('up.full'), sub: t('up.s.dark')}); else if (was) updating(false); } catch {} }, 1000);
  every('cable', () => { const n = linkRead(), s = JSON.stringify(n); if (s === linkSig) return; const was = link; link = n; linkSig = s;
    if (n && (!was || n.trusted !== was.trusted || (n.trusted && n.wifi !== was.wifi))) try { toast(linkSay()); } catch {}
    if (n && (!was || was.wifi) && dcPortHint(host.device && host.device.id, n, bat && bat.plugged)) setTimeout(() => { try { toast(t('bat.r36sDcPort'), null, 4000); } catch {} }, 2600).unref();   /* (0.3.7: after the link toast) */
    for (const f of [G.ultraStatusChanged, G.ultraSystemRedraw]) if (typeof f === 'function') try { f(); } catch {} }, 1500);
  const externalNow = () => { const m = rd('/proc/mounts') || ''; return / \/media\/external /.test(m); };   /* (the TF2 card, mounted by the library service) */
  const nowPlaying = () => { const s = rd(process.env.ULTRA_NOW_PLAYING || '/run/ultra-now-playing'); return s ? s.split('\n')[0].slice(0, 120) : ''; };   /* (one line the Media app writes while music plays, removed when it stops) */
  // THE BATTERY (ultra_battery.mjs, 0.3.6.2): read every 2 s off the frame thread. The header icon, the toasts (Charging, Charger too
  // weak, Unplugged), the warnings at the player's level and at 5 % (each once a discharge), the power off at the profile's floor
  // (8 readings in a row, 16 s, never one stray reading) and Settings > Battery all come from it. A program with no battery in sysfs
  // (a sim, a PC) shows the game server's /status as before.
  const binfo = i => i && {real: true, battery: i.pct, plugged: i.plugged, full: i.state === 'full' || i.state === 'held', state: i.state, level: i.level};
  const statusFallback = () => { const st = host.status() || {}; return st.battery != null ? {battery: st.battery, plugged: !!st.plugged, full: false, state: st.plugged ? 'charging' : 'discharging', level: st.battery <= 5 ? 'critical' : st.battery <= 15 ? 'low' : 'ok'} : null; };
  const etaWords = i => { const p = spanParts(i && i.eta != null && i.toward === 'full' && i.eta >= 60 ? Math.round(i.eta / 60) * 60 : i && i.eta);   /* (to full: whole hours, no better is known) */
     return !p ? '' : p.k === 'lt1' ? t('bat.lt1') : p.k === 'm' ? t('bat.m', {m: p.m}) : p.m ? t('bat.hm', {h: p.h, m: p.m}) : t('bat.h', {h: p.h}); };
  let lowRuns = 0, spark = 0, barAt = 0;   /* (barAt: when a status bar was last drawn) */
  const statusChanged = () => { for (const f of [G.ultraStatusChanged, G.ultraSystemRedraw]) if (typeof f === 'function') try { f(); } catch {} if (open) draw(); };
  // the charging bolt breathes (a slow 2.4 s pulse in 12 steps) only while it is charging AND a status bar is on screen: the home
  // menu, Settings, the store or the home card. Never in play: a game's frame is never asked for anything.
  const sparkle = () => { const want = bat && bat.state === 'charging' && (isShell || open) && !going && Date.now() - barAt < 1500; if (want && !spark) { spark = setInterval(() => { if (!(bat && bat.state === 'charging' && (isShell || open) && Date.now() - barAt < 1500)) { clearInterval(spark); spark = 0; return; } statusChanged(); }, 200); spark.unref && spark.unref(); } };
  // (the board's critical voltage: /etc/r36/device.json power.critical_mv, the number r36-keys.py switches off at)
  let CRITMV; try { CRITMV = +JSON.parse(readFileSync(process.env.ULTRA_PANEL_FILE || '/etc/r36/device.json', 'utf8')).power.critical_mv || undefined; } catch {}
  const BAT = startBattery({root: PS, chargeFile: process.env.ULTRA_CHARGE_STATE || '/run/r36-charge.json', every: +process.env.ULTRA_BATTERY_MS || 2000,
    smart: () => !(SET && SET.get('power.smartCharge') === false), warnAt: () => { const v = SET ? SET.get('power.lowWarn') : 15; return v == null ? 15 : v; },
    onChange: (i, ev) => { const was = bat; bat = binfo(i); V('battery', i.pct, i.state, i.level, ev.join(','));
      if (!going) for (const e of ev) {
        if (e === 'plugged') { if (SET && SET.isDark && SET.isDark()) SET.wake();   /* (the lights are off: the screen is what says it charges) */
          batteryCard('charging', i.pct, 2600, i.state === 'held' ? heldSay(i.pct) : ''); play('go'); log('battery: plugged in', i.pct); }
        else if (e === 'weak') { batteryCard('weak', i.pct, 4500, t('bat.weak')); play('edge'); log('battery: charger too weak', i.pct, i.uA); }
        else if (e === 'unplugged') { if (bc && !bc.hidden) { bc.hidden = true; redraw(bc); } const w = etaWords(i); toast(w ? t('bat.unpluggedLeft', {t: w}) : t('bat.unplugged'), null, 1800); log('battery: unplugged', i.pct); }
        else if (e === 'full') { batteryCard(i.state === 'held' ? 'held' : 'full', i.pct); log('battery: full', i.pct, i.state); }
        else if (e === 'low' || e === 'critical') { batteryCard(e === 'critical' ? 'now' : 'low', i.pct, 5000); play('edge'); log('low battery warning', i.pct); } }
      if (!was || was.battery !== bat.battery || was.plugged !== bat.plugged || was.state !== bat.state) statusChanged(); sparkle(); },
    onSample: i => { if (going && going.kind !== 'update' || !i) return; if (atEmpty(i, X.criticalBattery, CRITMV)) { if (++lowRuns >= 8) powerScreen('empty'); } else lowRuns = 0; }}   /* (0.3.7: 2 % AND under 3.6 V, as the OS backstop: ultra_battery.mjs atEmpty) */);
  // (24 Dec 2026: only for a console whose battery the reader cannot read. Never while the first look is waited for, and never again once the reader has a number: it showed the chip's own first number)
  BAT.ready.then(() => { const fall = () => { if (BAT.info() || BAT.waiting()) return; const n = statusFallback(); if (JSON.stringify(n) !== JSON.stringify(bat)) { bat = n; statusChanged(); } }; if (!BAT.info()) { fall(); setInterval(fall, 5000).unref(); } });
  const heat = {hot: false, saved: []};
  // too hot: say so once and cap every CPU policy at the fastest step under 70 % of its top until it has cooled 7 degrees
  function throttle(on) {
    // The power planner must own the cap as well as the normal clocks. Keep the
    // direct guard for a host without a planner.
    if (host.power?.setHot) { host.power.setHot(on); return; }
    if (!onDevice) { log('heat (not on a device): would ' + (on ? 'cap' : 'free') + ' the CPU'); return; } const base = '/sys/devices/system/cpu/cpufreq';
    try { if (on) { heat.saved = []; for (const p of readdirSync(base)) { if (!p.startsWith('policy')) continue; const d = base + '/' + p, f = (rd(d + '/scaling_available_frequencies') || '').split(/\s+/).map(Number).filter(Boolean).sort((a, b) => a - b);
          if (!f.length) continue; const top = f[f.length - 1], cap = f.filter(v => v <= top * .7).pop() || f[0]; heat.saved.push([d, rd(d + '/scaling_max_freq')]); writeFileSync(d + '/scaling_max_freq', String(cap)); log('heat: cap', p, cap); } }
      else { for (const [d, v] of heat.saved) if (v) writeFileSync(d + '/scaling_max_freq', v); heat.saved = []; log('heat: cap off'); } } catch (e) { log('heat cap failed', e.message); } }
  host.onFinish.push(() => { if (heat.hot && !host.power?.setHot) throttle(false); });
  tempNow();   /* (once as it starts, so the status bar has the heat in its first picture; then the guard's own look every 5 s) */
  every('heat', () => { if (going) return; const deg = tempNow(); if (deg != null && X.hot) { if (!heat.hot && deg >= X.hot) { heat.hot = true; throttle(true); toast(t('sys.toast.hot', {n: deg}), T.gold, 4000); }
      else if ((heat.hot || host.power?.isHot?.()) && deg <= X.cool) { heat.hot = false; throttle(false); toast(t('sys.toast.cool'), '#4be38a'); } } }, 5000);

  // ---- the volume and brightness bar: r36-keys.py writes the level a button just set to /run/ultra-level ("volume 62"); shown 1.5 s ----
  { const LF = process.env.ULTRA_LEVEL_FILE || '/run/ultra-level', LW = 380, LH = 64, lc = mk('sys-levels', Math.round(LW * u), Math.round(LH * u), 'top:' + Math.round(66 * u) + 'px;width:' + Math.round(LW * u) + 'px'), lx = lc.getContext('2d'); lx.scale(u, u);
    let seen = 0, hideAt = 0;
    const show = (kind, v) => { lx.clearRect(0, 0, LW, LH); lx.fillStyle = T.sheet; rr(lx, 0, 0, LW, LH, 16); lx.fill(); lx.strokeStyle = T.line; lx.lineWidth = 2; lx.stroke(); lx.textBaseline = 'middle';
      lx.fillStyle = T.text; lx.font = '700 18px ' + FONT; lx.textAlign = 'left'; lx.fillText(kind === 'brightness' ? t('sys.brightness') : v === 0 ? t('sys.soundOff') : t('sys.volume'), 18, LH / 2);
      const bx = 140, bw = LW - bx - 70; lx.fillStyle = 'rgba(255,255,255,.16)'; rr(lx, bx, LH / 2 - 5, bw, 10, 5); lx.fill();
      if (v > 0) { lx.fillStyle = T.gold; rr(lx, bx, LH / 2 - 5, Math.max(10, bw * v / 100), 10, 5); lx.fill(); }
      lx.fillStyle = T.muted; lx.font = '700 16px ' + FONT; lx.textAlign = 'right'; lx.fillText(v + '%', LW - 16, LH / 2); lc.hidden = false; hideAt = Date.now() + 1500; redraw(lc); };
    if (!ARG.offscreen || process.env.ULTRA_LEVEL_FILE) setInterval(() => {
      try { const m = statSync(LF).mtimeMs; if (m !== seen) { const first = !seen; seen = m; const [k, v] = (rd(LF) || '').split(/\s+/); if (!first && /^(volume|brightness)$/.test(k) && v !== undefined) show(k, Math.max(0, Math.min(100, Math.round(+v)))); } } catch {}
      if (!lc.hidden && Date.now() > hideAt) { lc.hidden = true; redraw(lc); } }, 100).unref(); }

  // ---- the header's battery (0.3.6.2): outline in the text colour (red when very low); the fill green while plugged in, orange at
  // 15 % and under, red at 5 % and under; a bolt while plugged in, breathing (12 steps over 2.4 s) only while it is really charging;
  // orange bolt when the charger is too weak; held at 80 % or full: the bolt still, the fill green ----
  function batteryIcon(c, rx, midY, s, b, col) { const bw = 30 * s, bh = 15 * s, by = midY - bh / 2, crit = !b.plugged && b.level === 'critical', low = !b.plugged && b.level === 'low';
    const line = crit ? T.bad : col; c.strokeStyle = line; c.lineWidth = 1.6 * s; rr(c, rx - bw - 3 * s, by, bw, bh, 4 * s); c.stroke(); c.fillStyle = line; c.fillRect(rx - 2.5 * s, midY - 3 * s, 2.5 * s, 6 * s);
    const weak = b.state === 'weak'; c.fillStyle = b.plugged ? (weak ? T.orange : T.good) : crit ? T.bad : low ? T.orange : col;
    rr(c, rx - bw - 1 * s, by + 2 * s, Math.max(2 * s, (bw - 4 * s) * b.battery / 100), bh - 4 * s, 2 * s); c.fill();
    if (b.plugged) { const bx = rx - bw / 2 - 3 * s, ph = b.state === 'charging' ? (Date.now() % 2400) / 2400 : 0, k = b.state === 'charging' ? .62 + .38 * (.5 + .5 * Math.cos(ph * 2 * Math.PI)) : 1;
      const path2 = () => { c.beginPath(); c.moveTo(bx + 2 * s, by + 2 * s); c.lineTo(bx - 4 * s, midY + 1 * s); c.lineTo(bx, midY + 1 * s); c.lineTo(bx - 2 * s, by + bh - 2 * s); c.lineTo(bx + 4 * s, midY - 1 * s); c.lineTo(bx, midY - 1 * s); c.closePath(); };
      c.save(); c.globalAlpha *= k; path2(); c.fillStyle = '#101116'; c.fill(); c.restore(); } }
  // ---- THE status bar, right aligned at (right, midY), s the scale (1 = a 720-high screen); returns where it ends on the left.
  // Right to left: battery (charging bolt), percent, the heat, Wi-Fi, External storage, the time, the song playing.
  // the heat: a little thermometer as full as it is warm (30 to 90 degrees), then the number. Gold from 70, red where the guard steps in (X.hot). No sensor: nothing
  const WARM = 70, heatCol = (n, col) => n >= X.hot ? T.bad : n >= WARM ? T.gold : col;
  function thermoIcon(c, x0, midY, s, n, col) { const cx = x0 + 4.4 * s, by = midY + 4.2 * s, top = midY - 6.6 * s, a = .62, f = Math.max(0, Math.min(1, (n - 30) / 60)); c.strokeStyle = c.fillStyle = col; c.lineWidth = 1.6 * s; c.beginPath(); c.arc(cx, top + 2.3 * s, 2.3 * s, Math.PI, 0); c.arc(cx, by, 3.9 * s, -Math.PI / 2 + a, Math.PI * 1.5 - a); c.closePath(); c.stroke();
    c.beginPath(); c.arc(cx, by, 2.1 * s, 0, 7); c.fill(); const h = (by - top - 2 * s) * f; c.fillRect(cx - 1 * s, by - h, 2 * s, h); }
  function statusBar(c, right, midY, s = 1, col = T.text, music = true, clock = true) { const b = bat, F = (w, n) => (w ? w + ' ' : '') + Math.round(n * s) + 'px ' + FONT; let rx = right; c.save(); c.textBaseline = 'middle'; boxes = {};
    if (b) { barAt = Date.now(); batteryIcon(c, rx, midY, s, b, col); if (b.state === 'charging' && !spark) setTimeout(sparkle, 0);
      c.font = F('600', 14); c.fillStyle = b.plugged ? col : b.level === 'critical' ? T.bad : b.level === 'low' ? T.orange : col; c.textAlign = 'right'; c.fillText(b.battery + '%', rx - 30 * s - 10 * s, midY + 1 * s); const bw = 30 * s; const bwd = bw + 10 * s + c.measureText(b.battery + '%').width; boxes.bat = {x: rx - bwd - 5 * s, y: midY - 11 * s, w: bwd + 9 * s, h: 20 * s}; rx -= bwd + 14 * s; }
    if (warmth != null) { const w0 = warmth + '\u00b0', hc = heatCol(warmth, col); c.font = F('600', 14); c.textAlign = 'right'; c.fillStyle = hc; c.fillText(w0, rx, midY + 1 * s); const tw = c.measureText(w0).width + 15 * s; thermoIcon(c, rx - tw, midY, s, warmth, hc); boxes.heat = {x: rx - tw - 3 * s, y: midY - 11 * s, w: tw + 6 * s, h: 20 * s}; rx -= tw + 14 * s; }
    const w = WS.st; wifiBox = null; if (w !== 'off') { const n = w === 'connected' ? WS.bars : w === 'connecting' ? 1 + Math.floor(Date.now() / 300) % 4 : 0, x0 = rx - 21 * s;   /* (connecting: the bars fill in turn; failed: dim, a small x) */
      for (let i = 0; i < 4; i++) { const h = (4 + i * 3) * s; c.fillStyle = i < n ? col : 'rgba(243,241,236,.25)'; rr(c, x0 + i * 5.2 * s, midY + 6 * s - h, 3.4 * s, h, 1 * s); c.fill(); }
      if (w === 'failed') { const cx = x0 + 3 * s, cy = midY - 5 * s, r = 3.2 * s; c.strokeStyle = col; c.lineWidth = 1.6 * s; c.lineCap = 'round'; c.beginPath(); c.moveTo(cx - r, cy - r); c.lineTo(cx + r, cy + r); c.moveTo(cx + r, cy - r); c.lineTo(cx - r, cy + r); c.stroke(); }
      boxes.wifi = wifiBox = {x: x0 - 3.5 * s, y: midY - 11 * s, w: 26 * s, h: 20 * s}; rx -= 32 * s; }
    if (coming) { const h = 15 * s, aw = h * .8; arrow(c, rx - aw, midY, h, {col}); boxes.coming = {x: rx - aw - 3 * s, y: midY - 11 * s, w: aw + 6 * s, h: 20 * s}; rx -= aw + 12 * s; }   /* (something is coming: one still arrow. How far it is: on its button and in Downloads) */
    if (link) { const lw = 18 * s, lh = 12 * s, lx = rx - lw, ly = midY - lh / 2 - 2 * s; c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 1.6 * s;   /* (a computer on the cable: outline untrusted, filled trusted) */
      boxes.link = {x: lx - 4 * s, y: midY - 11 * s, w: lw + 8 * s, h: 20 * s}; rr(c, lx, ly, lw, lh, 2 * s); if (link.trusted) c.fill(); else c.stroke(); c.fillRect(lx + lw / 2 - 1 * s, ly + lh, 2 * s, 3 * s); c.fillRect(lx + lw / 2 - 5 * s, ly + lh + 3 * s, 10 * s, 1.6 * s); rx -= lw + 12 * s;
      if (link.wifi) { const wx = lx - 4 * s, wy = midY + 5 * s; c.lineWidth = 1.8 * s; for (const r of [4, 8]) { c.beginPath(); c.arc(wx, wy, r * s, -Math.PI * .8, -Math.PI * .2); c.stroke(); } c.beginPath(); c.arc(wx, wy, 1.4 * s, 0, 7); c.fill(); rx -= 14 * s; } }   /* (over Wi-Fi: a little wave beside the computer) */
    if (externalNow()) { const cw = 11 * s, ch = 14 * s, cy = midY - ch / 2, cx = rx - cw; c.fillStyle = col; c.beginPath(); c.moveTo(cx, cy + 3 * s); c.lineTo(cx + 3 * s, cy); c.lineTo(cx + cw, cy); c.lineTo(cx + cw, cy + ch); c.lineTo(cx, cy + ch); c.closePath(); c.fill(); rx -= cw + 12 * s; }   /* (External storage: a little card) */
    if (clock) { const t = ((d) => (d.getHours() % 12 || 12) + ':' + String(d.getMinutes()).padStart(2, '0'))(new Date())   /* (no Intl: its first call loads ICU, seconds on a cold card; FAST START) */; c.font = F('700', 19); c.fillStyle = '#fff'; c.textAlign = 'right'; c.fillText(t, rx, midY + 1 * s); const tw = c.measureText(t).width; boxes.clock = {x: rx - tw, y: midY - 11 * s, w: tw, h: 20 * s}; rx -= tw + 16 * s; }
    const np = music && nowPlaying(); if (np) { c.font = F('', 14); let s2 = '♪ ' + np; while (s2.length > 4 && c.measureText(s2).width > 220 * s) s2 = s2.slice(0, -2) + '…'; c.fillStyle = '#b9a2ff'; c.fillText(s2, rx, midY + 1 * s); rx -= c.measureText(s2).width + 16 * s; }
    c.restore(); return rx; }

  // ---- Wi-Fi as the header shows it (profile wifi; read from the kernel, no program started) and a pad that turns up while playing ----
  // ---- Wi-Fi as the header shows it (ultra_wifi_state.mjs: off, connecting, connected with bars, failed), looked at every 1.5 s:
  // the kernel first, wpa_cli status only while the link is not up; the header redraws only when the state or the bars change,
  // and about 3 times a second while connecting (the bars fill in turn). --wifistate=off|connecting|connected0-4|failed is a test state.
  const WTEST = testState(ARG.wifistate || process.env.ULTRA_WIFI_STATE), wstep = wifiMachine(), T0 = Date.now();
  let coming = false, WS = WTEST || {st: 'off', bars: 0}, wifiBox = null, boxes = {}, wbusy = false, wsSeen = isShell;   /* (boxes: where the status bar last drew each icon, for the home header's focus ring) */
  const wsChanged = () => { for (const f of [G.ultraStatusChanged, G.ultraSystemRedraw]) if (typeof f === 'function') try { f(); } catch {} };
  const wsSet = n => { if (n.st === WS.st && n.bars === WS.bars) return; WS = n; V('wifi', n.st, n.bars); wsChanged(); };
  // (19 Dec 2026: over a game the icon is only on the pause card, so the radio is looked at when that card opens and while it is up, never in play:
  // one look held the game 3 to 8 ms every 1.5 s on the sim Pi, and with no network joined it started wpa_cli, a fork of the whole game, as often)
  function wifiLook() { if (WTEST || wbusy || !wsSeen) return; if (X.wifi === false) return wsSet({st: 'off', bars: 0}); if (process.env.ULTRA_WIFI_FAKE === '1') return wsSet({st: 'connected', bars: 4});
    // (while the program starts (host.starting: the menu until it is up, a game until its first picture) the look is the kernel's only:
    // wpa_cli and the systemctl dead check are each a fork of this whole program, and since the 0.3.5 icon one ran at every 1.5 s look of
    // the start, on its thread (24 ms each on a PC). Meanwhile a radio that is not up reads as connecting, as it does while booting. 0.3.6)
    const early = !!(host.starting && host.starting());
    wbusy = true; readWifi(early ? {wpaCli: null} : {}, o => { wbusy = false; const ws = G.ultraSettings && G.ultraSettings.wifi;
      wsSet(wstep(o, Date.now(), {dead: !early && !!(ws && ws.dead && o.radio && !o.ip && ws.dead()), booting: onDevice && (Date.now() - T0 < 60000 || os.uptime() < 120)})); }); }
  // (Wi-Fi drops while something online is on: one line, and one when it is back. ultra_netline.mjs)
  const NETLINE = netLine({up: () => X.wifi === false && !process.env.ULTRA_NETLINE_FILE ? null : radioUp(), say: up => { toast(t(up ? 'sys.net.back' : 'sys.net.gone'), null, 3500); log(up ? 'wi-fi connected again' : 'wi-fi disconnected'); }}); G.__ultraNetLine = NETLINE;
  wifiLook(); every('wireless', wifiLook, 1500); setInterval(() => { if (WS.st === 'connecting') wsChanged(); }, 300).unref();
  function wifiNow() { return WS.st === 'off' ? null : {up: WS.st === 'connected', q: [0, 12, 37, 62, 87][WS.bars], st: WS.st, bars: WS.bars}; }
  if (process.env.ULTRA_TEST_RUNTIME) setTimeout(() => toast('Test runtime: ' + process.env.ULTRA_TEST_RUNTIME, T.gold, 2600), 600).unref();   /* (a test card, the OS's test-door.mjs: said on the screen, every time) */   // i18n-ok (developers only)
  const padT0 = performance.now(); if (pad.onReal) pad.onReal(() => { if (performance.now() - padT0 > 4000) { toast(t('sys.toast.pad'), '#4be38a'); play('go'); } });   /* (the built-in pad is there from the start and says nothing) */
  // ---- the console's own picture (profile art: device-art/<art>.png and its button map, tools/experience/make_device_art.py) ----
  // deviceArt(ctx, centre x, top, height, lit names, sticks) draws the console with those buttons ringed; false where the
  // profile has no picture (the caller then shows its plain list). Names: A B X Y UP DOWN LEFT RIGHT SELECT START FN LS RS.
  const ART = {map: null, img: null};
  if (X.art) try { const dir = path.join(host.HERE, 'device-art'); ART.map = JSON.parse(readFileSync(path.join(dir, 'device-art.json'), 'utf8'))[X.art] || null;
    if (ART.map) host.NC.loadImage(readFileSync(path.join(dir, X.art + '.png'))).then(i => { ART.img = i; if (globalThis.ultraSystemRedraw) globalThis.ultraSystemRedraw(); }, e => log('the picture of this console cannot be shown:', String(e && e.message || e).slice(0, 120))); } catch (e) { ART.map = null; log('no picture of this console:', String(e.message).slice(0, 120)); }   // (29 Dec 2026: device-art/ was never packed and nothing said so)
  function deviceArt(x, cx, top, h, lit = [], sticks = null) { if (!ART.map || !ART.img) return false; const w = h * ART.map.w / ART.map.h, x0 = cx - w / 2; x.drawImage(ART.img, x0, top, w, h);
    for (const n of lit) { const p = ART.map.parts[n]; if (!p) continue; const px = x0 + p[0] * h, py = top + p[1] * h, r = p[2] * h; x.fillStyle = 'rgba(167,87,252,.6)'; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); x.strokeStyle = T.gold; x.lineWidth = Math.max(2, h * .007); x.beginPath(); x.arc(px, py, r + h * .006, 0, 7); x.stroke(); }
    if (sticks) for (const [n, ax, ay] of sticks) { const p = ART.map.parts[n]; if (!p) continue; x.fillStyle = T.gold; x.beginPath(); x.arc(x0 + (p[0] + ax * p[2] * .8) * h, top + (p[1] + ay * p[2] * .8) * h, p[2] * h * .38, 0, 7); x.fill(); }
    return true; }
  // ---- the power button (profile powerKey): tap = screen off or on, held one second = powering off ----
  // Found by what it has (KEY_POWER and no pad buttons), read without waiting. It acts only where the system's own handler
  // ignores the key (tools/experience/ultra-experience-install.sh writes that setting), else the system has already acted.
  // sleep to RAM: the sound paused and saves flushed first; writing "mem" returns only once the console wakes, so the game
  // simply carries on. The key press that woke it is not taken as a new tap. Where the kernel cannot suspend: screen off.
  let wokeAt = -1e9;
  // sleep and wake look like one clean blink: the picture fades to dark in 160 ms before the console sleeps, and on waking the screen
  // comes back from dark in 220 ms on the very picture it left (nothing redrawn, no flash of anything else)
  const veil = mk('sys-veil', W, H, 'left:0px;top:0px;width:' + W + 'px', '70'), vx = veil.getContext('2d'); let veilT = 0;
  function fade(to, ms, done) { clearInterval(veilT); const t0 = performance.now(), from = veil.hidden ? 0 : veil.__a || 0; veil.hidden = false;
    const step = () => { const k = Math.min(1, (performance.now() - t0) / ms), a = from + (to - from) * ease(k); veil.__a = a; vx.clearRect(0, 0, W, H); vx.fillStyle = 'rgba(0,0,0,' + a.toFixed(3) + ')'; vx.fillRect(0, 0, W, H); redraw(veil);
      if (k >= 1) { clearInterval(veilT); if (a <= 0) { veil.hidden = true; redraw(veil); } done && done(); } };
    step(); veilT = setInterval(step, 16); }
  // A SCREEN WHOSE LIGHT IS NOT OURS (29 Dec 2026: a Raspberry Pi on a television. It has no backlight to turn down, so "dark" left the last picture standing there, all night on a device that never switches itself off): its dark is this black picture, and a press takes it away (ultra_settings.mjs sleepNow and poke)
  host.dark = on => fade(on ? 1 : 0, on ? 500 : 220, () => V('the picture is', veil.hidden ? 'back' : 'black'));   // i18n-ok (words for the log)
  function suspend() { const f = process.env.ULTRA_SLEEP_FILE || X.power.sleep; recordStop('sleep'); closeCard(true);
    if (!f || !onDevice && !process.env.ULTRA_SLEEP_FILE || !existsSync(f)) { SET && SET.sleep && SET.sleep(); log('power button: screen off'); return; }
    if (host.sound && host.sound.pause) host.sound.pause(true); SET && SET.flush && SET.flush(); log('power button: sleep to RAM');
    fade(1, 160, () => setTimeout(() => { const failed = why => { log('suspend failed', why); fade(0, 1); SET && SET.sleep && SET.sleep(); };
      if (host.orders) return void host.orders('sleep', 1).then(ok => ok ? awake() : failed('the launcher did not'));   /* (a fenced game asks; answered once the console wakes) */
      try { writeFileSync(f, 'mem'); } catch (e) { return failed(e.message); } awake(); }, 30));   /* (the dark picture is on the panel before the console sleeps) */
    const awake = () => { wokeAt = performance.now(); BAT.now(); fade(0, 220); if (host.sound && host.sound.pause && !(SET && SET.isOpen())) host.sound.pause(false); log('woke'); }; }
  // (29 Dec 2026, read on an Ultra with 0.3.16.1: a tap of power did not wake a dark console. The press comes twice, to this reader and as a plain key, and any key wakes the screen: it was lit on the way down, and on the way up this reader found
  // it lit and put it dark again. So a press that begins while the screen is dark, dimmed, or in the moment of waking only brings it back, as every other button does. Held a second it still switches off)
  let wakePress = false;
  const powerTap = () => { if (SET && SET.used) SET.used(); if (host.offPress('power')) return; if (going || performance.now() - wokeAt < 1500) return; if (wakePress || SET && SET.isDark && SET.isDark()) { wakePress = false; if (SET && SET.wake) SET.wake(); log('power button: wake'); } else { if (G.ultraReadKeys) G.ultraReadKeys(); suspend(); } };   /* (what waits is read first: the same press as a plain key, read once it was dark, lit the screen again at once. power_tap.test.mjs) */
  // (29 Dec 2026: a tap while a game stood still for a second could switch the console off. ultra_press.mjs)
  let readPower = () => {}; const PWR = twoWays({ms: 1000, read: () => readPower(), long: () => powerScreen('off'), short: () => powerTap()});
  host.powerKey = (down, at) => { if (performance.now() - wokeAt < 1500) return PWR.drop(); if (down) { if (!PWR.down) wakePress = !!(SET && SET.waking && SET.waking()); PWR.press(at); } else PWR.release(at); };   /* (also the door for tests: --padev code 116) */
  if (X.powerKey && !ARG.offscreen) { let fd = -1; const buf = Buffer.alloc(24 * 16);
    const find = () => { try { for (const d of readdirSync('/sys/class/input')) { if (!d.startsWith('event')) continue; let bits = 0n; try { bits = BigInt('0x' + readFileSync('/sys/class/input/' + d + '/device/capabilities/key', 'utf8').trim().split(/\s+/).map(w => w.padStart(16, '0')).join('')); } catch { continue; }
        if (bits >> 116n & 1n && !(bits >> 0x130n & 1n)) return '/dev/input/' + d; } } catch {} return null; };
    readPower = () => { if (fd < 0) { const dev = find(); if (!dev) return; try { fd = openSync(dev, fsK.O_RDONLY | fsK.O_NONBLOCK); log('power button found ' + dev); } catch { fd = -1; return; } }
      for (;;) { let n = 0; try { n = readSync(fd, buf, 0, buf.length, null); } catch (e) { if (e && e.code !== 'EAGAIN') { try { closeSync(fd); } catch {} fd = -1; } return; } if (n < 24) return;
        for (let i = 0; i + 24 <= n; i += 24) if (buf.readUInt16LE(i + 16) === 1 && buf.readUInt16LE(i + 18) === 116 && buf.readInt32LE(i + 20) !== 2) host.powerKey(buf.readInt32LE(i + 20) === 1, happened(buf, i)); } }; setInterval(() => readPower(), 50).unref(); }
  // ---- AUTO POWER OFF AND THE SLEEP TIMER (ultra_poweroff.mjs): when, what holds them, and the last minute over everything ----
  const RUN0 = process.env.ULTRA_RUN_ROOT || '/run', STATE0 = process.env.ULTRA_STATE_ROOT || path.join(host.HERE || '.', 'state'), auto = onDevice || !!process.env.ULTRA_AUTO_OFF_MIN, isDemo = () => { try { return !!(G.ultraDemo && G.ultraDemo.on && G.ultraDemo.on()); } catch { return false; } };
  const mayNot = () => { if (going && going.kind === 'update') return 'update'; const h = holds({G: {}, state: '', run: RUN0, mark: '', lib: ''}); return h === 'update' || h === 'drive' ? h : ''; };
  const heldBy = async () => { const byPower = powerHolds(BAT.info() || bat || (BAT.waiting() ? undefined : null) /* (null: no battery here, as enoughNow has it) */, onComputer()); if (byPower) return byPower; if (isDemo()) return 'demo'; let h = holds({G, state: STATE0, run: RUN0}); const MED = G.ultraMedia; if (h === 'film' && MED && MED.movieOn && MED.movieOn()) { const n = await MED.filmNow(); if (n && n.paused) h = ''; }   /* (a film that was paused and forgotten holds nothing) */
    if (h) return h; const m = await (host.door ? host.door.music('look') : import('./ultra_music.mjs').then(q => q.music('look'))).catch(() => null); return m && !m.paused ? 'music' : ''; };
  let wc = null; const OFF = offClocks({file: timerFile(RUN0), log, parked: () => !!host.parked || !!(going && going.kind !== 'update'), mayNot, held: heldBy, idle: () => SET ? SET.idle() : 0, again: () => SET && SET.used(), after: () => auto && SET ? (+process.env.ULTRA_AUTO_OFF_MIN || +SET.get('power.offAfter') || 0) * 60000 : 0,
    dark: () => !!(SET && SET.isDark && SET.isDark()), light: () => SET.wake(), quiet: on => { if (host.sound && host.sound.pause && (on || !(open || SET && SET.isOpen() && !cfg.settingsApp))) host.sound.pause(on); }, off: kind => powerScreen('off'),
    draw: (left, kind, film) => { if (!wc) wc = mk('sys-power-warning', W, H, 'left:0px;top:0px;width:' + W + 'px', '70'); drawWarning(wc.getContext('2d'), W, H, {left, kind, t, T, FONT}); if (film) film.draw(wc); if (wc.hidden) { wc.hidden = false; play('open'); } redraw(wc); }, hide: () => { if (wc && !wc.hidden) { wc.hidden = true; redraw(wc); } },
    film: async () => G.ultraMedia && G.ultraMedia.over ? G.ultraMedia.over() : null});
  host.offWarning = () => !!OFF.warning();
  /** a press while the warning is up, or the same one coming a second time: true when nobody else may have it */
  host.offPress = name => { if (!OFF.warning()) return OFF.just(); OFF.press(name); return true; };
  // the sleep timer as the pages show it
  const sleepTimer = {chosen: OFF.timer.chosen, set: OFF.timer.set, next: () => sleepTimer.set(TIMER[(Math.max(0, TIMER.indexOf(sleepTimer.chosen())) + 1) % TIMER.length]), words: () => { const l = OFF.timer.left(); return l === null ? t('set.off') : t('pw.left', {n: Math.max(1, Math.ceil(l / 60000))}); }};
  host.onFinish.push(() => OFF.stop());
  // ---- the home card ----
  // (23 Dec 2026: Resume, Restart, Settings, Quit, in the shared R36 screens. Volume, brightness and lights are in Settings > Display and sound; Home again quits)
  const CARD = hostLook(host, {id: 'sys-home', back: 'clear', text: () => G.ultraSettings && G.ultraSettings.textScale ? G.ultraSettings.textScale() : 1, sound: k => play({act: 'open', back: 'close'}[k] || k)}); let open = false;
  // (18 Dec, system-design-final 4.3: a new version of the open game landed: a line reloads it; never forced, never on A)
  const RELOAD = {on: false};
  const restart = () => { log('restart asked'); closeCard(true); if (G.location && G.location.reload) G.location.reload(); };
  // the song that plays on behind the game, and the game's own buttons (ultra_music.mjs; kit/shell says the buttons, or the game's file does)
  let song = null, seeing = false, powers = false, rowsSaid = ''; const musicAsk = what => (host.door ? host.door.music(what) : import('./ultra_music.mjs').then(m => m.music(what))).catch(() => null).then(r => { song = r; draw(); });
  // (a game has its own music: the person's song is paused where it is as any game starts, whoever started it, and goes on only when somebody presses Play, on the home card or in Music)
  if (!isShell && !ARG.reloaded) musicAsk('pause');
  const BTNS = /^(?:[ABXY]|[LR][123]|START|SELECT|d-?pad|left|right|stick|up|down|hold|tap|press|double|or|and|o|y|[\s+,\/&])+$/i;
  const buttonsOf = () => { let l = null; try { l = G.__r36Buttons && G.__r36Buttons(); } catch {} if (!l || !l.length) l = cfg.controls; return (Array.isArray(l) ? l : []).filter(r => Array.isArray(r) && r[0] && r[1]).slice(0, 14).map(r => [String(r[0]), String(r[1])].map((s, i, l) => i && BTNS.test(l[0]) || !BTNS.test(s) ? s : faceKeys(s))); };   /* (a game says its buttons by their job names, in either column) */
  const see = on => { seeing = on; CARD.panel(null); draw(); };
  const loses = () => { try { return !!(G.__r36Loses && G.__r36Loses()); } catch { return false; } }; let asked = null;   /* (a run would be lost: Restart and Quit ask first, and No is the one chosen. kit/shell says so; a game packed before says nothing and leaves as it did) */
  const orAsk = f => () => { if (!loses()) return f(); asked = f; log('leave this run? asked'); CARD.panel(null); draw(); };
  const power = on => { powers = on; CARD.panel(null); draw(); }, turnTimer = d => { const n = TIMER.length, i = Math.max(0, TIMER.indexOf(sleepTimer.chosen())); sleepTimer.set(TIMER[(i + d + n) % n]); draw(); };
  const rows = () => asked ? [{id: 'no', kind: 'main', label: t('play.no'), act: () => { asked = null; CARD.panel(null); draw(); }}, {id: 'yes', label: t('play.yes'), act: () => { const f = asked; asked = null; f(); }}] : seeing ? [...buttonsOf().map(([k, v], i) => ({id: 'c' + i, info: true, label: k, right: v, rightColour: 'text'})), {id: 'back', kind: 'button', label: t('Back'), act: () => see(false)}] : powers ? [{id: 'timer', kind: 'option', label: t('pw.timer'), value: sleepTimer.words(), act: () => turnTimer(1), turn: d => turnTimer(d)}, {id: 'sleep', label: t('pw.sleep'), act: () => suspend()}, {id: 'restartR36', label: t('pw.restart'), act: orAsk(() => powerScreen('restart'))}, {id: 'off', label: t('pw.off'), act: orAsk(() => powerScreen('off'))}, {id: 'back', kind: 'button', label: t('Back'), act: () => power(false)}]
    : [{id: 'resume', kind: 'main', label: t('sys.card.resume'), act: () => closeCard()}, ...(song ? [{id: 'song', kind: 'option', label: '\u266a  ' + song.title, value: t(song.paused ? 'sys.card.songOff' : 'sys.card.songOn'), act: () => musicAsk('toggle'), turn: d => musicAsk(d > 0 ? 'next' : 'back')}]   /* (one row: A pauses and goes on, left and right the song before and the next) */ : []), ...(buttonsOf().length ? [{id: 'buttons', label: t('sys.card.buttons'), act: () => see(true)}] : []), ...(RELOAD.on ? [{id: 'reload', label: t('Reload new version'), act: () => { closeCard(); host.log('live sync: reload'); host.quit(0); }}] : []),
    ...(host.ai && host.ai.connected() ? [{id: 'ai', label: t('ai.show'), act: () => { closeCard(); host.ai.show(); }}] : []), {id: 'restart', label: t('sys.card.restart'), act: orAsk(restart)}, {id: 'settings', label: t('sys.settings'), act: () => { closeCard(true); SET && SET.open(); }}, {id: 'power', label: t('pw.power'), act: () => power(true)}, {id: 'quit', label: t('sys.card.quit'), act: orAsk(() => quitHome())}];
  function draw() { if (!open) return; const d = new Date(), w = wifiNow(); const R1 = rows(), key = R1.map(r => r.id).join(' | '); if (key !== rowsSaid) log('home card rows: ' + (rowsSaid = key)); CARD.panel({title: asked ? t('sys.card.leave') : seeing ? t('sys.card.buttons') : powers ? t('pw.power') : NAME, text: asked || seeing || powers ? '' : [(d.getHours() % 12 || 12) + ':' + String(d.getMinutes()).padStart(2, '0'), bat && bat.battery != null ? t('bat.battery') + ' ' + bat.battery + '%' : '', w ? (w.up ? t('Connected') : t('Not connected')) : ''].filter(Boolean).join('  \u00b7  '), rows: R1, onBack: () => { if (seeing) return see(false); if (asked) { asked = null; CARD.panel(null); return draw(); } if (powers) return power(false); closeCard(); }}).now(); }
  function openCard() { if (open || going || isShell) return false; if (host.ai) { host.ai.away(); host.ai.cardOpen(); } if (host.trust && host.trust.away) host.trust.away(); if (SET && SET.isOpen()) SET.close(); open = true; asked = null; seeing = powers = false; song = null; rowsSaid = ''; wsSeen = true; musicAsk('look'); wifiLook(); if (host.sound && host.sound.pause) host.sound.pause(true); play('open'); CARD.panel(null); draw(); log('home card open'); if (host.warmMenu) host.warmMenu(); return true; }
  function closeCard(silent = false) { if (!open) return; open = false; wsSeen = isShell; CARD.hide(); redraw(CARD.canvas); if (host.sound && host.sound.pause && !(SET && SET.isOpen())) host.sound.pause(false); if (!silent) play('close'); log('home card closed'); }
  const quitHome = () => { log('quit to home at', Date.now()); play('close'); closeCard(true); host.quitAsked(); };
  const onKey = e => { if (e.type !== 'keydown') return false; const k = {PageUp: 'up', ArrowUp: 'up', PageDown: 'down', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'a', ' ': 'b', Escape: 'b', Backspace: 'b'}[e.key];   // i18n-ok
    if (k && !(e.repeat && (k === 'a' || k === 'b'))) { CARD.key(k); if (open) { CARD.now(); redraw(CARD.canvas); } } return true; };
  // (first in line: the card takes every key while it is up; the picture combo and the lights button work everywhere)
  keyFilters.unshift(e => going || OFF.warning() ? true : open ? onKey(e) : false);
  // the home action. Returns true when it was handled here (the runtime then does not end the game).
  host.onHome = () => { if (going) return true; if (process.env.ULTRA_HOME_QUITS === '1' || ARG.homequits) return false; if (isShell) { if (cfg.home && SET && SET.isOpen()) SET.close(); return !!cfg.home; } if (open) { if (!asked) orAsk(quitHome)(); return true; } return openCard(); };   /* (Settings and the Store close to the menu on Home, as a game's card does; settings open over the menu close) */
  let fnAt = 0, fnAlone = false;
  pad.on((type, code, v) => { if (type !== 1) return;
    if (code === 116) { if (X.powerKey) host.powerKey(!!v); return; }   /* (tests feed the power button as a pad event) */
    if (v && SET && SET.waking && SET.waking()) { SET.wake(); fnAlone = false; return; }   /* (the screen was off: this press only brings it back) */
    if (host.filmTakes) return;   /* (a film is on: its buttons are its own) */
    if (code === B.FN) { if (v) { fnAt = performance.now(); fnAlone = true; } else if (fnAlone && performance.now() - fnAt < 700) { if (X.fn === 'lights') stepLights(1); else if (X.fn === 'home') host.onHome(); } return; }
    if (v) fnAlone = false;
    if (X.shot && X.shot.includes(code)) { if (v && X.shot.every(c => c === code || pad.held(c))) { clearTimeout(shotHold); shotHold = setTimeout(() => { shotHold = 0; recordToggle(); }, 1000); }
      else if (!v && shotHold) { clearTimeout(shotHold); shotHold = 0; screenshot(); } } });   /* (the picture combo: tapped a picture, held one second a recording) */
  let shotHold = 0;
  setInterval(() => { if (open) draw(); }, 15000).unref();   /* (the clock and battery on the card) */

  // asked: a question that came by itself is up (ultra_ai.mjs askCard). covers: a picture of power or sleep lies over it (order 70), and the press is not for the question
  const api = {asked: () => !!(host.questions && host.questions.size), covers: () => !full.hidden || !veil.hidden || !!(wc && !wc.hidden), reloadReady: v => { RELOAD.on = !!v; }, experience: X, mark: drawMark, logo: drawLogo, pad: drawPad, brand: BRAND, safeArea: a => { if (a && typeof a === 'object') safe = {...safe, ...a}; return safe; }, wifi: wifiNow, wifiBox: () => wifiBox, statusBoxes: () => ({...boxes}), comingIs: on => { coming = !!on; }, warmth: () => warmth, deviceArt, hasArt: () => !!(ART.map && ART.img), isOpen: () => open, open: openCard, close: closeCard, toast, holdRing, screenshot, record: recordToggle, recording: () => !!rec.p, statusBar, battery: () => bat, batteryInfo: () => BAT.info(), batteryRead: () => BAT.now(), batteryEta: i => etaWords(i || BAT.info()), batteryArt: (c, cx, cy, bw, pct, fill, bolt) => batteryArt(c, cx, cy, bw, pct, fill, bolt), link: () => link && {...link, text: linkSay()}, temperature: tempNow, powerOff: () => powerScreen('off'), restart: quiet => powerScreen('restart', quiet === true), updateWaits, updateMay, updateAsleep, updateOff: () => putOff(RUNL), updateIsOff: () => isOff(RUNL), sleepTimer, offWarning: () => OFF.warning(), updating: (on = true, title, sub, pct) => updating(on, title, sub, pct), batteryEmpty: () => powerScreen('empty'), batteryCard, sleepFade: (to = 1, ms = 160) => fade(to, ms),
    sleep: suspend, lights: X.lights ? {modes: LIGHT_MODES, names: LIGHT_NAMES, get: lightsMode, set: setLights, step: stepLights} : null,
    _powerDown: () => X.powerKey && host.powerKey(true), _powerUp: () => X.powerKey && host.powerKey(false),   /* (tests: the power button) */
    _probe: () => ({open, pick: rows().findIndex(r => r.id === CARD.chosen), rows: rows().map(r => r.id), going: going && going.kind, lights: X.lights ? lightsMode() : null, toast: !tc.hidden, holdRing: !hr.hidden, recording: !!rec.p, hot: heat.hot, battery: bat, warned: [...BAT.tracker.state.warned], batteryReads: BAT.reads()})};
  G.ultraSystem = api;
  if (ARG.shot) setInterval(() => { for (const c of document.querySelectorAll('canvas[data-ultra-layer]')) if (!c.hidden) c.__dirty = true; redraw(tc); }, 300).unref();   /* (tests: a still screen draws no frames, and --shot keeps a picture only when one is drawn) */
  // (tests: --systest=powerOff@5,batteryEmpty@9,screenshot@3 calls that door so many seconds after the start)
  for (const part of String(ARG.systest || '').split(',').filter(Boolean)) { const [fn, at] = part.split('@'); if (typeof api[fn] === 'function') setTimeout(() => api[fn](), (+at || 1) * 1000).unref(); }
  return {paused: () => open || !!going || !!OFF.warning(), ...api};
}
