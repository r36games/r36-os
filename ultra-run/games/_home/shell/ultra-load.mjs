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
// 1. First frame before any game code: the game's own art and name. Started from the menu it is the very picture its cover grew into
//    (ultraStartPicture, ultra_start.mjs), so the menu, the change of program and the load screen are one picture; started any other way
//    the same card in the game's colour. No image to decode, no three.js. Then main.mjs is imported.
// 2. Over it, quietly: a progress bar and a tip under the name, r36sgames.com at the top, one news line.
//    Text follows the player's text size and never goes under the shell's readable floor.
// 3. The bar is real: code (main.mjs and its imports) 30 %, assets 50 % (loader.track promises, three's
//    DefaultLoadingManager items, or the game's own shell.loading(p)), shaders 20 % (loader.prewarm). It never runs
//    ahead of the work and never goes back.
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
import {drawCard, BRAND} from './load-card.mjs';
import {pick as pickNews} from './loading-news.mjs';

export const LOADER_VERSION = 1;
export {BRAND};
const W8 = {code: 0.3, assets: 0.5, shaders: 0.2};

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
  let sig = doc.getElementById('ultra-playing');
  if (!sig) { sig = doc.createElement('div'); sig.id = 'ultra-playing'; sig.setAttribute('style', 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none'); sig.hidden = true; doc.body.appendChild(sig); }
  let gl = null;
  if (ULTRA) { const v = doc.querySelector('canvas#view') || doc.querySelector('canvas:not([data-ultra-layer])'); try { gl = v && v.getContext('webgl2'); } catch (e) {} }
  let last = '';
  const size = () => { const W = G.innerWidth || 1280, H = G.innerHeight || 720; cv.width = W; cv.height = H; last = '';
    cv.setAttribute('style', `position:fixed;left:0px;top:0px;width:${W}px;height:${H}px;pointer-events:none;z-index:50;`); };
  size(); if (G.addEventListener) G.addEventListener('resize', size);
  if (G.FontFace && doc.fonts && doc.fonts.add) {   // the brand face in a browser; the console's runtime has DejaVu Sans
    try { const f = new G.FontFace('Space', `url(${new URL('./brand/space-700.woff2', import.meta.url).href})`, {weight: '700 950'}); f.load().then(ff => { doc.fonts.add(ff); last = ''; }).catch(() => {}); } catch (e) {}
  }

  // ---- progress: real work only ----
  const frac = () => {
    const a = S.track[1] + S.mgr[1], ad = S.track[0] + S.mgr[0];
    return W8.code * S.code + W8.assets * Math.min(1, Math.max(a ? ad / a : 0, S.shellP)) + W8.shaders * S.shaders;
  };

  // the picture under the bar: the starting picture itself, else the same card in the game's colour
  try { const p = G.ultraStartPicture && G.ultraStartPicture(cv.width, cv.height); if (p) { const c = doc.createElement('canvas'); c.width = p.w; c.height = p.h; const x = c.getContext('2d'), im = x.createImageData(p.w, p.h); im.data.set(p.data); x.putImageData(im, 0, 0); S.pic = c; } } catch (e) { S.pic = null; }
  function draw() {
    const p = Math.min(1, frac()); S.shown = p <= S.shown ? S.shown : S.shown + Math.max(0.004, (p - S.shown) * 0.35); if (S.shown > p && p > 0) S.shown = Math.max(S.shown, p);
    if (S.shown > 1) S.shown = 1;
    const key = (S.news ? S.news.id : '') + '|' + Math.round(S.shown * 160) + '|' + S.fade.toFixed(2) + '|' + S.tip + '|' + S.title + '|' + S.color + '|' + cv.width;
    if (key === last) return; last = key;
    const x = cv.getContext('2d'), W = cv.width, H = cv.height;
    x.globalAlpha = 1; x.clearRect(0, 0, W, H); x.globalAlpha = Math.max(0, S.fade);
    drawCard(x, W, H, {pic: S.pic, title: S.title, color: S.color, tip: S.tip, news: S.news, shown: S.shown, text: player.text || 1});
    x.globalAlpha = 1;
    if (M.splashMs == null) { M.splashMs = Math.round(now()); console.log('[ultra-load] splash ' + (M.splashMs - M.startMs) + ' ms after the entry, ' + M.splashMs + ' ms from launch'); }
  }

  let looping = false, drawnAt = 0;
  function loop() {
    if (gl && S.code < 1) { gl.clearColor(0.043, 0.043, 0.094, 1); gl.clear(0x4000); }   // (only before the game can draw)
    // on the console the card is drawn at most 4 times a second: each new picture of it is a screen-sized layer sent again, 50 to 100 ms
    // of a slow chip's load each time the bar moved (16 Dec 2026); it still closes the moment the game is ready
    if (!G.ULTRA || S.done || now() - drawnAt > 250) { drawnAt = now(); draw(); }
    if (S.done) { S.fade -= player.motion === false || G.ULTRA ? 1 : 0.25;   /* (on the console the card closes in one frame: each step of its fade sent the whole screen-sized layer again, 110 to 240 ms a step on a slow chip, BLACKLINE 16 Dec 2026) */ if (S.fade <= 0) { cv.hidden = true; looping = false; try { cv.remove(); } catch (e) {} return; } }
    G.requestAnimationFrame(loop);
  }

  // ---- the game's side ----
  L.setInfo = i => { if (i.title) S.title = i.title; if (i.color) S.color = i.color; if (i.tips && i.tips.length) S.tip = i.tips[Math.floor(Math.random() * i.tips.length)]; };
  L.track = p => { S.track[1]++; return Promise.resolve(p).finally(() => { S.track[0]++; }); };
  L.three = THREE => {
    const m = THREE && THREE.DefaultLoadingManager; if (!m || m.__ultra) return; m.__ultra = true;
    const a = m.onProgress, b = m.onStart; m.onStart = (u, l, t) => { S.mgr = [l, t]; if (b) b(u, l, t); }; m.onProgress = (u, l, t) => { S.mgr = [l, t]; if (a) a(u, l, t); };
  };
  L.prewarm = async (r, scene, cam) => {
    const t = now(); let n = 0;
    try { if (scene && r.initTexture) scene.traverse(ob => { for (const mm of ob.material ? [].concat(ob.material) : []) for (const k in mm) { const v = mm[k]; if (v && v.isTexture && !v.__ultraUp) { v.__ultraUp = 1; r.initTexture(v); n++; } } }); } catch (e) {}
    S.shaders = Math.max(S.shaders, 0.4);
    try { if (r.compileAsync) await r.compileAsync(scene, cam); else r.compile(scene, cam); } catch (e) { try { r.compile(scene, cam); } catch (e2) {} }
    S.shaders = 1; M.prewarmMs = Math.round(now() - t); M.textures = n;
  };
  // shell.loading(p): the game's own measure of its assets. The game is running, so its code has loaded (a main.mjs that
  // awaits its boot at top level resolves its import only at the title).
  L.report = p => { if (!S.code) L.codeLoaded(); S.shellP = Math.max(S.shellP, Math.min(1, +p || 0)); };
  L.later = f => { if (M.playMs != null) setTimeout(f, 0); else S.later.push(f); };
  L.done = () => {
    if (S.done) return; S.done = true; S.code = 1; S.shaders = 1; S.shellP = 1; S.shown = 1; last = '';
    M.readyMs = Math.round(now()); console.log('[ultra-load] ready ' + M.readyMs + ' ms');
  };
  L.playing = on => {
    sig.hidden = !on;
    if (on && M.playMs == null) { M.playMs = Math.round(now()); const q = S.later; S.later = [];
      const go = () => { const f = q.shift(); if (f) { try { f(); } catch (e) { console.error(e); } setTimeout(go, 0); } }; setTimeout(go, 50); }
  };
  L.codeLoaded = () => { if (S.code) return; S.code = 1; M.codeMs = Math.round(now()); };

  draw(); looping = true; G.requestAnimationFrame(loop);
  return L;
}

// ---- the entry: draw first, then the game ----
const D = G.document;
if (D && D.body && !G.ultraLoader) {
  const me = D.querySelector && D.querySelector('script[data-main]');
  const L = G.ultraLoader = createLoader({});
  // the game's card (name, colour, tips) from its own settings file in its folder
  try { fetch(new URL('../ultra-game.json', import.meta.url).href).then(r => r.ok ? r.json() : null).then(c => { if (c) L.setInfo({title: c.name, color: c.color, tips: c.tips}); }).catch(() => {}); } catch (e) {}
  const main = (me && me.getAttribute('data-main')) || 'main.mjs';
  await new Promise(r => G.requestAnimationFrame(() => r()));   // the first frame is on screen before any game code is read
  await import(new URL('../' + main, import.meta.url).href);
  L.codeLoaded();
}
