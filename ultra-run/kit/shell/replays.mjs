// Checked-against: run-tape.mjs (makes and reads one file, keeps nothing) and ultra-shell.mjs createSave (one text record; a browser gives it 5 MB for all games, and a console writes it whole each time). 25 Dec 2026.
// THE SAVED REPLAYS OF ONE GAME, in the device's own store (IndexedDB: a browser, the app and the console all have it; the console keeps one file a slot under the game's state folder).
// One record "index" holds what the list shows, each replay lies in a slot of its own, so opening the list reads no tape and saving writes one file. Asked for nothing until somebody saves or looks.
//   const R = createReplays({id: 'blackline', most: 30});    await R.list() -> newest first [{slot, at, star, last, size, ...about}]
//   await R.keepLast(file, about)  the run that has just ended, over the one before it      await R.keep(slot)  "Save replay": the last run becomes a saved one     await R.save(file, about)
//   await R.star(slot, on)   await R.remove(slot)   await R.open(slot) -> the file         beyond `most` the oldest without a star go
// Every call answers; a full or locked store gives false or [] and never throws into the game.
const LAST = 0;
export function createReplays({id, most = 30, store = globalThis.indexedDB, now = () => Date.now()} = {}) {
  let db = null, queue = Promise.resolve();
  const ask = rq => new Promise((ok, no) => { rq.onsuccess = () => ok(rq.result); rq.onerror = () => no(rq.error || Error('the store said no')); });
  const box = async w => { if (!store) throw Error('no store'); db ||= new Promise((ok, no) => { const rq = store.open('r36-replays-' + id, 1); rq.onupgradeneeded = () => { try { rq.result.createObjectStore('runs'); } catch (e) {} }; rq.onsuccess = () => ok(rq.result); rq.onerror = () => no(rq.error || Error('no store')); }); let d; try { d = await db; } catch (e) { db = null; throw e; } return d.transaction('runs', w).objectStore('runs'); };
  const get = async k => ask((await box('readonly')).get(k)), put = async (k, v) => ask((await box('readwrite')).put(v, k)), index = async () => { const l = await get('index'); return Array.isArray(l) ? l.filter(e => e && Number.isInteger(e.slot)) : []; };
  // one change after the other: two at once would each write the list the other has not seen
  const turn = (f, other) => { const r = queue.then(f).catch(e => { R.why = String(e && e.message || e); return other; }); queue = r; return r; };
  const free = l => { for (let s = 1; ; s++) if (!l.some(e => e.slot === s)) return s; };
  const add = async (l, file, about, extra) => { const e = {...about, at: now(), size: file.length, star: false, ...extra}; e.slot = extra.last ? LAST : free(l); await put('r' + e.slot, file); const rest = l.filter(q => q.slot !== e.slot); rest.push(e);   // (the tape first, the list after it: a cut in between leaves a tape nobody lists, never a line without a tape)
    const loose = rest.filter(q => !q.last && !q.star).sort((a, b) => b.at - a.at).slice(most); const left = rest.filter(q => !loose.includes(q)); await put('index', left); for (const q of loose) await put('r' + q.slot, null).catch(() => {}); return e; };
  const R = {why: '',
    list: () => turn(async () => (await index()).sort((a, b) => (b.last ? 1 : 0) - (a.last ? 1 : 0) || b.at - a.at), []),
    keepLast: (file, about = {}) => turn(async () => add(await index(), file, about, {last: true}), false),
    save: (file, about = {}) => turn(async () => add(await index(), file, about, {last: false}), false),
    /** "Save replay" on the last run: a copy of its own; pressed twice it stays one */
    keep: (slot = LAST) => turn(async () => { const l = await index(), e = l.find(q => q.slot === slot); if (!e) return false; const was = l.find(q => !q.last && q.run === e.run && e.run); if (was) return was; const f = await get('r' + slot); if (!f) return false; const {slot: s, at, size, star, last, ...about} = e; return add(l, f, about, {last: false, at}); }, false),
    star: (slot, on = true) => turn(async () => { const l = await index(), e = l.find(q => q.slot === slot && !q.last); if (!e) return false; e.star = !!on; await put('index', l); return e; }, false),
    remove: slot => turn(async () => { const l = await index(); if (!l.some(q => q.slot === slot)) return false; await put('index', l.filter(q => q.slot !== slot)); await put('r' + slot, null); return true; }, false),
    open: slot => turn(async () => { const f = await get('r' + slot); return f ? f instanceof Uint8Array ? f : new Uint8Array(f) : null; }, null)};
  return R;
}
