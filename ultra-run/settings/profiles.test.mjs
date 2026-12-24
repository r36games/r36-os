// node --test settings/profiles.test.mjs: profiles, the Parents PIN and KID MODE (off by default, set from the kid
// profile, never from the console model) on a fake state folder
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as P from './profiles.mjs';

const state = () => mkdtempSync(join(tmpdir(), 'profiles-'));
const addKid = st => { const d = P.load(st); d.list.push({id: 'p2', name: 'SAM', colour: P.COLOURS[1], kid: true}); P.save(st, d); };

test('a new console: one grown-up profile, kid mode off, no PIN', () => {
  const st = state(), d = P.load(st);
  assert.equal(d.list.length, 1); assert.equal(d.list[0].kid, false); assert.equal(d.active, 'p1');
  assert.equal(P.isKid(st), false); assert.equal(P.hasPin(st), false);
  assert.equal(P.kidModeOn({st}), false, 'kid mode off by default');
});

test('kid mode is never set by the console model: the same answer whatever the device', () => {
  const st = state();
  for (const device of ['r36s', 'r36ultra', 'other']) assert.equal(P.kidModeOn({st, device}), false, device);
  assert.equal(P.kidModeOn.length, 0); assert.ok(!/device|r36s|ultraDevice/.test(P.kidModeOn.toString()), 'the rule names no device');
});

test('kid mode comes on from the kid profile, and goes off when a grown-up profile plays', () => {
  const st = state(); addKid(st);
  // (20 Dec 2026: with a child's profile here, a grown-up is playing only once they were chosen at this switch-on; before, the file's last one counted)
  assert.equal(P.kidModeOn({st}), true, 'nobody chosen yet: as a child'); P.choose(st, 'p1', join(st, '_account.json')); assert.equal(P.kidModeOn({st}), false, 'the kid profile exists but a grown-up was chosen');
  P.choose(st, 'p2', join(st, '_account.json')); assert.equal(P.isKid(st), true); assert.equal(P.kidModeOn({st}), true);
  P.choose(st, 'p1', join(st, '_account.json')); assert.equal(P.kidModeOn({st}), false);
});

test('the first start "Kids" choice (access.kid on) and ?kid= for tests', () => {
  const st = state();
  assert.equal(P.kidModeOn({st, setting: 'on'}), true); assert.equal(P.kidModeOn({st, setting: 'off'}), false);
  assert.equal(P.kidModeOn({st, query: '1'}), true); addKid(st); P.activate(st, 'p2', join(st, '_account.json'));
  assert.equal(P.kidModeOn({st, query: '0'}), false, '?kid=0 overrides the kid profile');
  assert.equal(P.kidModeOn({}), false, 'no state folder: off');
});

test('the Parents PIN: stored as a salted hash, checked, wrong PINs refused', () => {
  const st = state(); P.setPin(st, '4821');
  assert.equal(P.hasPin(st), true); assert.equal(P.pinOk(st, '4821'), true); assert.equal(P.pinOk(st, '0000'), false); assert.equal(P.pinOk(st, 4821), true);
  assert.ok(!readFileSync(join(st, 'profiles.json'), 'utf8').includes('4821'), 'the PIN itself is never written');
});

test('the Store rule for a kid profile: rated everyone/everyone10 and kidSafe; unrated never', () => {
  assert.equal(P.kidOk({rating: 'everyone', kidSafe: true}), true); assert.equal(P.kidOk({rating: 'everyone10', kidSafe: true}), true);
  assert.equal(P.kidOk({rating: 'everyone', kidSafe: false}), false); assert.equal(P.kidOk({rating: 'teen', kidSafe: true}), false); assert.equal(P.kidOk({kidSafe: true}), false);
});

test('a file from before, with a daily limit used up: every player and the PIN are kept, nobody is locked out, and nothing about time is left', () => {
  const st = state(), d = new Date(), k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); P.setPin(st, '4821'); const pin = P.load(st).pin;
  const old = {list: [{id: 'p1', name: 'ANNA', colour: '#ff3d7f', kid: false, limit: 0, account: {player: 'a1'}}, {id: 'k1', name: 'BEN', colour: '#7a3cff', kid: true, limit: 30, link: 'kid-7'}], active: 'k1', pin, told: true, time: {[k]: {k1: 99999, p1: 60}}, extra: {[k]: {k1: 15}}};
  for (const c of ['', '.good']) writeFileSync(join(st, 'profiles.json' + c), JSON.stringify(old)); const now = P.load(st);
  assert.deepEqual(now.list, [{id: 'p1', name: 'ANNA', colour: '#ff3d7f', kid: false, account: {player: 'a1'}}, {id: 'k1', name: 'BEN', colour: '#7a3cff', kid: true, link: 'kid-7'}]); assert.equal(now.active, 'k1'); assert.equal(now.told, true); assert.equal(P.pinOk(st, '4821'), true); assert.equal(P.isKid(st), true); assert.equal(P.lost(st), false);
  P.activate(st, 'p1', join(st, '_account.json')); for (const c of ['', '.good']) { const f = JSON.parse(readFileSync(join(st, 'profiles.json' + c), 'utf8')); assert.deepEqual(Object.keys(f), ['list', 'active', 'pin', 'told']); assert.equal(f.list.length, 2); assert.ok(!/limit/.test(JSON.stringify(f))); } assert.equal(P.pinOk(st, '4821'), true);
});

test('no count and no limit is left anywhere in the console: not in play, not in Settings, not in its words', () => {
  for (const f of ['mountPlayTime', 'addTime', 'addExtra', 'left', 'used']) assert.equal(P[f], undefined, f); const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  assert.ok(!/mountPlayTime|PLAYTIME_STEP|setInterval/.test(read('settings/profiles.mjs') + read('ultra-run.mjs').replace(/setInterval/g, ''))); for (const l of ['en', 'es']) assert.ok(!/daily limit|play time|límite diario|tiempo de juego/i.test(read('lang/' + l + '.mjs')), l);
  const rows = [], k = {HERE: state(), u: 1, FONT: 'x', row: (n, o) => (rows.push(n), {n, ...o}), sub: n => (rows.push(n), {n}), action: n => (rows.push(n), {n}), info: n => (rows.push(n), {n}), draw() {}, back() {}, toast() {}, push() {}, keyboard: async () => null}; for (const s of P.sections(k)) { s.row(); const p = s.page(); p.rows(); } assert.ok(rows.length >= 4 && rows.every(n => n && !/undefined|prof\./.test(n)), rows.join(' | ')); const page = P.sections(k).find(x => x.id === 'parents').page(); assert.equal(page.rows().length, 1, 'Parents: the PIN alone');
});

test('each profile has its own saves folder (off a console: state/ and state/profiles/<id>)', () => {
  const st = state(); addKid(st); const d = P.load(st);
  if (P.SAVES_ROOT) { assert.equal(P.savesRoot(st, d.list[0]), join(P.SAVES_ROOT, 'main')); assert.equal(P.savesRoot(st, d.list[1]), join(P.SAVES_ROOT, 'p2')); }
  else { assert.equal(P.savesRoot(st, d.list[0]), st); assert.equal(P.savesRoot(st, d.list[1]), join(st, 'profiles', 'p2')); }
  assert.ok(existsSync(join(st, 'profiles.json')));
});

test('the link answer: profile kid puts the console on that child\'s kid profile, kept; no profile changes nothing', () => {
  const st = state(), acct = join(st, '_account.json');
  assert.equal(P.fromLink(st, {status: 'approved'}, acct), null); assert.equal(P.load(st).list.length, 1); assert.equal(P.isKid(st), false);
  const p = P.fromLink(st, {status: 'approved', profile: 'kid', kid: {id: 'kid-7', name: 'Kit'}}, acct);
  assert.equal(p.name, 'KIT'); assert.equal(p.kid, true); assert.equal(p.link, 'kid-7'); assert.equal(P.isKid(st), true); assert.equal(P.kidModeOn({st}), true);
  assert.equal(P.kidOk({rating: 'teen', kidSafe: true}), false, 'the kid rating applies');
  P.activate(st, 'p1', acct); assert.equal(P.fromLink(st, {profile: 'kid', kid: 'kid-7'}, acct).id, p.id, 'the same child is found again, not made twice');
  assert.equal(P.load(st).list.length, 2); assert.equal(P.load(st).active, p.id, 'kept in profiles.json');
});
