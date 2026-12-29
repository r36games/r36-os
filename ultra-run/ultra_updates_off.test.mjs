// Checked-against: ultra_updates_off.mjs, ultra_update.mjs autoUpdateOn and holdReason, ultra_settings.mjs firstSettings and mergeSettings. 25 Dec 2026.
// A card built with UPDATES=off starts with automatic updates off, and stays so when anything else is saved. Every other card starts with them on. The switch wins on both.
import {test} from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import {autoUpdateOn, holdReason} from './ultra_update.mjs'; import {firstSettings, mergeSettings, DEFAULTS} from './ultra_settings.mjs';
delete process.env.ULTRA_SETTINGS;
const card = off => { const r = fs.mkdtempSync(path.join(os.tmpdir(), 'updoff-')); fs.mkdirSync(path.join(r, 'etc/r36'), {recursive: true}); fs.mkdirSync(path.join(r, 'state')); if (off) fs.writeFileSync(path.join(r, 'etc/r36/updates-off'), 'off\n'); process.env.R36_OS_ROOT = r;
  const st = path.join(r, 'state'); return {st, save: s => fs.writeFileSync(path.join(st, 'settings.json'), typeof s === 'string' ? s : JSON.stringify(s))}; };
for (const off of [true, false]) test(off ? 'built with UPDATES=off' : 'any other card', () => { const c = card(off), start = !off;
  assert.equal(autoUpdateOn(c.st), start, 'no settings yet'); assert.equal(firstSettings().system.autoUpdate, start, 'what the switch in Settings shows'); if (off) assert.ok(holdReason(c.st), 'nothing is fetched by itself');
  c.save({sound: {mute: true}}); assert.equal(autoUpdateOn(c.st), start, 'other settings saved'); c.save('{broken'); assert.equal(autoUpdateOn(c.st), start, 'a broken file');
  const base = firstSettings(), S = firstSettings(); S.controls = base.controls = {global: {}, games: {}}; S.sound.mute = true; c.save(mergeSettings(null, S, base)); assert.equal(autoUpdateOn(c.st), start, 'the whole file saved for something else');
  for (const v of [true, false]) { c.save({system: {autoUpdate: v}}); assert.equal(autoUpdateOn(c.st), v, 'somebody chose'); }
  assert.equal(DEFAULTS.system.autoUpdate, true); });
test('the settings program starts from them', () => assert.match(fs.readFileSync(new URL('./ultra_settings.mjs', import.meta.url), 'utf8'), /let S = firstSettings\(\);/));
