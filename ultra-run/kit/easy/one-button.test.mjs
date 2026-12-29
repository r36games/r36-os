// Checked-against: kit/easy/one-button.mjs, kit/easy/index.mjs (the hold and the mix it is played with here), the transbrake plan ("tapping A does nothing at the line ...
// a child who taps, or presses nothing, sits there for good"). 25 Dec 2026.   node --test kit/easy/one-button.test.mjs
// The one-button test catches the faults it was made for (a game that wants a hold, a game that wants a let-go), passes the same games once they use the easy way,
// and plays the same presses for the same seed.
import test from 'node:test'; import assert from 'node:assert/strict';
import {oneButton, presses, HANDS} from './one-button.mjs'; import {createEasy} from './index.mjs';
const page = (kept = {}) => { const box = {...kept}; return {localStorage: {getItem: k => box[k] ?? null, setItem: (k, v) => { box[k] = String(v); }}, location: {search: ''}}; };

// A drag strip like the one in the plan: the lights count only while A is held, and every let-go sets them back. Green after 1.5 s held; then the run, 4 s; then again.
const strip = old => ({
  start: () => ({easy: createEasy({id: 's', G: page(old ? {'s-save': '{}'} : {})}), held: 0, run: 0, wins: 0, idle: 0}),
  step(w, pad, dt) { const a = w.easy.hold('A', pad.A, dt);
    if (w.run > 0) { w.run -= dt; if (w.run <= 0) { w.wins++; w.held = 0; } return; }
    if (w.easy.on && !a) { w.idle += dt; if (w.idle >= 3) { w.held = 1.5; } } else w.idle = 0;   // (the car never waits for him: three seconds with nothing pressed and it goes by itself)
    w.held = a ? w.held + dt : w.easy.on && w.held >= 1.5 ? w.held : 0;
    if (w.held >= 1.5) { w.run = 4; w.easy.let('A'); w.idle = 0; } },
  good: w => w.wins, where: w => [w.wins, Math.round(w.run * 10)],   // (not the lights: they blink at every tap and the car still goes nowhere)
});
test('the game as it was: taps never start it, and the test says so, by hand and by seed', async () => { const r = await oneButton(strip(true));
  assert.equal(r.ok, false); assert.equal(r.stuck, true); assert.equal(r.goodWithin, null); const bad = r.runs.filter(x => x.goodAt === null).map(x => x.hand); assert.ok(bad.includes('taps') && bad.includes('mash'), bad.join()); assert.ok(r.runs.filter(x => x.hand === 'holds').every(x => x.goodAt !== null), 'a child who holds was always fine');
  assert.match(r.line, /^one button \(A\), 12 runs of 60 s: FAIL/); assert.match(r.line, /taps#1 never/); assert.match(r.line, /STOOD STILL/); });
test('the same game the easy way: every hand has its good thing inside ten seconds and it never stands still', async () => { const r = await oneButton(strip(false));
  assert.equal(r.ok, true, r.line); assert.equal(r.stuck, false); assert.ok(r.goodWithin <= 10, r.line); assert.equal(r.runs.length, 12); assert.ok(r.runs.every(x => x.goods >= 5), 'and again and again'); assert.match(r.line, /PASS, the good thing within [\d.]+ s at the slowest \(limit 10 s\), never stood still 15 s/); });
test('a line that snaps when A is kept down: the hand that holds is the one that fails', async () => { const r = await oneButton({start: () => ({down: 0, fish: 0, snapped: false, t: 0}), step(w, pad, dt) { if (w.snapped) return; w.t += dt; w.down = pad.A ? w.down + dt : 0; if (w.down > 2.5) w.snapped = true; else if (pad.A && w.down <= dt) w.fish++; }, good: w => w.fish, where: w => w.snapped ? 'snapped' : Math.floor(w.t)});
  assert.equal(r.ok, false); assert.deepEqual([...new Set(r.runs.filter(x => x.stuckAt !== null).map(x => x.hand))], ['holds']); assert.ok(r.runs.every(x => x.goodAt !== null && x.goodAt <= 2.1), 'every hand presses once inside two seconds'); });
test('the same seed, the same presses; every hand begins inside two seconds and is the hand it says', () => { assert.deepEqual(presses('taps', 4), presses('taps', 4)); assert.notDeepEqual(presses('taps', 4), presses('taps', 5));
  for (const h of Object.keys(HANDS)) for (const s of [1, 2, 3, 9]) { const P = presses(h, s); assert.ok(P[0][0] < 2, h); assert.ok(P.every(([a, b], i) => b > a && (i === 0 || a > P[i - 1][1])), h + ': one after another'); const long = P.reduce((m, [a, b]) => Math.max(m, b - a), 0); assert.ok(h === 'holds' ? long > 2 : long <= 0.5 + 1e-9, h + ' ' + long); }
  assert.ok(presses('mash', 1).length > 150 && presses('rare', 1).length < 20); assert.throws(() => presses('feet', 1), RangeError); });
test('with no `where`, standing still means no new good thing; true and false count; a game that breaks is a failure with its reason; a game that starts later is waited for', async () => {
  const a = await oneButton({start: () => ({n: 0, t: 0}), step(w, pad, dt) { w.t += dt; if (w.t < 20 && pad.A) w.n++; }, good: w => w.n, hands: ['mash'], seeds: [1]}); assert.equal(a.stuck, true); assert.ok(a.runs[0].stuckAt >= 19 && a.runs[0].stuckAt <= 21, 'from ' + a.runs[0].stuckAt);
  const b = await oneButton({start: async () => ({ok: false}), async step(w, pad) { if (pad.A) w.ok = true; }, good: w => w.ok, where: () => Math.random(), hands: ['taps'], seeds: [2], seconds: 12}); assert.equal(b.ok, true, b.line);
  const c = await oneButton({start: () => ({}), step() { throw new Error('no car'); }, good: () => 0, hands: ['taps'], seeds: [1], seconds: 5}); assert.equal(c.ok, false); assert.match(c.line, /broke: no car/);
  await assert.rejects(oneButton({start: () => ({})}), RangeError); });
