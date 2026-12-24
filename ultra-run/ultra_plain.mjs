// Checked-against: ultra_loader.mjs (its hooks find and read a game's files, and refuse nothing), ultra_remote.mjs mayLoad (the two remote apps only), game-fence.sh (what a program may touch, not what a game's code may call). 24 Dec 2026.
// NODE'S OWN PARTS KEPT FROM A GAME'S CODE (step 2 of the fence, OFF unless the launcher asks: ULTRA_PLAIN_GAME=1). A game made for a browser needs none of them.
//   shut:  import of any node: part, by any name or address, from a game's file, its inline scripts or code it makes as it runs; the runtime's own files (kit/ and three stay); process.getBuiltinModule, binding, dlopen, execve, report
import {registerHooks, isBuiltin} from 'node:module'; import {realpathSync, existsSync} from 'node:fs'; import {fileURLToPath} from 'node:url'; import path from 'node:path';
const real = f => { try { return realpathSync(f); } catch { return path.resolve(f); } }, under = (top, f) => { const r = path.relative(top, f); return r !== '' && !r.startsWith('..') && !path.isAbsolute(r); };
const SHARED = /\/shell\/(ultra-load\.mjs|load-card\.mjs|loading-news\.mjs|brand\/(?:logo|splash)\.mjs)$/;   // (always read from the runtime's kit, whatever the game's folder holds: ultra_loader.mjs)
/** rules({here, dir}) -> {own(address): is this file the runtime's?, may(address): may a game load it?}. here: the runtime's folder; dir: the game's */
export function rules({here, dir}) {
  const H = real(here), D = real(dir), M = real(path.join(here, 'node_modules')), file = u => { try { const x = new URL(u); return x.protocol === 'file:' ? real(fileURLToPath(new URL(x.pathname, 'file://'))) : ''; } catch { return ''; } };
  const kit = u => { try { const m = SHARED.exec(new URL(u).pathname); return !!m && existsSync(path.join(H, 'kit', 'shell', m[1])); } catch { return false; } };
  const own = u => { if (typeof u !== 'string' || !u.startsWith('file:')) return false; const f = file(u); if (!f || under(D, f)) return kit(u); return under(M, f) || under(H, f) && !under(path.join(H, 'state'), f) && !under(path.join(H, 'games'), f); };
  return {own, may: u => { const s = String(u); if (/^(blob|data):/.test(s)) return true; if (!s.startsWith('file:')) return false; const f = file(s); return under(D, f) || under(path.join(H, 'kit'), f) || under(path.join(H, 'vendor'), f) || under(path.join(M, 'three'), f); }};
}
/** shut the easy ways. Called once, after the runtime has loaded and before the game's first file */
export function shutNode({here, dir, log = () => {}}) {
  const R = rules({here, dir}); let said = 0;
  const no = (s, why) => { if (said++ < 5) log('plain game: not given to the game:', String(s).slice(0, 80)); throw Object.assign(new Error('not for a game: ' + String(s).slice(0, 80) + ' (' + why + ')'), {code: 'ERR_NOT_FOR_A_GAME'}); };   // i18n-ok
  registerHooks({resolve(spec, ctx, next) { if (R.own(ctx.parentURL)) return next(spec, ctx); const r = next(spec, ctx), u = String(r.url); if (u.startsWith('node:') || isBuiltin(u) || r.format === 'builtin') no(spec, 'a part of Node'); if (!R.may(u)) no(spec, 'not a file of this game'); return r; }});
  for (const k of ['getBuiltinModule', 'binding', '_linkedBinding', 'dlopen', 'execve', 'report', 'mainModule', '_getActiveHandles', '_getActiveRequests', '_debugProcess', '_startProfilerIdleNotifier']) try { Object.defineProperty(process, k, {value: undefined, writable: false, configurable: false}); } catch { try { delete process[k]; } catch {} }
  log('plain game: Node\'s own parts are kept from this game\'s code (the easy ways only: ultra_plain.mjs)');
}
