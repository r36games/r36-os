// Checked-against: pilot.mjs steps 1 (rest drift) and the drive task (17 Dec 2026, DUSTLINE controls run).
// The probes before these two (the reach circle on both sticks, full tilts, turn rates) leave a vehicle rolling and often off the road.
// The rest test must park it first with the layout's own brake, and the drive task must start its 30 s clock on the road.
//   node --test pilot-task.test.mjs
import {test} from 'node:test'; import assert from 'node:assert/strict'; import {readFileSync} from 'node:fs';
const src = readFileSync(new URL('./pilot.mjs', import.meta.url), 'utf8');
const restAt = src.indexOf('out.restDrift ='), taskAt = src.indexOf("what: 'drive and stay on the road for 30 s'");
test('rest drift parks a rolling vehicle with the layout brake before it measures', () => {
  const park = src.indexOf('C.roles.brake[0]');
  assert.ok(park > 0 && park < restAt, 'no park step before the rest measure');
  assert.match(src.slice(park, restAt), /btn\(BRK, 1\)[\s\S]*num\(p\.speed\) > \.3[\s\S]*btn\(BRK, 0\)/);
});
test('the drive task clock and shares restart while the vehicle drives back onto the road (up to 8 s)', () => {
  const body = src.slice(src.indexOf('if (p.lane) {'), taskAt);
  assert.match(body, /o >= 1 && \(back -= p\.dt\) > -8\) \{ t = 0; inside = 0; worst = 0; v = 0; \}/);
  assert.match(body, /seen\.push\(\[clk, p\.lane\]\)/, 'the 0.18 s lane delay must run on its own clock, not the task clock');
});
