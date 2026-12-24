// Checked-against: ultra-run.mjs (module entries are imported in page order and awaited, top-level await included;
// prekeys start when they resolve; 2D canvases marked data-ultra-layer are drawn over the WebGL2 canvas only once a GL
// context exists; `playing` = the ultra-game.json selector is visible, logged as "playing", which the console gate times
// as load_s), kit/shell/ultra-shell.mjs (minTextPx floor, player.text scale, shell.loading(p): its own loading screen is
// now this one), kit/player (kid rules: no store, no links), r36sgames-site public/assets (style.css colours, pad.svg,
// Space Grotesk 700, OFL), 13 Dec 2026.
//
// THE LOADER (standard v5, item loader): the one load screen every ultra-run game shows, from the first frame to play.
//   index.html:  <script type="module" src="shell/ultra-load.mjs" data-main="main.mjs"></script>   (the ONLY module script)
//   ultra-game.json: "playing": "#ultra-playing", optional "tips": ["...", "..."]
// 1. First frame before any game code: the connecting picture's look (connect.mjs, 17 Dec 2026): the splash's ink and purple light,
//    the logo with its road rolling while the game loads, the game's name. No image to decode, no three.js. Then main.mjs is imported.
// 2. Under the name: the bar, its percent and a tip; one news line at the top.
//    Text follows the player's text size and never goes under the shell's readable floor.
// 3. The bar is real: it moves only on work done (see PROGRESS). A game that names its stages (L.stages / L.stage / L.tick / L.expect)
//    gets one step of the bar per stage, filled by that stage's own events; any other game gets three: code (main.mjs and its imports),
//    assets (loader.track promises, three's DefaultLoadingManager items, files fetched, or the game's own shell.loading(p)) and shaders
//    (loader.prewarm). Nothing is timed, guessed or kept from an earlier load. It never goes back, follows each event within
//    150 ms, and shows 100 % only with the game's first frame. The stage's words show beside the percent.
// 4. The shell ends it: shell.title() or shell.play() closes the card; shell.play/resume raise the playing signal,
//    pause/title lower it. A game with no shell calls loader.done() and loader.playing(true|false) itself.
// Kid mode: no store, no link, no code to scan (the mark itself says r36sgames.com everywhere: 14 Dec). The font is the game's own copy (shell/brand); nothing from the network.
//
//   const L = window.ultraLoader;
//   L.three(THREE)                         count three's loaders (GLTF, textures) in the bar; call before loading
//   await L.track(promise)                 count any other load in the bar
//   await L.prewarm(renderer, scene, cam)  upload every texture and compile every shader behind the card
//   L.later(fn)                            run fn once play has started (lazy loads: far props, level-2 music)
//   L.done()  L.playing(on)                (the shell does both)
//   window.__ultraLoad                     {startMs, splashMs, codeMs, readyMs, playMs, prewarmMs}, ms from launch
//   log lines "[ultra-load] splash N ms after the entry" and "[ultra-load] ready N ms": the console gate reads them
import {readPlayer} from './player.mjs';
import {drawHandheld} from './brand/logo.mjs';
import {drawCard, BRAND, drawShellStill, showRoadLayer, roadStep, letGo, drawBarsLayer, roadBox, barsBox} from './load-card.mjs';
import {pick as pickNews} from './loading-news.mjs';
import {t as tr} from './strings.mjs';

/** A stage's words. Never a bare id (20 Dec 2026: a game whose strings.mjs had no loadTrack showed "44% · loadTrack"): with no words for it, the plain loading line, and with no words for that either, the percent alone. */
export const stageWords = id => { if (!id) return ''; const bare = (k, s) => s === k && /^[a-z][\w.-]*$/.test(k), s = tr(id); if (!bare(id, s)) return s; const p = tr('loading'); return bare('loading', p) ? '' : p; };


export const LOADER_VERSION = 1;
export {BRAND};

const G = globalThis, now = () => performance.now();
const M = G.__ultraLoad = G.__ultraLoad || {startMs: Math.round(now()), splashMs: null, codeMs: null, readyMs: null, playMs: null, firstRun: false, version: LOADER_VERSION};

/** the old pad mark's name: some games draw it themselves; it is the handheld now, 20 s wide from X, Y */
export function drawPad(x, X, Y, s) { drawHandheld(x, X + 2 * s, Y - 2 * s, 20 * s); }
export function createLoader(o = {}) {
  const doc = G.document, ULTRA = !!G.ULTRA;
  let player = {kid: true, text: 1, motion: true, rules: {links: false}};
  try { player = readPlayer({}); } catch (e) {}
  const S = {title: o.title || (doc && doc.title) || '', color: o.color || BRAND.gold, tip: '', pic: null, code: 0, track: [0, 0], mgr: [0, 0], shaders: 0, shellP: 0, shown: 0, done: false, fade: 1, later: []};
  const L = {S, metrics: M, version: LOADER_VERSION};
  if (o.news !== false) try { S.news = pickNews({kid: player.kid !== false}); } catch (e) { S.news = null; }   // (a small file read; nothing fetched)

  // ---- the layer over the game canvas; in ultra-run a GL context must exist before any layer is shown ----
  const cv = doc.createElement('canvas'); cv.id = 'ultra-loader'; cv.setAttribute('data-ultra-layer', 'ultra-loader');
  doc.body.appendChild(cv);
  // (on the console the road and the pills are small layers of their own over the card, load-card.mjs: the card itself is sent once. window.ultraLoadOne = true: one layer, as before. A browser keeps one canvas: a redraw there is under half a millisecond)
  const split = ULTRA && !G.ultraLoadOne, part = n => { const c = doc.createElement('canvas'); c.id = 'ultra-loader-' + n; c.setAttribute('data-ultra-layer', c.id); c.hidden = true; doc.body.appendChild(c); return c; }, roadCv = split && part('road'), barsCv = split && part('bars'), under = split && {road: doc.createElement('canvas'), bars: doc.createElement('canvas'), desk: doc.createElement('canvas')};
  let stillWas = '', roadWas = '', barsWas = ''; const put = (c, b) => { c.width = b.w; c.height = b.h; c.setAttribute('style', `position:fixed;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;pointer-events:none;z-index:50;`); c.hidden = false; };
  let sig = doc.getElementById('ultra-playing');
  if (!sig) { sig = doc.createElement('div'); sig.id = 'ultra-playing'; sig.setAttribute('style', 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none'); sig.hidden = true; doc.body.appendChild(sig); }
  let gl = null;
  if (ULTRA) { const v = doc.querySelector('canvas#view') || doc.querySelector('canvas:not([data-ultra-layer])'); try { gl = v && v.getContext('webgl2'); } catch (e) {} }
  let last = '';
  const size = () => { const W = G.innerWidth || 1280, H = G.innerHeight || 720; cv.width = W; cv.height = H; last = stillWas = '';
    cv.setAttribute('style', `position:fixed;left:0px;top:0px;width:${W}px;height:${H}px;pointer-events:none;z-index:50;`); };
  size(); if (G.addEventListener) G.addEventListener('resize', size);
  if (G.FontFace && doc.fonts && doc.fonts.add) {   // the brand face in a browser; the console's runtime has DejaVu Sans
    try { const f = new G.FontFace('Space', `url(${new URL('./brand/space-700.woff2', import.meta.url).href})`, {weight: '700 950'}); f.load().then(ff => { doc.fonts.add(ff); last = stillWas = ''; }).catch(() => {}); } catch (e) {}
  }

  // ---- progress: real work only ----
  // PROGRESS (17 Dec 2026, rebuilt the same day: "a proper real-feedback live loader, so it actually finishes at the right time
  // and follows it properly"; the earlier bar was timed by each stage's expected milliseconds and this console's kept last load, which
  // drifted). Now only events move it, and there is no weight to learn or drift:
  //  - the stages are the game's own list (L.stages), or code, assets, shaders. The part of the bar not yet filled is shared evenly among
  //    the stages still to come, so a stage that ends early gives its unused part to the ones after it, and the bar is never ahead;
  //  - inside a stage its events fill its part: files fetched in a loading stage, L.tick() steps, three's loader items, shaders built.
  //    A stage that says how many events it has (L.expect(n)) fills done / n; one that cannot say (the park is built in steps of 40 ms
  //    of work, so a slower chip has more of them) fills d / (d + 8) of its part after d events, so it moves on every event and reaches
  //    its end only when it ends;
  //  - what is shown follows the work within 150 ms (one straight catch-up), and never goes back.
  const ST = {list: null, labels: {}, i: 0, base: 0, ev: {}, exp: {}, files: [0, 0], bytes: 0};
  const cur = () => ST.list ? ST.list[ST.i] : (S.code ? 'assets' : 'code');
  const zeno = d => .97 * d / (d + 8);   // (an open stage: 1 event a ninth of its part, 8 events half, 24 three quarters; never at its end)
  const fill = n => { const d = ST.ev[n] || 0, e = ST.exp[n]; if (e) return Math.min(.97, d / e); return zeno(d); };
  const assetsFill = () => { let r = S.shellP; const a = S.track[1] + S.mgr[1], ad = S.track[0] + S.mgr[0];
    if (a) r = Math.max(r, ad / a); if (ST.files[1]) r = Math.max(r, ST.files[0] / (ST.files[1] + 1)); return Math.min(.97, r); };
  const frac = () => {
    if (ST.ends && ST.list && ST.ends[cur()]) return ST.base + Math.max(0, ST.ends[cur()] - ST.base) * fill(cur());
    if (!ST.list && S.codeEnd) return S.codeEnd * zeno(ST.ev.code || 0);   // (the game's settings file says how much of its load the code is: ultra-game.json "load": {"code": 0..1})
    if (!ST.list) return ((S.code ? 1 : 0) + (S.code ? assetsFill() : 0) + S.shaders) / 3;   // no stages named: a third each, each moved by its own events
    const left = ST.list.length - ST.i; return ST.base + (1 - ST.base) / Math.max(1, left) * fill(cur()); };
  const event = (n, k = 1) => { if (S.done) return; ST.ev[n] = (ST.ev[n] || 0) + k; if (G.__ultraLoadEv) G.__ultraLoadEv(n, ST.ev[n], ST.exp[n] || 0); };
  // the asset files: every file fetched while the card is up is an event (ultra-run reads a file whole, then answers with its length)
  if (typeof G.fetch === 'function') { const of = G.fetch; G.fetch = function (...a) { const p = of.apply(this, a); if (!S.done) { ST.files[1]++; Promise.resolve(p).then(r => { const n = +(r && r.headers && r.headers.get && r.headers.get('content-length')) || 0; if (!S.done) { ST.bytes += n; ST.files[0]++; event(cur()); } }, () => { if (!S.done) ST.files[0]++; }); } return p; }; }
  // what is shown: it closes on the work's value at the gap's own pace, all of it over 150 ms (a picture 150 ms or more after the last
  // one shows the work as it is: the console draws the card every 150 ms)
  let smAt = now();
  const shownNow = p => { const t = now(), k = Math.min(1, (t - smAt) / 150); smAt = t; return S.shown + Math.max(0, p - S.shown) * k; };

  // (17 Dec: the card is the connecting picture's look, the splash's ink, purple light and rolling road; no game picture under it)
  const t0 = now();
  function draw() {
    const p = S.final ? 1 : Math.min(.99, frac());   // (never back; 100 only with the game's first frame)
    const v = S.final ? 1 : shownNow(p); if (v > S.shown) S.shown = v;
    const label = S.final ? '' : ST.labels[cur()] || '';
    if (G.__ultraLoadLog) { const k = Math.round(p * 1000) + '|' + Math.round(S.shown * 1000); if (k !== S.logged) { S.logged = k; G.__ultraLoadLog(p, S.shown); } }
    const key = (S.news ? S.news.id : '') + '|' + Math.round(S.shown * 160) + '|' + (split ? roadStep((now() - t0) / 1000) : Math.floor((now() - t0) / 120)) + '|' + S.fade.toFixed(2) + '|' + S.tip + '|' + S.title + '|' + S.color + '|' + cv.width + '|' + label;
    if (key === last) return; last = key;
    const x = cv.getContext('2d'), W = cv.width, H = cv.height, stage = stageWords(label), text = player.text || 1, sec = player.motion === false ? 0 : (now() - t0) / 1000;
    if (split) {
      const still = [S.news ? S.news.id : '', S.tip, S.title, text, W, H].join('|'); if (still !== stillWas) { stillWas = still; roadWas = barsWas = ''; drawShellStill(cv, W, H, under, {title: S.title, tip: S.tip, news: S.news, text}); put(roadCv, roadBox(W, H)); put(barsCv, barsBox(W, H, text)); if (S.see) roadCv.hidden = true; }
      const r = String(roadStep(sec)); if (r !== roadWas && !S.see) { roadWas = r; showRoadLayer(roadCv.getContext('2d'), under, W, H, +r); }
      const b = Math.round(S.shown * 160) + '|' + Math.floor(S.shown * 100) + '|' + stage; if (b !== barsWas) { barsWas = b; drawBarsLayer(barsCv.getContext('2d'), under, W, H, {shown: S.shown, stage, text}); }
    } else { x.globalAlpha = 1; x.clearRect(0, 0, W, H); x.globalAlpha = Math.max(0, S.fade);
    drawCard(x, W, H, {title: S.title, color: S.color, tip: S.tip, news: S.news, shown: S.shown, stage, text, sec});
    x.globalAlpha = 1; }
    if (M.splashMs == null) { M.splashMs = Math.round(now()); console.log('[ultra-load] splash ' + (M.splashMs - M.startMs) + ' ms after the entry, ' + M.splashMs + ' ms from launch'); }
  }

  let looping = false, drawnAt = 0;
  function loop() {
    if (gl && S.code < 1) { gl.clearColor(0.043, 0.043, 0.094, 1); gl.clear(0x4000); }   // (only before the game can draw)
    // on the console a new picture of the card is a screen-sized layer sent again, 50 to 100 ms of a slow chip's load (16 Dec 2026): it is
    // drawn at most every 150 ms there (the bar's own catch-up time, so it still follows every event); it closes the moment the game is ready
    if (!G.ULTRA || S.done || now() - drawnAt >= 150) { drawnAt = now(); draw(); }
    if (S.done && !S.final) { S.final = true; last = ''; draw(); M.frameMs = Math.round(now());
      M.stageEvents = Object.assign({}, ST.ev); M.bytes = ST.bytes;   // (what this load did, for tests; nothing is kept for the next one)
      G.requestAnimationFrame(loop); return; }   // (100 % in the frame the game draws its first picture in, then away)
    if (S.done) { S.fade -= player.motion === false || G.ULTRA ? 1 : 0.25;   /* (on the console the card closes in one frame: each step of its fade sent the whole screen-sized layer again, 110 to 240 ms a step on a slow chip, BLACKLINE 16 Dec 2026) */ if (S.fade <= 0) { cv.hidden = true; if (split) { roadCv.hidden = barsCv.hidden = true; letGo(under); } looping = false; try { cv.remove(); if (split) { roadCv.remove(); barsCv.remove(); } } catch (e) {} return; } }
    G.requestAnimationFrame(loop);
  }

  // ---- the game's side ----
  L.setInfo = i => { if (i.title) S.title = i.title; if (i.color) S.color = i.color; if (i.tips && i.tips.length) S.tip = i.tips[Math.floor(Math.random() * i.tips.length)]; };
  L.track = p => { S.track[1]++; return Promise.resolve(p).finally(() => { S.track[0]++; event(cur()); }); };
  L.three = THREE => {
    const m = THREE && THREE.DefaultLoadingManager; if (!m || m.__ultra) return; m.__ultra = true;
    const a = m.onProgress, b = m.onStart; m.onStart = (u, l, t) => { S.mgr = [l, t]; if (b) b(u, l, t); }; m.onProgress = (u, l, t) => { S.mgr = [l, t]; event(cur()); if (a) a(u, l, t); };
  };
  L.prewarm = async (r, scene, cam) => {
    const t = now(); let n = 0;
    try { if (scene && r.initTexture) scene.traverse(ob => { for (const mm of ob.material ? [].concat(ob.material) : []) for (const k in mm) { const v = mm[k]; if (v && v.isTexture && !v.__ultraUp) { v.__ultraUp = 1; r.initTexture(v); n++; } } }); } catch (e) {}
    S.shaders = Math.max(S.shaders, 0.4); event(cur(), n || 1);
    try { if (r.compileAsync) await r.compileAsync(scene, cam); else r.compile(scene, cam); } catch (e) { try { r.compile(scene, cam); } catch (e2) {} }
    S.shaders = 1; M.prewarmMs = Math.round(now() - t); M.textures = n;
  };
  // shell.loading(p): the game's own measure of its assets. The game is running, so its code has loaded (a main.mjs that
  // awaits its boot at top level resolves its import only at the title).
  L.report = p => { if (!S.code) L.codeLoaded(); const v = Math.min(1, +p || 0); if (v > S.shellP) { S.shellP = v; event(cur()); } };
  L.later = f => { if (M.playMs != null) setTimeout(f, 0); else S.later.push(f); };
  L.done = () => {
    if (S.done) return; S.done = true; S.code = 1; S.shaders = 1; S.shellP = 1; last = '';
    if (M.readyMs == null) { M.readyMs = Math.round(now()); console.log('[ultra-load] ready ' + M.readyMs + ' ms'); }
    if (ST.list) L.stage(ST.list[ST.list.length - 1]);
  };
  /* a game that throws while it loads says so on the card, never a bar that sits still for good (18 Dec: a version whose load threw
     stayed on the splash at 30 %); the words go to the page around it too, for the builder's viewer */
  L.fail = msg => { if (S.done || S.err) return; S.err = String(msg || 'an error').slice(0, 140); S.title = 'Stopped while loading'; S.tip = S.err; S.color = '#ff6b5a'; last = '';
    try { G.parent && G.parent !== G && G.parent.postMessage({r36error: S.err, phase: 'load'}, '*'); } catch (e) {} };
  L.playing = on => {
    sig.hidden = !on;
    if (on && M.playMs == null) { M.playMs = Math.round(now()); const q = S.later; S.later = [];
      const go = () => { const f = q.shift(); if (f) { try { f(); } catch (e) { console.error(e); } setTimeout(go, 0); } }; setTimeout(go, 50); }
  };
  L.codeLoaded = () => { if (S.code) return; S.code = 1; M.codeMs = Math.round(now()); };
  // the stages (see PROGRESS): def names them in load order, an array or the keys of an object (an object's values are not used: nothing
  // is timed); labels maps a stage to the strings.mjs id of its words ("Loading cars"), shown beside the percent
  L.stages = (def, id = '', labels = null) => { if (ST.list || !def) return L; const was = Math.max(frac(), S.shown); ST.list = Array.isArray(def) ? def.slice() : Object.keys(def); ST.i = 0; ST.base = was;   /* (what the bar showed before the game named its stages stays: never back) */ ST.key = id; if (labels) ST.labels = labels; M.stageList = ST.list.slice(); return L; };
  /** stage(name): that stage starts now; the ones before it are over and what they filled stays filled (a stage is never gone back to).
   *  The part of the bar they left unused is shared among the stages still to come. A stage the list did not name comes in now. */
  L.stage = n => { if (!ST.list || S.done) return L; let j = ST.list.indexOf(n);
    if (j < 0) { ST.list.splice(ST.i + 1, 0, n); j = ST.i + 1; }
    if (j <= ST.i) return L;
    ST.base = Math.max(frac(), (ST.ends && ST.ends[cur()]) || 0); ST.list.splice(ST.i + 1, j - ST.i - 1); ST.i++; M.stage = n; if (G.__ultraLoadEv) G.__ultraLoadEv(n, 0, ST.exp[n] || 0); return L; };
  L.codeEnd = v => { S.codeEnd = Math.min(1, +v || 0); return L; };
  /** ends({stage: 0..1}): where on the bar each stage ends, from the game's own measured load, instead of an equal part each (a stage of 13 s and one of 3 s are not the same length) */
  L.ends = m => { ST.ends = m || null; return L; };
  /** tick(k): k events of the stage now running (a step of the world built, a piece of a warm pass) */
  L.tick = (k = 1) => { event(cur(), k); };
  /** expect(n, stage): the stage (the one now running, by default) has n events in all, so it fills done / n */
  L.expect = (n, st) => { ST.exp[st || cur()] = Math.max(1, +n || 0); return L; };
  // MENU FIRST (23 Dec 2026, from BLACKLINE a6459ba, now every game's): the title opens as soon as its own picture is ready, and what only play needs goes on behind it.
  // behind(steps): a list of small functions, done in order a few at a time between the menu's pictures, up to `budget` ms of each turn, so the menu answers its buttons. A step that
  //   returns true is called again (it has more to do); one that throws is logged and left. left(): how many are still to do.
  // finish(name): play was asked for. Nothing left: at once. Else the card comes back (again) with its bar filled by the steps still to do, all of them are done, and the card stays
  //   up until done(), which the shell calls as play starts.
  const BH = {q: [], on: false, wait: null};
  const bhStep = () => { const f = BH.q[0]; let more = false; try { more = f() === true; } catch (e) { console.error('[ultra-load] behind', e); } if (!more) BH.q.shift(); return !more; };
  const bhSoon = f => G.setTimeout(f, 0);
  const bhRun = budget => { if (BH.on) return; BH.on = true; const turn = () => { if (BH.wait) { BH.on = false; return; } const t = now(); while (BH.q.length && now() - t < budget) bhStep();
    if (BH.q.length) G.requestAnimationFrame(() => bhSoon(turn)); else { BH.on = false; M.behindMs = Math.round(now()); console.log('[ultra-load] behind the menu: done at ' + M.behindMs + ' ms'); } }; G.requestAnimationFrame(() => bhSoon(turn)); };
  L.behind = (steps, {budget = 8} = {}) => { BH.q.push(...steps.filter(f => typeof f === 'function')); if (BH.q.length) bhRun(budget); return L; };
  L.left = () => BH.q.length;
  L.finish = (name = 'loading') => { if (!BH.q.length) return Promise.resolve(false); if (BH.wait) return BH.wait;
    L.again(name, BH.q.length);
    return BH.wait = new Promise(res => { const turn = () => { const t = now(); while (BH.q.length && now() - t < 60) if (bhStep()) L.tick(); if (BH.q.length) return G.requestAnimationFrame(() => bhSoon(turn)); BH.wait = null; M.behindMs = Math.round(now()); res(true); };
      G.requestAnimationFrame(() => bhSoon(turn)); }); };   // (a picture first: the card is seen before the work begins)
  L.labels = labels => { Object.assign(ST.labels, labels || {}); return L; };
  /** see(on): the card stands aside and the game's own picture shows behind the bar, its percent and the stage's words (22 Dec 2026: a game
   *  that is already drawing its world while it finishes loading, BLACKLINE's practice drive). On the console, where the bar is a layer of
   *  its own: the card and the road are put away and the bar stays. Elsewhere the card is one picture and stays as it is. see(false): back. */
  L.see = on => { on = !!on && !S.done; if (!split || S.see === on) return L; S.see = on; cv.hidden = on; roadCv.hidden = on; if (!on) { roadWas = ''; } last = ''; return L; };
  /** again(name, n): the card is needed once more after the game was ready (23 Dec 2026, BLACKLINE: the menu is up while the last of the load goes on behind it, and
   *  Drive was pressed before that was done): the same card, its bar filled by the n events still to come (tick). done() closes it. */
  L.again = (name, n) => { if (!S.done || S.err) return L; S.done = S.final = S.see = false; S.fade = 1; S.shown = 0; ST.list = [name]; ST.i = 0; ST.base = 0; ST.ev = {}; ST.ends = null; ST.exp = {[name]: Math.max(1, n)}; stillWas = roadWas = barsWas = last = ''; smAt = now();
    for (const c of split ? [cv, roadCv, barsCv] : [cv]) { doc.body.appendChild(c); c.hidden = false; } draw(); if (!looping) { looping = true; G.requestAnimationFrame(loop); } return L; };
  L.progress = () => ({work: frac(), shown: S.shown, stage: cur(), list: ST.list, base: ST.base});   // (tests)

  draw(); looping = true; G.requestAnimationFrame(loop);
  return L;
}

// ---- the entry: draw first, then the game ----
const D = G.document;
if (D && D.body && !G.ultraLoader) {
  const me = D.querySelector && D.querySelector('script[data-main]');
  const L = G.ultraLoader = createLoader({});
  // the game's card (name, colour, tips) from its own settings file in its folder
  try { fetch(new URL('../ultra-game.json', import.meta.url).href).then(r => r.ok ? r.json() : null).then(c => { if (c) { L.setInfo({title: c.name, color: c.color, tips: c.tips}); if (G.ULTRA && c.load && c.load.code > 0) L.codeEnd(c.load.code); } }).catch(() => {}); } catch (e) {}
  const main = (me && me.getAttribute('data-main')) || 'main.mjs';
  await new Promise(r => G.requestAnimationFrame(() => r()));   // the first frame is on screen before any game code is read
  if (G.ULTRA) { await import(new URL('../' + main, import.meta.url).href); L.codeLoaded(); }   // (on the console the runtime itself must hear of a game that throws: its crash card, its counts)
  else {
    const onErr = e => L.fail((e && (e.reason || e.error || e).message) || (e && e.message) || String(e && e.reason || 'an error'));
    G.addEventListener('error', onErr); G.addEventListener('unhandledrejection', onErr);
    try { await import(new URL('../' + main, import.meta.url).href); L.codeLoaded(); } catch (e) { onErr(e); console.error(e); }
  }
}
