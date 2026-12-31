// Checked-against: brand/splash.mjs (backdrop, drawRolling: the boot splash's road rolling inside the still logo, the loader's motion),
// load-card.mjs (BRAND, floorPx: the shell's readable floor; drawBar's sunset gradient), ultra_settings.mjs (mkLayer: a data-ultra-layer
// canvas with data-ultra-top, c.__dirty after each picture), 16 Dec 2026.
// THE CONNECTING PICTURE, one look for three uses: the R36 Games sunset light, the logo with its road rolling while it waits, one line of words.
//   link     "Connecting to <computer>" ... trust(true) hands the screen to the trust card ... ok() "Connected" 1.5 s ... away
//   wifi     "Joining <network>" ... ok() "Connected" 1.5 s, or fail(reason, {retry}) with A Try again, B Back
//   install  "Installing <game>" with a bar and the percent ... progress(1) or ok() "<game> is ready" 1.5 s ... away
//   const c = connectVisual(host, {kind: 'link'|'wifi'|'install', name, onRetry?, onBack?, onClose?});   host: {document, w, h, t?}
//   c.progress(0..1)  c.trust(true | false | {over: true})  c.ok(text?)  c.fail(reason, {retry})  c.key('a'|'b') -> taken?  c.close()  c.open
//   reason: 'password' | 'notFound' | 'noAnswer' | 'failed' | any words. Drawn only while something moves, at most 30 a second;
//   closed, it has no layer and no timer. The trust card (ultra_trust.mjs) owns its own keys: while trust is on, key() takes none.
import {face} from './hand.mjs';
import {backdrop, drawRolling, REST, drawPillRow, pillsAt} from './brand/splash.mjs';
import {BRAND, floorPx, paintRolling} from './load-card.mjs';

const EN = {'cv.connecting': 'Connecting to {name}', 'cv.joining': 'Joining {name}', 'cv.installing': 'Installing {name}', 'cv.connected': 'Connected',
  'cv.ready': '{name} is ready', 'cv.failed': 'Could not connect', 'cv.why.password': 'Wrong password', 'cv.why.notFound': 'Network not found',
  'cv.why.noAnswer': 'No answer', 'cv.retry': 'Retry', 'cv.back': 'Back', 'cv.os': 'R36 Games OS {v}'};
export const OK_MS = 1500, FRAME_MS = 34;

/** the states, with no screen: connecting -> trust -> connected -> closed; joining -> connected | failed -> joining; installing -> done -> closed */
export function connectState(kind = 'link') {
  const first = kind === 'wifi' ? 'joining' : kind === 'install' ? 'installing' : 'connecting';
  const s = {kind, state: first, p: 0, shown: 0, reason: '', retry: false, text: ''};   // (p: the work done; shown: what the bar draws, easing up to p, never down)
  s.step = (ev, v = {}) => {
    if (s.state === 'closed') return s;
    if (ev === 'close') s.state = 'closed';
    else if (ev === 'trust') { if (s.state === 'connecting' || s.state === 'trust') s.state = v.show === false ? 'connecting' : 'trust'; }
    else if (ev === 'progress') { if (s.state === 'installing') { s.p = Math.max(s.p, Math.min(1, +v.p || 0)); if (s.p >= 1) s.state = 'done'; } }
    else if (ev === 'ok') { if (s.state === 'failed') return s; s.text = v.text || ''; if (kind === 'install') { s.p = 1; s.state = 'done'; } else s.state = 'connected'; }
    else if (ev === 'fail') { s.state = 'failed'; s.reason = v.reason || ''; s.retry = !!v.retry; }
    else if (ev === 'retry') { if (s.state === 'failed' && s.retry) { s.state = first; s.p = 0; s.shown = 0; s.reason = ''; } }
    return s; };
  s.moving = () => s.state === first;
  // THE BAR (18 Dec 2026: every bar fills left to right, 0 to 100, and only forward.
  // ease(dt) moves shown toward p (a quarter of the gap each 50 ms, at least 1 % a second), true while it still has to move
  s.ease = (dt = FRAME_MS) => { const p = Math.max(0, Math.min(1, s.p)); if (s.shown >= p) return false; s.shown = Math.min(p, s.shown + Math.max((p - s.shown) * (1 - Math.pow(.75, dt / 50)), dt / 1e5)); if (p - s.shown < .002) s.shown = p; return s.shown < p; };
  return s;
}

function line(x, text, cx, y, maxW, z, fl, weight, col) { const set = () => { x.font = `${weight} ${z}px ${BRAND.font}`; }; set(); while (z > fl && x.measureText(text).width > maxW) { z--; set(); } x.fillStyle = col; x.fillText(text, cx, y, maxW); return z; }
const rr = (x, X, Y, w, h, r) => { r = Math.min(r, w / 2, h / 2); x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); };

/** one picture of state s at sec seconds; words(id, vars) gives the words; keep: an empty object that holds the light and the logo between pictures (load-card.mjs paintRolling) */
export function drawConnect(x, W, H, s, sec, words, keep = {}) {
  const u = Math.min(W, H) / 720, fl = floorPx(W, H), cx = W / 2, mw = W - 2 * Math.round(32 * W / 720);
  const light = () => { x.globalAlpha = 1; x.fillStyle = BRAND.ink; x.fillRect(0, 0, W, H); backdrop(x, W, H, 1); };
  if (s.state === 'trust') { keep.at = ''; return light(); }   // (the trust card goes over this, or the layer is hidden for it)
  const h = Math.round(REST(W, H).h * .62);
  const R = {left: cx - h * .42, top: H * .36 - h / 2, h}; paintRolling(x, keep, W, H, R, s.moving() ? sec : 0, at => { light(); drawRolling(x, R.left, R.top, h, at); }, '', {x: 0, y: Math.floor(H * .6), w: W, h: H - Math.floor(H * .6)});   // (still once it is over: the parked road is the logo itself)
  x.textAlign = 'center'; x.textBaseline = 'middle';
  const name = s.name || '', ty = H * .67, big = Math.max(fl, Math.round(34 * u)), small = Math.max(fl, Math.round(24 * u));
  const main = {connecting: words('cv.connecting', {name}), joining: words('cv.joining', {name}), installing: words('cv.installing', {name}),
    connected: s.text || words('cv.connected'), done: s.text || words('cv.ready', {name}), failed: words('cv.failed')}[s.state] || '';
  if (s.moving()) {   // the dots counting after the words, drawn on their own so the words never shift
    const z = line(x, main + '...', cx, -999, mw, big, fl, 700, BRAND.text), full = x.measureText(main + '...').width, dw = x.measureText('...').width, L = cx - full / 2;
    x.textAlign = 'left'; x.fillText(main, L, ty, mw - dw); x.fillStyle = BRAND.gold; x.fillText('...'.slice(0, Math.floor(sec * 3) % 4), L + full - dw, ty); x.textAlign = 'center';
    void z;
  } else line(x, main, cx, ty, mw, big, fl, 700, s.state === 'failed' ? BRAND.text : BRAND.gold);
  if (s.state === 'failed') { const why = s.reason ? (EN['cv.why.' + s.reason] ? words('cv.why.' + s.reason) : s.reason) : '';
    if (why) line(x, why, cx, ty + big * 1.5, mw, small, fl, 500, BRAND.muted);
    const hint = (s.retry ? face('bottom') + '  ' + words('cv.retry') + '      ' : '') + face('right') + '  ' + words('cv.back');
    line(x, hint, cx, H - Math.round(40 * u) - small / 2, mw, small, fl, 700, BRAND.text); }
  if (s.kind !== 'install' && s.moving()) { const P = pillsAt(W, H); drawPillRow(x, Math.round(cx - P.tot / 2), Math.round(ty + big * 1.1), P.bw, P.bh, P.gap, 0, {sweep: (sec * .7) % 1.2}); }   // (no amount known: the light runs along the pills)
  if (s.kind === 'install' && (s.state === 'installing' || s.state === 'done')) {   // (the pills, 18 Dec 2026: the one loader, left to right, forward only)
    const P = pillsAt(W, H), bh = P.bh, by = ty + big * 1.1, f = Math.max(0, Math.min(1, s.shown ?? s.p));
    drawPillRow(x, Math.round(cx - P.tot / 2), Math.round(by), P.bw, P.bh, P.gap, 5 * f);
    line(x, Math.round(f * 100) + '%', cx, by + bh + small, mw, small, fl, 700, BRAND.muted); }
}

export function connectVisual(host = {}, o = {}) {
  const G = globalThis, doc = host.document || G.document, W = host.w || G.innerWidth || 720, H = host.h || G.innerHeight || 480, clock = () => (G.performance || Date).now();
  const tr = host.t || G.ultraT || null, words = (id, v = {}) => { let w = tr ? tr(id, v) : id; if (!w || w === id) w = EN[id] || id; return String(w).replace(/\{(\w+)\}/g, (m, k) => v[k] != null ? v[k] : m); };
  const s = connectState(o.kind || 'link'); s.name = o.name || o.title || '';
  let cv = doc.createElement('canvas'); cv.width = W; cv.height = H; cv.setAttribute('data-ultra-layer', 'ultra-connect'); cv.setAttribute('data-ultra-top', '1.9');   /* (over the page it covers and that page's chosen row and button names, which are small layers of their own at 1.1: they lay on this picture until 29 Dec 2026; under the keyboard, 2) */
  cv.setAttribute('style', `position:fixed;left:0px;top:0px;width:${W}px;height:${H}px;pointer-events:none;z-index:60;`); doc.body.appendChild(cv);
  const x = cv.getContext('2d'), keep = {}, t0 = clock(); let timer = 0, away = 0, over = false;
  const draw = () => { if (s.state === 'trust' && !over) { cv.hidden = true; return; } cv.hidden = false; drawConnect(x, W, H, s, (clock() - t0) / 1000, words, keep); cv.__dirty = true; };
  let last = clock(); const tick = () => { timer = 0; if (!cv) return; const n = clock(), easing = s.ease(Math.min(250, n - last)); last = n; draw(); if (s.moving() || easing) { timer = setTimeout(tick, FRAME_MS); if (timer.unref) timer.unref(); } };   // (a timer only while it moves)
  const show = () => { clearTimeout(timer); tick(); };
  const c = {state: s, words,
    progress: p => { if (!cv) return c; const was = s.state; s.step('progress', {p}); if (s.state === 'done' && was !== 'done') return c.ok(); return c; },   // (the bar moves on the next frame)
    trust: v => { if (!cv) return c; over = !!(v && v.over); s.step('trust', {show: v !== false}); show(); return c; },
    ok: text => { if (!cv || s.state === 'failed') return c; s.step('ok', {text}); show(); clearTimeout(away); away = setTimeout(() => c.close(), OK_MS); if (away.unref) away.unref(); return c; },
    fail: (reason, f = {}) => { if (!cv) return c; s.step('fail', {reason, retry: f.retry != null ? !!f.retry : !!o.onRetry}); show(); return c; },
    key: k => { if (!cv || s.state === 'trust') return false;   // (the trust card answers its own keys)
      if (s.state === 'failed') { if (k === 'a' && s.retry) { s.step('retry'); show(); if (o.onRetry) o.onRetry(c); } else if (k === 'b') { c.close(); if (o.onBack) o.onBack(); } }
      return true; },
    close: () => { if (!cv) return; s.step('close'); clearTimeout(timer); clearTimeout(away); timer = 0; const k = cv; cv = null; try { k.remove(); } catch (e) { k.hidden = true; } if (o.onClose) o.onClose(); },
    get open() { return !!cv; }};
  show(); return c;
}
