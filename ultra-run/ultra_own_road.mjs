// Checked-against: ultra_store_client.mjs installMine (every way an own made game comes in: My games, the account's queue, the live line, a press), the website's api/account pkg.json (packs a game at the first asking; 503 {making: true, retry_after} while it packs; 404 and 403 not for this account; 429 and 5xx busy). 28 Dec 2026.
// HOW A CONSOLE ASKS FOR THE OWNER'S OWN GAMES. The website packs such a game when it is first asked for, and three consoles that all asked for twenty of them brought its file store to "too many requests" (28 Dec 2026). So:
//   the website is busy (429, 5xx, or no answer in time twice in a row): nothing of the owner's is asked for by itself for as long as it says (Retry-After), or for 1 minute, then 2, 5 and 15. A little different on each console, so that they do not all come back at once. One answer and it is over.
//   it is still packing a game (making): that game alone is asked for again after the time it says, 15 seconds at the least. One game is refused, or gets no answer in time: 1, 2, 5, 15 minutes for that game alone. The ones behind it go on.
// What a person presses is always asked, once. Kept in state/_own_road.json: a restart is no reason to ask again.
import fs from 'node:fs'; import path from 'node:path';
export const WAITS = [1, 2, 5, 15].map(m => m * 60e3), LEAST = 15e3, BUSY = 'the website is busy';   // i18n-ok
const MOST = 3600e3;
/** is this answer "come back later", and never "not for this console"? 0: no answer at all */
export const isBusy = status => !status || status === 429 || status >= 500;
export function makeRoad({file, now = Date.now, rand = Math.random} = {}) {
  const read = () => { try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return {all: j.all || null, mute: !!j.mute, games: j.games || {}}; } catch { return {all: null, mute: false, games: {}}; } };
  const write = s => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file + '.tmp', JSON.stringify(s)); fs.renameSync(file + '.tmp', file); };
  const share = ms => Math.round(ms * (1 + .5 * rand())), more = (w, after) => { const n = Math.min((w ? w.n : 0) + 1, WAITS.length); return {n, until: now() + share(after > 0 ? Math.min(MOST, Math.max(LEAST, after * 1e3)) : WAITS[n - 1])}; };
  const left = w => { const ms = w ? w.until - now() : 0; return ms > 0 && ms <= MOST * 1.5 ? ms : 0; };   // (longer than any wait there is: the clock was set back)
  return {
    /** ms until this game may be asked for by itself; without a name: any of them */
    wait: g => { const s = read(); return Math.max(left(s.all), g ? left(s.games[g]) : 0); },
    /** after: the seconds the website itself said; making: it is packing this one just now */
    refused(g, status, {after = 0, making = false} = {}) { const s = read(), one = making || !isBusy(status) || !status && !s.mute;
      if (!one) s.all = more(s.all, after); else if (g) s.games[g] = making ? {n: 0, until: now() + share(Math.min(MOST, Math.max(LEAST, after * 1e3)))} : more(s.games[g], after); s.mute = !status; write(s); },
    /** it answered: g is on its way or here */
    ok(g) { const s = read(); if (!s.all && !s.mute && !s.games[g]) return; s.all = null; s.mute = false; delete s.games[g]; write(s); }}; }
