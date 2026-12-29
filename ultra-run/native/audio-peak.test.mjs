// SPEAKER SAFETY (0.3.5, 16 Dec 2026): the runtime master never goes over -0.5 dBFS and never clips, however loud a game plays.
// A square wave at 2.5x full scale (a far louder bang than any game makes) plays through the real mixer for 1 s, with
// ULTRA_AUDIO_DUMP capturing the output as played; the peak limiter (ceiling -1 dBFS) and soft knee must hold it.
//   node --test native/audio-peak.test.mjs
import '../own_tmp.mjs'; import {test} from 'node:test'; import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process'; import {readFileSync, rmSync, existsSync, writeFileSync} from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const HERE = path.dirname(path.dirname(new URL(import.meta.url).pathname));
test('a 2.5x full-scale signal comes out under -0.5 dBFS with no clipped sample', {timeout: 60000}, () => {
  const dump = path.join(os.tmpdir(), 'r36-peak-' + process.pid + '.f32'), js = path.join(os.tmpdir(), 'r36-peak-' + process.pid + '.mjs');
  writeFileSync(js, `import {createRequire} from 'node:module'; const req = createRequire(${JSON.stringify(path.join(HERE, 'ultra-run.mjs'))});
const native = req(${JSON.stringify(process.env.ULTRA_FX_NODE || path.join(HERE, 'out', process.arch === 'arm64' ? 'a64' : 'x64', 'ultra_native.node'))}); const {makeAudio} = await import(${JSON.stringify(path.join(HERE, 'ultra_audio.mjs'))});
const A = makeAudio(native), ctx = new A.AudioContext({sampleRate: 24000}), sr = ctx.sampleRate, n = sr;
const b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.floor(i / 30) % 2 ? 2.5 : -2.5);
const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(); await new Promise(r => setTimeout(r, 1600)); ctx.close(); process.exit(0);`);
  const r = spawnSync(process.execPath, [js], {env: {...process.env, ULTRA_AUDIO_DUMP: dump, SDL_AUDIODRIVER: 'dummy'}, encoding: 'utf8', timeout: 50000}); rmSync(js, {force: true});
  assert.ok(existsSync(dump), 'no audio dump: ' + (r.stderr || r.stdout || '').slice(-400));
  const buf = readFileSync(dump); rmSync(dump, {force: true});
  const f = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4)); let pk = 0, clip = 0;
  for (let i = 0; i < f.length; i++) { const a = Math.abs(f[i]); if (a > pk) pk = a; if (a >= 0.999) clip++; }
  assert.ok(pk > 0.5, 'the test signal did not play (peak ' + pk + ')');
  const db = 20 * Math.log10(pk);
  assert.ok(db <= -0.5, 'master peak ' + db.toFixed(2) + ' dBFS (limit -0.5)'); assert.equal(clip, 0, clip + ' clipped samples');
});
