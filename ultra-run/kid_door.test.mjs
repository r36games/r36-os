// A kid profile never reaches Settings without the parent PIN (device redesign review, 19 Dec): with no PIN set, Settings
// stays shut and says to ask a grown-up; with a PIN, it asks for it; a grown-up's profile and the picker always open.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, mkdirSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
const P = await import(new URL('./settings/profiles.mjs', import.meta.url))

function setup(kid) {
  const here = mkdtempSync(path.join(tmpdir(), 'kid-door-')), st = path.join(here, 'state'); mkdirSync(st, {recursive: true})
  writeFileSync(path.join(st, 'profiles.json'), JSON.stringify({list: [{id: 'p1', name: 'Mum'}, {id: 'k1', name: 'Sam', kid: true}], active: kid ? 'k1' : 'p1'})); P.choose(st, kid ? 'k1' : 'p1', path.join(st, '_account.json'))
  const toasts = [], asked = []
  const k = {HERE: here, toast: m => toasts.push(m), keyboard: async o => { asked.push(o.title); return k.answer }, row: () => ({}), sub: () => ({}), action: () => ({}), info: () => ({}), push() {}, draw() {}, close() {}}
  const gate = P.sections(k).find(s => s.gate).gate
  return {st, k, gate, toasts, asked}
}

test('a kid profile with no PIN does not open Settings, and is told to ask a grown-up', async () => {
  const {gate, toasts, st} = setup(true)
  assert.equal(P.isKid(st), true)
  assert.equal(await gate('main'), false)
  assert.equal(toasts.length, 1)
  assert.equal(await gate('picker'), true)
})
test('a kid profile with a PIN opens Settings only with the right PIN', async () => {
  const {gate, k, st} = setup(true); P.setPin(st, '4821')
  k.answer = '0000'; assert.equal(await gate('main'), false)
  k.answer = '4821'; assert.equal(await gate('main'), true)
})
test('a grown-up profile opens Settings', async () => {
  const {gate} = setup(false); assert.equal(await gate('main'), true)
})
test('only a child here and no PIN: Settings stays shut and says the way in, the card in a computer', async () => {
  const {gate, toasts, st} = setup(true), d = P.load(st); d.list = d.list.filter(p => p.kid); P.save(st, d)
  assert.equal(await gate('main'), false); assert.equal(toasts.length, 1); assert.match(toasts[0], /card in a computer.*parent PIN.*R36 Games app/)
})
// ---- THE STARTING PIN (24 Dec 2026) ----
test('Kid mode turned on with no PIN: the starting PIN 0000 goes on, a PIN that is there is never replaced', async () => {
  const {st, k, gate} = setup(false); k.S = {access: {kid: 'on'}}
  assert.equal(await gate('main'), true, 'an older console with Kid mode on and no PIN is not locked out')
  assert.equal(P.startPin(st), true); assert.equal(P.pinOk(st, '0000'), true); assert.equal(P.startPin(st), false)
  k.answer = '1111'; assert.equal(await gate('main'), false, 'a child cannot walk into Settings and turn it off'); k.answer = '0000'; assert.equal(await gate('main'), true)
  k.S.access.kid = 'off'; k.answer = '1111'; assert.equal(await gate('main'), true, 'Kid mode off, a grown-up: not asked')
  P.setPin(st, '4821'); assert.equal(P.startPin(st), false); assert.equal(P.pinOk(st, '4821'), true); assert.equal(P.pinOk(st, '0000'), false)
})
test('a profile made a child\'s: the starting PIN, said once; Parents says it while it is still 0000', async () => {
  const {st, k, toasts} = setup(false), rows = [], pages = []; const d = P.load(st); d.list = d.list.slice(0, 1).concat({id: 'p2', name: 'SAM', kid: false}); P.save(st, d)
  Object.assign(k, {row: (label, o) => ({label, ...o}), action: (label, act) => ({label, act}), info: label => ({label}), sub: (label, page) => ({label, page})})
  const s = P.sections(k), list = s.find(x => x.id === 'profiles').page().rows(), kid = list.find(r => r.label === 'SAM').page().rows().find(r => /kid/i.test(r.label)); await kid.act()
  assert.equal(P.load(st).list[1].kid, true); assert.equal(P.pinOk(st, '0000'), true); assert.deepEqual(toasts, ['0000 is the starting PIN. Change it so only you know it.'])
  const parents = () => s.find(x => x.id === 'parents').page().rows().map(r => r.label); assert.ok(parents().includes('0000 is the starting PIN. Change it so only you know it.')); P.setPin(st, '4821'); assert.equal(parents().some(x => /starting PIN/.test(x)), false)
})
test('the menu and Settings both set it, in one way each', async () => {
  const fs = await import('node:fs'), rd = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8'), home = rd('./games/_home/home.mjs')
  assert.equal(home.split("ultraSettings.set('access.kid', 'on')").length, 2, 'one place turns Kid mode on in the menu'); assert.match(home, /const kidOn = [^\n]*PROF\.startPin\(STATEDIR\(\)\)/); assert.match(rd('./ultra_settings.mjs'), /S\.access\.kid = v; if \(v === 'on' && profilesSection\.startPin\(/)
})
