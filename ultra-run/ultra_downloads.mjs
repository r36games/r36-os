// Checked-against: ultra_store_client.mjs (askFor, serveAsks, stopLoading, gameNow, /store/downloads), ultra_update_state.mjs (the system's live state), games/_home/home.mjs (downloads). 29 Dec 2026.
// WHAT THE DOWNLOADS PAGE KNOWS: what comes now, what waits, what came today; which game is paused, which new version was taken off the list, and what was asked for and is not here yet. One small file beside the Store's own, so all of it holds over a restart and a power cut.
import fs from 'node:fs'; import path from 'node:path';
const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) || {}; } catch { return {}; } };
/** a download that stopped by itself is tried again after this many ms, quietly; after the last one the person is told */
export const AGAIN = [60e3, 2 * 60e3, 5 * 60e3, 15 * 60e3];
export const dayOf = t => { const d = new Date(t); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
export function makeNotes(file, {now = Date.now} = {}) {
  const j = read(file); let held = j.held && typeof j.held === 'object' ? j.held : {}, today = Array.isArray(j.today) ? j.today : [], wants = j.wants && typeof j.wants === 'object' ? j.wants : {};
  const save = () => { try { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file + '.tmp', JSON.stringify({held, today, wants})); fs.renameSync(file + '.tmp', file); } catch {} };
  return {
    /** asked for and not here yet: {why, all: the room it needs in bytes, when there was none, drive: on the games drive} */
    want: (id, w) => { if (JSON.stringify(wants[id]) === JSON.stringify(w)) return; wants = {...wants, [id]: w}; save(); }, wants: () => Object.entries(wants).map(([id, w]) => ({id, ...w})),
    unwant: id => { if (!(id in wants)) return; const {[id]: _, ...rest} = wants; wants = rest; save(); },
    /** is it paused, or was this version of it taken off the list? A newer version is a new matter */
    held: (id, v) => { const h = held[id]; return !!h && (!h.skip || !v || h.v === v); },
    paused: () => Object.entries(held).filter(([, h]) => !h.skip).map(([id, h]) => ({id, ...h})),
    hold: (id, h) => { held = {...held, [id]: {...h, at: now()}}; save(); },
    free: id => { if (!(id in held)) return; const {[id]: _, ...rest} = held; held = rest; save(); },
    done: e => { const d = dayOf(now()); today = [{...e, at: now()}, ...today.filter(x => dayOf(x.at) === d && x.id !== e.id)].slice(0, 20); save(); },
    today: () => today.filter(x => dayOf(x.at) === dayOf(now()))}; }
/** the system's update as one ring: fetched, then installed, never back */
export const systemRing = () => { let v = '', top = 0; return l => { if (!l) { v = ''; top = 0; return 0; } if (l.version !== v) { v = l.version; top = 0; } return top = Math.max(top, Math.min(99.9, l.step === 'loading' ? l.pct * .8 : 80 + l.pct * .2)); }; };
