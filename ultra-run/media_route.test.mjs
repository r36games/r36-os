// Checked-against: ultra_video.mjs probeMp4 / movieRoute / vpuArgs (the Media app's movie: VPU for plain H.264 MP4/MOV, mpv for
// the rest), ISO/IEC 14496-12 box layout (hdlr handler_type at +8, stsd first entry fourcc at +12). 18 Dec 2026.
// node --test ultra-run/media_route.test.mjs   (scratch files in a temp folder, no gst or mpv needed)
import './own_tmp.mjs'; import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {probeMp4, movieRoute, vpuArgs} from './ultra_video.mjs';

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'media-route-'));
const box = (type, ...kids) => { const body = Buffer.concat(kids.map(k => Buffer.isBuffer(k) ? k : Buffer.from(k))); const h = Buffer.alloc(8); h.writeUInt32BE(8 + body.length); h.write(type, 4, 'latin1'); return Buffer.concat([h, body]); };
const hdlr = kind => box('hdlr', Buffer.alloc(8), Buffer.from(kind, 'latin1'), Buffer.alloc(12));
// an mp4a entry carries an esds: ES_Descriptor (0x03) > DecoderConfigDescriptor (0x04) > objectTypeIndication ('mp4a.40' = AAC, 'mp4a.6b' = MP3)
const esds = oti => box('esds', Buffer.alloc(4), Buffer.from([0x03, 0x80, 0x80, 0x80, 0x19, 0, 1, 0, 0x04, 0x11, oti, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
const stsd = codec => { const [fourcc, oti] = codec.split('.'); return box('stsd', Buffer.from([0, 0, 0, 0, 0, 0, 0, 1]), box(fourcc, Buffer.alloc(28), ...(oti ? [esds(parseInt(oti, 16))] : []))); };
const trak = (kind, codec) => box('trak', box('mdia', hdlr(kind), box('minf', box('stbl', stsd(codec)))));
const mp4 = (name, tracks, moovLast = false) => { const f = path.join(T, name), ftyp = box('ftyp', 'isom', Buffer.alloc(4)), moov = box('moov', ...tracks.map(([k, c]) => trak(k, c))), mdat = box('mdat', Buffer.alloc(64));
  fs.writeFileSync(f, Buffer.concat(moovLast ? [ftyp, mdat, moov] : [ftyp, moov, mdat])); return f; };
const VPU = {hw: true, decoder: 'v4l2slh264dec', sink: 'waylandsink', audio: 'avdec_aac'};

test('probeMp4 reads each track kind and codec, moov first or last', () => {
  assert.deepEqual(probeMp4(mp4('a.mp4', [['vide', 'avc1'], ['soun', 'mp4a.40']])), {video: ['avc1'], audio: ['mp4a.40'], text: 0});
  assert.deepEqual(probeMp4(mp4('b.mov', [['vide', 'avc1'], ['soun', 'mp4a.40'], ['sbtl', 'tx3g']], true)), {video: ['avc1'], audio: ['mp4a.40'], text: 1});
  const mkv = path.join(T, 'c.mkv'); fs.writeFileSync(mkv, Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 1, 0, 0, 0, 0, 0, 0, 0]));
  assert.equal(probeMp4(mkv), null);
  assert.equal(probeMp4(path.join(T, 'missing.mp4')), null);
});

test('plain H.264 + AAC goes to the VPU', () => {
  assert.equal(movieRoute(probeMp4(mp4('d.mp4', [['vide', 'avc1'], ['soun', 'mp4a.40']])), VPU, {mpv: true}), 'vpu');
  assert.equal(movieRoute(probeMp4(mp4('e.mp4', [['vide', 'avc3']])), VPU, {mpv: true}), 'vpu');
});

test('the rest goes to mpv', () => {
  const p = probeMp4(mp4('f.mp4', [['vide', 'avc1'], ['soun', 'mp4a.40']]));
  assert.equal(movieRoute(probeMp4(mp4('g.mp4', [['vide', 'hvc1'], ['soun', 'mp4a.40']])), VPU, {mpv: true}), 'mpv');      // HEVC
  assert.equal(movieRoute(probeMp4(mp4('h3.mp4', [['vide', 'avc1'], ['soun', 'mp4a.6b']])), VPU, {mpv: true}), 'mpv');  // MP3 in MP4 (0x6B)
  assert.equal(movieRoute(probeMp4(mp4('h2.mp4', [['vide', 'avc1'], ['soun', 'mp4a.69']])), VPU, {mpv: true}), 'mpv');  // MP3 (0x69)
  assert.equal(movieRoute(probeMp4(mp4('h4.mp4', [['vide', 'avc1'], ['soun', 'mp4a']])), VPU, {mpv: true}), 'mpv');     // mp4a, no esds
  assert.equal(movieRoute(probeMp4(mp4('h.mp4', [['vide', 'avc1'], ['soun', 'ac-3']])), VPU, {mpv: true}), 'mpv');      // not AAC
  assert.equal(movieRoute(probeMp4(mp4('i.mp4', [['vide', 'avc1'], ['soun', 'mp4a.40'], ['text', 'tx3g']])), VPU, {mpv: true}), 'mpv');   // subtitles inside
  assert.equal(movieRoute(p, VPU, {mpv: true, subs: true}), 'mpv');          // .srt beside it
  assert.equal(movieRoute(p, VPU, {mpv: true, resumeAt: 312}), 'mpv');       // a kept place: mpv --start
  assert.equal(movieRoute(p, VPU, {mpv: true, resumeAt: -1}), 'mpv');        // mpv's own watch-later place
  assert.equal(movieRoute(null, VPU, {mpv: true}), 'mpv');                   // MKV, AVI
  assert.equal(movieRoute(p, {hw: false, decoder: null, sink: null, audio: null}, {mpv: true}), 'mpv');   // no VPU path
  assert.equal(movieRoute(p, {...VPU, audio: null}, {mpv: true}), 'mpv');    // sound but no AAC decoder
});

test('no mpv: the VPU when it can play it (from the top), else none', () => {
  const p = probeMp4(mp4('j.mp4', [['vide', 'avc1'], ['soun', 'mp4a.40']]));
  assert.equal(movieRoute(p, VPU, {mpv: false, resumeAt: 312, subs: true}), 'vpu');
  assert.equal(movieRoute(null, VPU, {mpv: false}), 'none');
});

test('vpuArgs: qtdemux > h264parse > v4l2slh264dec > the sink, AAC branch only with sound', () => {
  const a = vpuArgs('/m/x.mp4', VPU, true).join(' ');
  assert.match(a, /filesrc location=\/m\/x\.mp4 ! qtdemux name=d d\.video_0 ! queue ! h264parse ! v4l2slh264dec ! waylandsink fullscreen=true/);
  assert.match(a, /d\.audio_0 ! queue ! aacparse ! avdec_aac/);
  assert.doesNotMatch(vpuArgs('/m/x.mp4', {...VPU, sink: 'kmssink'}, false).join(' '), /audio_0|fullscreen/);
});

// ---------- MUSIC, WHAT COMES AFTER A SONG (28 Dec 2026), with the real mpv and no speaker: Autoplay the next in the list, Play one nothing, Loop itself; and the mode changed while a song plays ----------
{ const {existsSync, mkdtempSync, writeFileSync, rmSync} = await import('node:fs'), {tmpdir} = await import('node:os'), P = await import('node:path'), real = ['/usr/bin/mpv', '/usr/local/bin/mpv'].find(existsSync), skip = !real && 'no mpv here', wait = ms => new Promise(r => setTimeout(r, ms));
  const song = (f, secs) => { const n = 8000 * secs, b = Buffer.alloc(44 + n, 128); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); writeFileSync(f, b); };
  const D = skip ? '' : mkdtempSync(P.join(tmpdir(), 'songs-')), S = [0, 1, 2, 3].map(i => P.join(D, i + '.wav')); let MED = null;
  if (!skip) { for (const f of S) song(f, 2); writeFileSync(P.join(D, 'mpv.sh'), `#!/bin/bash\nexec ${real} --ao=null --vo=null "$@"\n`, {mode: 0o755}); Object.assign(process.env, {ULTRA_MPV: P.join(D, 'mpv.sh'), ULTRA_SOCK_DIR: D, ULTRA_NOW_PLAYING: P.join(D, 'now')}); const G = {}; (await import('./ultra_video.mjs?songs')).mountMedia({G, log() {}, ARG: {}, HERE: D, onFinish: []}); MED = G.ultraMedia; }
  /** the songs heard until it is quiet, or for so many seconds */
  const heard = async (secs, at = {}) => { const l = [], t0 = Date.now(); for (;;) { const t = (Date.now() - t0) / 1000; for (const k of Object.keys(at)) if (t >= +k) { const f = at[k]; delete at[k]; await f(); } const n = await MED.nowPlaying(); if (n && n.path && l.at(-1) !== S.indexOf(n.path)) l.push(S.indexOf(n.path)); if (!n && (l.length || t > 8)) return [...l, 'quiet']; if (t > secs) return l; await wait(80); } };
  const T = {skip, timeout: 60e3};
  test('music: Autoplay goes on from where it was started, to the end of the list, and does not begin again', T, async () => { await MED.music(S, 2, 'auto'); assert.deepEqual(await heard(12), [2, 3, 'quiet']); });
  test('music: Play one plays that one and is quiet; Loop plays it again and again', T, async () => { await MED.music(S, 1, 'one'); assert.deepEqual(await heard(8), [1, 'quiet']); await MED.music(S, 1, 'loop'); assert.deepEqual(await heard(5), [1]); });
  test('music: the mode changes while a song plays: it plays on, and what comes after it follows the last choice', T, async () => { await MED.music(S, 1, 'auto'); assert.deepEqual(await heard(8, {'.6': () => MED.musicMode('one')}), [1, 'quiet']);
    await MED.music(S, 1, 'auto'); assert.deepEqual(await heard(9, {'.6': () => Promise.all(['one', 'loop', 'auto'].map(MED.musicMode))}), [1, 2, 3, 'quiet'], 'once round, fast: the list is as it was'); await MED.music(S, 1, 'one'); assert.deepEqual(await heard(9, {'.6': () => MED.musicMode('auto')}), [1, 2, 3, 'quiet'], 'started as Play one, then Autoplay'); await MED.music(S, 2, 'loop'); assert.deepEqual(await heard(9, {'2.8': () => MED.musicMode('auto')}), [2, 3, 'quiet']); });
  test('music: a file that is gone is passed over; the only song has nothing after it', T, async () => { rmSync(S[2]); await MED.music(S, 1, 'auto'); const l = await heard(9); song(S[2], 2); assert.deepEqual(l.filter(x => x !== 2), [1, 3, 'quiet']); await MED.music([S[0]], 0, 'auto'); assert.deepEqual(await heard(6), [0, 'quiet']); await MED.musicCmd(['quit']); });
  test('a film on Loop begins again by itself and has no end; Autoplay chosen while it plays, and it ends at its end; the other way round it goes on', T, async () => { process.env.WAYLAND_DISPLAY = 'none-here'; const G = {}; (await import('./ultra_video.mjs?film')).mountMedia({G, log() {}, ARG: {}, HERE: D, onFinish: []}); delete process.env.WAYLAND_DISPLAY; const M = G.ultraMedia, run = o => { let end = null; const t0 = Date.now(); M.movie(S[0], {from: 0, ...o}).then(r => { end = {...r, secs: (Date.now() - t0) / 1000}; }); return () => end; }, ends = async (e, secs) => { for (let i = 0; i < secs * 10 && !e(); i++) await wait(100); return e(); };
    let e = run({loop: true}); await wait(5500); assert.equal(e(), null, 'three times its length, and still there'); assert.equal(await M.movieLoop(false), true); let r = await ends(e, 6); assert.deepEqual([r.ok, r.ended], [true, true]); e = run({}); for (let i = 0; i < 60 && await M.movieLoop(true) !== true; i++) await wait(50); await wait(5500); assert.equal(e(), null); M.movieCmd(['quit']); r = await ends(e, 5); assert.deepEqual([r.ok, r.ended], [true, false], 'B: not its end, so nothing comes after it'); }); }   /* (own_tmp.mjs takes the folder away) */
