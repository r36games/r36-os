// THE MASTER DC TEST (0.3.5, 16 Dec 2026): the runtime's mixed output carries no DC (below -60 dBFS), whatever the game's recordings do.
// It plays BLACKLINE off screen for 12 s with ULTRA_AUDIO_DUMP (the mix as played, 32-bit float) and reads the mean of the first channel.
// Needs out/x64/ultra_native.node built from native/ultra_audio.c and the game in ULTRA_DC_SITE (default games/).
//   node --test native/audio-dc.test.mjs
import '../own_tmp.mjs'; import {test} from 'node:test'; import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process'; import {readFileSync, rmSync, existsSync} from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const HERE = path.dirname(path.dirname(new URL(import.meta.url).pathname));
test('the master output has no DC: mean under -60 dBFS while BLACKLINE plays', {timeout: 120000}, () => {
  const dump = path.join(os.tmpdir(), 'r36-dc-' + process.pid + '.f32'), site = process.env.ULTRA_DC_SITE || path.join(HERE, 'games');
  if (!existsSync(path.join(site, 'blackline', 'index.html'))) return assert.ok(true, 'no BLACKLINE here: skipped');
  const r = spawnSync(process.execPath, ['ultra-run.mjs', 'blackline', '--site=' + site, '--offscreen', '--autostart=free', '--report', '--seconds=12'],
    {cwd: HERE, env: {...process.env, ULTRA_AUDIO_DUMP: dump, SDL_AUDIODRIVER: 'dummy'}, encoding: 'utf8', timeout: 110000});
  assert.ok(existsSync(dump), 'no audio dump: ' + (r.stderr || '').slice(-300));
  const b = readFileSync(dump); rmSync(dump, {force: true});
  const f = new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4)); let s = 0, n = 0, pk = 0;
  for (let i = 0; i < f.length; i += 2) { s += f[i]; n++; pk = Math.max(pk, Math.abs(f[i])); }
  assert.ok(n > 24000 * 5, 'under 5 s of sound in the dump');
  assert.ok(pk > 0.01, 'the game made no sound (peak ' + pk + ')');
  const db = 20 * Math.log10(Math.abs(s / n) + 1e-12);
  assert.ok(db < -60, 'master DC ' + db.toFixed(1) + ' dBFS (limit -60)');
});
