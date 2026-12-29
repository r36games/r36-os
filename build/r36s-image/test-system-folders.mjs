// Checked-against: overlay system-folders (slot.sh, sign-update.sh), the runtime's ultra_fits.mjs SYSTEM (Store, menu, link.mjs, import-games.mjs). 24 Dec 2026.
// A SYSTEM UPDATE BRINGS NO GAMES: which folders of opt/r36/games are the system's is written twice, once for the shell and once for the runtime. This holds the two, and the list itself.
//   R36_RUNTIME=<ultra-run folder> node build/r36s-image/test-system-folders.mjs
import assert from 'node:assert/strict'; import path from 'node:path'; import {readFileSync, readdirSync, existsSync} from 'node:fs'; import {pathToFileURL} from 'node:url';
const HERE = import.meta.dirname, RT = process.env.R36_RUNTIME; /* _playcheck: the small game a system on trial must play (trial-good.sh, 25 Dec 2026). The runtime knows it by its underscore, isSystem, and not by name */ const list = readFileSync(path.join(HERE, 'overlay/usr/local/lib/r36/system-folders'), 'utf8').trim().split(/\r?\n/).sort();
assert.deepEqual(list, ['_home', '_playcheck', 'art', 'connect', 'store', 'studio', 'together', 'ultra-settings'], 'a folder joins this list only when it is a part of the system, never a game');
if (!RT) { console.log('system folders: the list is as agreed; R36_RUNTIME=<ultra-run> compares it with the runtime'); process.exit(2); }
const {SYSTEM, isSystem} = await import(pathToFileURL(path.join(RT, 'ultra_fits.mjs')).href); assert.deepEqual([...SYSTEM, '_playcheck'].sort(), list, 'the runtime names the same folders');
for (const n of list) assert.ok(isSystem(n), n); for (const n of ['blackline', 'ripvolt', 'toddler-drive', 'my-space-rocks']) assert.ok(!isSystem(n), n + ' is a game');
const G = path.join(RT, 'games'); if (existsSync(G)) for (const d of readdirSync(G)) { let j = null; try { j = JSON.parse(readFileSync(path.join(G, d, 'ultra-game.json'), 'utf8')); } catch { continue; } if (j.home || j.storeApp || j.settingsApp) assert.ok(isSystem(d), d + ' is the menu, the Store or Settings, and an update would leave it out'); }
console.log('system folders: the same in the shell and the runtime: PASS');
