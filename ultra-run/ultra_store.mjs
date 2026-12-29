// Checked-against: ultra_pieces.js keeps finished scenery pieces in the browser's IndexedDB; outside a browser there is
// none, and without it every road piece is made while driving (190 to 300 ms each on the console: the jolts).
// This is the small part of IndexedDB that ultra_pieces.js calls (open, createObjectStore, transaction, objectStore,
// get, put, clear, getAllKeys), kept as one file per piece on the card. Reading and writing happen off the game's core.
import {setTimeout} from './ultra_realtime.mjs';
import {mkdirSync, readdirSync, unlinkSync, existsSync} from 'node:fs';
import {readFile, writeFile, rename} from 'node:fs/promises';
import {serialize, deserialize} from 'node:v8';
import path from 'node:path';

// File names safe on FAT and exFAT cards (no upper case to collide, none of \ / : * ? " < > |, no trailing dot): every other
// character is written as ~ and four hex digits. Files saved under the plain key by an older build are still read.
const enc = k => String(k).replace(/[^a-z0-9._-]/g, c => '~' + c.charCodeAt(0).toString(16).padStart(4, '0')).replace(/\.$/, '~002e');
const dec = n => n.replace(/~([0-9a-f]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
export const saveName = enc;
export function makeIndexedDB(root, onFault = () => {}) {
  let open = 0;   /* (how many are under way: a game is not closed over one, ultra-run.mjs quit) */
  const later = (rq, work) => { open++; Promise.resolve().then(work).finally(() => { open--; }).then(v => { rq.result = v; if (rq.onsuccess) rq.onsuccess({target: rq}); if (rq._tx && rq._tx.oncomplete) setTimeout(() => rq._tx.oncomplete && rq._tx.oncomplete({}), 0); },
    e => { rq.error = e; if (rq.onerror) rq.onerror({target: rq}); }).catch(onFault); return rq; };
  const store = dir => ({
    get: key => later({}, async () => { try { return deserialize(await readFile(path.join(dir, enc(key) + '.bin'))); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      if (enc(key) === String(key) || /[\\/]/.test(String(key))) return undefined; try { return deserialize(await readFile(path.join(dir, String(key) + '.bin'))); } catch (e) { if (e.code === 'ENOENT') return undefined; throw e; } }),
    put: (value, key) => later({}, async () => { const f = path.join(dir, enc(key) + '.bin'); await writeFile(f + '.tmp', serialize(value)); await rename(f + '.tmp', f); return key; }),
    getAllKeys: () => later({}, async () => [...new Set(readdirSync(dir).filter(n => n.endsWith('.bin')).map(n => dec(n.slice(0, -4))))].map(k => /^-?\d+$/.test(k) ? +k : k)),
    clear() { const rq = {_tx: this._tx}; return later(rq, async () => { for (const n of readdirSync(dir)) if (n.endsWith('.bin') || n.endsWith('.tmp')) unlinkSync(path.join(dir, n)); }); },
  });
  const md = d => { try { mkdirSync(d, {recursive: true}); return null; } catch (e) { return e; } };   // a full or read-only card must not throw into the game
  return {busy: () => open > 0, open(name) { const dir = path.join(root, String(name).replace(/[^\w.-]/g, '_')); const bad = md(dir);
    if (bad) { const rq = {result: undefined, error: bad, onupgradeneeded: null, onsuccess: null, onerror: null};   // like a browser: onerror, never a throw
      setTimeout(() => { try { if (rq.onerror) rq.onerror({target: rq}); } catch (e) { onFault(e); } }, 0); return rq; }
    const sdir = n => { const raw = path.join(dir, String(n)); return !/[\\/]/.test(String(n)) && existsSync(raw) ? raw : path.join(dir, enc(n)); };   /* (a folder an older build made under the plain name stays in use) */
    const db = {createObjectStore: n => { md(sdir(n)); return store(sdir(n)); },
      transaction: n => { const tx = {oncomplete: null, objectStore: m => { const d = sdir(m || n); md(d); const s = store(d); s._tx = tx; return s; }}; return tx; }, close() {}};
    const rq = {result: db, onupgradeneeded: null, onsuccess: null, onerror: null};
    setTimeout(() => { try { if (rq.onupgradeneeded) rq.onupgradeneeded({target: rq}); if (rq.onsuccess) rq.onsuccess({target: rq}); } catch (e) { onFault(e); } }, 0);
    return rq; }};
}
