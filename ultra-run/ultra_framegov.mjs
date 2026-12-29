// Checked-against: ultra_gpucounters.mjs createSampler (the per-picture record: frameMs, jsMs, drawMs, swapMs, <resource>Ms), ultra-run.mjs tick() (the turn's own times) and both pacers (they ask res() for the size),
// kit/governor/index.mjs tierOf (quality.json tiers), and the pictures of 14 drives on two R36 Ultras (26 Dec 2026).
// THE ONE KEEPER OF WHAT A GAME DRAWS. It holds the game's locked rate by choosing WHAT IS DRAWN, never the rate and never a clock (standing rules): it has no file, sysfs or pacer access, it only returns numbers.
// NOTHING CHANGES WHILE A LEVEL RUNS (27 Dec 2026, the second time: nothing may appear, grow, thin out or get sharper in front of the player). Until then it changed the size and the detail in the middle of play:
// Blackline 1.9.39 six to twelve times in ten minutes. Now frame() only counts, and says once when a level is too slow; open(), when the next level, match or chapter opens, chooses from what was counted and that is held.
//  - EACH LATE PICTURE IS PUT DOWN TO ITS OWN CAUSE (why, below), and only what that cause can help is changed. The chip did not finish: the size, then effects (corners: detail and distance first).
//    The code is too slow picture after picture: far animation, far updates, effects; never the size. A single stop (a round's end, loading, a first use, a collection, the hand-over): nothing.
//  - WITH COUNTERS the dots of the last level, scaled to the size, say which size fits: it goes there in one step. WITHOUT (normal play) a chip that is behind shows at the hand-over: the game waits there 10 to 40 ms, and
//    0.01 ms when the dots fitted; then it goes down by how late those pictures came, and a step up is a trial of a level, taken back at the next opening. What failed rests for three levels, then six, twelve at most.
//  - A PICTURE IS TIMED FROM START TO START, and only one that comes on the turn right after another (26 Dec, real drives): from end to end, 8 ms of code after a picture with 2 looked like a missed refresh at 60, and a result
//    page that draws every third turn on purpose looked like stops of 100 ms.
//  - A size nobody here can change (the player's own fixed sharpness, a game that did not hand its renderer over) is left out: the other cuts are the only way then.
//  - Never judged in menus, while loading or in the first 8 s of play. A console that ran hot opens the next level one size smaller; a warm one does not go up.
//  - What it learned is the next start (STATE/sharpness.json). A game that never said how big it can be drawn (quality.json tiers.<tier>.res) starts its very first level at 0.7: one that passed at full size must say so there.

import {performance} from './ultra_realtime.mjs';
export const AXES = Object.freeze({res: [1, .65], effects: [0, 3], lodBias: [0, 3], drawDistance: [1, .6], animEvery: [1, 3], farUpdateEvery: [1, 4]});
export const SIZES = Object.freeze([1, .9, .8, .7, .65]);
const ladder = (axis, ...v) => v.map(value => ({axis, value})), FX = ladder('effects', 1, 2, 3);
export const LADDERS = Object.freeze({
  fragment: FX,   /* (after the size) */
  memory: [...ladder('lodBias', 1, 2), ...FX],   /* (after the size) */
  vertex: [...ladder('lodBias', 1, 2, 3), ...ladder('drawDistance', .85, .7, .6), ...FX],
  cpu: [...ladder('animEvery', 2, 3), ...ladder('farUpdateEvery', 2, 3, 4), ...FX],
});
export const P = Object.freeze({start: .7, settleMs: 8000, slowAt: 1.25,   /* (late only past a quarter of the turn: a missed refresh, not timer jitter) */
  codeAt: .8, waitMs: 4,   /* (a hand-over that waits longer than this waits for the chip) */ least: 300,   /* (fewer pictures than this, and less than 10 s, prove nothing) */ chipLate: .004,   /* (4 in 1000: on time comes before sharp) */ codeLate: .15, easy: 600, room: .88, codeRoom: .75, rest: 3, restMax: 12});

const pct = (a, p) => { if (!a.length) return 0; const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
const further = (axis, a, b) => (AXES[axis][1] < AXES[axis][0] ? a < b : a > b);
const PUT = 6;   /* (putting the layers over the picture is 1 to 3 ms of our own work; what is over this is a wait or a big upload in there: no code of the game, and no sign that its dots are late) */
const codeOf = r => (r ? (r.jsMs || 0) + Math.min(r.drawMs || 0, PUT) : 0);
/** a size read back from a file: one of the sizes, never a bigger one than it says; anything else is the plain start */
export const startFrom = v => typeof v === 'number' && v >= .7 && v <= 1 ? SIZES.find(s => s <= v + 1e-9) : P.start;

// A BOARD ON A TELEVISION (Raspberry Pi 4 and 5; 28 Dec 2026). It has no screen of its own: 1280x720 or 1920x1080 from one day to the next, and what costs is the number of dots, not the share. So its sizes are counted in lines, each with the screen's
// own shape (1280x720 and 1920x1080: 16 x n by 9 x n), and the player lays any of them over the whole screen: nothing is cut or squashed. Real Pi 4B, Blackline 2 v9: 640x360 holds 30, 848x480 20, 960x540 15, 1280x720 8 to 10, 1920x1080 4; about 100 ms a
// million dots. One game's figures: the start, never a limit (a game that has room climbs a size at each opening). No figure for the 5 yet: it starts the same
// LATER (two and three screens, asked for on 28 Dec; nothing is built for it): the dots of all screens together are one budget, so with a second screen each one's size comes down until their sum fits what one screen was given; the keeper then chooses one share for all
export const isBoard = id => /^rpi\d+$/.test(String(id)), LINES = Object.freeze([1080, 900, 720, 630, 540, 477, 432, 360]), START_LINES = 360;
/** what this console calls itself: the card's own word for a board, whatever television hangs on it (a 640x480 or a square one made it an R36S or an Ultra); '' for everything else */
export const boardOf = card => card && isBoard(card.id) ? card.id : '';
/** the sizes for this console on this screen, as shares of the screen, largest first */
export function sizesFor(id, w = 0, h = 0) { if (!isBoard(id) || !(w > 0 && h > 0)) return SIZES; let a = w, b = h; while (b) [a, b] = [b, a % b]; const sw = w / a, sh = h / a, out = [1];
  for (const l of LINES) { const k = Math.max(1, Math.round(l / sh)), H = sh <= 36 ? k * sh : l, W = sh <= 36 ? k * sw : Math.floor(l * w / h); if (H >= h) continue; let s = Math.max(W / w, H / h); while (Math.floor(w * s) < W || Math.floor(h * s) < H) s += 1e-9; if (s < out[out.length - 1]) out.push(s); }   /* (a canvas is the screen times this, rounded down) */
  return out; }
/** where a board starts: what it learned here (kept: {res, h}, h the lines of the television it learned it on), else the game's own word in lines, else 360 */
export function boardStart(sizes, h, kept, lines) { const want = kept && kept.res > 0 && kept.res <= 1 ? kept.res * (kept.h || h) : lines > 0 ? lines : START_LINES; return sizes.find(s => s * h <= want + 1) ?? sizes[sizes.length - 1]; }
/** what a game says for this board itself, quality.json tiers.<rpi4>: {fps, p99, lines, govern: {lines, ...}}. Never the Ultra's or a computer's figures: a rate, a size or a floor measured there says nothing here */
export const boardTier = (quality, id) => { const q = quality || {}, name = (q.devices || {})[id] || id; return (q.tiers || {})[name] || {}; };

/** what the chip needed for this picture: {ms, bound}, or null without counters */
export const chipOf = r => { if (r.fragmentMs == null) return null; let ms = -1, bound = 'fragment'; for (const k of ['fragment', 'memory', 'vertex']) if ((r[k + 'Ms'] || 0) > ms) { ms = r[k + 'Ms'] || 0; bound = k; } return {ms, bound}; };
/** WHY A PICTURE WAS LATE: 'fragment' | 'memory' | 'vertex' (the chip did not finish), 'cpu' (this turn's code, or the turn before: a stop makes the NEXT picture late), 'other' (neither: the hand-over with a chip that had room, a stop between turns) */
export function why(rec, before, budget, chipToo = false) {   /* (chipToo: timed from start to start, so what the picture before cost the chip counts as well) */
  const c = chipOf(rec); if (c && c.ms > budget) return c.bound; const cb = chipToo && before ? chipOf(before) : null; if (cb && cb.ms > budget) return cb.bound;
  if (!c && (rec.swapMs || 0) > P.waitMs && codeOf(before) <= budget * P.codeAt) return 'fragment';   /* (a wait right after a stop of the code is that stop's, not the chip's: it alone held Sunny Rally at 470 lines; without counters dots, memory and corners look the same) */
  return codeOf(rec) > budget * P.codeAt || codeOf(before) > budget * P.codeAt ? 'cpu' : 'other';
}

// createFrameGovernor({budgetMs, floors, start, cuts, now}): frame(rec, playing, heat) after each picture, which only counts; open() when a level opens; res() and values() what to apply, the same until the next open().
// floors: quality.json tiers.<tier>.govern, the least each axis may go to ({res: .75, effects: 2, ...}). cuts false (a PC, --govern=0): the size only.
export function createFrameGovernor({budgetMs = 1000 / 30, floors = {}, sizes: all = SIZES, start = P.start, cuts = true, now = () => performance.now(), params = {}, onSlow = null, rests = null} = {}) {
  const p = {...P, ...params}, sizes = all.filter(s => floors.res == null || s >= floors.res - 1e-9), last = sizes.length - 1;
  let at = sizes.findIndex(s => s <= start + 1e-9); if (at < 0) at = last;
  const chip = [], code = [], steps = [], rest = new Map((Array.isArray(rests) ? rests : []).filter(r => Array.isArray(r) && /^res[\d.]+$/.test(r[0]) && r[1] > 0 && r[1] <= p.restMax && r[2] <= r[1]).map(([k, wait, left]) => [k, {wait, left}])), given = new Set(), causes = {}, none = () => ({n: 0, ms: 0, gap: 0, late: 0, waits: 0, chip: 0, code: 0, by: {}, hot: false, warm: false, slow: false}), dots = new Float32Array(256), js = new Float32Array(256);   /* the last 256 easy measurements, spread over the level */
  let budget = budgetMs, before = null, playT = 0, changed = true, own = false, L = none(), t0 = 0; const heavy = [];   /* what the dots of the last four levels would take at full size: the next level may be like any of them */
  const values = () => { const v = {res: sizes[at], effects: 0, lodBias: 0, drawDistance: 1, animEvery: 1, farUpdateEvery: 1}; for (const r of [...chip, ...code]) if (further(r.axis, r.value, v[r.axis])) v[r.axis] = r.value; return v; };
  const log = (dir, by, axis, value) => { changed = true; if (steps.length < 200) steps.push([+((now() - t0) / 1000).toFixed(1), dir, by, axis, value]); };
  const lost = key => { const w = rest.has(key) ? Math.min(p.restMax, rest.get(key).wait * (given.has(key) ? 2 : 1)) : p.rest; rest.set(key, {wait: w, left: w}); given.delete(key); }, free = key => !rest.has(key) || rest.get(key).left <= 0;
  const smaller = (n, by) => { if (own || at >= last) return false; const was = at; at = Math.min(last, at + n); if (by !== 'hot') for (let i = was; i < at; i++) lost('res' + sizes[i]); log('down', by, 'res', sizes[at]); return true; };
  const cut = (stack, bound) => { if (!cuts) return false; const v = values(); for (const r of LADDERS[bound]) { const f = floors[r.axis]; if (f != null && further(r.axis, r.value, f) || !further(r.axis, r.value, v[r.axis])) continue; lost(r.axis + r.value); stack.push(r); log('down', bound, r.axis, r.value); return true; } return false; };
  const back = (stack, by) => { const r = stack[stack.length - 1], key = r.axis + r.value; if (!free(key)) return; stack.pop(); given.add(key); log('up', by, r.axis, values()[r.axis]); };
  const frame = (rec, playing = true, {cool = true, hot = false, sizeFixed = false, sinceStart = null, follows = true} = {}) => { own = sizeFixed;
    const t = now(), b = before; before = rec; if (!t0) t0 = t; if (!playing) { playT = 0; return ''; }
    if (!playT) playT = t; if (t - playT < p.settleMs || !follows) return '';
    const late = (sinceStart ?? rec.frameMs ?? 0) > budget * p.slowAt, bad = late ? why(rec, b, budget, sinceStart !== null) : '', c = chipOf(rec);
    if (bad) { causes[bad] = (causes[bad] || 0) + 1; L.by[bad] = (L.by[bad] || 0) + 1; L.late++; if (bad !== 'cpu' && bad !== 'other') L.gap += sinceStart ?? rec.frameMs ?? 0; }
    if (c ? c.ms > budget * .98 : (rec.swapMs || 0) > p.waitMs) L.waits++;
    if (c) { const i = L.chip++; dots[i < 256 ? i : i * 7 & 255] = c.ms; } js[L.n < 256 ? L.n : L.n * 7 & 255] = codeOf(rec); L.n++; L.ms += sinceStart ?? rec.frameMs ?? 0; if (hot) L.hot = true; if (!cool) L.warm = true;
    if (!L.slow && (L.n >= p.least || L.ms >= 10000) && L.late > L.n * .01 && L.late > 5) { L.slow = true; if (onSlow) onSlow({late: L.late, pictures: L.n, by: {...L.by}, res: sizes[at], least: at >= last}); }
    return bad; };
  /** a level opens now and nothing of it can be seen: the one moment at which the size and the detail change. true: something is another */
  const open = () => { const l = L; if (l.n < p.least && l.ms < 10000) return false; L = none(); const steps0 = steps.length; for (const r of rest.values()) r.left--;
    const by = k => l.by[k] || 0, late = by('fragment') + by('memory') + by('vertex'), few = n => Array.from(n === dots ? dots.subarray(0, Math.min(256, l.chip)) : js.subarray(0, Math.min(256, l.n))), need = l.chip ? pct(few(dots), .95) : 0; if (l.chip) { heavy.push(need / sizes[at] ** 2); if (heavy.length > 4) heavy.shift(); }
    if (by('cpu') > l.n * p.codeLate) { for (let i = by('cpu') > l.n * .5 ? 3 : 1; i > 0; i--) cut(code, 'cpu'); } else if (code.length && l.n >= p.easy && pct(few(js), .9) <= budget * p.codeRoom) back(code, 'code');
    if (late > 1 && late > l.n * p.chipLate) { const bound = ['vertex', 'memory', 'fragment'].reduce((a, k) => by(k) > by(a) ? k : a, 'fragment'), share = late / l.n, took = l.chip ? need : share > .2 ? l.gap / late - budget / 4 : 0; let n = 1;   /* (without counters: a late picture comes on a later refresh, so its dots took about a quarter of a turn less than that) */
      if (bound !== 'vertex') while (at + n < last && took * (sizes[at + n] / sizes[at]) ** 2 > budget * (l.chip ? .95 : 1)) n++;
      if (bound === 'vertex') cut(chip, 'vertex') || smaller(1, bound); else smaller(n, bound) || cut(chip, bound); }
    else if (l.hot) smaller(1, 'hot');
    else if (!l.warm && l.n >= p.easy && l.waits <= l.n * p.chipLate) {
      if (chip.length) { if (need <= budget * p.codeRoom) back(chip, 'chip'); }
      else if (at && !own) { let to = at; const most = l.chip ? 0 : at - 1; while (to > most && free('res' + sizes[to - 1]) && (!l.chip || Math.max(...heavy) * sizes[to - 1] ** 2 <= budget * p.room)) to--; if (to < at) { for (let i = to; i < at; i++) given.add('res' + sizes[i]); at = to; log('up', l.chip ? 'fits' : 'trial', 'res', sizes[at]); } } }
    return steps.length > steps0; };
  return {frame, open, res: () => sizes[at], values, held: () => sizes[at], /** the sizes that failed and how many levels they still rest, for the next start */ rests: () => [...rest].filter(([k]) => k.startsWith('res')).map(([k, r]) => [k, r.wait, Math.max(0, r.left)]), slow: () => L.slow, changed: () => { const c = changed; changed = false; return c; }, setBudget: ms => { budget = ms; },
    level: () => at + chip.length + code.length, report: () => ({level: at + chip.length + code.length, values: values(), steps: steps.slice(), late: {...causes}, slow: L.slow})};
}

// The cuts other than the size: only on a real console (r36s, r36ultra, a Raspberry Pi with our card, and the system says so: an R36 Games OS card or a Rockchip board;
// a PC run at the Ultra's 720x720 is told r36ultra by its screen) or when asked (--govern=1, tests); --govern=0 is off. Off on PC.
export function governOn(deviceId, arg, onConsole = true) { if (arg === '0') return false; if (arg === '1') return true; return !!onConsole && (deviceId === 'r36s' || deviceId === 'r36ultra' || isBoard(deviceId)); }
// read a recorded trace (one JSON frame record a line: ultra-run --frames=FILE, or the devkit's frame lines)
export function readTrace(text) { return String(text).split('\n').filter(l => l.trim()).map(l => JSON.parse(l)); }
