// Checked-against: ultra-run.mjs (enableCompileCache, NODE_COMPILE_CACHE, flushCompileCache once the menu plays), the OS's home.sh
// (NODE_COMPILE_CACHE=/var/cache/r36/node-compile for the launcher and every program), Node 22 module.enableCompileCache. 17 Dec 2026.
// THE MENU'S COMPILED CODE, MADE BEFORE ITS FIRST START (0.3.6). Node keeps each module's compiled code keyed on the module's path and
// its text, in a folder per node version, V8 flags and user id. A new card had none, so its first start compiled everything the menu
// loads. This compiles the same modules into the cache without starting the menu: ultra-run.mjs with no game (it prints its usage and
// ends), then each module the menu and the system layer load, imported here (a module that needs a page throws once its code is
// compiled, which is all that is wanted). Nothing is drawn, played, opened or sent.
//   NODE_COMPILE_CACHE=<the folder home.sh gives> node warm_compile_cache.mjs [runtime folder]   (it ships beside ultra-run.mjs)
// Run it with the console's own node binary, as the user the menu runs as, with the runtime at the path the console uses
// (/opt/r36 on our card: in the image's own root, e.g. chroot <root> env NODE_COMPILE_CACHE=/var/cache/r36/node-compile
// /opt/r36/node/bin/node /opt/r36/warm_compile_cache.mjs /opt/r36), or the entries are made for another path and not used.
// Prints how many modules were compiled; exit 1 when no cache folder was given or nothing was written.
import path from 'node:path';
import {readdirSync, existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {createRequire, enableCompileCache, flushCompileCache, getCompileCacheDir} from 'node:module';
const RT = path.resolve(process.argv[2] || path.dirname(fileURLToPath(import.meta.url))), DIR = process.env.NODE_COMPILE_CACHE;
if (!DIR) { console.error('warm_compile_cache: set NODE_COMPILE_CACHE to the folder the menu uses'); process.exit(1); }   // i18n-ok
if (!existsSync(path.join(RT, 'ultra-run.mjs'))) { console.error('warm_compile_cache: no ultra-run.mjs in ' + RT); process.exit(1); }   // i18n-ok
enableCompileCache(DIR);
// 1. ultra-run.mjs itself and what it imports first: started with no game it prints its usage and exits (2), which writes the cache
spawnSync(process.execPath, [path.join(RT, 'ultra-run.mjs')], {cwd: RT, stdio: 'ignore', env: process.env, timeout: 3600e3});   /* (it may be paused while the menu is used, the OS's hold.sh) */
// 2. what the menu and the system layer load (ultra-run.mjs's own imports, the home menu's files): every module in these folders
const ls = (d, re = /\.(mjs|js)$/) => { try { return readdirSync(path.join(RT, d)).filter(f => re.test(f) && !/\.test\.mjs$/.test(f)).map(f => path.join(d, f)); } catch { return []; } };
const NOT = new Set(['ultra_watch_worker.mjs', 'ultra_start_door.mjs']);   // (a worker's body: it needs its parent's port at the top. A small program that ends when it is done: it ended this one too, without a word, so nothing after "ultra_start" was ever made ahead)
const files = [...ls('.', /^(ultra_[\w]+|library_sync)\.mjs$/).filter(f => !NOT.has(path.basename(f))), ...ls('settings'), ...ls('lang'), ...ls('kit/shell'), ...ls('kit/shell/brand'),
  'kit/ui/index.mjs', 'kit/governor/index.mjs', 'kit/keyboard/index.mjs', ...ls('games/_home'), ...ls('games/_home/shell'), ...ls('games/_home/shell/brand'), ...ls('games/ultra-settings')]
  .filter(f => existsSync(path.join(RT, f)));
const exit = process.exit; process.exit = c => { throw new Error('ends itself: ' + c); }; const left = () => console.error('warm_compile_cache: ended before its work was done'); process.on('exit', left);   // i18n-ok
let n = 0; for (const f of files) { try { await import(pathToFileURL(path.join(RT, f)).href); } catch {} n++; }
process.exit = exit; process.off('exit', left);
// 3. the CommonJS parts the runtime requires (the page model, the 2D canvas), from where ultra-run.mjs requires them
const req = createRequire(path.join(RT, 'ultra-run.mjs')); for (const m of ['./vendor/linkedom.cjs', '@napi-rs/canvas']) try { req(m); n++; } catch {}
flushCompileCache(); const dir = getCompileCacheDir();
let entries = 0; try { entries = readdirSync(dir).length; } catch {}
console.log('warm_compile_cache: ' + n + ' modules looked at, ' + entries + ' entries in ' + dir);   // i18n-ok
// 4. the same again as the launcher starts a game: node keeps a folder of its own for its young-memory option, so the games found none of this, and the first game after an update compiled it all again (28 Dec 2026)
if (!process.env.R36_WARM_GAME) spawnSync(process.execPath, ['--max-semi-space-size=16', fileURLToPath(import.meta.url), RT], {cwd: RT, stdio: 'inherit', env: {...process.env, R36_WARM_GAME: '1'}, timeout: 3600e3});
process.exit(entries ? 0 : 1);
