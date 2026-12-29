// Checked-against: devkit-link.mjs (its handle() has already asked for developer mode, the rate and the lock), link.mjs check(), pack/launcher.mjs (starts what this allows), ota-link.mjs (the same care with a bundle). 20 Dec 2026, 0.3.10.
// THE TEST DOOR: one game, once, with a runtime of its own (our developers trying a new runtime or add-on on a real console, without a new card). The menu, the system and both system sides stay as they are.
// FOUR THINGS HAVE TO BE TRUE AT ONCE: 1. the card carries the test key's public half (/etc/r36/test-key.pub), which only a card with -TEST in its version may (image-gate.sh refuses any other) 2. developer mode is on, which a grown-up
// switches on at the console 3. the computer is trusted there 4. this very runtime is signed with the test key, whose private half never leaves the build machine. On a customer's card the first is never true, and every route here is a plain 404.
// There is no A press for each runtime: the trusted computer can press A itself over the link, so it would prove nothing. The signature is the yes, and the console says on its screen that a test runtime is running.
//   POST /v1/dev/runtime {manifest, sig}   manifest: the text {"kind":"r36-test-runtime","name","sha256","size","made"}; sig: ed25519 in hex over "r36-test-runtime-v1\0" + it -> 200 {ok, id, have}; have: it is here already, nothing to send
//   PUT  /v1/dev/runtime/<id>              the bundle, a tar.zst of the runtime folder's own files, its add-on at out/a64/ultra_native.node -> 200 {ok, name}
//   GET  /v1/dev/runtime                   {runtimes: [{name, made}]}          then POST /v1/launch {id: <game>, runtime: <name>, ...}
// The yes lives in memory (/run): after a start nothing here may be started and the folders are cleared. A game started this way has saves of its own ({saves: "player"} uses the player's). Kids: the launcher starts it whether Kids is on or not; a game that Kids hides is then turned away by the test runtime itself when it carries the start door (ultra-run.mjs from 0.3.14), which reads the console's own players file. A test runtime from before has no such door.
import crypto from 'node:crypto'; import path from 'node:path'; import {execFile} from 'node:child_process';
import {createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, symlinkSync, unlinkSync, writeFileSync} from 'node:fs';
const SPKI = Buffer.from('302a300506032b6570032100', 'hex'), NAME = /^[a-z0-9][a-z0-9._-]{0,60}$/, MAX = 200e6, KEEP = 3;
/** the test key a card carries ('' on every customer's card). The version is asked as well: the gate's rule, held here too */
export const testKey = etc => { try { const k = readFileSync(path.join(etc, 'test-key.pub'), 'utf8').trim().toLowerCase(), v = readFileSync(path.join(etc, 'version'), 'utf8'); return /^[0-9a-f]{64}$/.test(k) && /-TEST\d*\s*$/.test(v) ? k : ''; } catch { return ''; } };
export function makeTestDoor({E, RUN, ETC, log, check, send}) {
  const BASE = E.R36_TEST_RT_DIR || '/var/lib/r36/test-runtimes', RT = E.R36_RUNTIME || '/opt/r36', YES = path.join(RUN, 'test-runtimes.json'), rj = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
  const yes = () => { const j = rj(YES); return j && typeof j === 'object' ? j : {}; }, put = j => { writeFileSync(YES + '.new', JSON.stringify(j), {mode: 0o600}); renameSync(YES + '.new', YES); };
  const away = p => { try { rmSync(p, {recursive: true, force: true}); } catch (e) { log('test door: left behind', path.basename(p), e.message); } };   // (only ever names inside BASE, below)
  const clear = keep => { let l = []; try { l = readdirSync(BASE); } catch { return; } for (const n of l) if (!keep.includes(n)) away(path.join(BASE, n)); };
  clear(Object.keys(yes())); let job = null;
  const run = (c, a, ms) => new Promise((ok, no) => execFile(c, a, {timeout: ms, maxBuffer: 64 << 20}, (e, o) => e ? no(e) : ok(String(o))));
  const signed = (text, sig) => { try { return crypto.verify(null, Buffer.concat([Buffer.from('r36-test-runtime-v1\0'), text]), crypto.createPublicKey({key: Buffer.concat([SPKI, Buffer.from(testKey(ETC), 'hex')]), format: 'der', type: 'spki'}), Buffer.from(String(sig || ''), 'hex')); } catch { return false; } };
  return {on: () => !!testKey(ETC),
    /** the folder of a runtime that may be started now, or '' */
    ready: name => { const y = NAME.test(name) && testKey(ETC) ? yes()[name] : null; return y && existsSync(path.join(BASE, name, 'ultra-run.mjs')) ? path.join(BASE, name) : ''; },
    get: res => send(res, 200, {runtimes: Object.entries(yes()).map(([name, v]) => ({name, made: v.made, sha256: v.sha256}))}),
    post: (j, res) => { const text = Buffer.from(String(j.manifest || ''), 'utf8'); if (!signed(text, j.sig)) { log('test door: refused, not signed with the test key'); return send(res, 403, {error: 'not signed with the test key'}); }
      let m = {}; try { m = JSON.parse(text.toString('utf8')); } catch {} if (m.kind !== 'r36-test-runtime' || !NAME.test(String(m.name)) || !/^[0-9a-f]{64}$/.test(String(m.sha256)) || !(+m.size > 0) || +m.size > MAX) return send(res, 400, {error: 'not a test runtime'});
      const y = yes()[m.name]; if (y && y.sha256 === m.sha256) return send(res, 200, {ok: true, id: null, have: true, name: m.name});
      mkdirSync(BASE, {recursive: true}); const f = statfsSync(BASE); if (f.bavail * f.bsize < +m.size * 4 + 64e6) return send(res, 400, {error: 'not enough space'});
      job = {id: crypto.randomBytes(12).toString('hex'), m}; return send(res, 200, {ok: true, id: job.id, have: false, name: m.name}); },
    put: async (req, res, id) => { const j = job; if (!j || id !== j.id) { req.resume(); return send(res, 404, {error: 'no such runtime: POST it first'}); } if (+req.headers['content-length'] !== +j.m.size) { req.resume(); return send(res, 400, {error: 'not the signed size'}); } job = null;
      const tz = path.join(BASE, j.id + '.part'), dir = path.join(BASE, j.id + '.dir'), h = crypto.createHash('sha256'), w = createWriteStream(tz, {mode: 0o600}); let got = 0, bad = ''; w.on('error', e => { bad = e.message; req.unpipe(w); req.resume(); });
      req.on('data', c => { got += c.length; h.update(c); if (got > +j.m.size) req.destroy(); }); req.pipe(w); await new Promise(r => { w.on('close', r); w.on('error', () => req.resume()); req.on('error', () => { w.destroy(); r(); }); });
      const sum = h.digest('hex'), no = (c, e) => { away(tz); away(dir); log('test door: refused,', e); return send(res, c, {error: e}); };
      if (bad) return no(400, 'could not be saved: ' + bad); const why = check(req, sum); if (why) return no(401, why); if (got !== +j.m.size || sum !== j.m.sha256) return no(400, 'not the signed bundle');
      try { const l = (await run('tar', ['--zstd', '-tvf', tz], 60e3)).split('\n').filter(Boolean); if (l.some(x => !/^[-d]/.test(x))) return no(400, 'only files and folders, no links'); const n = (await run('tar', ['--zstd', '-tf', tz], 60e3)).split('\n').map(x => x.replace(/^\.\//, '')).filter(Boolean);
        if (n.some(x => path.isAbsolute(x) || x.split('/').includes('..'))) return no(400, 'a path outside its folder'); if (n.some(x => /^(state|games|node|node_modules)(\/|$)/.test(x))) return no(400, 'it may not bring state, games or libraries');
        for (const need of ['ultra-run.mjs', 'out/a64/ultra_native.node']) if (!n.includes(need)) return no(400, 'no ' + need + ' in it');
        mkdirSync(dir); await run('tar', ['--zstd', '-xf', tz, '-C', dir, '--no-same-owner', '--no-same-permissions'], 300e3); } catch (e) { return no(400, 'could not be unpacked: ' + String(e.message).slice(0, 100)); } try { unlinkSync(tz); } catch {}
      // (what it does not bring is the console's own: libraries, fonts, the settings and who is playing. Never the other way round)
      for (const e of readdirSync(RT)) if (!/^log\.txt/.test(e) && e !== 'games' && !existsSync(path.join(dir, e))) try { symlinkSync(path.join(RT, e), path.join(dir, e)); } catch {}
      const to = path.join(BASE, j.m.name); away(to); try { renameSync(dir, to); } catch (e) { return no(500, e.message); }
      const y = yes(); delete y[j.m.name]; y[j.m.name] = {sha256: sum, made: j.m.made || '', at: Date.now()}; const k = Object.keys(y); for (const o of k.slice(0, Math.max(0, k.length - KEEP))) delete y[o]; put(y); clear(Object.keys(y));
      log('test door: runtime', j.m.name, sum.slice(0, 12), 'may be started until the next start of the console'); return send(res, 200, {ok: true, name: j.m.name}); }}; }
