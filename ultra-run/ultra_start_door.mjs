// Checked-against: settings/profiles.mjs hiddenNow, ultra_run_launcher.py (a tile with a "native" start: a program of its own that never comes through ultra-run.mjs), ultra-run.mjs (the same question for every other game). 25 Dec 2026.
// THE START DOOR FOR A PROGRAM THAT IS NOT OURS TO RUN:   node ultra_start_door.mjs GAME_FOLDER [STATE_FOLDER]   -> ends with 0: it may start, 95: Kids hides it. Anything it cannot read counts as hidden while Kids is on
import {readFileSync} from 'node:fs'; import path from 'node:path'; import {hiddenNow, HIDDEN} from './settings/profiles.mjs';
const [dir, st = process.env.ULTRA_STATE_ROOT || path.join(import.meta.dirname, 'state')] = process.argv.slice(2); let c = {}; try { c = JSON.parse(readFileSync(path.join(dir, 'ultra-game.json'), 'utf8')) || {}; } catch {}
process.exit(!dir || hiddenNow(c, dir, st, [path.join(import.meta.dirname, 'state')]) ? HIDDEN : 0);
