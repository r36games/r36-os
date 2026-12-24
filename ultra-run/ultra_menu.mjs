// Checked-against: ultra-shim.js (in the browser kiosk a game's own HTML menus are shown by the browser and the pad's
// keys move through them). ultra-run has no HTML layout, so this draws a game's existing HTML menu buttons as a plain
// list on a layer (a 2D canvas marked data-ultra-layer) and presses the real button when one is chosen. It knows no
// game: the game's ultra-game.json lists its screens under "menus":
//   [{"when": "#menu", "title": "NAME", "note": "one line", "items": ["#free", {"sel": "#start", "label": "SCORE ATTACK"}]}]
// A row can also choose with left and right: {"label": "GEARBOX", "options": ["#auto", "#manual"]} or {"label": "CAR", "in": "#car-seg button"}
// steps through the game's own buttons (the chosen one is the button the game marks aria-pressed or with an on/active/selected
// class), and {"sel": "#volume", "label": "VOLUME", "range": true} moves the game's own slider a step at a time.
// The first screen whose "when" element is showing is drawn; an item's words are the button's own text unless given.
// A new game should draw its menus itself on a layer canvas instead (one code path in a browser and here).
import {textScale as TS} from './ultra_settings.mjs';   // (Settings > Display > Text size)
import {t} from './lang/index.mjs';
import {createKeyboard, drawKeyboard, sheetHeight, lineRect, keyRect, sheetSign} from './kit/keyboard/index.mjs';   // (the one console keyboard)
export function mountMenu(host) {
  const {document, cfg, screen: S, keyFilters, log} = host, menus = cfg.menus || [];
  const c = document.createElement('canvas'); c.setAttribute('data-ultra-layer', 'menu'); c.setAttribute('style', 'left:0px;top:0px;width:' + S.w + 'px'); c.width = S.w; c.height = S.h; c.hidden = true; document.body.appendChild(c);
  const x = c.getContext('2d'), u = Math.min(S.w, S.h) / 720, FONT = cfg.font || 'DejaVu Sans, sans-serif';
  let cur = null, items = [], pick = 0, sig = '', loaded = false, moved = false;
  const word = e => ((e.firstElementChild || e).textContent || '').trim() || (e.textContent || '').trim();   /* (a button with a name and a line under it: the name; a first part with no words, e.g. BLACKLINE's wheel colour dot: the whole button) */
  const isOn = e => String(e.ariaPressed) === 'true' || String(e.ariaChecked) === 'true' || e.getAttribute('aria-pressed') === 'true' || e.getAttribute('aria-checked') === 'true' || /(^|\s)(on|active|selected|sel|current)(\s|$)/.test(e.getAttribute('class') || '');
  const num = (el, k, d) => { const v = parseFloat(el.getAttribute(k)); return isFinite(v) ? v : d; }, rangeVal = el => { const v = parseFloat(el.value); return isFinite(v) ? v : (num(el, 'min', 0) + num(el, 'max', 100)) / 2; };
  // (an element's events are the page library's own: the window's Event class cannot be sent to an element, measured 11 Dec)
  const fire = (el, names) => { for (const t of names) try { const ev = document.createEvent('Event'); ev.initEvent(t, true, true); el.dispatchEvent(ev); } catch (err) { host.fault(err); } };   // i18n-ok
  const side = (it, d) => { if (it.choice) { const n = it.at < 0 ? 0 : (it.at + d + it.choice.length) % it.choice.length; log('menu: chose', word(it.choice[n])); it.choice[n].click(); }
    else if (it.range) { const st = num(it.el, 'step', 1), lo = num(it.el, 'min', 0), hi = num(it.el, 'max', 100), dp = (String(st).split('.')[1] || '').length; it.el.value = Math.min(hi, Math.max(lo, rangeVal(it.el) + d * st)).toFixed(dp); fire(it.el, ['input', 'change']); }
    sig = ''; setTimeout(read, 30); };
  // a text field the game itself focuses opens the keyboard (a browser would bring up its own)
  { const IP = Object.getPrototypeOf(document.createElement('input')), f0 = IP.focus; if (!IP.__ultraFocus) { IP.__ultraFocus = true; IP.focus = function () { try { if (f0) f0.call(this); } catch {}
      const ty = (this.getAttribute('type') || 'text').toLowerCase(); if (!host.keyboard || this.disabled || this.__kbd || !['text', 'search', 'url', 'email', 'tel', 'password', 'number'].includes(ty)) return; this.__kbd = true;
      host.keyboard({title: (this.getAttribute('aria-label') || this.getAttribute('placeholder') || this.id || t('menu.kb.text')).toUpperCase(), value: this.value || '', max: +this.getAttribute('maxlength') || 24, mode: ty === 'number' || ty === 'tel' ? '123' : undefined})
        .then(v => { this.__kbd = false; if (v == null) return; this.value = v; fire(this, ['input', 'change', 'blur']); }, () => { this.__kbd = false; }); }; } }
  const read = () => { let m = null; for (const k of menus) if (host.visible(k.when)) { m = k; break; }
    const list = []; if (m) for (const it of m.items) {
      if (typeof it === 'object' && it.each) { for (const e of document.querySelectorAll(it.each)) if (e.offsetParent !== null) { const of = it.row ? e.parentElement || e : e, t = it.parts || it.row ? [...of.children].map(k => (k.textContent || '').trim()).filter(Boolean).join('  ·  ') || word(of) : word(e);
          list.push({el: e, label: ((it.label ? it.label + ':  ' : '') + t).toUpperCase().slice(0, 48), off: !!e.disabled}); } continue; }   /* ({"each": "#list button"}: one row per button the game made, e.g. a course list; "parts": the button's parts joined; "row": the whole row the button sits in) */
      if (typeof it === 'object' && (it.options || it.in)) { const els = (it.in ? [...document.querySelectorAll(it.in)] : it.options.map(s => host.el(s))).filter(e => e && e.offsetParent !== null); if (!els.length) continue;
        const at = els.findIndex(isOn), el = els[Math.max(0, at)]; list.push({el, choice: els, at, label: ((it.label ? it.label + ':  ' : '') + '<  ' + (at < 0 ? '-' : word(el)) + '  >').toUpperCase(), off: false}); continue; }
      const sel = typeof it === 'string' ? it : it.sel, el = host.el(sel);
      if (el && el.offsetParent !== null && typeof it === 'object' && it.range) { list.push({el, range: true, label: ((it.label || sel) + ':  <  ' + rangeVal(el) + '  >').toUpperCase(), off: !!el.disabled}); continue; } if (!el || el.offsetParent === null) continue; const text = typeof it === 'object' && it.text; list.push({el, text, name: text ? it.label || t('menu.kb.text') : '', max: it.max, label: (((typeof it === 'object' && it.label) || el.textContent || sel).trim() + (text ? ': ' + (el.value || '') : '')).toUpperCase(), off: !!el.disabled}); }
    if (m !== cur) { cur = m; moved = false; if (m) log('menu:', m.when); }
    if (!moved) pick = Math.max(0, list.findIndex(i => !i.off));   /* (until the player moves, the highlight is the first choice that can be pressed: a game enables its start buttons once it has loaded) */
    items = list; if (pick >= items.length) pick = Math.max(0, items.length - 1); if (items[pick] && items[pick].off) { const n = items.findIndex(i => !i.off); if (n >= 0) pick = n; }
    const words = k => { const e = cur && cur[k + 'From'] && host.el(cur[k + 'From']); return e ? e.textContent : ''; };   // i18n-ok
    const loading = !cur && !loaded, s = (cur ? cur.when + words('title') + words('note') : loading ? 'loading' : '') + '|' + pick + '|' + items.map(i => i.label + (i.off ? '-' : '')).join('|');
    if (s === sig) return; sig = s; if (host.ARG.verbose) log('menu rows:', pick, items.map(i => i.label + (i.off ? ' (off)' : '')).join(' | '));   /* (tests: --verbose names the rows on screen) */   // i18n-ok
    if (!cur && !loading) { c.hidden = true; return; }
    c.hidden = false; x.clearRect(0, 0, S.w, S.h); x.fillStyle = 'rgba(6,8,10,.78)'; x.fillRect(0, 0, S.w, S.h); x.textAlign = 'center'; x.textBaseline = 'middle';
    if (loading) { x.fillStyle = '#e9e4d8'; x.font = '700 ' + Math.round(34 * u * TS()) + 'px ' + FONT; x.fillText((cfg.name || host.game).toUpperCase(), S.w / 2, S.h / 2 - 26 * u); x.fillStyle = '#8d949b'; x.font = Math.max(S.w <= 640 ? 19 : 21, Math.round(20 * u * TS())) + 'px ' + FONT; x.fillText(t('menu.loading').toUpperCase(), S.w / 2, S.h / 2 + 22 * u); return; }
    const info = (cur.info || []).map(f => { const e = host.el(f.from); return e && e.offsetParent !== null ? [(f.label || '').toUpperCase(), (e.textContent || '').trim()] : null; }).filter(v => v && v[1]), infoH = info.length ? 62 * u : 0;
    const CX = (cur.at || .5) * S.w, RW = Math.min(1, 2 * Math.min(CX, S.w - CX) / S.w) * S.w - 24 * u;   /* ("at": .8 puts the list right of centre, beside a map) */
    const cols = items.length > 10 && !cur.at ? 2 : 1, per = Math.ceil(items.length / cols);   /* (more than ten rows: two columns, down the first then the second) */
    const rowH = Math.min(64 * u, (S.h - 230 * u - infoH) / Math.max(1, per)), top = S.h / 2 - per * rowH / 2 + 40 * u + infoH / 2, gap = Math.min(12 * u, rowH * .19);   /* (a long screen's rows shrink to fit) */
    if (cur.at) { x.clearRect(0, 0, S.w, S.h); x.fillStyle = 'rgba(6,8,10,.55)'; x.fillRect(0, 0, S.w, S.h); x.fillStyle = 'rgba(6,8,10,.6)'; x.fillRect(CX - RW / 2 - 12 * u, 0, RW + 24 * u, S.h); }
    x.fillStyle = '#e9e4d8'; x.font = '700 ' + Math.round(46 * u * TS()) + 'px ' + FONT; const from = k => { const e = cur[k + 'From'] && host.el(cur[k + 'From']); return ((e && e.textContent) || cur[k] || '').trim(); };   /* ("titleFrom" / "noteFrom": words the game itself wrote on the page) */   // i18n-ok
    { const T = from('title').toUpperCase(); let fs = 46 * u; x.font = '700 ' + Math.round(fs * TS()) + 'px ' + FONT; while (fs > 20 * u && x.measureText(T).width > RW) { fs -= 2 * u; x.font = '700 ' + Math.round(fs * TS()) + 'px ' + FONT; } x.fillText(T, CX, top - 96 * u - infoH); }
    { const note = from('note'); if (note) { x.fillStyle = '#8d949b'; let fs = 18 * u; x.font = Math.round(fs * TS()) + 'px ' + FONT; while (fs > 11 * u && x.measureText(note.slice(0, 90)).width > RW) { fs -= u; x.font = Math.round(fs * TS()) + 'px ' + FONT; } x.fillText(note.slice(0, 90), CX, top - 46 * u - infoH); } }
    if (info.length) { const cw = RW / info.length, y0 = top - 14 * u - infoH; info.forEach(([l, v], i) => { const cx = CX - RW / 2 + cw * (i + .5); x.fillStyle = '#8d949b'; x.font = Math.round(13 * u * TS()) + 'px ' + FONT; x.fillText(l, cx, y0 + 12 * u);   /* ("info": [{"label": "SCORE", "from": "#total"}]: the result's figures, the game's own text) */
      x.fillStyle = '#f3f1ec'; let fs = 30 * u; const t = v.slice(0, 120); x.font = '700 ' + Math.round(fs * TS()) + 'px ' + FONT; while (fs > 10 * u && x.measureText(t).width > cw - 8 * u) { fs -= u; x.font = '700 ' + Math.round(fs * TS()) + 'px ' + FONT; } x.fillText(t, cx, y0 + 40 * u); }); }
    items.forEach((it, i) => { const col = Math.floor(i / per), y = top + (i - col * per) * rowH, on = i === pick, w = Math.min(cols > 1 ? RW / 2 - 8 * u : RW, (it.choice || it.range ? 520 : 380) * u), cx = cols > 1 ? CX - RW / 4 + col * RW / 2 : CX;
      x.fillStyle = on ? '#e9e4d8' : 'rgba(255,255,255,.07)'; x.fillRect(cx - w / 2, y, w, rowH - gap);
      x.fillStyle = it.off ? '#5c636a' : on ? '#06080a' : '#e9e4d8'; let fs = Math.min(22 * u, rowH * .42); x.font = '700 ' + Math.round(fs * TS()) + 'px ' + FONT; while (fs > 9 * u && x.measureText(it.label).width > w - 10 * u) { fs -= u; x.font = '700 ' + Math.round(fs * TS()) + 'px ' + FONT; } x.fillText(it.label, cx, y + (rowH - gap) / 2); });
    if (cfg.menuHint && !cur.at) { x.fillStyle = '#6d747b'; x.font = Math.round(15 * u * TS()) + 'px ' + FONT; x.fillText(cfg.menuHint, S.w / 2, S.h - 28 * u); } };
  setInterval(() => { try { read(); } catch (e) { host.fault(e); } }, 100).unref();
  const step = d => { if (!items.length) return; moved = true; for (let n = 0; n < items.length; n++) { pick = (pick + d + items.length) % items.length; if (!items[pick].off) break; } read(); };
  keyFilters.push(e => { if (cur && e.type === 'keydown') read();   /* (a menu that has just closed must not swallow the first key of the drive) */
    if (!cur) return false; if (e.key === 'Escape') return false; if (e.type !== 'keydown') return false;   /* (key releases still reach the game, so no key is left held) */   // i18n-ok
    // a game on the shared controls: A chooses and B goes back, in this menu as everywhere ("back" in the menu's settings names the button B
    // presses; a menu with none, such as the title, has nothing to go back to). Other games keep B as a second way to choose, as they were built.
    if (host.fullPad && e.key === ' ') { const b = cur.back && !e.repeat && host.el(cur.back); if (b && b.offsetParent !== null && !b.disabled) { log('menu: back', cur.back); b.click(); sig = ''; setTimeout(read, 30); } return true; }
    if (e.key === 'ArrowUp' || e.key === 'PageUp') step(-1); else if (e.key === 'ArrowDown' || e.key === 'PageDown') step(1);   // i18n-ok
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && items[pick] && !items[pick].off && (items[pick].choice || items[pick].range)) side(items[pick], e.key === 'ArrowLeft' ? -1 : 1);   // i18n-ok
    else if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && items[pick] && !items[pick].off && (items[pick].choice || items[pick].range)) { if (items[pick].choice) side(items[pick], 1); }   // i18n-ok
    else if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { const it = items[pick]; if (it && !it.off) { log('menu: pressed', it.label); if (it.text && host.keyboard) host.keyboard({title: it.name, value: it.el.value || '', max: it.max || +it.el.getAttribute('maxlength') || 24}).then(v => { if (v == null) return; it.el.value = v; fire(it.el, ['input', 'change']); sig = ''; read(); }); else it.el.click(); setTimeout(read, 30); } }   // i18n-ok
    return true; });
  return {active: () => !!cur, loaded: () => { loaded = true; }};
}

// ---- the on-screen keyboard: text with no pointer, for any game and for the runtime's own screens ----
// Checked-against: kit/keyboard/index.mjs (the one console keyboard: its key handling and its drawing), ultra-padkeys
// (the key each pad button arrives as: B, R1, L2 and R2 all as a space, told apart by host.pad.recent), ultra_settings.mjs
// (Wi-Fi password), settings/profiles.mjs (names, PIN mode '123'). 16 Dec 2026.
// This is only the console's door to kit/keyboard: the layer, the pad keys and held-button repeat.
//   const name = await window.ultraKeyboard({title: 'DRIVER NAME', value: 'old', max: 16, mode: 'password'|'upper'|'#+='|'123'})
// (in a normal browser the function is absent: use an <input> there; an <input> a game focuses opens it by itself).
// Resolves with the text, or null when B is pressed on an empty field.
export function mountKeyboard(host) {
  const {document, screen: S, keyFilters, cfg} = host, u = Math.min(S.w, S.h) / 720, FONT = cfg.font || 'Space, "DejaVu Sans", sans-serif';   // i18n-ok
  const H = sheetHeight(S.w, S.h), c = document.createElement('canvas'); c.setAttribute('data-ultra-layer', 'keyboard'); c.setAttribute('data-ultra-top', '2'); c.width = S.w; c.height = H; c.hidden = true; document.body.appendChild(c);
  // (20 Dec 2026, "super slow" on the Ultra) the entry line and the chosen key are layers of their own over the sheet: a move sends one key, a letter one line, and the sheet only when it changes itself (a page, caps, the legend)
  const part = n => { const p = document.createElement('canvas'); p.setAttribute('data-ultra-layer', 'keyboard-' + n); p.setAttribute('data-ultra-top', '2'); p.width = p.height = 8; p.hidden = true; document.body.appendChild(p); return p; }, cl = part('line'), ck = part('key');
  const x = c.getContext('2d'), xl = cl.getContext('2d'), xk = ck.getContext('2d'); let top = S.h, sheetWas = '', lineWas = '', keyWas = '', kr = null; const lr = lineRect(S.w, u);
  const at = (p, r) => p.setAttribute('style', 'left:' + r.x + 'px;top:' + (Math.round(top) + r.y) + 'px;width:' + r.w + 'px'), place = y => { top = y; at(c, {x: 0, y: 0, w: S.w}); at(cl, lr); if (kr) at(ck, kr); };
  let open = null, kb = null, rep = 0, repKey = '';
  const PARTS = process.env.ULTRA_LAYER_PARTS !== '0';   /* (0: one layer, the old way) */
  const draw = () => { if (!PARTS) { cl.hidden = ck.hidden = true; drawKeyboard(x, kb, {W: S.w, H, scale: u, t, title: open.title, font: FONT, ts: TS()}); c.__dirty = true; return; } const o = {W: S.w, H, scale: u, t, title: open.title, font: FONT, ts: TS()}, common = JSON.stringify([o.title, o.ts, t('menu.kb.done')]);
    const piece = (p, px, r, name) => { if (p.width !== r.w || p.height !== r.h) { p.width = r.w; p.height = r.h; } px.setTransform(1, 0, 0, 1, 0, 0); px.clearRect(0, 0, r.w, r.h); px.setTransform(1, 0, 0, 1, -r.x, -r.y); drawKeyboard(px, kb, {...o, part: name}); px.setTransform(1, 0, 0, 1, 0, 0); p.__dirty = true; };
    const s = common + sheetSign(kb, t); if (s !== sheetWas) { sheetWas = s; drawKeyboard(x, kb, {...o, part: 'sheet'}); c.__dirty = true; }
    const l = common + JSON.stringify([kb.typed, kb.cur, kb.scroll, kb.caps, kb.hidden(), kb.max]); if (l !== lineWas) { lineWas = l; piece(cl, xl, lr, 'line'); }
    const kn = s + kb.row + ',' + kb.col; ck.hidden = !!kb.scroll; if (!kb.scroll && kn !== keyWas) { keyWas = kn; kr = keyRect(kb, o); piece(ck, xk, kr, 'key'); at(ck, kr); } };
  const close = v => { stopRep(); const o = open; open = null; c.hidden = cl.hidden = ck.hidden = true; keyFilters.splice(keyFilters.indexOf(filter), 1); o.resolve(v); };
  const act = f => { f(); if (!open) return; if (kb.result !== undefined) return close(kb.result); draw();
    if (host.ARG.verbose) host.log('keyboard:', JSON.stringify(kb.typed.slice(0, kb.cur) + '|' + kb.typed.slice(kb.cur)), kb.page, kb.scroll ? 'scroll' : 'key ' + JSON.stringify(kb.key()[0])); };   /* (tests: --verbose logs each press) */
  // a held direction or B repeats: first after 380 ms, then every 70 ms, until its key comes up (or the pad says it is up)
  const DIRS = {PageUp: ['U', 0x220], ArrowUp: ['U', 0x220], PageDown: ['D', 0x221], ArrowDown: ['D', 0x221], ArrowLeft: ['L', 0x222], ArrowRight: ['R', 0x223]};
  const stopRep = () => { clearTimeout(rep); rep = 0; repKey = ''; };
  const startRep = (k, f, code) => { stopRep(); repKey = k; const tick = () => { const p = host.pad; if (!open || repKey !== k || (p && p.real && p.held && !p.held(code))) return stopRep(); act(f); rep = setTimeout(tick, 70); }; rep = setTimeout(tick, 380); };
  const back = k => { act(() => kb.back()); if (open) startRep(k, () => kb.back(true), 0x130); };
  const filter = e => { const k = e.key; if (e.type === 'keyup') { if (k === repKey) stopRep(); return false; } if (e.type !== 'keydown') return false; if (e.repeat) return true;
    if (k in DIRS) { const d = DIRS[k][0]; act(() => kb.move(d)); startRep(k, () => kb.move(d), DIRS[k][1]); }
    else if (k === 'Enter') act(kb.press); else if (k === 'Escape') act(kb.done); else if (k === 'Backspace' || k === 'Delete') back(k);   // i18n-ok
    else if (k === 's') act(kb.togglePage); else if (k === 'r') act(kb.toggleCaps); else if (k === 'x') act(kb.left);
    else if (k === 'c' || k === 'Tab') act(kb.toggleShow);   // i18n-ok
    else if (k === ' ') { const p = host.pad, which = w => w === 0x137 ? act(kb.right) : w === 0x139 ? act(kb.toggleScroll) : w === 0x138 ? 0 : back(' ');
      if (!p || !p.live()) which(0x130); else setTimeout(() => { if (open) which(p.recent([0x130, 0x137, 0x138, 0x139], 250)); }, 60); }
    return true; };
  host.keyboard = (o = {}) => new Promise(resolve => { if (open) close(kb.typed);
    open = {...o, resolve}; kb = createKeyboard(o); keyFilters.unshift(filter); sheetWas = lineWas = keyWas = ''; draw(); c.hidden = false; cl.hidden = !PARTS;
    let n = 0; const slide = () => { if (!open) return; n++; place(S.h - H * Math.min(1, n / 6)); if (n < 6) setTimeout(slide, 22); }; place(S.h); slide(); });
  host.keyboardOpen = () => !!open;
  host.keyboardState = () => open && {typed: kb.typed, cur: kb.cur, page: kb.page, caps: kb.caps, row: kb.row, col: kb.col, key: kb.key()[1], hide: kb.hidden(), scroll: kb.scroll};   /* (tests) */
  host.G.ultraKeyboard = host.keyboard;
}
