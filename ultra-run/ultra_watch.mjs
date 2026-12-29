// Checked-against: ultra_webgl2.mjs __present (layers drawn on the screen, then native.swap), native/ultra_native.c
// (blitFramebuffer, readPixels into a pack buffer by offset, getBufferSubData, grab: full screen RGBA bottom row first;
// readPixels and getBufferSubData are answering calls that wait for the graphics thread), ultra-run.mjs host (quit,
// fault, paused, menuActive, playing), 12 Dec 2026.
//
// The screen watch and recorder: every console run SEES what the screen shows.
// Just before each swap (the picture complete, layers and menus included) the screen is shrunk on the chip into a small
// buffer and read back through a pack buffer at a fixed rate; a worker thread measures each picture (mean brightness,
// share of solid magenta, a hash) and, when recording, writes it as a JPEG. Nothing heavy runs on the game's thread.
//   always:            a 64 px picture every 2 s (the watch)
//   --record=DIR[@FPS[@PX]] (or ULTRA_RECORD=DIR; %p in DIR is the program's number, for several that come one after another): FPS pictures a second (default 10) at PX wide (default 360), to DIR,
//                      plus frames.jsonl (time, playing, brightness per picture), PNGs (capture size) at faults and at the
//                      moments (--moments=5,10,20 seconds after "playing", or the game's test.moments), and watch.json
//   --watch=fatal (or ULTRA_WATCH=fatal): a screen fault ends the run (code 1) once its picture is saved
//   --startlimit=S     (tests, default 15): no picture other than black, or no "playing", S seconds after load = fault
//   SIGUSR2            the next picture is written full size to /tmp/ultra-run-look.png (tools/console-look)
// Faults (logged "[ultra-run] FAULT screen-<kind> at <s>s <png>", counted with the run's other faults):
//   screen-black   mean brightness under 8/255 for 6 s          screen-frozen  the same picture for 5 s while the game still asks for frames (in play; an idle page is not frozen)
//   screen-magenta over 60 % solid magenta for 2 s               screen-nodraw  no frame shown for 6 s (not paused)
//   screen-start   the start rule above
import {performance, setTimeout, setInterval} from './ultra_realtime.mjs';
import {Worker} from 'node:worker_threads';
import {mkdirSync, writeFileSync, appendFileSync, existsSync, statSync, utimesSync} from 'node:fs';
import path from 'node:path';

const RFB = 0x8CA8, DFB = 0x8CA9, RB = 0x8D41, RGBA8 = 0x8058, COL0 = 0x8CE0, CBIT = 0x4000, LIN = 0x2601, PACK = 0x88EB, SREAD = 0x88E1, RGBA = 0x1908, UB = 0x1401, SCIS = 0x0C11;

export function mountWatch(host, {native, scrW, scrH, onLook, asked = false}) {
  const {ARG, log, fault, cfg} = host;
  // a run inside a console broker lease (ULTRA_LEASE, factory/ucon.py) is a test: recorded and fatal unless told otherwise,
  // to /opt/ultra-rec/<lease>/<game>-<time>, which the broker's recorder (tools/console-record) collects and reviews
  const lease = process.env.ULTRA_LEASE && existsSync('/opt/ultra-run') ? process.env.ULTRA_LEASE.replace(/\W/g, '') : '';
  const rec = ARG.record || process.env.ULTRA_RECORD || (lease ? `/opt/ultra-rec/${lease}/${host.game}-${Date.now()}@10@360` : '');
  const [rdir, rfps, rpx, rall] = rec.replace('%p', process.pid).split('@'), EXACT = rall === 'all', NOW = rall === 'now'; let limes = 0, nowAt = 0;   // (--record=DIR@60@160@all, for tests: every picture, read whole the moment it is shown. The ordinary way is two pictures behind, so the last two before a still screen were never written)
  const DIR = rdir ? path.resolve(rdir) : path.join('/tmp', 'ultra-run-watch', host.game);
  try { mkdirSync(DIR, {recursive: true}); } catch {}
  const FATAL = (ARG.watch || process.env.ULTRA_WATCH || (lease ? 'fatal' : '')) === 'fatal';
  // --live=DIR[@FPS[@PX]] (OS 0.3.8 devkit): the newest picture only, as DIR/live.jpg (one rename each), at most 10 a second,
  // for the paired computer's live screen; nothing piles up (DIR is in /run)
  const [ldir, lfps, lpx] = String(ARG.live || '').split('@'), LIVE = ldir ? path.resolve(ldir) : '';
  if (LIVE) try { mkdirSync(LIVE, {recursive: true}); } catch {}
  // THE SCREEN FOR A PAIRED COMPUTER (18 Dec, no developer mode): the OS link writes /run/r36-link/screen/want.json when the desktop
  // app asks for GET /v1/screen; while that ask is under 3 s old the watch reads 2 pictures a second and writes live.jpg (about
  // 320 px) there, with the same read-back; otherwise the watch stays at its 64 px picture every 2 s. ULTRA_LINK_SCREEN names the folder.
  const LINKS = LIVE || rdir ? '' : (process.env.ULTRA_LINK_SCREEN === '0' ? '' : process.env.ULTRA_LINK_SCREEN || (existsSync(process.env.ULTRA_LINK_RUN || '/run/r36-link') ? (process.env.ULTRA_LINK_RUN || '/run/r36-link') + '/screen' : ''));
  let linkOn = false; if (LINKS) setInterval(() => { let on = false; try { on = Date.now() - statSync(path.join(LINKS, 'want.json')).mtimeMs < 3000; } catch {} linkOn = on;
    // a screen that stands still shows no new frame: it is put up again (the same picture) until that picture has been read back, and from then on only the picture's time is moved on, for it is still what the screen shows
    if (on && asked && !host.parked && performance.now() - lastShownAt > 300) { if (given !== drawn) { again = true; nextCap = 0; try { host.showAgain(); } catch (e) { fault(e); } again = false; }
      else try { const d = new Date(); utimesSync(path.join(LINKS, 'live.jpg'), d, d); } catch {} } }, 250).unref();
  const recording = !!rdir, every0 = recording ? 1000 / (+rfps || 10) : LIVE ? 1000 / Math.min(10, +lfps || 10) : 2000;
  const W = recording ? Math.min(scrW, +rpx || 360) : LIVE || LINKS ? Math.min(scrW, +lpx || 320) : 64, H = Math.max(1, Math.round(W * scrH / scrW));
  const START = +(ARG.startlimit || 15) * 1000;
  const moments = String(ARG.moments || (cfg.test && cfg.test.moments || []).join(',') || (recording ? '5,10,20' : '')).split(',').filter(Boolean).map(Number);
  const n = native.gl;
  // what was run, so the review can make reference pictures the same way (tools/ultrasim/sim.py refs)
  if (rdir) try { writeFileSync(path.join(DIR, 'run.json'), JSON.stringify({game: host.game, query: ARG.query ?? cfg.query ?? '', prekeys: ARG.prekeys || '', keys: ARG.keys || '',
    autostart: ARG.autostart || '', seconds: +ARG.seconds || 0, screen: scrW + 'x' + scrH, moments, at: new Date().toISOString()})); } catch {}
  const worker = new Worker(new URL('./ultra_watch_worker.mjs', import.meta.url), {workerData: {dir: DIR, here: host.HERE, live: LIVE}});
  worker.unref();
  let aiOn = false, bigs = [], bigPend = null; const doneBy = new Map(); let doneN = 0; const later = f => { doneBy.set(++doneN, f); return doneN; };   // (a person's own AI is connected, ultra_ai.mjs: the last ten seconds stay as small pictures in the worker, two a second; a whole one when it is asked for)
  let slots = null, pend = null, pendPng = null, k = 0, nextCap = 0, presents = 0, lastShownAt = performance.now(), wantFull = null, sent = 0, framesOut = 0, drawn = 0, given = -1, again = false;   /* (drawn: pictures the program itself has shown; given: the one last handed to a computer) */
  const cost = {ms: 0, max: 0, caps: 0}, t0 = performance.now();
  let loadAt = 0, playAt = 0, sawPicture = false, startChecked = false, ended = false;
  const faults = [], open = new Set(); let black = null, frozen = null, mag = null, lastHash = -1;
  const secs = t => +((t - t0) / 1000).toFixed(1);
  const still = () => !!host.paused() || !!host.menuActive() || (!!host.playState && host.playState() === 'menu');   // (a game on the shell says itself that a menu is up: its pause is a still picture on purpose, and was called frozen after 5 s; 25 Dec 2026)
  const setup = () => { slots = [0, 1].map(() => { const fbo = n.createFramebuffer(), rb = n.createRenderbuffer(), pbo = n.createBuffer();
    n.bindRenderbuffer(RB, rb); n.renderbufferStorage(RB, RGBA8, W, H); n.bindRenderbuffer(RB, 0);
    n.bindFramebuffer(DFB, fbo); n.framebufferRenderbuffer(DFB, COL0, RB, rb);
    n.bindBuffer(PACK, pbo); n.bufferData(PACK, W * H * 4, SREAD); n.bindBuffer(PACK, 0);
    return {fbo, pbo, meta: null}; }); };
  const say = (kind, t, png) => { log(`FAULT screen-${kind} at ${secs(t)}s ${png}`); };
  const raise = (kind, t) => { if (open.has(kind) || ended) return; open.add(kind);
    const png = path.join(DIR, `fault-${kind}-${secs(t)}s.png`); faults.push({kind, at: secs(t), png});
    say(kind, t, png); fault(new Error('screen-' + kind + ' (picture ' + png + ')')); wantFull = {name: png};
    writeState();
    if (FATAL) { ended = true; setTimeout(() => host.quit(1), 400); } };
  const clear = kind => open.delete(kind);
  const writeState = () => { try { writeFileSync(path.join(DIR, 'watch.json'), JSON.stringify(status(), null, 1)); } catch {} };
  // a picture's numbers, back from the worker
  worker.on('message', r => { if (r.done) { const f = doneBy.get(r.done); doneBy.delete(r.done); if (f) f(r.n); return; } if (asked || (ended && !FATAL)) return; const {t, luma, magenta, hash, meta} = r;
    if (luma >= 8) sawPicture = true;
    if (luma < 8) { black = black ?? t; if (t - black >= 6000 && (meta.playing || t - t0 > START)) raise('black', t); } else { black = null; clear('black'); }
    if (magenta > 0.6) { mag = mag ?? t; if (t - mag >= 2000) raise('magenta', t); } else { mag = null; clear('magenta'); }
    if (hash === lastHash && meta.shown > 0 && meta.playing && !meta.paused && luma >= 8 && (!host.wantsFrames || host.wantsFrames())) { frozen = frozen ?? meta.t0; if (t - frozen > 5000) raise('frozen', t); } else { frozen = null; clear('frozen'); }
    lastHash = hash;
    if (recording) { framesOut++; try { appendFileSync(path.join(DIR, 'frames.jsonl'), JSON.stringify({n: meta.n, t: secs(t), playing: meta.playing, luma: +luma.toFixed(1), magenta: +magenta.toFixed(2)}) + '\n'); } catch {} } });
  worker.on('error', e => log('watch worker', e && e.message));
  // not drawing, and the start rule (a timer of its own: neither needs a picture to be noticed)
  if (!asked) setInterval(() => { const t = performance.now();
    // (only while the game asks for frames: a menu that has stopped its frame loop because nothing changes, as Settings does, is idle, not broken)
    if (!host.paused() && presents && t - lastShownAt > 6000 && (!host.wantsFrames || host.wantsFrames())) raise('nodraw', t); else if (t - lastShownAt < 1000) clear('nodraw');
    if (!startChecked && loadAt && t - loadAt > START) { startChecked = true;
      if (!presents) raise('start', t); else if (!sawPicture) raise('start', t); else if (FATAL && !playAt) raise('start', t); } }, 1000).unref();
  // (a screen that stands still shows no next picture, so the whole one never came: Settings on the Ultra answered 504 every time, 20 Dec. It is put up once more, the same picture)
  process.on('SIGUSR2', () => { wantFull = {name: process.env.ULTRA_LOOK_FILE || '/tmp/ultra-run-look.png', look: true}; setTimeout(() => { if (!wantFull || !wantFull.look || performance.now() - lastShownAt < 250 || !host.showAgain) return; again = true; try { host.showAgain(); } catch (e) { fault(e); } again = false; }, 300).unref(); });
  // just before the swap: the screen holds the whole picture
  const probe = (drawFb, readFb, scissor) => { const t = performance.now(); presents++; if (!again) { drawn++; lastShownAt = t; }
    if (EXACT) { const at = Date.now(), buf = new Uint8Array(scrW * scrH * 4); native.grab(buf); let m = 0; for (let i = 0; i < buf.length; i += 4) { const r = buf[i], g = buf[i + 1], b = buf[i + 2]; if (g > 50 && b < g * .3 && Math.abs(r - g / 2) < g * .1) m++; }   // (lime, #80ff00, as bright or as dimmed as the menu draws it: the menu has no such colour of its own, its logo has magenta)
      appendFileSync(path.join(DIR, 'frames.jsonl'), JSON.stringify({n: sent, t: secs(t), at, pid: process.pid, points: m}) + '\n'); if ((m && ++limes < 4) || sent % 60 === 0) worker.postMessage({full: true, name: path.join(DIR, `x-${at}-${sent}.png`), w: scrW, h: scrH, buf}, [buf.buffer]); sent++; return; }
    if (NOW) { if (t - nowAt < every0 * .8) return; nowAt = t; const buf = new Uint8Array(scrW * scrH * 4); native.grab(buf); worker.postMessage({full: true, type: 'jpg', name: path.join(DIR, `f-${Date.now()}.jpg`), w: scrW, h: scrH, buf}, [buf.buffer]); return; }   // (@now, for tests: the picture on the screen at this moment, whole, named by the clock; the ordinary way is two pictures behind)
    const pa = playAt;
    const due = [];
    if (pa) for (const m of moments) if (!m.done && t - pa >= m * 1000) due.push(m);
    if (!wantFull && due.length) { wantFull = {name: path.join(DIR, `moment-${String(due[0]).padStart(3, '0')}s.png`)}; moments.splice(moments.indexOf(due[0]), 1); }
    // (moments and faults are kept from the next small picture, never a full read: a full read stalls the frame on the console)
    if (wantFull && !wantFull.look && native.capture) { pendPng = wantFull.name; wantFull = null; nextCap = 0; }
    if (wantFull) { const f = wantFull; wantFull = null; const buf = new Uint8Array(scrW * scrH * 4); native.grab(buf);
      worker.postMessage({full: true, name: f.name, w: scrW, h: scrH, buf}, [buf.buffer]); if (f.look) log('look', f.name); }
    if (native.capture && native.captured && (bigPend || bigs.length)) {   // (the whole screen, once, on the way the small ones take. The chip hands a picture over at the next capture of the same size, so two are asked for; the last pixel says that it is the whole one and not a small one from before)
      if (!bigPend) { bigPend = bigs.shift(); bigPend.n = 0; pend = null; } const b = bigPend; if (b.n++ < 2) { native.capture(scrW, scrH, drawFb, readFb, !!scissor); return; }
      const buf = new Uint8Array(scrW * scrH * 4), e = buf.length - 4; buf.set([1, 254, 3, 77], e); if (native.captured(buf) && !(buf[e] === 1 && buf[e + 1] === 254 && buf[e + 2] === 3 && buf[e + 3] === 77)) { bigPend = null; nextCap = t + 500; worker.postMessage({full: true, type: 'jpg', name: b.name, w: scrW, h: scrH, buf, done: later(b.done)}, [buf.buffer]); } return; }
    if (!native.capture && bigs.length) { const b = bigs.shift(), buf = new Uint8Array(scrW * scrH * 4); native.grab(buf); worker.postMessage({full: true, type: 'jpg', name: b.name, w: scrW, h: scrH, buf, done: later(b.done)}, [buf.buffer]); }
    if (t < nextCap || (asked && !linkOn && !aiOn)) return;
    const every = linkOn || aiOn ? 500 : every0; nextCap = Math.max(nextCap + every, t);
    const a = performance.now();
    if (native.capture && native.captured) {   // the native path (ultra_native.c capture): the game's thread never waits
      native.capture(W, H, drawFb, readFb, !!scissor);
      if (pend) { const buf = new Uint8Array(W * H * 4); if (native.captured(buf)) { pend.shown = presents - pend.p; if (linkOn) given = pend.drawn; worker.postMessage({w: W, h: H, buf, t: pend.t, meta: pend, save: recording, png: pend.png, live: linkOn ? LINKS : '', ring: aiOn && !pend.paused}, [buf.buffer]); sent++; } }
      pend = {t, t0: t, p: presents, drawn, n: sent, playing: !!pa, paused: still(), png: pendPng}; if (pendPng) nextCap = 0; pendPng = null;   /* (read back on the very next frame) */
      const d = performance.now() - a; cost.ms += d; cost.caps++; if (d > cost.max) cost.max = d; return; }
    if (!slots) setup();
    if (scissor) n.disable(SCIS);
    // the picture read at the last capture: by now long finished on the chip
    const prev = slots[k ^ 1];
    if (prev.meta) { const buf = new Uint8Array(W * H * 4); n.bindBuffer(PACK, prev.pbo); n.getBufferSubData(PACK, 0, buf); n.bindBuffer(PACK, 0);
      prev.meta.shown = presents - prev.meta.p; worker.postMessage({w: W, h: H, buf, t: prev.meta.t, meta: prev.meta, save: recording, live: linkOn ? LINKS : '', ring: aiOn && !prev.meta.paused}, [buf.buffer]); prev.meta = null; sent++; }
    const s = slots[k];
    n.bindFramebuffer(RFB, 0); n.bindFramebuffer(DFB, s.fbo); n.blitFramebuffer(0, 0, scrW, scrH, 0, 0, W, H, CBIT, LIN);
    n.bindFramebuffer(RFB, s.fbo); n.bindBuffer(PACK, s.pbo); n.readPixels(0, 0, W, H, RGBA, UB, 0, 0); n.bindBuffer(PACK, 0);
    n.bindFramebuffer(DFB, drawFb); n.bindFramebuffer(RFB, readFb); if (scissor) n.enable(SCIS);
    s.meta = {t, t0: t, p: presents, n: sent, playing: !!pa, paused: still()};
    k ^= 1;
    const d = performance.now() - a; cost.ms += d; cost.caps++; if (d > cost.max) cost.max = d; };
  const status = () => ({dir: DIR, recording, fps: recording ? +(1000 / every0).toFixed(1) : linkOn ? 2 : 0.5, size: W + 'x' + H, fatal: FATAL, faults,
    pictures: sent, framesWritten: framesOut, presents, cost: {msPerCapture: cost.caps ? +(cost.ms / cost.caps).toFixed(3) : 0, maxMs: +cost.max.toFixed(2), msPerFrame: presents ? +(cost.ms / presents).toFixed(3) : 0}});
  /** a person's own AI: ai(on) keeps the last ten seconds; strip(file, done(pictures)) writes them as one picture; big(file, done) the whole screen as it is shown next (a screen that stands still is put up again) */
  const nudge = (n = 0) => { if (n > 12 || (!bigs.length && !bigPend)) return; if (performance.now() - lastShownAt > 60 && host.showAgain) { again = true; try { host.showAgain(); } catch (e) { fault(e); } again = false; } setTimeout(() => nudge(n + 1), 60).unref(); };
  const ai = on => { aiOn = !!on; if (!on) worker.postMessage({ringOff: true}); }, strip = (name, done) => worker.postMessage({strip: name, done: later(done)}), big = (name, done) => { bigs.push({name, done}); setTimeout(() => nudge(), 60).unref(); };
  return {ai, strip, big, probe, status, loaded: () => { loadAt = performance.now(); }, playing: () => { playAt = performance.now(); }, finish: () => { writeState(); return status(); }};
}
