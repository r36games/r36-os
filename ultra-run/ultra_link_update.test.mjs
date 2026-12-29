// Checked-against: ultra_system.mjs (0.3.7: the link update watcher reads update.json beside the link state file and calls updating()
// with "Updating"), the OS's ota-link.mjs (writes that file: receiving, checking, writing, restarting, failed). 17 Dec 2026.
//   node --test ultra_link_update.test.mjs
import './own_tmp.mjs'; import {test} from 'node:test'; import assert from 'node:assert/strict'; import {mkdtempSync, writeFileSync, readFileSync} from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import {spawn} from 'node:child_process'; import EN from './lang/en.mjs'; import ES from './lang/es.mjs';
const HERE = import.meta.dirname;
const home = (link, secs = 5) => new Promise(res => { const st = mkdtempSync(path.join(os.tmpdir(), 'lupd-')); writeFileSync(path.join(st, 'settings.json'), '{}');
  const p = spawn(process.execPath, ['ultra-run.mjs', '_home', '--site=' + path.join(HERE, 'games'), '--state=' + path.join(st, 'home'), '--offscreen', '--size=640x480', '--nosound', '--seconds=' + secs, '--query=welcome=0', '--wifistate=off'],
    {cwd: HERE, env: {...process.env, ULTRA_RUN_PORT: '9', ULTRA_STORE_PORT: '9', ULTRA_SETTINGS: path.join(st, 'settings.json'), ULTRA_STATE_ROOT: st, ULTRA_LINK_STATE: path.join(link, 'state.json'), ULTRA_DEVICE_FILE: '/nonexistent', ULTRA_BOOT: '/nonexistent', ULTRA_START_FILE: ''}});
  let log = ''; p.stdout.on('data', d => { log += d; }); p.stderr.on('data', d => { log += d; }); p.on('exit', () => res(log)); });
test('an update over the link puts the updating screen up; none: no screen', {timeout: 120e3}, async () => {
  const a = mkdtempSync(path.join(os.tmpdir(), 'link-')); writeFileSync(path.join(a, 'update.json'), JSON.stringify({stage: 'writing', done: 300, total: 1400, version: '0.3.7', error: '', at: Date.now() + 60e3}));
  assert.match(await home(a), /updating screen/, 'writing: the screen is up');
  const b = mkdtempSync(path.join(os.tmpdir(), 'link-')); writeFileSync(path.join(b, 'update.json'), JSON.stringify({stage: 'failed', done: 0, total: 0, version: '0.3.7', error: 'refused', at: Date.now()}));
  assert.doesNotMatch(await home(b), /updating screen/, 'failed: no screen');
});
test('(27 Dec) ready: no whole screen any more and never "Press A"; the menu counts down, even when update.json is old (it may have waited for hours)', {timeout: 120e3}, async () => {
  const c = mkdtempSync(path.join(os.tmpdir(), 'link-')); writeFileSync(path.join(c, 'update.json'), JSON.stringify({stage: 'ready', done: 1400, total: 1400, version: '0.3.7', error: '', message: 'x', at: Date.now() - 3600e3}));
  const log = await home(c, 9); assert.match(log, /restart countdown: 10/); assert.doesNotMatch(log, /updating screen/);   // (the rest: ultra_restart_count.test.mjs)
});
// (28 Dec 2026) NO RAW WORD KEY ON AN UPDATE SCREEN: "up.s.writing" stood there for minutes on a system that was out. The steps and the words are taken from the sources themselves, so a new step or a renamed word cannot be forgotten here
const SRC = f => readFileSync(path.join(HERE, f), 'utf8'), all = (s, re) => [...new Set([...s.matchAll(re)].map(m => m[1]))];
const needed = (sys, upd, state, menu) => { const link = (sys.match(/on = \[([^\]]*)\]\.includes\(ph\)/) || [])[1] || '', steps = all(link, /'(\w+)'/g).filter(x => x !== 'receiving'), full = all(upd, /step: '(\w+)', full: true/g);
  return {steps, full, keys: [...new Set([...[...steps, ...full].map(x => 'up.s.' + x), ...[sys, state, menu].flatMap(s => all(s, /'((?:up|upd)\.[\w.]*\w)'/g))])]}; };
test('(28 Dec) every step of an update has its words: no raw key can show', () => { const a = [SRC('ultra_system.mjs'), SRC('ultra_update.mjs'), SRC('ultra_update_state.mjs'), SRC('games/_home/home.mjs')], n = needed(...a);
  assert.deepEqual(n.steps, ['checking', 'writing', 'restarting']); assert.ok(n.full.includes('restarting') && n.full.includes('keeping') && n.full.includes('checking'), String(n.full)); assert.ok(n.keys.length > 25, 'the words were found: ' + n.keys.length);
  for (const k of n.keys) { const w = EN[k]; assert.ok(typeof w === 'string' && w.trim() && w !== k, 'no words for ' + k); assert.notEqual(ES[k], k); }   /* (Spanish is not asked for: a word without it is the English one) */
  const {['up.s.writing']: _, ...old} = EN; assert.ok(n.keys.some(k => !old[k]), 'the check sees the word that was missing'); });
