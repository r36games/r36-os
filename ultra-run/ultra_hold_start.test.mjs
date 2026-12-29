// Checked-against: ultra-run.mjs holdStart (START held one second alone goes home; a shorter press reaches the game on release;
// SELECT + START kept as the fallback; not in the home menu), ultra_pad.mjs (button 9 on the full pad), ultra_system.mjs
// (onHome opens the home card, holdRing). 17 Dec 2026. Runs real games offscreen with tools/hold_start_probe.mjs as the pilot,
// which logs what the game sees. Slow (about two minutes): node --test ultra_hold_start.test.mjs
import './own_tmp.mjs'; import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATE = mkdtempSync(path.join(process.env.HOLD_START_STATE || os.tmpdir(), 'hold-start-'));
function run(game, opts) {
  const a = [path.join(HERE, 'ultra-run.mjs'), game, '--site=' + path.join(HERE, 'games'), '--state=' + path.join(STATE, game + '-' + Math.random().toString(36).slice(2)),
    '--offscreen', '--nosound', '--size=720x720', '--pilot=' + path.join(HERE, 'tools', 'hold_start_probe.mjs'), '--verbose', ...opts];
  const r = spawnSync(process.execPath, a, {encoding: 'utf8', timeout: 240000, env: {...process.env, ULTRA_LIGHTS_PORT: process.env.ULTRA_LIGHTS_PORT || '18083'}});
  const out = (r.stdout || '') + (r.stderr || '');
  // every probe and play-state line, in the order the run logged them
  const ev = [...out.matchAll(/(?:probe (key) (keydown|keyup) (\d+)|probe (button9|card|shellmenu) (\S+) (\d+)|play-state (\S+))/g)].map(m => m[1] ? {what: m[2], at: +m[3]} : m[4] ? {what: m[4] + ' ' + m[5], at: +m[6]} : {what: 'state ' + m[7]});
  return {out, ev, home: /hold START: home/.test(out), names: ev.map(e => e.what)};
}

// a short press, then another (pause and back), then a hold: the same in every game
const PLAY = 'wait:3 PAD_START:0.3 wait:2 PAD_START:0.3 wait:1.5 PAD_START:1.3 wait:2';
function playCase(r) {
  const downs = r.ev.filter(e => e.what === 'keydown'), ups = r.ev.filter(e => e.what === 'keyup');
  assert.equal(downs.length, 2, 'two short presses reach the game, the hold does not: ' + r.names.join(','));
  assert.equal(ups.length, 2);
  for (let i = 0; i < 2; i++) assert.ok(ups[i].at - downs[i].at < 120, 'each short press is a whole press on release');
  assert.ok(r.home, 'the hold went home');
  const card = r.ev.find(e => e.what === 'card open'); assert.ok(card, 'the home card opened');
  assert.ok(card.at - downs[1].at > 1400, 'the card came with the hold, not with a short press');
  // the game's own pause: the play state the runtime reads (or the kit shell's menu layer) leaves "play" after the first short press
  // and is back after the second
  const i1 = r.ev.indexOf(downs[0]), i2 = r.ev.indexOf(downs[1]), next = i => { const e = r.ev.slice(i).find(e => /^(state |shellmenu )/.test(e.what)); return e && e.what.replace('shellmenu shown', 'state menu').replace('shellmenu hidden', 'state play'); };
  assert.ok(next(i1) && next(i1) !== 'state play', 'the first short press paused the game: ' + r.names.join(','));
  assert.equal(next(i2), 'state play', 'the second short press resumed it');
}

test('BUMPER PARK (kit shell): a short press pauses, a 1 s hold opens the home card', () => {
  playCase(run('bumper-park', ['--prekeys=wait:3 ENTER:0.1 ' + PLAY, '--seconds=16']));
});

test('SELECT + START still goes home (the pad service sends Home), and START goes straight to the game as before', () => {
  const r = run('bumper-park', ['--prekeys=wait:4 PAD_SELECT+PAD_START:1.3 wait:0.1 HOME:0.1 wait:2', '--seconds=10']);
  assert.ok(!r.home, 'not the hold path');
  assert.equal(r.ev.filter(e => e.what === 'card open').length, 1, 'one home card');
  const d = r.ev.find(e => e.what === 'keydown'); assert.ok(d, 'START reached the game at once, as before the change');
});

test('the home menu: START is its own (the Store tab), at once on the press, never the way home', () => {
  const r = run('_home', ['--prekeys=wait:5 PAD_START:1.3 wait:2', '--seconds=10']);
  assert.ok(!r.home);
  const d = r.ev.find(e => e.what === 'keydown'), u = r.ev.find(e => e.what === 'keyup');
  assert.ok(d && u && u.at - d.at > 1200, 'the menu saw START go down at the press and up at the release');
});
