// Checked-against: ultra-run.mjs (native.open has just made the screen; tracked()/bytesOf0() read the game's files; present() shows its first
// picture), ultra_loader.mjs (tells how many code files it has read), ultra_start.mjs (startPixels: the picture the menu left), kit/shell/
// load-card.mjs (the card), ultra_webgl2.mjs (__setLayers, __present). 14 Dec 2026.
// THE LOADING CARD FOR EVERY GAME THAT DOES NOT BRING ITS OWN. No game in release 14-5 used the shared loader: they stood on a still picture
// (or black) until they drew. From the first moment of the game's window to its first real picture: its art, its name, and a bar that moves
// only when a file has really been read. How many files that takes is remembered from the last start (state/<game>/load.json); the first
// time it is not known, so the bar then nears the end without reaching it.
import {readFileSync, writeFileSync} from 'node:fs'; import path from 'node:path';
/** the runtime side of the loading news (15 Dec: moved out of kit/shell/loading-news.mjs, which games carry and which must not touch
 * node): the pack on the card and this load's turn, counted in HOME/state/news-turn. ultra-run.mjs hands it to games as window.ultraNews. */
export function newsSource({home = process.env.ULTRA_RUN_HOME || '/opt/ultra-run', dir = process.env.ULTRA_NEWS_DIR} = {}) {
  const d = dir || home + '/news'; let pack = null, turn = 0; try { pack = JSON.parse(readFileSync(d + '/news.json', 'utf8')); } catch { pack = null; }
  const f = (process.env.ULTRA_STATE_ROOT || home + '/state') + '/news-turn'; try { turn = (parseInt(readFileSync(f, 'utf8'), 10) || 0) + 1; } catch {} try { writeFileSync(f, String(turn)); } catch {}
  return {pack, turn, dir: d}; }
export async function mountProgress({native, NC, W, H, cfg, pixels, stateDir, kid, log, getGl}) {
  if (!pixels) return null; const {drawStill, drawBar, barAt} = await import('./kit/shell/load-card.mjs'), {pick} = await import('./kit/shell/loading-news.mjs');
  let news = null; try { news = pick({kid, source: () => newsSource()}); } catch {} const tips = Array.isArray(cfg.tips) ? cfg.tips : [], f = path.join(stateDir, 'load.json'); let total = 0; try { total = JSON.parse(readFileSync(f, 'utf8')).files || 0; } catch {}
  const pic = NC.createCanvas(W, H); { const x = pic.getContext('2d'), im = x.createImageData(W, H); im.data.set(pixels.data); x.putImageData(im, 0, 0); }
  const c = NC.createCanvas(W, H), x = c.getContext('2d'), b = barAt(W, H), S = {n: 0, shown: 0, at: -1, done: false, t0: performance.now(), draws: 0}; drawStill(x, W, H, {pic, color: cfg.color, tip: tips.length ? tips[Math.random() * tips.length | 0] : '', news}); const clean = x.getImageData(b.x - 2, b.y - 14, b.w + 4, b.h + 28);   /* (room for the pills and their glow) */
  const px = () => new Uint8Array(x.getImageData(0, 0, W, H).data.buffer);
  const layer = {el: {}, tex: 0, dirty: true, x: 0, y: 0, w: W, h: H, scale: 1, vis: true, top: 9, pixels: px};
  // before the game has made its own context the picture goes straight to the screen; after that as a layer, which leaves the game's state alone
  function show() { x.putImageData(clean, b.x - 2, b.y - 14); drawBar(x, W, H, S.shown); S.draws++; const gl = getGl();
    if (gl) { layer.dirty = true; gl.__setLayers(() => [layer]); gl.__present(); return; }
    const g = native.gl, T2 = 0x0DE1, src = px(), up = new Uint8Array(src.length), row = W * 4; for (let y = 0; y < H; y++) up.set(src.subarray(y * row, (y + 1) * row), (H - 1 - y) * row);
    const t = g.createTexture(), fb = g.createFramebuffer(); g.bindTexture(T2, t); g.texParameteri(T2, 0x2801, 0x2600); g.texParameteri(T2, 0x2800, 0x2600); g.texImage2D(T2, 0, 0x1908, W, H, 0, 0x1908, 0x1401, up, 0);
    g.bindFramebuffer(0x8CA8, fb); g.framebufferTexture2D(0x8CA8, 0x8CE0, T2, t, 0); g.bindFramebuffer(0x8CA9, 0); g.blitFramebuffer(0, 0, W, H, 0, 0, W, H, 0x4000, 0x2600); native.swap(); g.bindFramebuffer(0x8CA8, 0); g.bindTexture(T2, 0); g.deleteFramebuffer(fb); g.deleteTexture(t); }
  const step = () => { if (S.done) return; const to = total ? Math.min(.97, S.n / total * .97) : .92 * (1 - Math.exp(-S.n / 45)); if (to > S.shown) S.shown += Math.max(.01, (to - S.shown) * .5); S.shown = Math.min(to > S.shown ? to : S.shown, 1); if (S.shown - S.at >= .012) { S.at = S.shown; try { show(); } catch (e) { log('loading card:', e.message); S.done = true; clearInterval(T); } } };
  show(); log('on screen: loading card'); const T = setInterval(step, 160); T.unref();
  return {file: (n = 1) => { S.n += n; }, get done() { return S.done; },
    end: () => { if (S.done) return; S.done = true; clearInterval(T); const gl = getGl(); if (layer.tex && gl) try { native.gl.deleteTexture(layer.tex); } catch {} try { writeFileSync(f, JSON.stringify({files: S.n})); } catch {} log('loading card: ' + S.n + ' files, ' + Math.round(performance.now() - S.t0) + ' ms, ' + S.draws + ' pictures'); }};
}
