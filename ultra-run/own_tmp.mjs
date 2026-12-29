// Checked-against: film_play.test.mjs, home_kids.test.mjs (each makes its folders and leaves them). 27 Dec 2026.
// A TEST TAKES ITS OWN FOLDERS AWAY.   import './own_tmp.mjs';   as the first import of a test, and nothing else: from then on os.tmpdir() is a folder of this run's own, for it and for every program it starts,
// and it goes when the run ends: passed, failed, thrown, process.exit(), or stopped by a time limit. A link in it goes as a link; what it points to stays.   --keep or KEEP_TMP=1 leaves it and says where it is.
// (27 Dec: 15,859 such folders held 40 GB of the laptop. A `finally` is not enough: process.exit() inside the try passes it by.)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
export const folder = fs.mkdtempSync(path.join(os.tmpdir(), 't-')), keep = process.argv.includes('--keep') || !!process.env.KEEP_TMP;   // (a short name: a socket's whole path may be 107 letters)
for (const k of ['TMPDIR', 'TMP', 'TEMP']) process.env[k] = folder;
// NO TEST REACHES THIS COMPUTER'S OWN NETWORK OR SERVICES (27 Dec 2026: keys pressed in the menu's Settings on the build box got as far as "Forget this network" for its real Wi-Fi; the box refused). The programs the menu asks are stand-ins
// that say no, for this test and every program it starts. A test that wants an answer puts its own stand-in before these
export const NOT_HERE = ['nmcli', 'wpa_cli', 'systemctl', 'bluetoothctl'], bin = path.join(folder, 'no-bin'); fs.mkdirSync(bin); for (const n of NOT_HERE) fs.writeFileSync(path.join(bin, n), '#!/bin/sh\nexit 1\n', {mode: 0o755});
process.env.PATH = bin + path.delimiter + (process.env.PATH || '');
const away = () => { if (keep) return console.log('kept: ' + folder); try { fs.rmSync(folder, {recursive: true, force: true, maxRetries: 4, retryDelay: 50}); } catch (e) { console.log('not taken away: ' + folder + ' ' + e.code); } }; process.on('exit', () => { if (process._exiting) away(); });   // (a test that says 'exit' itself, to see what a program writes last, is not at its end: ultra_devkit.test.mjs)
// A test file that breaks while it loads: node:test throws again inside the last handler there is, and node ends without 'exit'. So: when that handler itself throws, this is the end.
const emit = process.emit; process.emit = function (name, ...a) { if (name !== 'uncaughtException') return emit.call(this, name, ...a); try { return emit.call(this, name, ...a); } catch (e) { away(); throw e; } };
for (const [s, n] of [['SIGTERM', 15], ['SIGINT', 2], ['SIGHUP', 1]]) process.on(s, () => process.exit(128 + n));
