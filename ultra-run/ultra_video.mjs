// Checked-against: ultra-run/compat/ULTRA-UNLOCKS.md 2 (hantro VPU at /dev/video1, GStreamer v4l2slh264dec: a 720p30 clip
// paced at 3 % of one core, software ffmpeg 4 threads 114 %), the 12 Dec 2026 probe (unlocks2-20261212/probe.sh: on the
// Ultra gst-launch-1.0 has qtdemux, h264parse, v4l2slh264dec, waylandsink, kmssink; no avdec/openh264; /usr/bin/ffmpeg is
// broken; no mpv) and ultra_rumble.mjs (how a host feature mounts: window.<name>, quiet no-op when absent).
// MOVIES FOR GAMES: window.ultraVideo.play(url, {skip}) -> Promise<{ok, how, ms}> plays an H.264 .mp4 (intro, cutscene) full
// screen over the game, on the hardware decoder when the device has one; a software decoder only when the hardware one is
// missing; {ok:false, how:'none'} when nothing can play it (the game then just goes on). ultraVideo.stop() ends it (skip).
// ultraVideo.can() says which path would be used. The movie is its own Wayland window (sway makes it full screen over the
// game) or, with no compositor, kmssink. The game keeps running underneath; the shell (kit/shell) holds play while it shows.
import {existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, openSync, readSync, fstatSync, closeSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {connect as netConnect} from 'node:net';
import {spawn, execFileSync} from 'node:child_process';
import path from 'node:path';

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

export function mountVideo(host) {
  const {G, log, ARG, SITE} = host, V = ARG.verbose ? (...a) => log('video:', ...a) : () => {};
  let caps = null, proc = null;
  const gst = ['/usr/bin/gst-launch-1.0', '/usr/local/bin/gst-launch-1.0'].find(existsSync);
  const has = el => { try { execFileSync(gst.replace('launch', 'inspect'), [el], {stdio: 'ignore', timeout: 4000}); return true; } catch { return false; } };
  const can = () => {
    if (caps) return caps;
    caps = {hw: false, decoder: null, sink: null, audio: null, player: null};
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
  const stop = () => { const p = proc; if (!p) return; p.skipped = true; try { p.kill('SIGINT'); setTimeout(() => { try { if (p.exitCode === null) p.kill('SIGKILL'); } catch {} }, 800).unref(); } catch {} };
  const play = (url, o = {}) => new Promise(res => {
    if (ARG.offscreen && !ARG.video) return res({ok: false, how: 'offscreen', ms: 0});
    const c = can(), f = file(url); if (!existsSync(f)) return res({ok: false, how: 'missing', ms: 0});
    stop(); const t0 = performance.now(); let args, bin, skipped = false; if (c.sink === 'waylandsink') fullBefore = fullNow();
    if (c.decoder) {
      bin = gst; args = vpuArgs(f, c, o.sound !== false);
    } else if (c.player) { bin = c.player; args = ['--fs', '--no-osc', '--really-quiet', f]; }
    else return res({ok: false, how: 'none', ms: 0});
    const how = c.decoder ? (c.hw ? 'hw:' : 'sw:') + c.decoder + '>' + c.sink : 'player:' + path.basename(c.player);
    V('play', f, how);
    try { proc = spawn(bin, args, {stdio: ['ignore', 'ignore', 'pipe']}); } catch (e) { proc = null; return res({ok: false, how: 'spawn', ms: 0}); }
    let err = ''; proc.stderr.on('data', d => { err = (err + d).slice(-400); });
    const me = proc; me.on('exit', code => { skipped = !!me.skipped; if (proc === me) proc = null; const ms = Math.round(performance.now() - t0); if (c.sink === 'waylandsink') refull();
      if (code && code !== 130 && ms < 1500) V('failed', code, err.trim()); res({ok: !(code && ms < 1500), how, ms, skipped}); });
  });
  G.ultraVideo = {play, stop, can, playing: () => !!proc};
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
const SOCK = {movie: '/tmp/ultra-mpv-movie.sock', music: '/tmp/ultra-mpv-music.sock'};
export function mountMedia(host) {
  const {G, log, ARG} = host, V = ARG.verbose ? (...a) => log('media:', ...a) : () => {};
  const mpv = ['/usr/bin/mpv', '/usr/local/bin/mpv'].find(existsSync) || null;
  const resumeDir = path.join(host.HERE || '.', 'state', '_media', 'resume'); try { mkdirSync(resumeDir, {recursive: true}); } catch {}
  // one request on the socket: {"command": [...]} in, the matching {"request_id"} answer out (null when mpv is not there)
  let rid = 0;
  const ipc = (sock, command) => new Promise(res => { if (!existsSync(sock)) return res(null); const id = ++rid; let buf = '', done = false;
    const end = v => { if (done) return; done = true; try { c.destroy(); } catch {} res(v); };
    const c = netConnect(sock); c.setEncoding('utf8'); c.on('error', () => end(null)); setTimeout(() => end(null), 1500).unref();
    c.on('connect', () => c.write(JSON.stringify({command, request_id: id}) + '\n'));
    c.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(line); if (m.request_id === id) end(m.error === 'success' ? (m.data ?? true) : null); } catch {} } }); });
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
  const remove = file => post('/remove', {path: file}), restore = token => post('/restore', {token});
  const eject = async () => { try { const r = await fetch(LIBRARY + '/eject', {method: 'POST', signal: AbortSignal.timeout(8000)}); return r.ok ? await r.json().catch(() => ({ok: true})) : {ok: false}; } catch { return {ok: false}; } };
  const base = ['--no-terminal', '--really-quiet', '--watch-later-directory=' + resumeDir, '--save-position-on-quit', '--resume-playback=yes'];
  // a movie: the screen goes to the player until it ends (B stops it, keeping the place), then comes back to the menu.
  // The player is chosen by movieRoute: the VPU (gst-launch) for plain H.264 MP4/MOV, mpv for the rest. gst-launch cannot pause,
  // seek or start part way, so on the VPU the place is kept here (<md5>.vpu, seconds played) and any key but B (pause, seek,
  // volume) hands the movie to mpv at that place; a movie with a kept place starts in mpv (--start), as mpv's own resume does.
  let movieProc = null, movieRun = null;
  const vpuPos = f => path.join(resumeDir, createHash('md5').update(f).digest('hex').toUpperCase() + '.vpu');
  const keptAt = f => { try { return Math.max(0, Number(readFileSync(vpuPos(f), 'utf8')) || 0); } catch {} return existsSync(path.join(resumeDir, createHash('md5').update(f).digest('hex').toUpperCase())) ? -1 : 0; };
  const subsBeside = f => { const b = f.replace(/\.[^./]+$/, ''); return ['.srt', '.ass', '.ssa', '.vtt'].some(e => existsSync(b + e)); };
  const playMpv = (file, extra, done) => {
    try { rmSync(SOCK.movie, {force: true}); } catch {}
    const wl = !!process.env.WAYLAND_DISPLAY, args = [...base, ...extra, '--fs', '--no-osc', '--osd-level=1', '--input-ipc-server=' + SOCK.movie, ...(wl ? [] : ['--vo=drm']), file];
    try { movieProc = spawn(mpv, args, {stdio: 'ignore'}); } catch { movieProc = null; return done({ok: false, how: 'spawn'}); }
    movieRun = {kind: 'mpv'}; const me = movieProc; me.on('exit', code => { if (movieProc !== me) return; movieProc = null; movieRun = null; done({ok: !code, how: 'mpv'}); }); };
  const playVpu = (file, vc, done, sound) => {
    const bin = ['/usr/bin/gst-launch-1.0', '/usr/local/bin/gst-launch-1.0'].find(existsSync);
    try { movieProc = spawn(bin, vpuArgs(file, vc, sound), {stdio: 'ignore'}); } catch { movieProc = null; return done({ok: false, how: 'spawn'}); }
    const me = movieProc, run = movieRun = {kind: 'vpu', file, done, t0: performance.now(), at: () => Math.max(0, (performance.now() - run.t0) / 1000 - 2)};
    me.on('exit', code => { if (movieProc === me) movieProc = null; if (movieRun === run) movieRun = null; if (run.handed) return;   /* (mpv has it now) */
      try { if (run.stopped) writeFileSync(vpuPos(file), String(Math.floor(run.at()))); else if (!code) rmSync(vpuPos(file), {force: true}); } catch {}
      done({ok: !code || !!run.stopped, how: 'vpu'}); }); };
  const movie = file => new Promise(res => {
    if (ARG.offscreen && !ARG.video) return res({ok: false, how: 'offscreen'});
    if (!existsSync(file)) return res({ok: false, how: 'missing'});
    const vc = G.ultraVideo && G.ultraVideo.can ? G.ultraVideo.can() : null, at = keptAt(file);
    const pr = probeMp4(file), route = movieRoute(pr, vc, {mpv: !!mpv, resumeAt: at, subs: subsBeside(file)});
    if (route === 'none') return res({ok: false, how: 'none'});
    const wl = !!process.env.WAYLAND_DISPLAY; if (wl && host.swayFull) host.swayFull.save();
    V('movie', file, route, at); const t0 = performance.now(); let over = false;
    const done = r => { if (over) return; over = true; if (wl && host.swayFull) host.swayFull.back(); res({...r, ms: Math.round(performance.now() - t0)}); };
    if (route === 'vpu') { if (at > 0) try { rmSync(vpuPos(file), {force: true}); } catch {}   /* (no mpv: the VPU starts it from the top) */ return playVpu(file, vc, done, !!(pr && pr.audio.length)); }
    playMpv(file, at > 0 ? ['--start=' + at, '--resume-playback=no'] : [], r => { if (at > 0 && r.ok) try { rmSync(vpuPos(file), {force: true}); } catch {} done(r); }); });
  const movieCmd = async c => { const run = movieRun;
    if (!run || run.kind !== 'vpu') return ipc(SOCK.movie, c);
    if (c[0] === 'quit' || !mpv) { if (c[0] === 'quit') { run.stopped = true; try { movieProc.kill('SIGINT'); } catch {} } return c[0] === 'quit' || null; }
    // pause, seek or volume on the VPU: mpv takes over at the place reached (paused for A, moved for a seek), then gets the volume key
    const pos = Math.max(0, run.at() + (c[0] === 'seek' ? Number(c[1]) || 0 : 0)), p = movieProc;
    run.handed = true; try { p.kill('SIGINT'); } catch {}
    await new Promise(r => { if (!p || p.exitCode !== null) return r(); p.once('exit', r); setTimeout(r, 1200).unref(); });
    try { rmSync(vpuPos(run.file), {force: true}); } catch {}
    playMpv(run.file, ['--start=' + Math.floor(pos), '--resume-playback=no', ...(c[0] === 'cycle' && c[1] === 'pause' ? ['--pause'] : [])], r => run.done(r));
    if (c[0] === 'add') setTimeout(() => ipc(SOCK.movie, c), 900);
    return true; };
  // music: one detached mpv, the list as its playlist; it outlives this menu
  const music = async (files, at = 0) => { if (!mpv || !files.length) return false; await ipc(SOCK.music, ['quit']); try { rmSync(SOCK.music, {force: true}); } catch {}
    const p = spawn(mpv, [...base, '--no-video', '--idle=no', '--input-ipc-server=' + SOCK.music, '--playlist-start=' + at, ...files], {stdio: 'ignore', detached: true}); p.unref(); V('music', files[at]); npWrite(files[at].split('/').pop().replace(/\.[^.]+$/, '')); setTimeout(npWatch, 1500); return true; };
  const musicCmd = c => ipc(SOCK.music, c);
  const nowPlaying = async () => { const t = await ipc(SOCK.music, ['get_property', 'media-title']); if (t === null) return null;
    const [pause, pos, dur] = await Promise.all([ipc(SOCK.music, ['get_property', 'pause']), ipc(SOCK.music, ['get_property', 'time-pos']), ipc(SOCK.music, ['get_property', 'duration'])]);
    return {title: String(t), paused: !!pause, pos: pos || 0, dur: dur || 0}; };
  // the one line the status bar shows (ultra_system.mjs): the title while music plays, no file when it stops; checked every 2 s while music is on
  const NP = process.env.ULTRA_NOW_PLAYING || '/run/ultra-now-playing'; let npT = null, npLast = null;
  const npWrite = t => { if (t === npLast) return; npLast = t; try { if (t) writeFileSync(NP, t + '\n'); else rmSync(NP, {force: true}); } catch {} };
  const npWatch = () => { if (npT) return; npT = setInterval(async () => { const n = await nowPlaying(); npWrite(n ? n.title : null); if (!n) { clearInterval(npT); npT = null; } }, 2000); npT.unref && npT.unref(); };
  const photo = async file => { try { const b = readFileSync(file); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch { return null; } };
  // B, R1, L2 and R2 all arrive as a space (ultra_pad.mjs); the pad says which it was ('B' when it cannot tell)
  const NAMES = {0x130: 'B', 0x137: 'R1', 0x138: 'L2', 0x139: 'R2'};
  const button = () => { const p = host.pad; return (p && p.live && p.live() && NAMES[p.recent([0x130, 0x137, 0x138, 0x139], 250)]) || 'B'; };
  G.ultraMedia = {LIBRARY, can: () => !!mpv || !!(G.ultraVideo && G.ultraVideo.can().hw), list, saved, fresh, external, eject, remove, restore, movie, movieCmd, movieOn: () => !!movieProc, music, musicCmd, nowPlaying, photo, button};
  host.onFinish && host.onFinish.push(() => { if (movieProc) movieCmd(['quit']); });   /* (music keeps playing: it is detached on purpose) */
}
