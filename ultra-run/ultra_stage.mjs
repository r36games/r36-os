// Checked-against: our notes flow 24 (rules 3, 4, 8), our notes ("What the AI is handed and what the person sees"), ultra_webgl2.mjs (drawLayers, wordsProgram), ultra-run.mjs (layersNow, present), ultra_ai.mjs, kit/shell/one-look.mjs. 27 Dec 2026.
// ONE SHORT LINE WHILE YOUR AI BUILDS (flow 24). It is there at once, whole, comes and goes softly, and stands on whatever the screen shows: plain letters with a soft dark edge, no box. Beside it only the AI's question (A Yes, B No) and A Play.
// Between two versions the last picture stands as it was until the new one has its own. Two programs show it one after the other, the version that goes and the one that comes: both reckon from the same moment on the computer's own clock (state(), and the same back in), so a line that stands goes on standing.
// The world itself is the engine's: it brings the pieces in and moves the view. Nothing here dims, moves or covers the picture.
import {setTimeout} from './ultra_realtime.mjs';
import {LOOK, FONT} from './kit/shell/one-look.mjs'; import {face as button} from './kit/controls/hand.mjs';

/** milliseconds on the clock every program of this console shares; no time from the network moves it */
export const clock = () => Number(process.hrtime.bigint() / 1000000n);
/** HANDS ON THE CONSOLE: off after this long without a button; a moment is calm after this long with nothing pressed, held in a direction or let go; the longest a version that is ready waits for one; and after a later change A Play comes once the AI has said nothing new for so long */
export const HANDS = Object.freeze({off: 2500, calm: 550, most: 12000, key: 1200});
/** in, out: how softly a line comes and goes; swap: the old one goes when a new one takes its place; stand: how long a line stands; least, stage: the shortest and the longest while a piece of the world comes in; picture: from the last picture to the new version */
export const TIMES = Object.freeze({in: 250, out: 350, swap: 160, stand: 4000, least: 1200, stage: 12000, picture: 300});
const INK = '#100924', C = LOOK.colour, ease = v => { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); };
// the sizes of the letters, and from the bottom of the screen to the top of a line alone (low), over the row of keys (line), and of that row (keys); between the two screens nothing is worked out, each has its own
const SPEC = {720: {x: 44, line: [32, 27], label: 22, ask: [40, 33], key: 34, letter: 22, play: 27, low: 66, over: 151, keys: 96}, 480: {x: 36, line: [26, 22], label: 18, ask: [32, 26], key: 27, letter: 18, play: 22, low: 52, over: 107, keys: 64}};
/** sixty letters, cut at a word */
export const short = (t, most = 60) => { t = String(t ?? '').replace(/\s+/g, ' ').trim(); if ([...t].length <= most) return t; const c = [...t].slice(0, most + 1).join(''), i = c.lastIndexOf(' '); return i > most / 2 ? c.slice(0, i) : [...t].slice(0, most).join(''); };

/** makeStage({W, H, createCanvas, words: id => string, calm: () => Motion is off, big: () => 1 or 1.25}) */
export function makeStage({W, H, createCanvas, words, calm = () => false, big = () => 1}) {
  const S = SPEC[H >= 600 ? 720 : 480], L = {}, made = {}, spent = []; let line = null, key = null, gone = [], still = null, turn = 0, changed = true, drawnAt = 0, until = 0;
  const z = () => Math.max(1, big()), size = n => Math.round(n * z());
  const face = (x, px, bold) => { x.font = (bold ? 700 : 400) + ' ' + px + 'px ' + FONT; }, probe = createCanvas(8, 8).getContext('2d'), wide = (t, px) => { face(probe, px, true); return probe.measureText(t).width; };
  const wrap = (t, px, fits) => { const l = []; for (const w of t.split(' ')) { const last = l.length - 1; if (last >= 0 && wide(l[last] + ' ' + w, px) <= fits) l[last] += ' ' + w; else l.push(w); } return l; };
  /** the largest of these letters that needs no more than n rows; past the last one they give way a little at a time */
  const lay = (t, sizes, n, fits) => { let px = 0, l = null; const no = () => (l = wrap(t, px, fits)).length > n || l.some(r => wide(r, px) > fits); for (px of sizes) if (!no()) return {px, l}; while (px > 14 && no()) px--; return {px, l: l.slice(0, n)}; };
  /** a row of letters on a picture of its own, with the soft dark edge that lets it be read on anything: no box, no strip */
  const EDGE = 14, TOP = 12; const row = (t, px, colour) => { const id = [t, px, colour].join('|'); if (made[id]) return made[id]; const c = createCanvas(Math.ceil(wide(t, px)) + EDGE * 2, Math.ceil(px * 1.5) + TOP * 2), x = c.getContext('2d'); face(x, px, true); x.textBaseline = 'alphabetic'; const y = TOP + px;
    x.globalAlpha = .92; x.lineJoin = 'round'; x.strokeStyle = x.fillStyle = x.shadowColor = INK; x.lineWidth = Math.max(4, px / 6); for (const b of [px / 4.5, px / 9]) { x.shadowBlur = b; x.strokeText(t, EDGE, y); } x.globalAlpha = 1; x.shadowBlur = 0; x.fillStyle = colour; x.fillText(t, EDGE, y); return made[id] = {c, t, w: c.width - EDGE * 2}; };
  const layer = (id, c, x, y, a) => { const l = L[id] || (L[id] = {el: {}, tex: 0, scale: 1, vis: true, top: 99.5, pixels: () => l.c.data()}); if (l.c !== c) { l.c = c; l.el.__back = () => c; l.w = c.width; l.h = c.height; l.dirty = true; } l.x = x; l.y = y; l.fx = {a}; l.cover = false; return l; };
  const disc = (x, X, Y, r, letter, gold) => { x.beginPath(); x.arc(X, Y, r + 3, 0, 7); x.fillStyle = 'rgba(16,9,36,.47)'; x.fill(); x.beginPath(); x.arc(X, Y, r, 0, 7); x.fillStyle = gold ? C.gold : C.raised; x.fill(); if (!gold) { x.lineWidth = 2; x.strokeStyle = C.edge; x.stroke(); } face(x, size(S.letter), true); x.fillStyle = gold ? INK : C.text; x.textBaseline = 'alphabetic'; x.fillText(letter, X - x.measureText(letter).width / 2, Y + size(S.letter) * .36); };
  /** the keys in one row: A Play, or A Yes and B No */
  const keys = k => { const id = 'key|' + button('bottom') + k + '|' + z() + '|' + words('yes') + words('play'); if (made[id]) return made[id]; const list = k === 'play' ? [[button('bottom'), words('play'), true]] : [[button('bottom'), words('yes'), true], [button('right'), words('no'), false]], r = size(S.key) / 2, ws = list.map(([, t]) => row(t, size(S.play), C.text)), gap = size(10), c = createCanvas(Math.ceil(ws.reduce((n, w) => n + r * 2 + gap + w.c.width + size(20), 8)), Math.ceil(Math.max(r * 2 + 8, ws[0].c.height))), x = c.getContext('2d'), mid = c.height / 2; let X = 4;
    list.forEach(([l], i) => { disc(x, X + r, mid, r, l, list[i][2]); x.drawImage(ws[i].c, X + r * 2 + gap - EDGE, mid - (TOP + size(S.play) * .64)); X += r * 2 + gap + ws[i].w + size(34); }); return made[id] = {c, r}; };

  // ---- where the words stand: lower left. Never over the player's own thing or a number the game shows: then the lower right if they have the room, or higher up. Chosen as a line comes, and kept until it has gone ----
  const over = () => S.keys + (S.over - S.keys) * z(), rows = (v, left) => { const id = v.kind + '|' + v.text + '|' + z() + '|' + left; if (made[id]) return made[id]; const r = lay(v.text, (v.kind === 'ask' ? S.ask : S.line).map(size), v.kind === 'ask' ? 3 : 2, W - left - S.x); return made[id] = {...r, w: Math.max(...r.l.map(t => wide(t, r.px)))}; };
  /** how far from the bottom the first row begins */
  const topOf = (v, left, under) => { if (!v) return under ? over() : S.keys; const r = rows(v, left); return v.kind === 'ask' ? S.keys + size(26) + r.l.length * r.px * 1.2 : (under ? over() : S.low) + (r.l.length - 1) * r.px * 1.2; };
  // (the keys alone: the place over them is kept for any line that may come while they stand)
  function place(v, under, room, left, lift = 0) { const h = topOf(v, left, under) + (v && v.kind === 'ask' ? size(S.label) * 1.35 : 0), w = (v ? Math.max(rows(v, left).w, under ? size(170) : 0) : W - left - S.x - 8) + 8, low = under || v && v.kind === 'ask' ? S.keys - S.key : S.low - (v ? rows(v, left).px * 1.3 : 0), at = (x, dy) => ({x, dy, under, left, box: [x, H - h - dy, x + w, H - low - dy]}), top = y => H - h - y;
    const spots = [at(left, lift), ...(W - S.x - w > left + 40 ? [at(W - S.x - w, 0)] : []), at(left, top(H * .24)), at(left, top(H * .15)), at(left, top(H * .33))]; if (!room) return spots[0]; let best = null; for (const s of spots) { const c = room(s.box); if (c < .004) return s; if (!best || c < best.c - .01) best = {...s, c}; } return best; }

  const leave = (v, ms, t = clock()) => { if (v && t > v.at) gone.push({...v, out: t, ms: calm() ? 0 : ms, a: strength(v, t)}); }, strength = (v, t) => t < v.at ? 0 : calm() ? 1 : .15 + .85 * ease((t - v.at) / TIMES.in);   // (whole and to be seen from its first picture)
  const free = () => Math.max(0, ...gone.map(v => v.out + v.ms));   // (nothing new comes over what is still going)
  const lose = () => { if (L.still) { L.still.c = null; if (L.still.tex) spent.push(L.still.tex); L.still.tex = 0; } still = null; };
  /** what is on the screen now, lowest first. The lists in it are the same objects every time, so the chip keeps their pictures */
  function layers() { const t = clock(), o = []; changed = false; drawnAt = t; until = 0; const due = e => { until = Math.max(until, e + 40); };
    if (still) { const a = !still.out ? 1 : calm() ? 0 : 1 - ease((t - still.out) / TIMES.picture); if (a <= 0) lose(); else { const l = layer('still', still.c, 0, 0, a); l.cover = a >= 1; o.push(l); if (still.out) due(still.out + TIMES.picture); } }
    const draw = (v, a) => { const s = v.slot; if (v.k) { const m = keys(v.k); return o.push(layer('key' + v.n % 2, m.c, Math.round(s.x - 4), Math.round(H - S.keys - s.dy + size(6) - m.c.height / 2 + m.r), a)); }
      const r = rows(v, s.left), y = H - topOf(v, s.left, s.under) - s.dy; if (v.kind === 'ask') { const m = row(words('ai'), size(S.label), C.muted); o.push(layer('who' + v.n % 2, m.c, Math.round(s.x - EDGE), Math.round(y - size(S.label) * 1.35 - TOP), a)); }
      r.l.forEach((x, i) => o.push(layer('row' + i + v.n % 2, row(x, r.px, C.text).c, Math.round(s.x - EDGE), Math.round(y + i * r.px * 1.2 - TOP), a))); };
    gone = gone.filter(v => t < v.out + v.ms); for (const v of gone) { draw(v, v.a * (1 - ease((t - v.out) / v.ms))); due(v.out + v.ms); }
    for (const v of [line, key]) if (v) { if (t >= v.at) draw(v, strength(v, t)); if (t < v.at + TIMES.in && !(calm() && t >= v.at)) due(v.at + (calm() ? 0 : TIMES.in)); } return o; }
  /** would the next picture differ from the last one? Thirty a second at the most */
  const moves = () => changed || clock() - drawnAt >= 31 && drawnAt < until;
  const drop = ms => { leave(line, ms); leave(key, ms); line = key = null; changed = true; };
  return {W, H, layers, moves, HANDS,
    /** a line, whole: ask is a question of the AI, anything else one short line. under: it keeps the row under it free for the keys. room: how much of a box is taken by what must not be covered, 0 to 1. left, lift: where it begins and how far up, when not at the edge */
    say(text, {kind = 'line', at = clock(), room = null, under = false, left = S.x, lift = 0} = {}) { text = kind === 'ask' ? short(text, 120) : short(text); if (!text) return; leave(line, TIMES.swap); if (kind === 'ask') { leave(key, TIMES.swap); key = null; } at = Math.max(at, free()); const v = line = {text, kind, at, n: ++turn}; v.slot = key && kind !== 'ask' && key.slot.under ? key.slot : place(v, under || kind === 'ask', room, left, lift); changed = true; },
    keys(k, {at = clock(), room = null} = {}) { if (key && key.k === k) return; leave(key, TIMES.swap); key = null; if (k) { key = {k, at: Math.max(at, free(), line ? line.at : 0), n: ++turn, slot: line && line.slot.under ? line.slot : place(null, true, room, S.x)}; } changed = true; },
    get key() { return key ? key.k : null; }, get said() { return line ? line.text : ''; }, get since() { return line ? line.at : 0; },
    /** softly gone: the line alone, or everything */
    hush() { if (line) { leave(line, TIMES.out); line = null; changed = true; } }, go() { if (line || key) drop(TIMES.out); }, get leaving() { return gone.length > 0 && clock() < free(); },
    /** the last picture ({w, h, data}) stands as it was; drop(): the new version is there, the picture goes softly */
    stand(p) { const b = new Uint8Array(p.data.buffer, p.data.byteOffset, p.data.length); still = {c: {width: p.w, height: p.h, data: () => b}, out: 0}; changed = true; }, drop() { if (still && !still.out) { still.out = clock(); changed = true; } }, get stands() { return !!still && !still.out; }, get clear() { return !still; },
    /** pictures of a whole screen the chip may let go of now */
    old: () => spent.splice(0),
    /** what the program that comes next needs to go on without a step */
    state: () => ({line}), take(s) { if (!s || !s.line) return; line = {...s.line, n: ++turn}; changed = true; }}; }

/** how much of a box is taken by the player's own thing (hero: [left, top, right, bottom], 0 to 1 of the screen) or by what the game writes on its layers (canvases with their place): the greater share. One look, as a line comes */
export function roomOn({W, H, createCanvas, hero, layers = []}) { const n = 48, c = createCanvas(n, n), x = c.getContext('2d'); for (const l of layers) try { x.drawImage(l.c, l.x / W * n, l.y / H * n, l.w / W * n, l.h / H * n); } catch {} const d = layers.length ? x.getImageData(0, 0, n, n).data : null;
  return b => { let most = 0; if (hero) { const w = Math.min(b[2], hero[2] * W) - Math.max(b[0], hero[0] * W), h = Math.min(b[3], hero[3] * H) - Math.max(b[1], hero[1] * H); if (w > 0 && h > 0) most = .5 + w * h / ((b[2] - b[0]) * (b[3] - b[1])); }
    if (d) { let on = 0, all = 0; for (let j = Math.floor(b[1] / H * n); j < b[3] / H * n; j++) for (let i = Math.floor(b[0] / W * n); i < b[2] / W * n; i++) { if (i < 0 || j < 0 || i >= n || j >= n) continue; all++; if (d[(j * n + i) * 4 + 3] > 60) on++; } if (all) most = Math.max(most, on / all); } return most; }; }

/** BETWEEN TWO VERSIONS no loading card stands, neither ours nor the game's own: the picture that stood goes on standing until the new one has a picture of its own. In the place of the loading card (ultra_progress.mjs), so file, note, done and end are as there. wait(): what the game draws is still its loading,
 * or one of its first three pictures (150 ms at most: a world, a HUD or a shader often comes one picture late; again() then asks for the picture, for a page that draws once and stands still) */
export function holdCard({loading, log, up, again = () => {}, settle = 150}) { const S = {done: false, n: 0, at: 0}, t0 = clock();
  return {file() {}, note() {}, get done() { return S.done; }, wait: () => { if (S.done) return false; if (loading()) { S.n = 0; return true; } if (!S.n++) { S.at = clock(); setTimeout(() => { if (!S.done) again(); }, settle + 5); } return S.n <= 3 && clock() - S.at < settle; },
    end: () => { if (S.done) return; S.done = true; log('the last picture stood for ' + Math.round(clock() - t0) + ' ms, now the new version'); up(); }}; }   // i18n-ok
