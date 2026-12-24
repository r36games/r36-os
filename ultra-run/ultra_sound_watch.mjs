// Checked-against: native/ultra_audio.c aStats and native/ultra_sound.h (its thread is "UltraSound", its causes WHY_), SDL 2.32.4's audio thread name ("SDLAudioP" and a number; Debian 13's libsdl2 is SDL 2 itself), Documentation/scheduler/sched-stats.rst (schedstat: run time, time ready but
// without a core, both ns), proc(5) stat (12th field: page faults that read a disk, 19th: nice, 39th: the core), our kernel (SCHED_INFO on), util-linux taskset and chrt, /etc/asound.conf (r36big). 23 and 24 Dec 2026.
// (24 Dec 2026) LATE means later than the queue can bear, and a cause is named only then. Our own writer (ultra_sound.h) counts for itself, in the round it happened in: brk breaks heard, near misses, low the least left in the queue (ms),
// woke its latest wake-up (ms), rests how often the card was let go in silence and open how long it took to open after that (ms). Until then every report read as late, about 117 of them in 5 s, and "device" was the name of the ordinary rhythm. SDL's way has no such numbers: there late is a wait of over 64 ms between two calls.
// WHY SOUND BREAKS UP, SAID IN THE LOG. A late call has one of five causes, and each leaves its own mark on the sound's own thread:
//   mixing  the mix itself took too long          lock   the game held the mixer's lock        core   the thread was ready but no processor core was free
//   memory  its memory had to be read back first  device none of those: the wait was in the sound chip's own queue, or in the driver
// Costs one small file read for each report line. It changes nothing.
// THREE TRIALS, for a measured run only: ?snd=core,big,rt (each alone or together; the log says which took hold).
//   core  the sound thread has the fourth core to itself, the game keeps the other three
//   big   twice the sound asked for at a time and four times the queue behind it (341 ms, not 85): later sound, so a trial and not a default
//   rt    real-time priority. On 15 Dec it made things worse (22 breaks against 2 to 4), so it is the last to try
import {readFileSync, readdirSync} from 'node:fs'; import {spawnSync} from 'node:child_process';

export const TRIALS = ['core', 'big', 'rt'];
export const trialsOf = s => String(s || '').split(',').filter(k => TRIALS.includes(k));
// before the sound is opened
export function soundEnv(want, env) { if (!want.includes('big')) return false; env.SDL_AUDIO_DEVICE_SAMPLE_FRAMES = String(2 * (+env.SDL_AUDIO_DEVICE_SAMPLE_FRAMES || 2048)); env.ULTRA_SOUND_QUEUE = '16384'; env.AUDIODEV = env.SDL_AUDIO_ALSA_DEFAULT_DEVICE = 'r36big'; return true; }

// what our own writer adds to a report, from aStats' numbers; nothing for SDL's way
const OWN = ['', 'core', 'lock', 'mixing', 'device', 'memory'];
export function ownSound(q) { if (!q || q[8] !== 1) return {}; const o = {brk: q[9], near: q[11], woke: +(q[14] * 1e3).toFixed(1)}; if (q[13] >= 0) o.low = +(q[13] * 1e3).toFixed(1); if (q[10]) o.quiet = q[10]; if (q[16]) o.rests = q[16]; if (q[17]) o.open = +(q[17] * 1e3).toFixed(1); if (q[7] > 0) o.why = OWN[q[12]] || 'device'; return o; }

// q: {mix, lock, wait, flt, late}, ms: how much sound one call makes. For SDL's way: ours has named its cause already
export function soundCause(q, ms) { if (!q || !(q.late > 0)) return ''; if (q.why) return q.why; const half = ms / 2, a = [['mixing', q.mix], ['lock', q.lock], ['core', q.wait]].filter(x => x[1] >= half).sort((x, y) => y[1] - x[1]); return a.length ? a[0][0] : q.flt > 0 ? 'memory' : 'device'; }

export function soundWatch({trials = [], log = () => {}, ms = 43, proc = '/proc', pid = process.pid, run = spawnSync, read = f => readFileSync(f, 'utf8'), list = readdirSync} = {}) {
  let tid = 0, was = null, told = false; const seen = {};
  const T = () => proc + '/self/task/';
  const find = () => { try { for (const t of list(T())) { let n = ''; try { n = read(T() + t + '/comm'); } catch {} if (/^(SDLAudioP|UltraSound)/.test(n)) return +t; } } catch {} return 0; };
  const look = () => { const s = read(T() + tid + '/schedstat').trim().split(' ').map(Number), l = read(T() + tid + '/stat'), f = l.slice(l.lastIndexOf(')') + 2).split(' '); return {wait: s[1] / 1e6, flt: +f[9], nice: +f[16], core: +f[36]}; };   // (the fields after the name begin at the third)
  const tool = (c, a) => { try { const r = run(c, a, {encoding: 'utf8', timeout: 3000}); return r.status === 0 ? 'on' : 'refused: ' + String(r.error?.message || r.stderr || r.status).trim().slice(-80); } catch (e) { return 'refused: ' + e.message; } };
  const start = n => { const d = {thread: tid, nice: n.nice}; let real = null; try { real = read(proc + '/asound/card0/pcm0p/sub0/hw_params'); } catch {}
    if (real) for (const k of ['rate', 'period_size', 'buffer_size']) { const m = real.match(new RegExp('^' + k + ': (\\d+)', 'm')); if (m) d[k] = +m[1]; }
    if (trials.includes('core')) { const a = tool('taskset', ['-acp', '0-2', String(pid)]); d.core = a === 'on' ? tool('taskset', ['-cp', '3', String(tid)]) : a; }
    if (trials.includes('rt')) d.rt = tool('chrt', ['-f', '-p', '10', String(tid)]);
    if (trials.includes('big')) d.big = d.buffer_size >= 16384 ? 'on' : 'not on';
    log('sound', JSON.stringify(d)); };
  return {
    // add to a report's own numbers what the thread went through since the last one
    add(q) { try { if (!tid) { tid = find(); was = null; if (!tid) return q; } const n = look(); if (!told) { told = true; start(n); } if (was) { q.wait = +(n.wait - was.wait).toFixed(1); q.flt = n.flt - was.flt; q.core = n.core; } was = n; } catch { tid = 0; was = null; }
      const w = was && q.wait !== undefined ? soundCause(q, ms) : ''; if (w) { q.why = w; seen[w] = (seen[w] || 0) + q.late; } return q; },
    total: () => ({...seen})};
}
