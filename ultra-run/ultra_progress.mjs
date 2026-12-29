// Checked-against: ultra-run.mjs (native.open has just made the screen; tracked()/bytesOf0() read the game's files; watchBuilds() counts what the chip is given; present() shows its first
// picture), ultra_loader.mjs (tells how many code files it has read; an old shell's own loading screen comes here), ultra_start.mjs (the card the menu left), kit/shell/load-card.mjs (the card), kit/shell/ultra-load.mjs
// (a page that starts the shared loader: it goes on with this card), games/_home/paint.mjs (job "start": the same card, painted by the menu), ultra_webgl2.mjs (__setLayers, __present). 14 and 27 Dec 2026.
// ONE LOADING CARD, FROM THE PRESS TO PLAY (27 Dec 2026. The menu left the game's darkened art with its name (or its colour, when it had no art: gold for
// Hill 17), and after that came the card with the handheld and the pills. Now the menu paints that card itself, with empty pills, and the game's program goes on with it: the same words (cardWords), the same place, the same road.
// A page that starts the shared loader is given the words and goes on from there; every other page has the card from here until the game has a picture of its own, whatever files lie in its folder.
// The pills move on real work only: a file read, a picture or a program handed to the chip, a step an old shell reports. How much that is, is remembered from the last start (state/<game>/load.json); the first time it is not known, so they
// near the end without reaching it. They never go back and never stand full while somebody waits.
import {performance, setTimeout, setInterval, clearInterval} from './ultra_realtime.mjs';
import {readFileSync, writeFileSync} from 'node:fs'; import path from 'node:path';
import {pick} from './kit/shell/loading-news.mjs'; import {oldWords, saysItself} from './ultra_oldwords.mjs'; import {FACES} from './ultra_padkind.mjs';
const oldTip = oldWords(b => (globalThis.ultraPad && globalThis.ultraPad.faces || FACES.r36)[b] || b);   // (a tip that names a button by its old letter)
/** the tip of a game made before 28 Dec 2026, in the letters of today; one of today's games (its own files say so), or ULTRA_OLDWORDS=0: as it is written */
export const tipWords = (t, dir) => { if (process.env.ULTRA_OLDWORDS === '0' || (dir && saysItself(f => readFileSync(path.join(dir, f), 'utf8')))) return t; return oldTip(t); };
/** the runtime side of the loading news (15 Dec: moved out of kit/shell/loading-news.mjs, which games carry and which must not touch node). ultra-run.mjs hands it to games as window.ultraNews.
 * 29 Dec 2026: no pack is read on a console any more. It was looked for in /opt/ultra-run/news, which our system never had, and two of its five lines had become untrue. The one line built into loading-news.mjs stays, as every console has
 * shown it all along. ULTRA_NEWS_DIR: a pack to look at, on a computer */
export function newsSource({dir = process.env.ULTRA_NEWS_DIR || ''} = {}) { let pack = null; if (dir) try { pack = JSON.parse(readFileSync(dir + '/news.json', 'utf8')); } catch (e) { console.log('[ultra-run] no news: ' + e.message); } return {pack, turn: 0, dir}; }
/** the words on the card, chosen once for a start: by the menu, else by the game's own program */
export function cardWords({id = '', name = '', cfg = {}, dir = '', kid = false, text = 1, news = () => newsSource()} = {}) { let n = null; try { n = pick({kid, source: news}); } catch {} const tips = Array.isArray(cfg.tips) ? cfg.tips.filter(t => typeof t === 'string') : [];
  return {id, title: String(name || cfg.name || id), tip: tips.length ? tipWords(tips[Math.random() * tips.length | 0], dir) : '', news: n && {id: n.id, text: n.text}, text}; }
export async function mountProgress({native, NC, W, H, words, stateDir, still = false, log, getGl}) {
  const K = await import('./kit/shell/load-card.mjs'), f = path.join(stateDir, 'load.json'), text = words.text || 1; let known = null; try { const k = JSON.parse(readFileSync(f, 'utf8')).work; if (Array.isArray(k) && k.length === 21 && k[20] > 0) known = k; } catch {}
  // known: how many steps of work were done at each twentieth of the last start. So a pill stands for a like share of the wait, and still only work moves it
  const far = n => { let i = 0; while (i < 20 && known[i + 1] <= n) i++; return i >= 20 ? 1 : (i + Math.max(0, n - known[i]) / Math.max(1, known[i + 1] - known[i])) / 20; }, when = [];
  const mk = () => NC.createCanvas(1, 1), card = NC.createCanvas(W, H), under = {road: mk(), bars: mk(), desk: mk()}, road = mk(), bars = mk(), R = K.roadBox(W, H), B = K.barsBox(W, H, text); road.width = R.w; road.height = R.h; bars.width = B.w; bars.height = B.h;
  K.drawShellStill(card, W, H, under, {title: words.title, tip: words.tip, news: words.news, text});
  const layer = (c, b) => ({el: {__back: () => c}, tex: 0, dirty: true, x: b.x, y: b.y, w: b.w, h: b.h, scale: 1, vis: true, top: 9, pixels: () => c.data(), c}), L = {card: Object.assign(layer(card, {x: 0, y: 0, w: W, h: H}), {cover: true}), road: layer(road, R), bars: layer(bars, B), line: null};
  const S = {n: 0, shown: 0, told: 0, done: false, t0: performance.now(), at: 0, draws: 0, step: -1, pct: '', old: null}, list = () => [L.card, L.road, L.bars, L.line].filter(Boolean), g = native.gl, T2 = 0x0DE1; let tex = 0, fb = 0;
  // before the game has made its own context the picture goes straight to the screen, and only what moved is sent again; after that as layers, which leave the game's state alone
  function show() { const gl = getGl(); S.draws++; S.at = performance.now(); if (gl) { if (!S.layers) { S.layers = true; for (const l of list()) l.dirty = true; } gl.__setLayers(list); gl.__present(); return; }
    if (!tex) { tex = g.createTexture(); fb = g.createFramebuffer(); g.bindTexture(T2, tex); g.texParameteri(T2, 0x2801, 0x2600); g.texParameteri(T2, 0x2800, 0x2600); g.texImage2D(T2, 0, 0x8058, W, H, 0, 0x1908, 0x1401, card.data(), 0); } else g.bindTexture(T2, tex);
    for (const l of list()) if (l !== L.card && (l.dirty || L.card.dirty)) { g.texSubImage2D(T2, 0, l.x, l.y, l.w, l.h, 0x1908, 0x1401, l.over ? l.over() : l.c.data(), 0); l.dirty = false; } L.card.dirty = false;
    g.bindFramebuffer(0x8CA8, fb); g.framebufferTexture2D(0x8CA8, 0x8CE0, T2, tex, 0); g.bindFramebuffer(0x8CA9, 0); g.blitFramebuffer(0, 0, W, H, 0, H, W, 0, 0x4000, 0x2600); native.swap(); g.bindFramebuffer(0x8CA8, 0); g.bindTexture(T2, 0); }
  const paint = () => { let new_ = false; const s = still ? 0 : K.roadStep((performance.now() - S.t0) / 1000); if (s !== S.step) { S.step = s; K.showRoadLayer(road.getContext('2d'), under, W, H, s); L.road.dirty = new_ = true; }
    const p = Math.round(S.shown * 160) + '|' + Math.floor(S.shown * 100); if (p !== S.pct) { S.pct = p; K.drawBarsLayer(bars.getContext('2d'), under, W, H, {shown: S.shown, text}); L.bars.dirty = new_ = true; } return new_; };
  const safe = h => { try { h(); } catch (e) { log('loading card:', e.message); end(); } };
  /** a picture when one is due. Asked by the clock, and by the work itself: a game that builds for seconds without a pause never lets the clock in */
  const step = () => { if (S.done || performance.now() - S.at < 150) return; const to = known ? .97 * far(S.n) : Math.max(.92 * (1 - Math.exp(-S.n / 45)), .6 * S.told); if (to > S.shown && !S.taken) S.shown = Math.min(to, S.shown + Math.max(.01, (to - S.shown) * .5)); safe(() => { if (paint()) show(); else S.at = performance.now(); }); };
  /** a line over the card (ultra_loadback.mjs): f draws it on a canvas of its own and says where; null takes it away */
  const note = h => { if (S.done) return; safe(() => { const gl = getGl(), was = L.line; L.line = null; if (was && !gl) { const d = card.getContext('2d').getImageData(was.x, was.y, was.w, was.h).data; g.bindTexture(T2, tex); g.texSubImage2D(T2, 0, was.x, was.y, was.w, was.h, 0x1908, 0x1401, new Uint8Array(d.buffer), 0); }
    if (h) { const k = NC.createCanvas(8, 8), b = h(k); L.line = layer(k, b); L.line.over = () => { const o = NC.createCanvas(b.w, b.h), x = o.getContext('2d'); x.drawImage(card, -b.x, -b.y); x.drawImage(k, 0, 0); return o.data(); }; } if (was && was.tex && gl) g.deleteTexture(was.tex); show(); }); };
  function end() { if (S.done) return; S.done = true; clearInterval(T); try { for (const l of list()) if (l.tex) g.deleteTexture(l.tex); if (tex) { g.deleteFramebuffer(fb); g.deleteTexture(tex); } } catch {} K.letGo(under); try { { const all = performance.now() - S.t0, w = []; for (let k = 0, i = 0; k <= 20; k++) { while (i < when.length && when[i] - S.t0 <= all * k / 20) i++; w.push(i); } w[20] = when.length; writeFileSync(f, JSON.stringify({work: w})); } } catch {} log('loading card: ' + S.n + ' steps of work, ' + Math.round(performance.now() - S.t0) + ' ms, ' + S.draws + ' pictures'); }
  function did() { S.n++; if (when.length < 1e5) when.push(performance.now()); }
  let T = 0; paint(); safe(show); log('on screen: loading card'); if (!S.done) { T = setInterval(step, 160); T.unref(); }
  return {note, end, list, words, t0: S.t0, get shown() { return S.shown; },   // (take: the game's own loader goes on from these pills, so they stand still here: its first picture comes later, and would show fewer. 29 Dec 2026)
    take: () => { S.taken = true; return S.shown; }, get done() { return S.done; }, file: (n = 1) => { for (let i = 0; i < n; i++) did(); step(); },
    /** an old shell draws its loading screen (canvas c, 0 to 1): this card's pills move on instead, and its own picture stays empty */
    old(c, p) { S.old = c; S.told = Math.max(S.told, Math.min(1, +p || 0)); did(); if (c) c.__dirty = false; step(); },
    /** true while an old shell still loads: until it draws something else on that canvas, puts it away or takes it out */
    wait: () => { const c = S.old; if (c && (c.__dirty !== false || c.hidden || !c.isConnected)) S.old = null; return !!S.old; }}; }
