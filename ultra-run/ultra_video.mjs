// Checked-against: ultra-run/compat/ULTRA-UNLOCKS.md 2 (hantro VPU at /dev/video1, GStreamer v4l2slh264dec: a 720p30 clip
// paced at 3 % of one core, software ffmpeg 4 threads 114 %), the 12 Dec 2026 probe (unlocks2-20261212/probe.sh: on the
// Ultra gst-launch-1.0 has qtdemux, h264parse, v4l2slh264dec, waylandsink, kmssink; no avdec/openh264; /usr/bin/ffmpeg is
// broken; no mpv) and ultra_rumble.mjs (how a host feature mounts: window.<name>, quiet no-op when absent).
// MOVIES FOR GAMES: window.ultraVideo.play(url, {skip}) -> Promise<{ok, how, ms}> plays an H.264 .mp4 (intro, cutscene) full
// screen over the game, on the hardware decoder when the device has one; a software decoder only when the hardware one is
// missing; {ok:false, how:'none'} when nothing can play it (the game then just goes on). ultraVideo.stop() ends it (skip).
// ultraVideo.can() says which path would be used. The movie is its own Wayland window (sway makes it full screen over the
// game) or, with no compositor, kmssink. The game keeps running underneath; the shell (kit/shell) holds play while it shows.
import {performance, setTimeout, clearTimeout, setInterval, clearInterval} from './ultra_realtime.mjs';
import {existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, openSync, readSync, fstatSync, closeSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {connect as netConnect} from 'node:net';
import {spawn, execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// the gst-launch line for one H.264 MP4/MOV: qtdemux > h264parse > the decoder > the sink (waylandsink full screen under sway,
// kmssink on bare KMS), plus the AAC branch when there is sound. ultraVideo (game movies) and the Media app's movies share it.
export function vpuArgs(f, c, sound = true) {
  const sink = c.sink === 'waylandsink' ? 'waylandsink fullscreen=true' : c.sink;
  const args = ['-q', 'filesrc', 'location=' + f, '!', 'qtdemux', 'name=d', 'd.video_0', '!', 'queue', '!', 'h264parse', '!', c.decoder, '!',
    ...(c.hw ? [] : ['videoconvert', '!']), ...sink.split(' ')];
  if (c.audio && sound) args.push('d.audio_0', '!', 'queue', '!', 'aacparse', '!', c.audio, '!', 'audioconvert', '!', 'audioresample', '!', 'autoaudiosink');
  return args;
}

// what an MP4/MOV holds, from its moov box alone (no decoder, no gst-discoverer): {video: ['avc1'], audio: ['mp4a.40'], text: 0}
// per track kind (hdlr vide/soun/text|sbtl|subt) the first sample entry's codec. null for anything that is not ISO boxes (MKV,
// AVI, a broken file) or whose moov is over 32 MB.
export function probeMp4(file) {
  let fd; try { fd = openSync(file, 'r'); } catch { return null; }
  const box = (b, o, end) => { if (o + 8 > end) return null; let len = b.readUInt32BE(o), hd = 8; const type = b.toString('latin1', o + 4, o + 8);
    if (!/^[\x20-\x7e]{4}$/.test(type)) return null; if (len === 1) { if (o + 16 > end) return null; len = Number(b.readBigUInt64BE(o + 8)); hd = 16; } else if (len === 0) len = end - o;
    return len < hd ? null : {type, len, hd}; };
  try {
    const size = fstatSync(fd).size, h = Buffer.alloc(16); let off = 0, moov = null;
    while (off + 8 <= size) { const n = readSync(fd, h, 0, 16, off), b = box(h, 0, n); if (!b) return null;
      const len = h.readUInt32BE(0) === 0 ? size - off : b.len;   /* (0: the box runs to the end of the file) */
      if (b.type === 'moov') { if (len > 32 << 20 || off + len > size) return null; moov = Buffer.alloc(len - b.hd); readSync(fd, moov, 0, moov.length, off + b.hd); break; }
      off += len; }
    if (!moov) return null;
    const walk = (buf, fn) => { let o = 0; for (let b; (b = box(buf, o, buf.length)) && o + b.len <= buf.length; o += b.len) fn(b.type, buf.subarray(o + b.hd, o + b.len)); };
    const out = {video: [], audio: [], text: 0};
    walk(moov, (t, trak) => { if (t !== 'trak') return; let hdlr = '', codec = '';
      const inner = (t2, b2) => { if (t2 === 'mdia' || t2 === 'minf' || t2 === 'stbl') walk(b2, inner); else if (t2 === 'hdlr' && b2.length >= 12) hdlr = b2.toString('latin1', 8, 12); else if (t2 === 'stsd' && b2.length >= 16) { codec = b2.toString('latin1', 12, 16); if (codec === 'mp4a') codec += mp4aOti(b2.subarray(8)); } };
      walk(trak, inner);
      if (hdlr === 'vide') out.video.push(codec); else if (hdlr === 'soun') out.audio.push(codec); else if (['text', 'sbtl', 'subt'].includes(hdlr)) out.text++; });
    return out;
  } catch { return null; } finally { try { closeSync(fd); } catch {} }
}

// the esds objectTypeIndication of an mp4a sample entry, as '.40' (AAC; .66/.67/.68 are MPEG-2 AAC) or '.69'/'.6b' (MP3): an MP4
// can carry MP3 under the same mp4a fourcc and aacparse/avdec_aac cannot play it. '' when no esds is found (mpv then).
function mp4aOti(entry) {
  const i = entry.indexOf('esds', 0, 'latin1'); if (i < 4) return '';
  const end = Math.min(entry.length, i - 4 + entry.readUInt32BE(i - 4)); let o = i + 8;
  const len = () => { let n = 0; for (let k = 0; k < 4 && o < end; k++) { const c = entry[o++]; n = (n << 7) | (c & 0x7f); if (!(c & 0x80)) break; } return n; };
  if (entry[o] !== 0x03) return ''; o++; len(); o += 2; const fl = entry[o++];
  if (fl & 0x80) o += 2; if (fl & 0x40) o += 1 + entry[o]; if (fl & 0x20) o += 2;
  if (o >= end || entry[o] !== 0x04) return ''; o++; len();
  return o < end ? '.' + entry[o].toString(16).padStart(2, '0') : '';
}

// which player a Media app movie gets: 'vpu' (gst-launch on the hardware decoder) for one H.264 video track (avc1/avc3) in MP4/MOV
// with AAC or no sound, no text track and no subtitle file beside it, when the hardware decoder and a sink are there and no place
// is kept (gst-launch cannot start part way); 'mpv' for the rest (MKV, subtitles, HEVC, other sound, a kept place); with no mpv,
// 'vpu' whenever the VPU can play it at all (from the top), else 'none'.
export function movieRoute(p, caps, o = {}) {
  const vpuCan = !!(p && caps && caps.hw && caps.decoder && caps.sink && p.video.length === 1 && /^avc[13]$/.test(p.video[0])
    && (!p.audio.length || (/^mp4a\.(40|66|67|68)$/.test(p.audio[0]) && caps.audio)));
  if (!o.mpv) return vpuCan ? 'vpu' : 'none';
  return vpuCan && !p.text && !o.subs && !(o.resumeAt > 0 || o.resumeAt === -1) ? 'vpu' : 'mpv';
}

// THE MENU LENDS THE SCREEN TO A FILM (25 Dec 2026). The console has no compositor (home.sh: SDL_VIDEODRIVER=kmsdrm), and there one program at a time may show pictures. The menu, or the game, kept that right under
// its film, so every film had sound and no picture. film_screen.py puts the right down before the player starts and takes it up again after it, with the picture that was there. Why not the film as a program of its own,
// as a game is: the menu would have to start again after every film (5 s, and its place in the list lost), and a game's own film could not be shown at all.
// No loan: null, and no player is started. back() false: this program has no screen any more; it ends itself and the launcher starts the menu again.
const LEND = path.join(path.dirname(fileURLToPath(import.meta.url)), 'film_screen.py');
export const lendScreen = (log = () => {}, run = ['python3', LEND, String(process.pid)]) => new Promise(res => {
  let p, over = false, hear = null; const said = []; const say = w => { if (hear) hear(w); else said.push(w); };
  const word = ms => new Promise(r => { if (said.length) return r(said.shift()); if (over) return r('no: it ended'); const t = setTimeout(() => { hear = null; r('no answer'); }, ms); hear = w => { clearTimeout(t); hear = null; r(w); }; });
  try { p = spawn(run[0], run.slice(1), {stdio: ['pipe', 'pipe', 'ignore']}); } catch (e) { log('film: the screen cannot be lent:', e.message); return res(null); }
  const end = () => { if (!over) { over = true; say('no: it ended'); } }; p.on('error', end); p.on('close', end); p.stdin.on('error', () => {});
  let buf = ''; p.stdout.setEncoding('utf8'); p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { say(buf.slice(0, i).trim()); buf = buf.slice(i + 1); } });
  word(8000).then(w => { if (w !== 'free') { log('film: the screen cannot be lent:', w); try { p.stdin.end(); } catch {} return res(null); }
    res({back: async () => { try { p.stdin.end('back\n'); } catch {} const b = await word(8000); if (b !== 'back') log('film: the screen did not come back:', b); return b === 'back'; }}); }); });
// (while it is lent, what this program draws is not sent to the screen: the kernel would refuse every picture, with a line in the log for each)
const lendQuiet = async host => { const lent = await lendScreen(host.log), N = host.native; if (!lent) return null; const swap = N && N.swap; if (swap) N.swap = () => {}; return {back: async () => { const ok = await lent.back(); if (swap) N.swap = swap; return ok; }}; };
const noScreen = log => { log('film: this program ends, so the menu starts again with a screen'); process.kill(process.pid, 'SIGTERM'); };
// one request on a player's socket: {"command": [...]} in, the matching {"request_id"} answer out (null when mpv is not there)
let rid = 0;
const ipc = (sock, command) => new Promise(res => { if (!existsSync(sock)) return res(null); const id = ++rid; let buf = '', done = false;
  const end = v => { if (done) return; done = true; try { c.destroy(); } catch {} res(v); };
  const c = netConnect(sock); c.setEncoding('utf8'); c.on('error', () => end(null)); setTimeout(() => end(null), 1500).unref();
  c.on('connect', () => c.write(JSON.stringify({command, request_id: id}) + '\n'));
  c.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(line); if (m.request_id === id) end(m.error === 'success' ? (m.data ?? true) : null); } catch {} } }); });
// NEVER SOUND ALONE: mpv goes on with the sound when it gets no picture. Time that runs with no picture set up, seen twice, ends it (p.blind). A player that answers nothing at all for 10 s ends too: no answer
// is not a yes. What it says of its picture goes into the log once, 5 s after the picture is there: size, frames shown so far, frames dropped
const SILENT = 10e3;
export const seePicture = (p, sock, log, silent = SILENT) => { let blind = 0, heard = performance.now(), busy = false; const t0 = heard, get = n => ipc(sock, ['get_property', n]), over = () => p.exitCode !== null || p.signalCode;
  const end = why => { clearInterval(t); p.blind = true; log('film:', why); try { p.kill('SIGTERM'); } catch {} const k = setTimeout(() => { if (!over()) try { p.kill('SIGKILL'); } catch {} }, 1500); k.unref(); };
  const t = setInterval(async () => { if (over()) return clearInterval(t); if (busy) return; busy = true; try {
    if (await get('pid') !== null) heard = performance.now(); else if (performance.now() - heard > silent && !over()) return end('the player does not answer, so it is stopped');
    if (typeof await get('time-pos') !== 'number') return; const v = await get('vo-configured');
    if (v === true) { clearInterval(t); const ms = Math.round(performance.now() - t0), q = setTimeout(async () => { if (over()) return; const r = []; for (const k of ['width', 'height', 'estimated-frame-number', 'frame-drop-count', 'decoder-frame-drop-count']) r.push(await get(k)); const [w, h, n, a, b] = r; if (n !== null) log('film: picture', w + 'x' + h, 'after', ms, 'ms; 5 s later at frame', n + ',', (a || 0) + (b || 0), 'dropped'); }, 5000); q.unref(); return; }
    if (v === false && ++blind >= 2 && !over()) end('sound and no picture, so it is stopped'); } finally { busy = false; } }, 400); t.unref(); };

export function mountVideo(host) {
  const {G, log, ARG, SITE} = host, V = ARG.verbose ? (...a) => log('video:', ...a) : () => {};
  let caps = null, proc = null, lending = null; const wl = !!process.env.WAYLAND_DISPLAY, FILM = '/tmp/ultra-mpv-film.sock';
  const gst = ['/usr/bin/gst-launch-1.0', '/usr/local/bin/gst-launch-1.0'].find(existsSync);
  const has = el => { try { execFileSync(gst.replace('launch', 'inspect'), [el], {stdio: 'ignore', timeout: 4000}); return true; } catch { return false; } };
  const can = () => {
    if (caps) return caps;
    caps = {hw: false, decoder: null, sink: null, audio: null, player: null};
    // (25 Dec 2026: without a compositor every film goes to mpv. It draws the whole screen, black round the film; what kmssink does with the picture that is there was never seen on a console)
    if (!wl) { caps.player = ['/usr/bin/mpv', '/usr/local/bin/mpv'].find(existsSync) || null; if (caps.player) { V('caps', JSON.stringify(caps)); return caps; } }
    if (gst) {
      // hardware first (stateless hantro/rkvdec, then stateful), software only when no hardware decoder exists
      caps.decoder = ['v4l2slh264dec', 'v4l2h264dec', 'avdec_h264', 'openh264dec'].find(has) || null;
      caps.hw = !!caps.decoder && caps.decoder.startsWith('v4l2');
      caps.sink = process.env.WAYLAND_DISPLAY && has('waylandsink') ? 'waylandsink' : has('kmssink') ? 'kmssink' : has('autovideosink') ? 'autovideosink' : null;
      caps.audio = ['avdec_aac', 'fdkaacdec', 'faad'].find(has) || null;
    }
    if (!caps.decoder || !caps.sink) { caps.decoder = null; caps.player = ['/usr/bin/mpv', '/usr/local/bin/mpv'].find(existsSync) || null; }
    V('caps', JSON.stringify(caps)); return caps;
  };
  const file = url => { const u = String(url).replace(/^https?:\/\/[^/]+\//, '').replace(/[?#].*$/, '');
    const p = u.startsWith('/') ? path.join(SITE, u) : path.join(SITE, host.game || '', u); return path.resolve(p); };
  // the movie's window takes sway's full screen from every other window (sway keeps one per workspace): console proof 12 Dec,
  // the game was left tiled, and once the game's own window was fixed the menu (kiosk) behind it still split the screen at the
  // game's end. So the windows that were full screen before the movie are made full screen again after it, the game's last.
  const sway = (...a) => { const sock = (() => { try { return readdirSync('/run/user/0').find(n => n.startsWith('sway-ipc.')); } catch { return null; } })();
    return execFileSync('swaymsg', a, {encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'], env: {...process.env, ...(sock ? {SWAYSOCK: '/run/user/0/' + sock} : {})}}); };
  let fullBefore = [];
  const fullNow = () => { try { const out = [], walk = n => { if (n.fullscreen_mode === 1 && n.id) out.push({id: n.id, game: n.name === 'ultra-run'}); for (const k of [...(n.nodes || []), ...(n.floating_nodes || [])]) walk(k); };
    walk(JSON.parse(sway('-t', 'get_tree'))); return out.sort((a, b) => a.game - b.game); } catch { return []; } };
  const refull = () => { const list = fullBefore.length ? fullBefore : [{id: 0, game: true}];
    for (const w of list) try { sway(w.id ? '[con_id=' + w.id + ']' : '[title="^ultra-run$"]', 'fullscreen', 'enable'); } catch {} };
  const stop = () => { const p = proc; if (!p) { if (lending) lending.stop = true; return; } p.skipped = true; try { p.kill('SIGINT'); setTimeout(() => { try { if (p.exitCode === null) p.kill('SIGKILL'); } catch {} }, 800).unref(); } catch {} };
  const play = (url, o = {}) => new Promise(async res => {
    if (ARG.offscreen && !ARG.video) return res({ok: false, how: 'offscreen', ms: 0});
    const c = can(), f = file(url); if (!existsSync(f)) return res({ok: false, how: 'missing', ms: 0});
    stop(); const t0 = performance.now(); let args, bin, skipped = false; if (c.sink === 'waylandsink') fullBefore = fullNow();
    if (c.decoder) {
      bin = gst; args = vpuArgs(f, c, o.sound !== false);
    } else if (c.player) { bin = c.player; args = ['--fs', '--no-osc', '--really-quiet', ...(wl ? [] : ['--vo=drm', '--input-ipc-server=' + FILM]), ...(o.sound === false ? ['--no-audio'] : []), f]; }
    else return res({ok: false, how: 'none', ms: 0});
    const how = c.decoder ? (c.hw ? 'hw:' : 'sw:') + c.decoder + '>' + c.sink : 'player:' + path.basename(c.player);
    V('play', f, how); let lent = null; const over = async r => { if (lent && !await lent.back()) noScreen(log); res(r); };
    if (!wl) { if (lending) return res({ok: false, how: 'busy', ms: 0}); const l = lending = {stop: false}; lent = await lendQuiet(host); lending = null; if (!lent) return res({ok: false, how: 'screen', ms: 0}); if (l.stop) return over({ok: true, how, ms: 0, skipped: true}); }
    if (!c.decoder) try { rmSync(FILM, {force: true}); } catch {}
    try { proc = spawn(bin, args, {stdio: ['ignore', 'ignore', 'pipe']}); } catch (e) { proc = null; return over({ok: false, how: 'spawn', ms: 0}); }
    if (!wl && !c.decoder) seePicture(proc, FILM, log);
    let err = ''; proc.stderr.on('data', d => { err = (err + d).slice(-400); });
    const me = proc; me.on('exit', code => { skipped = !!me.skipped; if (proc === me) proc = null; const ms = Math.round(performance.now() - t0); if (c.sink === 'waylandsink') refull();
      if (code && code !== 130 && ms < 1500) V('failed', code, err.trim()); over({ok: !(code && ms < 1500) && !me.blind, how: me.blind ? 'nopicture' : how, ms, skipped}); });
  });
  G.ultraVideo = {play, stop, can, playing: () => !!(proc || lending)};
  host.onFinish && host.onFinish.push(stop);
  host.swayFull = {save: () => { fullBefore = fullNow(); }, back: refull};   /* (the Media app hands the screen to mpv the same way) */
}

// ---- THE MEDIA APP's player (15 Dec, OS features: one Media app, movies, music in the background, photos) ----
// window.ultraMedia, for the home menu's Movies, Music and Photos sections. The lists come from the library service (one shared
// index of the card folders and the second card as External storage, its own lane): GET /library?kind=movies|music|photos|screenshots
// -> [{id,title,path,kind,size,mtime,source:"card"|"external"}], GET /external, POST /eject. LIBRARY is its one address.
// With no service answering, the list is the file named by ULTRA_LIBRARY_STUB (the same JSON, keyed by kind) or empty.
// A plain H.264 MP4/MOV movie plays on the VPU (gst-launch, movieRoute; GStreamer is LGPL-2.1-or-later, run as its own process); else
// playback is Debian's mpv, driven over its JSON IPC socket (--input-ipc-server). A movie is mpv full screen: under sway it is its own
// full-screen window and the menu's windows are made full screen again after it (as ultraVideo does); on bare KMS mpv takes the
// screen (--vo=drm). Where it stopped is kept by mpv's watch-later files, so a movie starts again where it was left. Music is mpv
// --no-video, started detached so it plays on over the menu and over games, and the menu reconnects to its socket when it starts.
export const LIBRARY = process.env.ULTRA_LIBRARY || 'http://127.0.0.1:8738';
const SOCKS = process.env.ULTRA_SOCK_DIR || '/tmp', SOCK = {movie: SOCKS + '/ultra-mpv-movie.sock', music: SOCKS + '/ultra-mpv-music.sock'};   /* (the folder is named by tests only: two of them on one machine took each other's film away) */
export function mountMedia(host) {
  const {G, log, ARG} = host, V = ARG.verbose ? (...a) => log('media:', ...a) : () => {};
  const mpv = [process.env.ULTRA_MPV || '/usr/bin/mpv', '/usr/local/bin/mpv'].find(existsSync) || null;
  const resumeDir = path.join(host.HERE || '.', 'state', '_media', 'resume'); try { mkdirSync(resumeDir, {recursive: true}); } catch {}
  const stub = () => { try { return JSON.parse(readFileSync(process.env.ULTRA_LIBRARY_STUB, 'utf8')); } catch { return {}; } };
  const get = async (p, kind) => { try { const r = await fetch(LIBRARY + p, {signal: AbortSignal.timeout(2500)}); if (r.ok) return await r.json(); } catch {} const s = stub(); return kind ? s[kind] || [] : s.external || null; };
  const list = kind => get('/library?kind=' + encodeURIComponent(kind), kind);
  // THE LAST LIST, AT ONCE (20 Dec 2026: the library service starts when somebody asks, so its first answer takes a moment): what it kept, this start's or the card's copy. null: nothing kept. fresh() is the service's own word, or null
  // when it gave none, so that a slow start never turns a good list into an empty one
  const KEPT = [path.join(process.env.R36_LIBRARY || '/run/r36-library', 'index.json'), process.env.R36_LIBRARY_KEEP || '/var/cache/r36/library-index.json'];
  // (Photos holds the pictures of the screen too, SELECT + R1: the service keeps them as a list of their own)
  const shotPic = i => i.kind === 'screenshots' && /\.(png|jpe?g)$/i.test(i.path || '');
  const saved = kind => { for (const f of KEPT) try { const l = JSON.parse(readFileSync(f, 'utf8')); if (Array.isArray(l)) return l.filter(i => i && (i.kind === kind || kind === 'photos' && shotPic(i))); } catch {} return null; };
  const fresh = async kind => { if (kind === 'photos') { const l = await fresh1(kind); return l && [...l.filter(i => i && i.kind !== 'screenshots'), ...(await fresh1('screenshots') || []).filter(i => i && shotPic(i))]; } return fresh1(kind); };
  const fresh1 = async kind => { try { const r = await fetch(LIBRARY + '/library?kind=' + encodeURIComponent(kind), {signal: AbortSignal.timeout(25000)}); if (r.ok) return await r.json(); } catch {} return process.env.ULTRA_LIBRARY_STUB ? stub()[kind] || [] : null; };
  const external = () => get('/external');
  // Remove with Undo (the Media page's Y): the library service moves the file to <drive>/.trash/<token>/, restore puts it back
  const post = async (p, body) => { try { const r = await fetch(LIBRARY + p, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), signal: AbortSignal.timeout(8000)}); return await r.json(); } catch { return {ok: false}; } };
  const remove = file => post('/remove', {path: file}), restore = token => post('/restore', {token}), gone = token => post('/gone', {token});
  const eject = async () => { try { const r = await fetch(LIBRARY + '/eject', {method: 'POST', signal: AbortSignal.timeout(8000)}); return r.ok ? await r.json().catch(() => ({ok: true})) : {ok: false}; } catch { return {ok: false}; } };
  const base = ['--no-terminal', '--really-quiet', '--watch-later-directory=' + resumeDir, '--save-position-on-quit', '--resume-playback=yes'];
  // a movie: the screen goes to the player until it ends (B stops it, keeping the place), then comes back to the menu.
  // The player is chosen by movieRoute: the VPU (gst-launch) for plain H.264 MP4/MOV, mpv for the rest. gst-launch cannot pause,
  // seek or start part way, so on the VPU the place is kept here (<md5>.vpu, seconds played) and a pause or a seek that
  // was really asked for (games/_home/film.mjs: two presses) hands the movie to mpv at that place, a single press never; a movie with a kept place starts in mpv (--start), as mpv's own resume does.
  let movieProc = null, movieRun = null, lending = null, lentNow = false; const wl = !!process.env.WAYLAND_DISPLAY;
  const vpuPos = f => path.join(resumeDir, createHash('md5').update(f).digest('hex').toUpperCase() + '.vpu');
  const keptAt = f => { try { return Math.max(0, Number(readFileSync(vpuPos(f), 'utf8')) || 0); } catch {} return existsSync(path.join(resumeDir, createHash('md5').update(f).digest('hex').toUpperCase())) ? -1 : 0; };
  /** where a film was left, in seconds: 0 never or from its start, -1 kept but not known where. (mpv's own file says "start=754.2") */
  const kept = f => { const n = keptAt(f); if (n >= 0) return n; try { const m = /^start=([\d.]+)/m.exec(readFileSync(path.join(resumeDir, createHash('md5').update(f).digest('hex').toUpperCase()), 'utf8')); return m ? +m[1] : -1; } catch { return -1; } };
  const subsBeside = f => { const b = f.replace(/\.[^./]+$/, ''); return ['.srt', '.ass', '.ssa', '.vtt'].some(e => existsSync(b + e)); };
  // (the player writes the place only when it is asked to leave. Ended by the system or by us, or gone by itself, it writes nothing, whatever it says at its end: then the last place it told is kept, in its own way)
  const keepPlace = run => { if (!run || run.kind !== 'mpv' || !(run.last > 5)) return; const f = path.join(resumeDir, createHash('md5').update(run.file).digest('hex').toUpperCase()); if (!existsSync(f)) try { writeFileSync(f, 'start=' + run.last.toFixed(1) + '\n'); } catch {} };
  const playMpv = (file, extra, done) => {
    try { rmSync(SOCK.movie, {force: true}); } catch {}
    const args = [...base, ...extra, '--fs', '--no-osc', '--osd-level=0', '--input-ipc-server=' + SOCK.movie, ...(wl ? [] : ['--vo=drm']), file];
    try { movieProc = spawn(mpv, args, {stdio: 'ignore'}); } catch { movieProc = null; return done({ok: false, how: 'spawn'}); }
    const run = movieRun = {kind: 'mpv', file, done, last: 0}, me = movieProc, look = ms => setTimeout(async () => { if (movieProc !== me) return; const p = await ipc(SOCK.movie, ['get_property', 'time-pos']); if (typeof p === 'number') run.last = p; look(10000); }, ms).unref(); look(3000); me.on('exit', (code, sig) => { if (code !== 0 || run.told) keepPlace(run); if (movieProc !== me) return; movieProc = null; movieRun = null; if ((code || sig) && !run.stopped) log('film: the player ended with', code ?? sig); done({ok: !me.blind && (code === 0 || !!run.stopped), how: me.blind ? 'nopicture' : 'mpv', ended: code === 0 && !run.stopped && !me.blind}); });
    if (!wl) seePicture(me, SOCK.movie, log); };
  const playVpu = (file, vc, done, sound) => {
    const bin = ['/usr/bin/gst-launch-1.0', '/usr/local/bin/gst-launch-1.0'].find(existsSync);
    try { movieProc = spawn(bin, vpuArgs(file, vc, sound), {stdio: 'ignore'}); } catch { movieProc = null; return done({ok: false, how: 'spawn'}); }
    const me = movieProc, run = movieRun = {kind: 'vpu', file, done, t0: performance.now(), at: () => Math.max(0, (performance.now() - run.t0) / 1000 - 2)};
    me.on('exit', code => { if (movieProc === me) movieProc = null; if (movieRun === run) movieRun = null; if (run.handed) return;   /* (mpv has it now) */
      try { if (run.stopped) writeFileSync(vpuPos(file), String(Math.floor(run.at()))); else if (!code) rmSync(vpuPos(file), {force: true}); } catch {}
      done({ok: !code || !!run.stopped, how: 'vpu', ended: !code && !run.stopped}); }); };
  /** o.from: where to start, in seconds (0: from the beginning); left out: where it was left. o.loop: again and again. -> {ok, how, ms, ended: it played to its end} */
  const movie = (file, {from = null, loop = false} = {}) => new Promise(res => { let back = res; (async () => {   /* (back: how the menu gets its screen again. Whatever goes wrong in here ends in it: a film that cannot be opened is never a menu that waits for ever) */
    if (ARG.offscreen && !ARG.video) return res({ok: false, how: 'offscreen'});
    if (!existsSync(file)) return res({ok: false, how: 'missing'});
    const vc = G.ultraVideo && G.ultraVideo.can ? G.ultraVideo.can() : null; if (from !== null) for (const f of [vpuPos(file), path.join(resumeDir, createHash('md5').update(file).digest('hex').toUpperCase())]) try { rmSync(f, {force: true}); } catch {}
    const at = from !== null ? Math.max(0, from) : keptAt(file);
    const pr = probeMp4(file), route = !wl && mpv ? 'mpv' : movieRoute(pr, vc, {mpv: !!mpv, resumeAt: at, subs: subsBeside(file)});
    if (route === 'none') return res({ok: false, how: 'none'});
    if (wl && host.swayFull) host.swayFull.save();
    V('movie', file, route, at); const t0 = performance.now(); let over = false, lent = null;
    const done = async r => { if (over) return; over = true; if (wl && host.swayFull) host.swayFull.back(); if (lent && !await lent.back()) noScreen(log); lentNow = false; res({...r, ms: Math.round(performance.now() - t0)}); };
    back = done;
    if (!wl) { if (lending) return res({ok: false, how: 'busy'}); const l = lending = {stop: false}; lent = await lendQuiet(host); lending = null; if (!lent) return res({ok: false, how: 'screen'}); lentNow = true; if (l.stop) return done({ok: true, how: route}); }
    if (route === 'vpu') { if (at > 0) try { rmSync(vpuPos(file), {force: true}); } catch {}   /* (no mpv: the VPU starts it from the top) */ return playVpu(file, vc, done, !!(pr && pr.audio.length)); }
    playMpv(file, [...(at > 0 ? ['--start=' + at, '--resume-playback=no'] : []), ...(loop ? ['--loop-file=inf'] : [])], r => { if (at > 0 && r.ok) try { rmSync(vpuPos(file), {force: true}); } catch {} done(r); }); 
    })().catch(e => { log('film: it could not be opened:', e.message); lending = null; back({ok: false, how: 'fault'}); }); });
  // LEAVING IS ASKED, AND THEN MADE SURE OF: a player that does not listen yet, hangs or does not answer is told to end by the system, after 2 s it is ended, and after 3.5 s the menu is back whatever became of it
  const leave = run => { const p = movieProc; if (run.leaving || !p) return true; run.leaving = run.stopped = true; const on = () => movieProc === p && p.exitCode === null && !p.signalCode, kill = s => { try { p.kill(s); } catch {} };
    if (run.kind === 'vpu') kill('SIGINT'); else ipc(SOCK.movie, ['quit']).then(r => { if (r === null && on()) { run.told = true; kill('SIGTERM'); } });
    setTimeout(() => { if (on()) { log('film: the player did not leave, so it is ended'); kill('SIGKILL'); } }, 2000); setTimeout(() => { if (movieProc !== p) return; log('film: the player did not go; the menu goes on without it'); movieProc = movieRun = null; run.done({ok: true, how: 'hung'}); }, 3500); return true; };
  const movieCmd = async c => { const run = movieRun;
    if (!run && lending) { if (c[0] === 'quit') lending.stop = true; return null; }
    if (!run || run.kind !== 'vpu') { if (c[0] !== 'quit' || !run) return ipc(SOCK.movie, c);
      return leave(run); }
    if (c[0] === 'quit' || !mpv) { return c[0] === 'quit' ? leave(run) : null; }
    // pause, seek or volume on the VPU: mpv takes over at the place reached (paused for A, moved for a seek), then gets the volume key
    const pos = Math.max(0, run.at() + (c[0] === 'seek' ? Number(c[1]) || 0 : 0)), p = movieProc;
    run.handed = true; try { p.kill('SIGINT'); } catch {}
    await new Promise(r => { if (!p || p.exitCode !== null) return r(); p.once('exit', r); setTimeout(r, 1200).unref(); });
    try { rmSync(vpuPos(run.file), {force: true}); } catch {}
    playMpv(run.file, ['--start=' + Math.floor(pos), '--resume-playback=no', ...(c[0] === 'cycle' && c[1] === 'pause' ? ['--pause'] : [])], r => run.done(r));
    if (c[0] === 'add') setTimeout(() => ipc(SOCK.movie, c), 900);
    return true; };
  // EVERY BUTTON GOES TO THE FILM while one is on, and to nothing else: f(name, down). takeButtons gives back the function that ends it. On a console the names come from the pad itself (each as it is printed,
  // whatever layout the player has for games); without a pad, from the keys. The volume, brightness and power keys are the system's. Settings (SELECT + L1), the picture combo, a question that waits under the film and the home
  // button hear nothing meanwhile (host.filmTakes: ultra-run.mjs sendKey, ultra_settings.mjs, ultra_system.mjs).
  const PADS = {0x130: 'B', 0x131: 'A', 0x133: 'X', 0x134: 'Y', 0x136: 'L1', 0x137: 'R1', 0x138: 'L2', 0x139: 'R2', 0x13a: 'SELECT', 0x13b: 'START', 0x13c: 'FN', 0x13d: 'L3', 0x13e: 'R3', 0x220: 'UP', 0x221: 'DOWN', 0x222: 'LEFT', 0x223: 'RIGHT'};
  const KEYS = {ArrowLeft: 'left', ArrowRight: 'right', PageUp: 'up', ArrowUp: 'up', PageDown: 'down', ArrowDown: 'down', Enter: 'a', Escape: 'start', c: 'select'}, named = new Map(), stick = [0, 0], want = [], OPENS = [0x13a, 0x13b]; let takes = null, third = false, homeWas = null;
  const byPad = () => !!(host.pad && (host.pad.real || host.fullPad || ARG.padev || ARG.padraw)), give = (n, down) => { try { takes && takes(n, down); } catch (e) { host.fault ? host.fault(e) : log('film:', e.message); } };
  const takeButtons = f => { if (!want.length) homeWas = host.onHome; want.push(f); takes = f; named.clear(); stick[0] = stick[1] = 0; host.onHome = () => true;
    host.filmTakes = (down, key, repeat) => { if (/volume|power|bright/i.test(key)) return false; if (byPad() || repeat) return true; const n = down ? KEYS[key] || (key === ' ' ? button().toLowerCase() : key) : named.get(key); if (down) named.set(key, n); else named.delete(key); if (down && n !== 'select' && n !== 'start') third = true; if (n) give(n, down); return true; };
    return () => { const i = want.indexOf(f); if (i < 0) return; want.splice(i, 1); if (takes === f) named.clear(); takes = want[want.length - 1] || null; if (!takes) { host.filmTakes = null; host.onHome = homeWas; } }; };   /* (the last who asked has them: the power warning over a film gives them back to the film) */
  if (host.pad && host.pad.on) host.pad.on((type, code, v) => { if (!takes) return;
    if (type === 3 && code < 2) { const a = host.pad.norm(v), d = a < -.6 ? -1 : a > .6 ? 1 : Math.abs(a) < .35 ? 0 : stick[code], old = stick[code], n = k => code ? k < 0 ? 'up' : 'down' : k < 0 ? 'left' : 'right'; if (d === old) return; stick[code] = d; if (old) give(n(old), false); if (d) give(n(d), true); return; }
    if (type !== 1 || !PADS[code]) return; if (v && !OPENS.includes(code)) third = true; if (v) named.set(code, PADS[code].toLowerCase()); const n = named.get(code); if (!v) named.delete(code); if (n) give(n, !!v); });
  /** SELECT and START are both down, this moment, and no other button is, nor was one pressed since the last time this was asked: the buttons' own state, no count of presses. (A stick is no button: a worn one must not keep a film locked) */
  const bothHeld = () => { const other = third; third = false; if (other) return false; if (byPad()) return OPENS.every(c => host.pad.held(c)) && !Object.keys(PADS).some(c => !OPENS.includes(+c) && host.pad.held(+c)); const l = [...named.values()]; return l.length === 2 && l.includes('select') && l.includes('start'); };
  // WHAT IS DRAWN OVER A FILM (25 Dec 2026): what the menu draws is laid over the picture by the player itself (mpv's overlay-add), because the menu's own screen is lent to it. filmNow() -> {pos, dur, paused, w, h}, or null.
  // filmBar({rgba, w, h, x, y}) -> true when the player took it; filmBar(null) takes it away. Each picture is a file of its own: the player may still be reading the one before
  const BAR = path.join(process.env.ULTRA_FILM_BAR_DIR || '/tmp', 'ultra-film-bar'); let barN = 0, barOn = false;
  const filmNow = async () => { const run = movieRun; if (!run) return null; if (run.kind === 'vpu') return {pos: run.at(), dur: 0, paused: false};
    const [pos, dur, paused, w, h] = await Promise.all(['time-pos', 'duration', 'pause', 'osd-width', 'osd-height'].map(p => ipc(SOCK.movie, ['get_property', p]))); return typeof pos === 'number' ? {pos, dur: dur || 0, paused: paused === true, w: w || 0, h: h || 0} : null; };
  // THE POWER WARNING OVER A FILM (ultra_system.mjs): the film stands still, the console's own picture lies over all of it (a second overlay), and the film hears no button until a moment after. A player that cannot stand still or take a
  // picture is left, its place kept, and the warning has the console's own screen. free(true): the film is not to go on
  let above = false, barLast = null; const over = async () => { if (!movieRun || above) return null; const run0 = await filmNow(); if (!run0 || !movieRun || above) return null;   /* (still starting: asked again) */ const stood = run0.paused, F = path.join(process.env.ULTRA_FILM_BAR_DIR || '/tmp', 'ultra-film-over'), free = takeButtons(() => {}); let n = 0, bad = 0, ended = false;
    if (!mpv && !stood) { movieCmd(['quit']); setTimeout(free, 400); return null; } above = true; await filmBar0(null); if (!stood) await movieCmd(['cycle', 'pause']);
    const gone = f => { try { rmSync(F + f, {force: true}); } catch {} };
    return {draw: async c => { if (ended || !movieRun) return; const w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data, b = Buffer.allocUnsafe(w * h * 4); for (let i = 0; i < d.length; i += 4) { b[i] = d[i + 2]; b[i + 1] = d[i + 1]; b[i + 2] = d[i]; b[i + 3] = 255; }
        const [ow, oh] = await Promise.all(['osd-width', 'osd-height'].map(p => ipc(SOCK.movie, ['get_property', p]))), k = ++n; let ok = null; if (ow && !ended) try { writeFileSync(F + k, b); ok = await ipc(SOCK.movie, ['overlay-add', 2, Math.max(0, Math.round((ow - w) / 2)), Math.max(0, Math.round((oh - h) / 2)), F + k, 0, 'bgra', w, h, w * 4]); } catch {} gone(k - 1); if (ended) { gone(k); if (movieRun) ipc(SOCK.movie, ['overlay-remove', 2]); } else if (ok !== null) bad = 0; else if (++bad === 4 && movieRun) { log('film: the warning cannot be drawn over it, so it is left'); movieCmd(['quit']); } },
      free: async stop => { if (ended) return; ended = true; above = false; setTimeout(free, 400); if (movieRun && !stop) { await ipc(SOCK.movie, ['overlay-remove', 2]); if (barLast) await filmBar0(barLast); if (!stood) await movieCmd(['cycle', 'pause']); } gone(n); }}; };
  const filmBar = async b => { barLast = b; return above ? !!b || undefined : filmBar0(b); };
  const filmBar0 = async b => { const run = movieRun, old = BAR + barN; if (!b || !run || run.kind === 'vpu') { if (barOn) { barOn = false; if (run) await ipc(SOCK.movie, ['overlay-remove', 1]); try { rmSync(old, {force: true}); } catch {} } return; }
    const {rgba, w, h, x = 0, y} = b, d = Buffer.allocUnsafe(w * h * 4); for (let i = 0; i < d.length; i += 4) { const a = rgba[i + 3]; d[i] = rgba[i + 2] * a / 255; d[i + 1] = rgba[i + 1] * a / 255; d[i + 2] = rgba[i] * a / 255; d[i + 3] = a; }   /* (blue first, and each colour already times how solid it is) */
    const f = BAR + ++barN; try { rmSync(f, {force: true}); writeFileSync(f, d); } catch (e) { return V('film bar', e.message); } barOn = true; const ok = await ipc(SOCK.movie, ['overlay-add', 1, x, y, f, 0, 'bgra', w, h, w * 4]); if (ok === null) V('film bar: the player did not take it'); try { rmSync(old, {force: true}); if (!barOn) { rmSync(f, {force: true}); if (movieRun) await ipc(SOCK.movie, ['overlay-remove', 1]); } } catch {} return ok !== null; };
  // music: one detached mpv, the list as its playlist; it outlives this menu
  // (28 Dec 2026) WHAT COMES AFTER THIS SONG, mode: 'auto' the next in the list; 'loop' itself, again and again; 'one' nothing. mpv has no word for the last: the song that plays is moved to the end of the list, and back when another
  // mode is chosen. Where it stood is written on the player itself (script-opts r36-at, -1: nothing was moved), because the player outlives this menu
  const music = async (files, at = 0, mode = 'auto') => { const was = mode === 'one' ? at : -1; if (was >= 0) { files = [...files.slice(0, at), ...files.slice(at + 1), files[at]]; at = files.length - 1; } if (!mpv || !files.length) return false; await ipc(SOCK.music, ['quit']); try { rmSync(SOCK.music, {force: true}); } catch {}
    const p = spawn(mpv, [...base, '--no-video', '--idle=no', '--input-ipc-server=' + SOCK.music, '--playlist-start=' + at, '--loop-file=' + (mode === 'loop' ? 'inf' : 'no'), '--script-opts=r36-at=' + was, ...files], {stdio: 'ignore', detached: true}); p.unref(); V('music', files[at]); npWrite(files[at].split('/').pop().replace(/\.[^.]+$/, '')); setTimeout(npWatch, 1500); return true; };
  let modeQ = Promise.resolve(); const setMode = async mode => { if (await ipc(SOCK.music, ['set_property', 'loop-file', mode === 'loop' ? 'inf' : 'no']) === null) return false;
    const [o, pos, n] = await Promise.all(['script-opts', 'playlist-pos', 'playlist-count'].map(p => ipc(SOCK.music, ['get_property', p]))), at = Number((o || {})['r36-at'] ?? -1), note = i => ipc(SOCK.music, ['change-list', 'script-opts', 'append', 'r36-at=' + i]);
    if (mode === 'one' && at < 0 && pos >= 0) { await ipc(SOCK.music, ['playlist-move', pos, n]); await note(pos); } else if (mode !== 'one' && at >= 0) { await ipc(SOCK.music, ['playlist-move', n - 1, at]); await note(-1); } return true; };
  /** another mode while a song plays: it plays on, only what comes after it changes. One after the other, however fast they are asked for */
  const musicMode = mode => modeQ = modeQ.then(() => setMode(mode)).catch(() => false);
  /** the film that plays begins again at its end, or not (one that plays on the hardware decoder's own player cannot: the menu then starts it again) */
  const movieLoop = on => movieRun && movieRun.kind === 'mpv' ? ipc(SOCK.movie, ['set_property', 'loop-file', on ? 'inf' : 'no']) : Promise.resolve(null);
  const musicCmd = c => ipc(SOCK.music, c);
  const nowPlaying = async () => { const t = await ipc(SOCK.music, ['get_property', 'media-title']); if (t === null) return null;
    const [file, pause, pos, dur] = await Promise.all([ipc(SOCK.music, ['get_property', 'path']), ipc(SOCK.music, ['get_property', 'pause']), ipc(SOCK.music, ['get_property', 'time-pos']), ipc(SOCK.music, ['get_property', 'duration'])]);
    return {title: String(t), path: file === null ? '' : String(file), paused: !!pause, pos: pos || 0, dur: dur || 0}; };
  // the one line the status bar shows (ultra_system.mjs): the title while music plays, no file when it stops; checked every 2 s while music is on
  const NP = process.env.ULTRA_NOW_PLAYING || '/run/ultra-now-playing'; let npT = null, npLast = null;
  const npWrite = t => { if (t === npLast) return; npLast = t; try { if (t) writeFileSync(NP, t + '\n'); else rmSync(NP, {force: true}); } catch {} };
  const npWatch = () => { if (npT) return; npT = setInterval(async () => { const n = await nowPlaying(); npWrite(n ? n.title : null); if (!n) { clearInterval(npT); npT = null; } }, 2000); npT.unref && npT.unref(); };
  const photo = async file => { try { const b = readFileSync(file); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch { return null; } };
  // B, R1, L2 and R2 all arrive as a space (ultra_pad.mjs); the pad says which it was ('B' when it cannot tell)
  const NAMES = {0x130: 'B', 0x137: 'R1', 0x138: 'L2', 0x139: 'R2'};
  const button = () => { const p = host.pad; return (p && p.live && p.live() && NAMES[p.recent([0x130, 0x137, 0x138, 0x139], 250)]) || 'B'; };
  G.ultraMedia = {LIBRARY, can: () => !!mpv || !!(G.ultraVideo && G.ultraVideo.can().hw), list, saved, fresh, external, eject, remove, restore, gone, movie, kept, movieCmd, takeButtons, bothHeld, filmNow, filmBar, over, movieOn: () => !!(movieProc || lending || lentNow), movieLoop, music, musicMode, musicCmd, nowPlaying, photo, button};
  /* (told directly: a word over its socket was not sent any more once this program ended, so the player outlived the menu, and took the next film's socket away at its own end; 26 Dec, on the laptop) */ host.endFilm = () => { if (movieProc) keepPlace(movieRun); if (movieProc) try { movieProc.kill(movieRun && movieRun.kind === 'vpu' ? 'SIGINT' : 'SIGTERM'); } catch {} }; host.onFinish && host.onFinish.push(host.endFilm);   /* (music keeps playing: it is detached on purpose) */
}
