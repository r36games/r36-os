// Checked-against: kit/controls/hand.mjs (faceWords and faceKeys: for texts written with marks and job names; this one is for games made before them), ultra_padkind.mjs (what is on each button), factory/uf_standard.py typed_letters (the same texts, found in a game's files). 28 Dec 2026.
//
// WORDS OF A GAME MADE BEFORE 28 DEC 2026. Such a game says "Press A" and means its first job, and that job now sits on the bottom button, printed B on our consoles. Until its next version is here, the words are changed as they are
// drawn, so that they name the button that does it. A game with today's shared menu says it right by itself and is left alone (its shell/hand.mjs or kit/controls/hand.mjs reads window.ultraPad).
// Only a letter that stands as a button is touched: after press, hold, tap (Spanish too), beside another button (A or R1, X + A), before its job (A  Choose, B: Back), or alone in a small round badge (`badges`).
const VERB = '(?:press(?:ing|es)?|hold(?:ing|s)?|tap(?:ping|s)?|hit(?:ting|s)?|push(?:ing)?|release|releasing|let go of|mash|pulsa|pulse|presiona|presione|mant[eé]n(?: pulsad[oa]| presionad[oa]| apretad[oa])?|toca|suelta|aprieta|usa|use|with|con|same as|button|bot[oó]n)';
const KEY = '(?:[ABXY]|[LR][123]?|L\\/R|START|SELECT|Start|Select|STICK|D-?PAD|D-?pad|UP|DOWN|LEFT|RIGHT|Up|Down|Left|Right|Enter|Space)', L = '([ABXY])', B = '([BXY])', E = "(?![\\p{L}\\p{N}'’])", S = "(?<![\\p{L}\\p{N}'’])";
let made = null; const rules = () => made || (made = [   // (made when the first old game asks: a game of today never waits for them)
  new RegExp('(?<=' + S + VERB + '\\s+(?:the\\s+|el\\s+)?)' + L + E, 'giu'),                                                        // Press A   Mantén X
  new RegExp('(?<=' + S + KEY + '\\s*(?:\\+|\\/|,|&|or|and|then|THEN|o|y|e|u)\\s*)' + L + E + '(?!\\s\\p{Ll})', 'gu'),              // R1 or A   X + A   A / B
  new RegExp('(?<=' + S + KEY + '\\s*(?:\\+|\\/|,|&|or|and|then|THEN|o|y|e|u)\\s*)' + B + E, 'gu'),                                 // R1 or B dashes
  new RegExp(S + L + '(?=\\s*(?:\\+|\\/|&|or\\s|and\\s|o\\s|y\\s)\\s*' + KEY + E + ')', 'gu'),                                      // A or R1
  new RegExp(S + L + '(?=,\\s' + KEY + E + '(?:,|\\s(?:and|or|y|o)\\s))', 'gu'),                                                    // A, B and X
  new RegExp('(?<=^\\s*|\\s{2,}|[·•|(\\[]\\s*|[.!?:;,]\\s+)' + L + '(?=\\s{2,}\\S|\\s*[:=→]\\s*\\S|\\s*[)\\]]|\\s+[·•]\\s)', 'gu'),   // A  Choose   (B)   X: Kick   A · Till soil
  new RegExp('(?<=^\\s*|[·•|]\\s*|\\s{2,}|[.!?:;,]\\s+|\\s(?:then|and|y)\\s)' + B + '(?=\\s\\p{L}{2,}|\\s*$|(?<!\\p{Lu}\\.\\s*.)[.,]|\\s\\p{Ll})', 'gu'),   // B Undo   · B back   X tosses a coin
  new RegExp('(?<=\\s(?:then|then:))\\s*' + L + '(?=\\s*(?:$|[.,;]))', 'gu'),                                                       // , then A.
  new RegExp('(?<=^\\s*|[·•|]\\s*|\\s{2,})' + L + '(?=\\s\\p{Lu}\\p{L}+(?:\\s\\p{L}+)?(?:$|\\s*[·•|]|\\s{2,}))(?=.*[BXY]|.*[·•|])', 'gu'),   // A Jump   B Back
  new RegExp('(?<=,\\s)' + L + '(?=\\s\\p{Ll})', 'gu'),                                                                             // Stick move, A jump
  new RegExp('(?<=^\\s*|[.!?:;]\\s+)' + L + '(?=\\s\\p{Ll}+[^s\\W]s[\\s,]|, or\\s)', 'gu'),                                               // A shoots. B dashes.   (never A ship, A press)
  new RegExp('(?<=^\\s*|[.!?:;]\\s+)' + L + '(?=\\s\\p{Ll}+,\\s(?:[ABXY]|[LR][123]?)\\s)', 'gu'),                                         // A topspin, B slice
  new RegExp(S + L + '(?=\\sto\\s\\p{Ll})', 'gu'),                                                                              // A to pick
  new RegExp('(?<=^\\s*|[·•|]\\s*|\\s{2,}|;\\s?)' + L + '(?=\\s(?:S|R|Enter|Space)\\s[·•]\\s)', 'gu'),                                                            // X S • Camera
  new RegExp('^\\s*' + L + '(?=\\s+TO\\s)', 'gu'),                                                                                // A TO PLAY
  new RegExp(S + L + '(?=\\s\\((?:Enter|Space|S|R)\\))', 'gu'),                                                                   // A (Enter)
  new RegExp('(?<=' + S + '(?:Up|Down|Left|Right|[LR][123])\\s(?:or|o)\\s)' + L + '(?=\\s\\p{Ll}+s' + E + ')', 'gu'),   // Up or A drives.
  new RegExp('(?<=[·•]\\s*)' + L + '(?=\\s(?:choose|wear|pick|buy|sell|open|play|place|select|take|use|elegir|abrir|comprar)' + E + ')', 'gu'),   // 40 coins · A choose
  new RegExp('(?<=[▶►→]\\s*)' + L + '(?=\\s*(?:<|$))', 'gu'),
  new RegExp(S + L + '(?=\\s+(?:button|key|bot[oó]n)' + E + ')', 'gu')]);                                                          // the A button
const BESIDE = new RegExp('(?<=^\\s*|[·•|]\\s*|\\s{2,})(A)(?=\\s\\p{L}{2,})', 'gu');                                               // A pick · B back: only where another button is named too, or it is the article
const ROW = /(?<=^\s*|\s)([ABXY])(?=\s\p{Lu}\p{Ll})/gu, SIGNS = /[←→↑↓▲▼◀▶]/;                                                                 // A Choose B Back, ↑ ↓ Pick A Play: a foot line put together from pieces
const OTHER = new RegExp(S + '(?:[BXY]|[LR][123]|START|SELECT|D-?[Pp]ad|Stick(?=\\s\\p{Ll})|(?:Left Right|Up Down)(?=\\s\\p{Ll}))' + E, 'u');
const ALONE = /(?<![A-Za-z])[ABXY](?![A-Za-z])/;   // (the quick question first: BEST 12,400 holds no letter that stands alone)
const SPELT = /(?:^|\s)(?:\p{L}\s+){4,}\p{L}(?:\s|$)/u;                                                                            // A D E L A I D E
/** faces(job) -> what is on the button that does this job. o: {badges: false when a letter alone is not a button here, keep: texts left as they are, say: {text: text}} */
export function oldWords(faces, o = {}) { const keep = new Set(o.keep || []), say = o.say || {}; let kept = new Map(), sig = '';
  return text => { if (typeof text !== 'string') text = String(text); const n = text.length; if (!n || n > 400 || !ALONE.test(text)) return text; const now = faces('A') + faces('B') + faces('X') + faces('Y'); if (now !== sig) { sig = now; kept = new Map(); }
    let out = kept.get(text); if (out !== undefined) return out; out = text;
    if (keep.has(text) || SPELT.test(text)) out = text; else if (say[text]) out = say[text].replace(/\{([ABXY])\}/g, (m, b) => faces(b)); else if (n === 1 || /^\s*[ABXY]\s*$/.test(text)) out = o.badges === false ? text : text.replace(/[ABXY]/, b => faces(b));
    else { const at = new Map(); for (const R of rules()) { R.lastIndex = 0; for (const m of text.matchAll(R)) if (/[ABXY]/.test(m[1])) at.set(m.index + m[0].lastIndexOf(m[1]), m[1]); } if (at.size || OTHER.test(text)) for (const m of text.matchAll(BESIDE)) at.set(m.index, 'A'); { const l = [...text.matchAll(ROW)]; if (l.length > 1 || l.length && SIGNS.test(text)) for (const m of l) at.set(m.index, m[1]); } if (at.size) out = [...text].length === n ? [...text].map((c, i) => at.has(i) ? faces(c) : c).join('') : text; }
    if (kept.size > 2000) kept = new Map(); kept.set(text, out); return out; }; }
/** dress(ctx, words): this canvas writes its words through `words`. A LETTER ALONE is changed only when it is a button for certain; else it may be a tile, a grade, a name's first letter or a piece of a title, and stays. Certain is:
 *  1. one of the shared files that only ever draw buttons draws it, on a small badge of its own (the last few round or square shapes);
 *  2. the shared menu's foot line: written from the right, the word first and its letter just left of it, on the same height;
 *  3. the game's own code draws it on such a badge, and oldwords.json names this game (own: true) or the very files that draw its buttons (own: ["hud.mjs"]): each was read for tiles, grades, alphabets and initials.
 *  by(): the line of the stack that draws. badges 'all': every lone letter, badge or not */
export const BUTTONS = /\/(?:shell|kit|engine)\/(?:[\w-]+\/)*(?:menu-icons|card|hint|replay-screen)\.mjs/, FOOT = /\/shell\/one-look\.mjs/, ITS = /\/(?:shell|kit|engine)\//;
/** a line of the stack: a shared file draws a button there (drawFace draws a person: the first letter of a name on a round badge) */
export const drawsButton = line => BUTTONS.test(line) && !/\bat (?:[\w.]+\.)?drawFace\b/.test(line);
export const ownDraws = (own, line) => own === true ? !!line && !ITS.test(line) : Array.isArray(own) && own.some(f => line.includes('/' + f + ':') || line.includes('/' + f + '?'));
export function dress(x, words, {badges, seen, by = () => '', own = false, count} = {}) { const near = []; let box = null; const grow = (a, b, c, d) => { if (!box) box = [a, b, c, d]; else { if (a < box[0]) box[0] = a; if (b < box[1]) box[1] = b; if (c > box[2]) box[2] = c; if (d > box[3]) box[3] = d; } }, keep = b => { if (b) { near.push(b); if (near.length > 6) near.shift(); } };
  const on = (k, f) => { const was = x[k]; if (typeof was === 'function') x[k] = (...a) => { if (count) count.shapes++; f(a); return was.apply(x, a); }; };
  if (badges !== false && badges !== 'all') { on('beginPath', () => { box = null; }); on('arc', a => grow(a[0] - a[2], a[1] - a[2], a[0] + a[2], a[1] + a[2])); on('ellipse', a => grow(a[0] - a[2], a[1] - a[3], a[0] + a[2], a[1] + a[3])); on('arcTo', a => { grow(a[0], a[1], a[0], a[1]); grow(a[2], a[3], a[2], a[3]); }); on('quadraticCurveTo', a => grow(a[0], a[1], a[0], a[1]));
    for (const k of ['rect', 'roundRect']) on(k, a => grow(a[0], a[1], a[0] + a[2], a[1] + a[3])); for (const k of ['fill', 'stroke']) on(k, () => keep(box)); on('fillRect', a => keep([a[0], a[1], a[0] + a[2], a[1] + a[3]])); }
  const size = () => { const m = /([\d.]+)px/.exec(x.font); return m ? +m[1] : 16; }, badge = (X, Y) => { const s = size(); return near.some(b => { const w = b[2] - b[0], h = b[3] - b[1]; return X >= b[0] - s * .4 && X <= b[2] + s * .4 && Y >= b[1] - s * .4 && Y <= b[3] + s && Math.max(w, h) <= s * 4 && Math.min(w, h) >= s * .8; }); };
  const lone = t => typeof t === 'string' && t.length < 4 && /^\s*[ABXY]\s*$/.test(t);
  let last = null; const sure = (X, Y) => { const l = by(); return FOOT.test(l) ? x.textAlign === 'right' && !!last && last.right && last.word && last.Y === Y && last.X > X : badge(X, Y) && (drawsButton(l) || ownDraws(own, l)); };
  const say = (t, X, Y) => { if (count) count.texts++; const n = !lone(t) || badges === 'all' ? words(t) : badges !== false && sure(X, Y) ? words(t) : t; last = {X, Y, right: x.textAlign === 'right', word: /\p{L}{2}/u.test(t)}; return n; };
  for (const k of ['fillText', 'strokeText']) { const was = x[k]; x[k] = (t, X, Y, ...r) => { const n = say(t, X, Y); if (seen && /[ABXY]/.test(t)) seen(t, n); return was.call(x, n, X, Y, ...r); }; }
  { const was = x.measureText; x.measureText = t => was.call(x, lone(t) ? t : words(t)); } return x; }
/** the shared controls picture of a game made before 28 Dec shows each button where its letter is printed. Its jobs sit elsewhere now: A at the bottom, B on the right, X on the left, Y on top.
 *  The same for the shared button hint (four dots, one lit): the lit dot moves with the job, and its letter is exchanged as it is drawn */
export const CARD = /\/(?:controls\/card|(?:shell|kit|engine)\/hint)\.mjs$/;
export function placed(src) { const t = String(src); const dots = /\bFACE\s*=\s*\{\s*A:\s*\[/.test(t); if (/ultraPad|spotOf/.test(t) || !dots && /__r36hand/.test(t)) return t; const N = {A: 'B', B: 'A', X: 'Y', Y: 'X'};
  return t.replace(/(\b(?:r36ultra|r36s)["']?\s*:\s*\{)([^{}]*)(\})/g, (m, a, b, c) => a + b.replace(/(^|[,{\s])([ABXY])(\s*:\s*\[)/g, (q, s, l, e) => s + N[l] + e) + c)
    .replace(/(\bFACE\s*=\s*\{)([^{}]*)(\})/, (m, a, b, c) => a + b.replace(/(^|[,{\s])([ABXY])(\s*:\s*\[)/g, (q, s, l, e) => s + N[l] + e) + c)
    .replace(/(\bINK\s*=\s*\{)([^{}]*)(\})/, (m, a, b, c) => a + b.replace(/(^|[,{\s])([ABXY])(\s*:)/g, (q, s, l, e) => s + N[l] + e) + c); }   // (and the colour stays with the printed letter: the red one is A)
/** a game's own files say whether its words are of today: the shared names file asks window.ultraPad */
export const saysItself = read => ['shell/hand.mjs', 'kit/controls/hand.mjs', 'engine/hand.mjs', 'hand.mjs'].some(f => { try { return /ultraPad/.test(read(f)); } catch { return false; } });
