// Checked-against: games/_home/paint.mjs (pic, tileWhy, heroWhy, artOk, jpegQ), games/_home/home.mjs (tileSize, widePic), home_newest_tile.test.mjs. 18 Dec 2026: "the game recording backgrounds are very
// bad quality"; 23 Dec: the pictures of the one look, at the sizes the shared kit shows them. Every picture is painted at exactly the size it is shown, from real art that is large enough, or it is the brand's own.
import './own_tmp.mjs'; import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync, existsSync, mkdtempSync, mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path'; import os from 'node:os';
import {painter, artOk, jpegQ} from './games/_home/paint.mjs';
const HERE = import.meta.dirname, HOME = path.join(HERE, 'games', '_home'), SITE = path.join(HERE, 'games');
// the two screens: pixels, and the width of the page beside the places (kit/shell/one-look.mjs)
const SCREENS = [{name: 'Ultra 720x720', S: 1, cw: 466, feat: 267}, {name: 'R36S 640x480', S: 640 / 720, cw: 466, feat: 226}];
const GAMES = readdirSync(SITE).filter(d => !d.startsWith('_') && existsSync(path.join(SITE, d, 'ultra-game.json')));

test('artOk: a background smaller than the screen, or a starved JPEG, is refused', () => {
  assert.match(artOk({w: 720, h: 405, bytes: 9e4, jpeg: true, q: 95}, 720, 446), /smaller than the screen/);
  assert.match(artOk({w: 1280, h: 720, bytes: 4e4, jpeg: true, q: 74}, 720, 446), /low bitrate/);
  assert.equal(artOk({w: 1280, h: 720, bytes: 4e4, jpeg: true, q: 90}, 720, 446), '');
  assert.equal(artOk({w: 720, h: 720, bytes: 5e5, jpeg: false}, 720, 446), '');
});

test('jpegQ reads the quality the old recording frames were saved at (74: refused)', () => {
  const f = path.join(HOME, 'pack', 'blackline.h.jpg'); if (!existsSync(f)) return;
  const q = jpegQ(readFileSync(f)); assert.ok(q > 50 && q < 85, 'quality ' + q);
});

for (const sc of SCREENS) test('every picture on the ' + sc.name + ' is real art at its own size or the brand picture, never a recording frame', () => {
  const P = painter({rt: HERE, home: HOME, site: SITE, state: mkdtempSync(path.join(os.tmpdir(), 'art-')), S: sc.S, startFile: ''}), bad = [], tw = (sc.cw - 10) / 2;
  for (const id of GAMES) for (const [w0, h0] of [[tw, tw * 9 / 16], [sc.cw, sc.feat], [sc.cw, 200]]) { const w = Math.round(w0 * sc.S), h = Math.round(h0 * sc.S), r = P({k: 'pic', id, name: id, w, h, wide: true}), f = P({k: 'tileWhy', id, w, h, wide: true}).file;
    assert.equal(r.w, w); assert.equal(r.h, h, id + ': not stretched later'); assert.equal(r.buf.length, w * h * 4); if (!f) continue; if (/\.h\.jpg$/.test(f)) bad.push(id + ' uses the recording frame ' + f);
    const b = readFileSync(f), jpeg = b[0] === 0xff && b[1] === 0xd8, z = P({k: 'imgSize', f}); if (artOk({w: z.w, h: z.h, bytes: b.length, jpeg, q: jpeg ? jpegQ(b) : null}, w, h)) bad.push(id + ' ' + path.basename(f)); }
  assert.deepEqual(bad, []); });
test('an asset picture comes whole at the size of a tile; bytes that are no picture give none', () => { const P = painter({rt: HERE, home: HOME, site: SITE, state: mkdtempSync(path.join(os.tmpdir(), 'art-')), S: 1, startFile: ''}), f = path.join(HERE, 'kit', 'proof', 'demo-640x480.png');
  if (existsSync(f)) { const r = P({k: 'pic', bytes: new Uint8Array(readFileSync(f)), w: 228, h: 128}); assert.equal(r.w, 228); assert.equal(r.buf.length, 228 * 128 * 4); } assert.equal(P({k: 'pic', bytes: new Uint8Array([1, 2, 3]), w: 228, h: 128}).buf, undefined); });
test('a picture the menu writes over is never a screenshot: a page full of words lies there without being taken, the cover is', () => { const site = mkdtempSync(path.join(os.tmpdir(), 'words-')), g = path.join(site, 'one'), src = path.join(HERE, 'kit', 'proof', 'demo-640x480.png'); mkdirSync(path.join(g, 'screenshots'), {recursive: true}); if (!existsSync(src)) return;
  for (const f of ['cover.jpg', 'screenshots/store-1.jpg', 'screenshots/garage.jpg']) writeFileSync(path.join(g, f), readFileSync(src)); writeFileSync(path.join(g, 'ultra-game.json'), JSON.stringify({art: {cover: 'cover.jpg'}}));
  const P = painter({rt: HERE, home: HOME, site, state: site, S: 1, startFile: ''}); assert.equal(path.basename(P({k: 'tileWhy', id: 'one', w: 200, h: 112, wide: true}).file), 'cover.jpg'); });
