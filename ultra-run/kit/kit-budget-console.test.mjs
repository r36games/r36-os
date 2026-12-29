// kit-budget (18 Dec): a [kit-timing] report from a console run (factory/console/) is held to the module's consoleMs,
// a build-box run to msPerFrame. NIGHTREEL's 15 Dec console run (audio 0.158 ms, budget 0.5 on the console) read as over.
import '../own_tmp.mjs'; import {test} from 'node:test'; import assert from 'node:assert'
import {mkdtempSync, mkdirSync, writeFileSync} from 'node:fs'; import {execFileSync} from 'node:child_process'
import path from 'node:path'; import os from 'node:os'; import {fileURLToPath} from 'node:url'
const KB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'kit-budget.mjs')
const line = ms => '[kit-timing] ' + JSON.stringify({module: 'audio', frames: 900, msPerFrame: ms, setsMax: 1}) + '\n'
const run = (sub, ms) => { const g = mkdtempSync(path.join(os.tmpdir(), 'kb-')); mkdirSync(path.join(g, 'factory', sub), {recursive: true})
  writeFileSync(path.join(g, 'factory', sub, 'run.txt'), line(ms))
  try { return execFileSync(process.execPath, [KB, g], {encoding: 'utf8'}) } catch (e) { return String(e.stdout) } }
test('console run: console budget', () => assert.doesNotMatch(run('console', 0.158), /OVER BUDGET audio/))
test('console run over its console budget still fails', () => assert.match(run('console', 0.9), /OVER BUDGET audio.*\(console\)/))
test('build-box run: build-box budget', () => assert.match(run('dial', 0.158), /OVER BUDGET audio/))
test('a console-<id> folder is a console run', () => assert.doesNotMatch(run('console-1797294997', 0.158), /OVER BUDGET audio/))
test('archived rounds under factory/old are not read', () => assert.doesNotMatch(run('old/dial-1', 0.158), /OVER BUDGET audio/))
