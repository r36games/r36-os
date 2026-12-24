// A new game is meant to draw its own, and no game in the tree shows how. This is the
// demo game's readouts and menus, drawn the way ultra-run asks of a new game: on 2D canvases marked
// data-ultra-layer, each placed by its inline style (left/right/top/bottom/width in px). The runtime draws every
// visible layer over the 3D picture; a browser shows the very same canvases as ordinary page elements.
// What keeps it cheap on the console:
//  - small layers, not one full-screen one (a layer is sent to the graphics chip again whenever it is drawn on);
//  - a layer is redrawn only when the words on it change (each has a signature string);
//  - the full-screen menu layer exists only while a menu is up, and is hidden with the hidden attribute.

const FONT = '"R36 Sans", Verdana, sans-serif';
const INK = '#fff4e6', DIM = 'rgba(255,244,230,.62)', GOLD = '#ffc24a', PANEL = 'rgba(24,10,34,.55)';

export function makeHud() {
  let u = 1, W = 720, H = 720;
  const layers = {};
  const layer = (name, w, h, where) => {
    const c = document.createElement('canvas');
    c.setAttribute('data-ultra-layer', name);
    c.id = name === 'menu' ? 'shell-menu' : 'layer-' + name;   /* ultra-game.json names #layer-score as the sign that the game is being
                                        played; a menu called shell-menu gets both sticks as its D-pad from the console */
    c.hidden = true;
    document.body.appendChild(c);
    return layers[name] = {c, x: c.getContext('2d'), w, h, where, sig: ''};
  };
  layer('score', 250, 92, s => `left:${s(14)}px;top:${s(14)}px`);
  layer('time', 150, 64, s => `right:${s(14)}px;top:${s(14)}px`);
  layer('boost', 260, 40, s => `bottom:${s(16)}px`);                     /* no left or right: centred */
  layer('toast', 460, 64, s => `top:${s(150)}px`);
  const menu = layer('menu', 720, 720, () => 'left:0px;top:0px');

  // Sizes are written for a 720-high screen and scaled to the real one (the R36S is 640x480, a browser any size).
  function layout(w, h) {
    W = w; H = h; u = Math.min(W, H) / 720;
    const s = n => Math.round(n * u);
    for (const k in layers) {
      const l = layers[k], pw = k === 'menu' ? W : s(l.w), ph = k === 'menu' ? H : s(l.h);
      l.c.width = pw; l.c.height = ph; l.sig = '';
      l.c.setAttribute('style', `position:fixed;${l.where(s)};width:${pw}px` + (k === 'boost' || k === 'toast' ? `;left:${Math.round((W - pw) / 2)}px` : ''));
    }
  }
  const font = (x, px, bold) => { x.font = (bold ? '700 ' : '') + Math.round(px * u) + 'px ' + FONT; };
  const panel = (l) => { const {x, c} = l; x.clearRect(0, 0, c.width, c.height); x.fillStyle = PANEL; x.fillRect(0, 0, c.width, c.height); };
  const show = (l, yes) => { if (l.c.hidden === yes) l.c.hidden = !yes; };

  return {
    layout,
    // the readouts while flying; called every frame, draws only what changed
    flying(score, mult, combo, seconds, boost, boosting, boostKey) {
      let l = layers.score, sig = score + '|' + mult + '|' + combo;
      show(l, true);
      if (sig !== l.sig) {
        l.sig = sig; panel(l); const x = l.x;
        x.textBaseline = 'alphabetic'; x.textAlign = 'left';
        x.fillStyle = DIM; font(x, 13); x.fillText('SCORE', 14 * u, 24 * u);
        x.fillStyle = INK; font(x, 40, true); x.fillText(String(score), 14 * u, 66 * u);
        x.textAlign = 'right'; x.fillStyle = mult > 1 ? GOLD : DIM; font(x, 26, true); x.fillText('x' + mult, 236 * u, 40 * u);
        x.fillStyle = DIM; font(x, 12); x.fillText(combo + ' IN A ROW', 236 * u, 66 * u);
      }
      l = layers.time; const left = Math.max(0, Math.ceil(seconds)); sig = String(left);
      show(l, true);
      if (sig !== l.sig) {
        l.sig = sig; panel(l); const x = l.x;
        x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.fillStyle = left <= 10 ? '#ff7a5c' : INK; font(x, 34, true);
        x.fillText(Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0'), 75 * u, 46 * u);
      }
      l = layers.boost; const pips = Math.round(boost * 4); sig = pips + '|' + (boosting ? 1 : 0);
      show(l, true);
      if (sig !== l.sig) {
        l.sig = sig; const x = l.x; x.clearRect(0, 0, l.c.width, l.c.height);
        for (let i = 0; i < 4; i++) { x.fillStyle = boosting ? '#7ff3ff' : i < pips ? GOLD : 'rgba(255,244,230,.2)'; x.fillRect((8 + i * 62) * u, 8 * u, 56 * u, 9 * u); }
        x.textAlign = 'center'; x.fillStyle = pips >= 4 || boosting ? INK : DIM; font(x, 12, pips >= 4);
        x.fillText(boosting ? 'BOOSTING' : pips >= 4 ? 'BOOST READY: ' + boostKey : 'BOOST', 130 * u, 34 * u);
      }
    },
    // a line of words in the middle for a moment (the game hides it again with toast(''))
    toast(words, colour = GOLD) {
      const l = layers.toast; show(l, !!words);
      if (!words || words === l.sig) return;
      l.sig = words; const x = l.x; x.clearRect(0, 0, l.c.width, l.c.height);
      x.textAlign = 'center'; x.textBaseline = 'middle'; font(x, 34, true);
      x.fillStyle = 'rgba(24,10,34,.5)'; x.fillText(words, l.c.width / 2 + 2 * u, l.c.height / 2 + 2 * u);
      x.fillStyle = colour; x.fillText(words, l.c.width / 2, l.c.height / 2);
    },
    hideFlying() { for (const k of ['score', 'time', 'boost', 'toast']) show(layers[k], false); },
    // a menu: title, a few lines of words, a list of choices with one highlighted
    menu(title, lines, items, pick, hint) {
      const sig = title + '|' + lines.join('|') + '|' + items.join('|') + '|' + pick;
      show(menu, true);
      if (sig === menu.sig) return;
      menu.sig = sig; const x = menu.x;
      x.clearRect(0, 0, W, H);
      const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(20,8,32,.86)'); g.addColorStop(0.55, 'rgba(20,8,32,.5)'); g.addColorStop(1, 'rgba(20,8,32,.86)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      const cx = W / 2, top = H / 2 - 190 * u;
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillStyle = INK; font(x, 66, true); x.fillText(title, cx, top);
      x.fillStyle = GOLD; x.fillRect(cx - 44 * u, top + 48 * u, 88 * u, 4 * u);
      lines.forEach((t, i) => { x.fillStyle = i === 0 ? INK : DIM; font(x, i === 0 ? 24 : 17, i === 0); x.fillText(t, cx, top + (96 + i * 34) * u); });
      const y0 = top + (120 + lines.length * 34) * u;
      items.forEach((t, i) => {
        const y = y0 + i * 62 * u, on = i === pick;
        x.fillStyle = on ? INK : 'rgba(255,244,230,.1)'; x.fillRect(cx - 170 * u, y, 340 * u, 50 * u);
        x.fillStyle = on ? '#241030' : INK; font(x, 21, true); x.fillText(t, cx, y + 26 * u);
      });
      x.fillStyle = DIM; font(x, 21); x.fillText(hint, cx, H - 26 * u);
    },
    // the shared controls picture on the menu layer (pause, Controls)
    picture(title, controls) {
      show(menu, true);
      if (menu.sig === title) return;
      menu.sig = title; menu.x.fillStyle = '#0a0c12'; menu.x.clearRect(0, 0, W, H); menu.x.fillRect(0, 0, W, H);
      controls.draw(menu.x, {W, H, title, top: 14 * u, bottom: H - 14 * u});
    },
    hideMenu() { show(menu, false); },
  };
}
