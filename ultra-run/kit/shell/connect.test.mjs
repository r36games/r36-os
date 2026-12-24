// Checked-against: kit/shell/connect.mjs (connectState, connectVisual, drawConnect), 18 Dec 2026. The connecting picture's steps, with no screen:
// node --test kit/shell/connect.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {connectState, connectVisual, drawConnect} from './connect.mjs';
import {createRequire} from 'node:module'; import path from 'node:path';
const NC = createRequire(path.join(import.meta.dirname, '..', '..', 'ultra-run.mjs'))('@napi-rs/canvas'); globalThis.Path2D = NC.Path2D;   // (the real one: the bar test draws)

test('cable link: connecting -> trust -> connected -> closed', () => {
  const s = connectState('link'); assert.equal(s.state, 'connecting'); assert.ok(s.moving());
  s.step('trust'); assert.equal(s.state, 'trust'); assert.ok(!s.moving());
  s.step('ok'); assert.equal(s.state, 'connected'); s.step('close'); assert.equal(s.state, 'closed');
  s.step('ok'); assert.equal(s.state, 'closed');
});
test('Wi-Fi: joining -> connected, and joining -> failed -> retry -> joining', () => {
  const a = connectState('wifi'); assert.equal(a.state, 'joining'); a.step('ok'); assert.equal(a.state, 'connected');
  const b = connectState('wifi'); b.step('fail', {reason: 'password', retry: true}); assert.equal(b.state, 'failed'); assert.equal(b.reason, 'password');
  b.step('ok'); assert.equal(b.state, 'failed');   // (a late answer never turns a failure into Connected)
  b.step('retry'); assert.equal(b.state, 'joining'); assert.equal(b.reason, '');
  const c = connectState('wifi'); c.step('fail', {reason: 'noAnswer', retry: false}); c.step('retry'); assert.equal(c.state, 'failed');
});
test('install: progress only goes forward, 100 % is done', () => {
  const s = connectState('install'); assert.equal(s.state, 'installing');
  s.step('progress', {p: .4}); s.step('progress', {p: .2}); assert.equal(s.p, .4);
  s.step('progress', {p: 1}); assert.equal(s.state, 'done'); s.step('close'); assert.equal(s.state, 'closed');
});
test('the layer: there only while open, no timer once still, keys only on a failure', async () => {
  const kids = [], fake = () => ({width: 0, height: 0, hidden: false, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, remove() { kids.splice(kids.indexOf(this), 1); },
    getContext: () => new Proxy({}, {get: (o, k) => k === 'measureText' ? t => ({width: String(t).length * 10}) : k in o ? o[k] : () => ({addColorStop() {}}), set: (o, k, v) => { o[k] = v; return true; }})});
  const document = {createElement: fake, body: {appendChild: c => kids.push(c)}};
  globalThis.Path2D = globalThis.Path2D || class { constructor() {} };
  let back = 0, retry = 0; const c = connectVisual({document, w: 640, h: 480}, {kind: 'wifi', name: 'Home', onRetry: () => retry++, onBack: () => back++});
  assert.equal(kids.length, 1); assert.equal(kids[0].attrs['data-ultra-layer'], 'ultra-connect');
  assert.equal(c.words('cv.joining', {name: 'Home'}), 'Joining Home');
  c.fail('password', {retry: true}); assert.equal(c.state.state, 'failed'); assert.ok(c.key('a')); assert.equal(retry, 1); assert.equal(c.state.state, 'joining');
  c.fail('notFound'); c.key('b'); assert.equal(back, 1); assert.equal(kids.length, 0); assert.ok(!c.open); assert.equal(c.key('a'), false);
  const t = connectVisual({document, w: 720, h: 720}, {kind: 'link', name: 'PC'}); t.trust(true); assert.equal(kids[0].hidden, true); assert.equal(t.key('a'), false); t.close();
});

// THE BAR GOES ONE WAY (18 Dec 2026): what it draws only grows, smoothly, 0 to 100, from the left
test('the install bar eases forward only: shown never drops, reaches the work done, the percent follows it', () => {
  const s = connectState('install'); let last = 0; const seen = [];
  for (const p of [.1, .05, .3, .2, .6, .55, 1]) { s.step('progress', {p}); for (let i = 0; i < 40; i++) { s.ease(34); assert.ok(s.shown >= last, 'never backwards'); assert.ok(s.shown <= s.p + 1e-9); last = s.shown; seen.push(s.shown); } }
  assert.equal(s.shown, 1); assert.ok(seen.filter((v, i) => i && v > seen[i - 1]).length > 20, 'many small steps, not jumps');
  s.step('retry'); assert.equal(s.shown, 1, 'only a failed install starts again'); });
test('the bar is the pills, filling from the left edge (18 Dec 2026: the one loader)', async () => {
  const {pillsAt, PILLS} = await import('./brand/splash.mjs');
  const W = 720, H = 720, c = NC.createCanvas(W, H), x = c.getContext("2d");
  const s = connectState('install'); s.name = 'GAME'; s.p = .5; s.shown = .3; drawConnect(x, W, H, s, 0, id => id);
  const P = pillsAt(W, H), d = x.getImageData(0, 0, W, H).data, hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  // the pills' row: find the first pill's colour, then read every pill's centre on that row
  let Y = -1; const x0 = Math.round(W / 2 - P.tot / 2); for (let y = Math.round(H * .6); y < H * .9 && Y < 0; y++) { const i = (y * W + x0 + (P.bw >> 1)) * 4; if (hex(PILLS[0]).every((v, j) => Math.abs(v - d[i + j]) <= 8)) Y = y; }
  assert.ok(Y > 0, 'the first pill is lit in its colour');
  const at = (k, fx) => { const i = (Y * W + Math.round(x0 + k * (P.bw + P.gap) + P.bw * fx)) * 4; return [d[i], d[i + 1], d[i + 2]]; }, near = (a, b) => a.every((v, j) => Math.abs(v - b[j]) <= 8);
  assert.ok(near(at(1, .25), hex(PILLS[1])), 'the second pill is lit at its left'); assert.ok(!near(at(1, .8), hex(PILLS[1])), 'and not at its right (1.5 of 5 = 30 %)');
  for (const k of [2, 3, 4]) assert.ok(!near(at(k, .5), hex(PILLS[k])), 'pill ' + (k + 1) + ' is dim'); });
