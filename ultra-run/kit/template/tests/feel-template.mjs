// Checked-against: kit/modules/juice (window.__juice = {role: {fx, snd, rum}}), standard item feel-tests
// (factory/uf_standard.py juice_feel), 15 Dec 2026.
// FEEL TEST TEMPLATE. A game keeps at least 10 tests/feel-<what>.mjs; the gate reruns every one each round
// (node --test tests/feel-x.mjs from the game folder) so polish can never undo feel. One feel per file, measured on the
// game's own update code with no renderer: step the simulation at a fixed dt, press a role, assert a number.
//   tests/feel-jump-height.mjs   tests/feel-coyote-time.mjs   tests/feel-top-speed.mjs   tests/feel-turn-rate.mjs
//   tests/feel-fire-juice.mjs    (pressing fire gives particles, a sound and a rumble: window.__juice, below)
// Copy this file, rename it, replace the example: import the game's step function, drive it, assert its feel number.
import test from 'node:test';
import assert from 'node:assert';

// what a press answered with, from the kit juice module's counts: {fx, snd, rum} gained during act()
export function juiceOf(role, act) {
  const J = globalThis.__juice ||= {}, b = {...(J[role] || {fx: 0, snd: 0, rum: 0})}; act(); const a = J[role] || b;
  return {fx: a.fx - b.fx, snd: a.snd - b.snd, rum: a.rum - b.rum};
}

test('a pressed action answers with a visual, a sound and a rumble', () => {
  // EXAMPLE: replace with the game's own press through its juice module, e.g. () => { held.fire = true; juice.frame(); }
  const fire = () => { const c = (globalThis.__juice.fire ||= {fx: 0, snd: 0, rum: 0}); c.fx++; c.snd++; c.rum++; };
  assert.deepEqual(juiceOf('fire', fire), {fx: 1, snd: 1, rum: 1});
});

test('a feel number stays where it was tuned', () => {
  // EXAMPLE: replace with the game's update at a fixed dt, e.g. jump apex within 5 % of the tuned 1.6 m
  let y = 0, vy = 5.6; const g = -9.8, dt = 1 / 60; let top = 0;
  for (let i = 0; i < 120; i++) { vy += g * dt; y += vy * dt; top = Math.max(top, y); }
  assert(Math.abs(top - 1.6) / 1.6 < 0.05, 'jump apex ' + top.toFixed(2) + ' m');
});
