// Checked-against: ultra-run.mjs (--state exports ULTRA_STATE_ROOT), ultra_net.mjs mountNet, ultra_pad.mjs, ultra_play.mjs stateRoot,
// ultra_settings.mjs FILE. A check in a sandbox passes --state=OUT/state and may not write the runtime's own folder:
// every precheck failed 'save: first launch with no save: 1 fault' because the run did mkdir HERE/state (16 Dec 2026). 18 Dec 2026.
// The runtime is run from a folder of links to this one (so HERE/state is a fresh path to watch); the native addon and node_modules
// come from ULTRA_RUN_NATIVE_DIR. With neither present the test is skipped.
import './own_tmp.mjs'; import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NATIVE = [HERE, process.env.ULTRA_RUN_NATIVE_DIR].filter(Boolean)
  .find(d => fs.existsSync(path.join(d, 'out', process.arch === 'arm64' ? 'a64' : 'x64', 'ultra_native.node')) && fs.existsSync(path.join(d, 'node_modules')));

test('an offscreen run given --state writes nothing to HERE/state', {skip: !NATIVE && 'no native build or node_modules to run with'}, () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'ultra-state-root-')), RT = path.join(T, 'rt'), OUT = path.join(T, 'out');
  try {
    fs.mkdirSync(RT);
    for (const e of fs.readdirSync(HERE)) if (!['state', 'out', 'node_modules'].includes(e)) fs.symlinkSync(path.join(HERE, e), path.join(RT, e));
    for (const e of ['out', 'node_modules']) fs.symlinkSync(path.join(NATIVE, e), path.join(RT, e));
    const env = {...process.env}; delete env.ULTRA_STATE_ROOT; delete env.ULTRA_SETTINGS;
    const r = spawnSync(process.execPath, ['--preserve-symlinks', '--preserve-symlinks-main', 'ultra-run.mjs', 'demo', '--site=' + path.join(RT, 'games'),
      '--state=' + path.join(OUT, 'state'), '--offscreen', '--nosound', '--size=320x320', '--hz=30', '--seconds=4', '--nowatch'],
      {cwd: RT, env, encoding: 'utf8', timeout: 90000});
    const said = (r.stdout || '') + (r.stderr || '');
    assert.equal(r.status, 0, said.slice(-2000));
    assert.match(said, /"faults":0/, said.slice(-2000));
    assert.ok(!fs.existsSync(path.join(RT, 'state')), 'HERE/state was created by a run given --state');
    assert.ok(fs.existsSync(path.join(OUT, 'state', 'settings.json')), 'settings.json is not inside --state');
  } finally { fs.rmSync(T, {recursive: true, force: true}); }
});
