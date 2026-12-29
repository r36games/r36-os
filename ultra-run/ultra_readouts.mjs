// Checked-against: ultra_menu.mjs (draws a game's HTML menus as button lists; it draws no readouts). A game written
// for a browser writes its readouts (speed, lap, time) into HTML elements, which ultra-run does not lay out. This
// draws the ones the game's ultra-game.json lists, from the very text the game writes, on small layers:
//   "hud": [{"style": "right:12px;bottom:12px", "w": 250, "h": 112, "when": "#hud", "bg": "rgba(6,8,10,.6)", "items": [
//      {"sel": "#kmh", "x": 186, "y": 60, "size": 54, "align": "right", "bold": true, "color": "#f4f1e8"},
//      {"text": "KM/H", "x": 194, "y": 60, "size": 14},
//      {"sel": "#boost", "var": "--boost", "bar": {"w": 62, "h": 6, "max": 1}, "x": 176, "y": 90}]}]
// and shows the page's own 2D canvases (a corner map) as layers:  "layers": {"#map": "right:10px;top:70px;width:150px"}
// Sizes are for a 720-high screen and scale to the real one. A new game should draw its readouts on a layer canvas itself.
import {setInterval} from './ultra_realtime.mjs';
export function mountReadouts(host) {
  const {document, cfg, screen: S} = host, u0 = Math.min(S.w, S.h) / 720, sizes = (cfg.hud || []).flatMap(g => g.items.filter(i => !i.bar).map(i => i.size || 16)),
    // a HUD whose smallest text sits on the 21 px floor at 720 keeps that readable size on a 640 x 480 screen (19 px, 2.1 mm): its boxes shrink to 0.9, not 0.67 (14 Dec 2026)
    u = u0 < 1 && sizes.length && Math.min(...sizes) >= 21 ? Math.max(u0, 19 / 21) : u0, FONT = cfg.font || 'DejaVu Sans, sans-serif';
  const px = st => String(st).replace(/(-?[\d.]+)px/g, (m, n) => Math.round(n * u0) + 'px');
  const groups = (cfg.hud || []).map((g, i) => { const c = document.createElement('canvas'), w = Math.round(g.w * u), h = Math.round(g.h * u); c.setAttribute('data-ultra-layer', 'hud' + i); c.setAttribute('style', px(g.style || '') + ';width:' + w + 'px'); c.width = w; c.height = h; c.hidden = true; document.body.appendChild(c); return {g, c, x: c.getContext('2d'), w, h, sig: null}; });
  // a layer may be {"style": "...", "when": "#screen", "menu": true, "top": true, "size": [w, h]}: shown only while that screen shows, over the menu's list too
  const pageLayers = Object.entries(cfg.layers || {}).map(([sel, o]) => typeof o === 'string' ? {sel, style: px(o), el: null} : {sel, style: px(o.style || ''), when: o.when, menu: !!o.menu, top: !!o.top, size: o.size, el: null});
  const val = it => { if (it.text !== undefined) return it.text; const e = host.el(it.sel); if (!e || e.offsetParent === null) return null; const v = it.var ? e.style.getPropertyValue(it.var) : it.attr ? e.getAttribute(it.attr) : e.textContent; return v == null ? '' : String(v).trim(); };
  const draw = () => { const menuUp = host.menuActive();
    for (const p of pageLayers) { if (!p.el) { p.el = host.el(p.sel); if (p.el) { p.el.setAttribute('data-ultra-layer', p.sel); if (p.top) p.el.setAttribute('data-ultra-top', '1'); if (p.size) { p.el.width = Math.round(p.size[0] * u0); p.el.height = Math.round(p.size[1] * u0); }   /* ("size": [w, h]: the canvas's own pixels, for a game that sizes it from its box on the page) */ p.el.setAttribute('style', p.style); } }
      const hide = (menuUp && !p.menu) || (!!p.when && !host.visible(p.when)); if (p.el && p.el.__ultraHide !== hide) { p.el.__ultraHide = hide; p.el.setAttribute('style', p.style + (!hide ? '' : p.size ? ';left:-10000px' : ';display:none')); } }   /* (a sized layer is hidden off screen, not taken away: the game measures it the moment its screen opens) */
    for (const G of groups) { const {g, c, x} = G, on = !menuUp && (g.when ? host.visible(g.when) : host.playing()); 
      const vals = on ? g.items.map(val) : null, any = on && (!g.hideEmpty || vals.some((v, i) => g.items[i].sel && v)); if (c.hidden === any) c.hidden = !any; if (!any) continue;
      const sig = vals.join('\u0001'); if (sig === G.sig) continue; G.sig = sig;
      x.clearRect(0, 0, G.w, G.h); if (g.bg) { x.fillStyle = g.bg; x.fillRect(0, 0, G.w, G.h); }
      g.items.forEach((it, i) => { const v = vals[i]; if (v == null || (v === '' && !it.bar)) return;
        if (it.bar) { const f = Math.max(0, Math.min(1, (parseFloat(v) || 0) / (it.bar.max || 1))); x.fillStyle = it.bar.back || 'rgba(255,255,255,.14)'; x.fillRect(it.x * u, it.y * u, it.bar.w * u, it.bar.h * u); x.fillStyle = (it.bar.hot && f >= it.bar.hot ? it.bar.hotColor : it.color) || '#e9e4d8'; x.fillRect(it.x * u, it.y * u, it.bar.w * u * f, it.bar.h * u); return; }
        x.font = (it.bold ? '700 ' : '') + Math.round((it.size || 16) * u) + 'px ' + FONT; x.textAlign = it.align || 'left'; x.textBaseline = 'alphabetic'; x.fillStyle = it.color || '#8d949b'; x.fillText((host.oldText || String)(it.upper === false ? v : v.toUpperCase()).slice(0, it.max || 60) + (it.after || ''), it.x * u, it.y * u); }); } };
  setInterval(() => { try { draw(); } catch (e) { host.fault(e); } }, cfg.hudMs || 100).unref();
}
