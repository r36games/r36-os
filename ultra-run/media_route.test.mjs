// Checked-against: ultra_video.mjs probeMp4 / movieRoute / vpuArgs (the Media app's movie: VPU for plain H.264 MP4/MOV, mpv for
// the rest), ISO/IEC 14496-12 box layout (hdlr handler_type at +8, stsd first entry fourcc at +12). 18 Dec 2026.
// node --test ultra-run/media_route.test.mjs   (scratch files in a temp folder, no gst or mpv needed)
import {test} from 'node:test';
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
