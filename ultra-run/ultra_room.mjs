// Checked-against: ultra_store_client.mjs installSigned and r36os import-games.mjs (each had its own margin: 32 MB, and none), ultra_update.mjs stage() (an update needs 3.2 times its download plus 64 MB). 19 Dec 2026.
// ROOM KEPT BACK FOR UPDATES, one rule for every way a game gets onto the console. Games live on the system drive, beside the room an update needs, so no game may take
// the drive below KEEP: a person could otherwise fill it and never get another update. Every game comes in through one of two doors, and both ask here: the Store client's
// signed installer (the Store, the account's own games, the inbox) and import-games.mjs (account sync, the desktop app by cable and Wi-Fi, a zip, a folder copied by hand).
// Updates themselves do not ask: the room is for them.
import fs from 'node:fs';
export const KEEP = process.env.ULTRA_ROOM_KEEP_MB !== undefined ? +process.env.ULTRA_ROOM_KEEP_MB * 1e6 : fs.existsSync('/etc/r36/version') ? 550e6 : 0;   // (only our own card has its updates and its games on one drive)
const freeOf = dir => { try { const s = fs.statfsSync(dir); return s.bavail * s.bsize; } catch { return null; } };
/** what games may still use on the drive that holds dir, in bytes; null when it cannot be read */
export const usable = (dir, {free = freeOf(dir), keep = KEEP} = {}) => free == null ? null : Math.max(0, free - keep);
/** may a game go on? adds: how much bigger the drive's games get for good (a new version less the old one); temp: the most it needs while it goes on.
 *  -> {ok, need: the bytes missing, free: what games may use}. A drive that cannot be read is not a reason to refuse. */
export function roomFor(dir, adds, {temp = adds, free = freeOf(dir), keep = KEEP} = {}) {
  if (free == null) return {ok: true, need: 0, free: null};
  const need = Math.max(0, temp + 32e6 - free, adds > 0 ? adds + keep - free : 0);
  return {ok: need <= 0, need: Math.ceil(need), free: Math.max(0, free - keep)}; }
