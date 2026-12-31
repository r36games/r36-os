// Checked-against: ultra_watchdog.mjs (the menu's own, which starts its loop again), ultra-run.mjs (the loop, stillLoading), ultra_play.mjs takeHung (reads the note), ultra_store_client.mjs /store/ended (asks for it), games/_home/home.mjs crashCard,
// the OS: r36-keys.py (START held leads out of a game that hangs after 3 s), pack/launcher.mjs (a game ended by a signal is told to the menu as 128 + its number), game-fence.sh (the save folder is the one place a fenced game writes). 26 Dec 2026.
// A GAME THAT HANGS IS ENDED AND THE MENU COMES BACK. A game whose own code never comes back holds the picture still, and no button is heard. A second thread watches for a sign of life from the thread the game runs on.
// Alive is: that thread still takes its turns. A still picture, a pause, a card, a slow game, a promise that never ends all take turns, and none of them is ended.
//   in play 10 s without one turn; while loading 60 s, and that is until the game has really been played (29 Dec 2026: a game without our loading card was "in play" from its first picture on, and its first drawing call,
//   which made the chip's programs for 12 s, ended it on a first start); a game that waits for the card or for memory (the kernel says so) 60 s too: that one is slow, it does not hang.
//   A console that slept, or a program that was held, starts the count again: this thread was held as well, and sees its own clock jump. With a debugger on it, never.
// From 5 s on a note lies in the save folder (.hung.json): what the store service needs for the report, for a game the player led out by hand too. The game that comes back takes its note away.
// The save is not touched: every write of it puts a whole file in place (ultra_saves.mjs), so what is there is what was last saved.
import {setTimeout, clearTimeout, setInterval, clearInterval} from './ultra_realtime.mjs';
import {Worker} from 'node:worker_threads'; import path from 'node:path';
export const NOTE = '.hung.json', PLAY_MS = 10000, LOAD_MS = 60000, NOTE_MS = 5000, LOOK_MS = 500;
const [BEAT, OFF, WHAT, PLAYED, SIZE, CUTS, FPS] = [0, 1, 2, 3, 4, 5, 6], KIND = ['play', 'loading', 'card'];

const WORKER = `
const {workerData: d, parentPort} = process.getBuiltinModule('node:worker_threads'), fs = process.getBuiltinModule('node:fs'), S = d.s, KIND = ${JSON.stringify(KIND)};
const say = s => { try { fs.writeSync(1, '[ultra-run] hung: ' + s + '\\n'); } catch {} }, rd = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } }, num = (s, k) => +((s.match(new RegExp('^' + k + ':\\\\s*(\\\\d+)', 'm')) || [])[1] || 0);
// (the game's thread as the kernel sees it: R runs, S waits, D waits for the card; and how often it had to fetch its own memory from there)
const kernel = () => { const a = rd('/proc/self/task/' + d.pid + '/stat').split(') ').pop().split(' '); return {state: a[0] || '?', fetched: +a[9] || 0}; };
const heat = () => { let top = 0; for (let i = 0; i < 8; i++) { const v = +rd('/sys/class/thermal/thermal_zone' + i + '/temp') || 0; top = Math.max(top, v > 1000 ? v / 1000 : v); } return Math.round(top); };
const tail = () => { for (const f of d.logs) { const t = rd(f); if (t) return t.slice(-5200); } return ''; };
const note = (gap, more) => { const w = rd('/proc/self/status'); try { fs.writeFileSync(d.note, JSON.stringify({game: d.id, version: d.version, at: Date.now(), stoppedMs: gap, in: KIND[S[${WHAT}]] || 'play', played: S[${PLAYED}], size: S[${SIZE}], cuts: S[${CUTS}], fps: S[${FPS}],
  state: kernel().state, freeMB: Math.round(num(rd('/proc/meminfo'), 'MemAvailable') / 1024), ownMB: Math.round(num(w, 'VmRSS') / 1024), heat: heat(), log: tail(), ...more})); } catch (e) { say('no note: ' + e.message); } };
// (where its code stands: the inspector stops a loop between two of its steps. Nothing comes back from a thread that is inside the driver or the kernel)
const stand = () => new Promise(res => { let s = null; const urls = {}, t = setTimeout(() => res({s, at: null}), 1500);
  try { s = new (process.getBuiltinModule('node:inspector').Session)(); s.connectToMainThread(); s.on('Debugger.scriptParsed', m => { urls[m.params.scriptId] = m.params.url; });
    s.on('Debugger.paused', m => { clearTimeout(t); res({s, at: m.params.callFrames.slice(0, 8).map(f => (f.functionName || '(no name)') + ' ' + String(f.url || urls[f.location.scriptId] || '').split('/').slice(-2).join('/') + ':' + (f.location.lineNumber + 1))}); }); s.post('Debugger.enable'); s.post('Debugger.pause'); } catch { clearTimeout(t); res({s, at: null}); } });
// (THE REPORT'S LINE, ultra_report.mjs: written and put in the live file here, not on the game's thread)
const out = []; let writing = false; const write = () => { if (writing || !out.length) return; writing = true; fs.write(1, out.splice(0).join(''), () => { writing = false; write(); }); };
// (THE LAUNCHER'S WORD on heat and battery, every 3 s: one request of Node's own costs the thread that makes it 2 to 5 ms on a PC and several times that on the console, twice in 5 s with the report's. Asked over a bare line, here)
const ask = u => { try { const a = new URL(u), c = process.getBuiltinModule('node:net').connect(+a.port || 80, a.hostname, () => c.write('GET ' + a.pathname + ' HTTP/1.0\\r\\nHost: ' + a.host + '\\r\\n\\r\\n')); let s = ''; c.setEncoding('utf8'); c.on('data', d => { if (s.length < 65536) s += d; }); c.setTimeout(1500, () => c.destroy()); c.on('error', () => {}); c.on('end', () => { const i = s.indexOf('{', s.indexOf('\\r\\n\\r\\n')), j = s.lastIndexOf('}'); if (i > 0 && j > i) try { parentPort.postMessage({status: JSON.parse(s.slice(i, j + 1))}); } catch {} }); } catch {} };
parentPort.on('message', m => { if (m.ask) return ask(m.ask); const r = m.report; if (out.length < 200) out.push('[ultra-run] ' + JSON.stringify(r) + '\\n'); write();
  if (m.file) try { fs.writeFileSync(m.file + '.tmp2', JSON.stringify({...m.head, ...r})); fs.renameSync(m.file + '.tmp2', m.file); } catch {} });
let seen = Date.now(), noted = false, from = 0, was = null, looks = 0, waits = 0, ending = false;
const fresh = () => { if (noted) { try { fs.unlinkSync(d.note); } catch {} } noted = false; was = null; looks = waits = 0; };
setInterval(async () => { if (ending) return; const t = Date.now(), jump = Math.abs(t - seen - ${LOOK_MS}) > 1500; seen = t;
  if (Atomics.load(S, ${OFF})) return fresh();
  const beat = Atomics.load(S, ${BEAT}), gap = t - d.base - beat;
  if (jump || gap < 0) { Atomics.store(S, ${BEAT}, t - d.base); return fresh(); }
  if (gap < d.noteMs) { if (noted) say(d.id + ' is back after ' + Math.max(0, d.base + beat - from) + ' ms'); return fresh(); }   // (how long it really stood, to half a second: the first line only says that it has begun, and its number was read as the length, 29 Dec 2026)
  const k = kernel(); looks++; if (k.state === 'D' || was && k.fetched - was.fetched > 20) waits++; was = k;
  if (!noted) { noted = true; from = d.base + beat; note(gap); say(d.id + ' has taken no turn for ' + gap + ' ms (' + k.state + ')'); }
  if (gap < (Atomics.load(S, ${WHAT}) === 1 || waits * 4 > looks ? d.loadMs : d.playMs)) return;
  if (num(rd('/proc/self/status'), 'TracerPid')) { Atomics.store(S, ${BEAT}, t - d.base); return; }
  ending = true; note(gap, {state: k.state}); const w = await stand();
  if (Atomics.load(S, ${BEAT}) !== beat || Atomics.load(S, ${OFF})) { try { w.s.post('Debugger.resume'); w.s.disconnect(); } catch {} ending = false; seen = Date.now(); say(d.id + ' came back just then'); return fresh(); }
  note(Date.now() - d.base - beat, {state: k.state, where: w.at}); say(d.id + ' does not come back after ' + (Date.now() - d.base - beat) + ' ms' + (w.at ? ', it stands in ' + w.at[0] : '') + ': ended'); process.kill(d.pid, 'SIGKILL');
}, ${LOOK_MS});`;

/** state(): {loading, card, played, size, cuts, fps} as the game's own thread knows them now. dir: its save folder. logs: the files its last lines are read from */
export function watchGame({id, version = '', dir, logs = [], state = () => ({}), said = () => {}, playMs = PLAY_MS, loadMs = LOAD_MS, noteMs = NOTE_MS} = {}) {
  if ([...process.execArgv, process.env.NODE_OPTIONS || ''].some(a => /--inspect/.test(a))) return null;
  const base = Date.now(), S = new Int32Array(new SharedArrayBuffer(32)), beat = () => Atomics.store(S, BEAT, Date.now() - base);
  const tell = () => { beat(); let v; try { v = state(); } catch { return; } for (const [i, x] of [[WHAT, v.loading ? 1 : v.card ? 2 : 0], [PLAYED, v.played], [SIZE, v.size], [CUTS, v.cuts], [FPS, v.fps]]) Atomics.store(S, i, Math.round(+x || 0)); };
  Atomics.store(S, WHAT, 1); beat();
  const w = new Worker(WORKER, {eval: true, resourceLimits: {maxYoungGenerationSizeMb: 1, maxOldGenerationSizeMb: 24, stackSizeMb: 1}, workerData: {s: S, base, id, version, note: path.join(dir, NOTE), logs, pid: process.pid, playMs, loadMs, noteMs: Math.min(noteMs, playMs / 2)}}); let up = true; w.on('error', () => { up = false; }); w.on('exit', () => { up = false; }); w.on('message', m => { if (m && m.status) said(m.status); }); w.unref();
  const t = setInterval(tell, LOOK_MS); t.unref();
  return {beat, /** a finished report, to be written there; false: that thread is gone */ report: m => { if (!up) return false; w.postMessage(m); return true; }, /** ask the launcher there; the answer comes to said() */ ask: u => { if (!up) return false; w.postMessage({ask: u}); return true; }, off: () => Atomics.store(S, OFF, 1), stop: () => { Atomics.store(S, OFF, 1); clearInterval(t); return w.terminate(); }}; }
