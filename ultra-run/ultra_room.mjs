// Checked-against: ultra_store_client.mjs installSigned and r36os import-games.mjs (each had its own margin: 32 MB, and none), ultra_update.mjs stage() (an update needs 3.2 times its download plus 64 MB). 19 Dec 2026.
// ROOM KEPT BACK FOR UPDATES, one rule for every way a game gets onto the console. Games live on the system drive, beside the room an update needs, so no game may take
// the drive below KEEP: a person could otherwise fill it and never get another update. Every game comes in through one of two doors, and both ask here: the Store client's
// signed installer (the Store, the account's own games, the inbox) and import-games.mjs (account sync, the desktop app by cable and Wi-Fi, a zip, a folder copied by hand).
// Updates themselves do not ask: the room is for them.
import fs from 'node:fs'; import {mayBeBig} from './ultra_bigfiles.mjs';
export const KEEP = process.env.ULTRA_ROOM_KEEP_MB !== undefined ? +process.env.ULTRA_ROOM_KEEP_MB * 1e6 : fs.existsSync('/etc/r36/version') ? 550e6 : 0;   // (only our own card has its updates and its games on one drive)
/** THE ONE MEASUREMENT of room, for every page, warning, update and copy: {free, total} in bytes of the drive that holds dir, null when it cannot be read; freeRoom: only what is free */
export const roomIn = dir => { try { const s = fs.statfsSync(dir); return {free: s.bavail * s.bsize, total: s.blocks * s.bsize}; } catch { return null; } };
export const freeRoom = dir => { const r = roomIn(dir); return r && r.free; };
/** what games may still use on the drive that holds dir, in bytes; null when it cannot be read */
export const usable = (dir, {free = freeRoom(dir), keep = KEEP} = {}) => free == null ? null : Math.max(0, free - keep);
// (25 Dec 2026) TWO PLACES, ONE RULE. A game's big pictures, sounds and models lie on the games drive (ultra_bigfiles.mjs), the rest on the system drive. Every way in asks here where a game's files go and whether both have room: the Store client, import-games.mjs (a computer, a zip, a folder), a preloaded set.
export const BIG_KEEP = 200e6;   // (films, music and saves live on the games drive too: a game never takes the last of it)
/** where the files of a game go. files: {rel: {size}}; on: may the games drive be used now; own: the pictures the menu shows (ownOf) -> {big: Set of rel, bigBytes, sysBytes} */
export function places(files, {on = false, own = null} = {}) { const big = new Set(); let bigBytes = 0, sysBytes = 0; for (const [rel, f] of Object.entries(files)) if (on && mayBeBig(rel, f.size, own)) { big.add(rel); bigBytes += f.size; } else sysBytes += f.size; return {big, bigBytes, sysBytes}; }
/** has the games drive room for what is still to be written there? -> {ok, need, free} */
export const driveRoom = (bytes, {dir = '/games', free = freeRoom(dir)} = {}) => { if (free == null || !bytes) return {ok: true, need: 0, free}; const need = Math.max(0, bytes + BIG_KEEP - free); return {ok: need <= 0, need: Math.ceil(need), free: Math.max(0, free - BIG_KEEP)}; };
/** may a game go on? adds: how much bigger the drive's games get for good (a new version less the old one); temp: the most it needs while it goes on.
 *  -> {ok, need: the bytes missing, free: what games may use}. A drive that cannot be read is not a reason to refuse. */
export function roomFor(dir, adds, {temp = adds, free = freeRoom(dir), keep = KEEP} = {}) {
  if (free == null) return {ok: true, need: 0, free: null};
  const need = Math.max(0, temp + 32e6 - free, adds > 0 ? adds + keep - free : 0);
  return {ok: need <= 0, need: Math.ceil(need), free: Math.max(0, free - keep)}; }
