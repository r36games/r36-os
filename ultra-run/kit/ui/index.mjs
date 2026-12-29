// Checked-against: kit/shell/ultra-shell.mjs minTextPx (2.1 mm: 21 px at 720 x 720 over 71.8 mm, 19 px at 640 x 480 over
// 71.1 mm), ultra-run.mjs layers (2D canvases marked data-ultra-layer are drawn over the picture, one quad each, sent to the
// chip again only when drawn), kit/hud-cache README (six quads, twelve triangles) and factory/qa/uqa.mjs (UI rects), 12 Dec 2026.
// In-game UI on one 2D layer: speedo, minimap, objective markers and dialogue. Every widget draws only when what it
// shows changes (a signature per widget; the speedo needle at most 15 times a second), and every font goes through
// px(mm) so no text is under 2.1 mm on either screen. Sizes are in mm, so a 4" 720 x 720 and a 640 x 480 look the same.
// THE CONSOLE'S COLOURS, one place (15 Dec: purple is the theme, yellow the highlight, the sunset only lightly). Values are
// r36sgames.com/assets/tokens.json; Settings, the overlay, the home menu and Studio read them from here (window.ultraTheme in games).
// (16 Dec: the release 15-3 look everywhere: the home menu's near-black and soft cards; purple, magenta and orange stay accents only)
export const THEME = Object.freeze({ink: '#0c0d12', surface: '#14161e', card: '#1d2029', raised: '#282a34', text: '#f3f1ec', muted: '#a9adb8',
  dim: '#6d717c', gold: '#ffce41', line: 'rgba(255,255,255,.08)', lav: '#b9a2ff', violet: '#7b5cff', magenta: '#e0559b', orange: '#ff9a5a', bad: '#ff5a6a', good: '#4be38a',
  buttonText: '#101116', sheet: 'rgba(20,22,30,.96)', sunset: ['#7b5cff', '#e0559b', '#ff9a5a']})
/** a thin sunset line (the light touch of the gradient): under a title, at the top of a card */
export function sunsetLine(x, X, Y, W, H) { const g = x.createLinearGradient(X, 0, X + W, 0); THEME.sunset.forEach((c, i) => g.addColorStop(i / (THEME.sunset.length - 1), c)); x.fillStyle = g; x.fillRect(X, Y, W, H) }
export const UI_BUDGET = Object.freeze({draws: 1, triangles: 2, msPerFrame: 0.02, consoleMs: 0.4, redrawsPerSecond: 20, minTextMm: 2.1})
export const SCREENS = Object.freeze({ultra: {w: 720, h: 720, mmWide: 71.8}, r36s: {w: 640, h: 480, mmWide: 71.1}})

/** px per mm for a screen of w x h (the console's screens are measured; anything else is taken as the Ultra's density) */
export function pxPerMm(w, h) { return w <= 640 && h <= 480 ? 640 / 71.1 : Math.min(w, h) / 71.8 }
/** the smallest text size on this screen, in px: 21 at 720 x 720, 19 at 640 x 480 */
export function minTextPx(w, h) { return Math.round(UI_BUDGET.minTextMm * pxPerMm(w, h)) }

export function createUI({canvas, width, height, font = '"DejaVu Sans", Verdana, sans-serif', qa = null} = {}) {   // i18n-ok
  if (!canvas || typeof canvas.getContext !== 'function') throw new RangeError('createUI needs a 2D canvas (marked data-ultra-layer)')
  const x = canvas.getContext('2d')
  let W = 0, H = 0, mm = 1, minPx = 21
  let lastDraw = -1e9
  const widgets = [], now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now()
  const t = {frames: 0, draws: 0, costMs: 0, costMax: 0, secondDraws: 0, secondAt: 0, peakPerSecond: 0}
  /** a font of `size` mm; throws when that is under 2.1 mm on this screen */
  function px(sizeMm, weight = 700) {
    const k = +(globalThis.ultraSettings?.get?.('access.text')) || 100, p = Math.round(sizeMm * mm * (k >= 150 ? 1.5 : k >= 125 ? 1.25 : 1))
    if (p < minPx) throw new RangeError(`ui text ${sizeMm} mm is ${p} px, under ${UI_BUDGET.minTextMm} mm (${minPx} px) on ${W}x${H}`)
    return weight + ' ' + p + 'px ' + font
  }
  function box(rx, ry, rw, rh, a = 0.62) { x.fillStyle = `rgba(12,13,18,${a})`; x.fillRect(rx, ry, rw, rh) }
  function text(s, tx, ty, sizeMm, color = '#f3f1ec', align = 'left') { x.font = px(sizeMm); x.fillStyle = color; x.textAlign = align; x.textBaseline = 'middle'; x.fillText(s, tx, ty) }
  // every widget: an area in mm from a corner, a signature and a draw; redrawn when its signature changes
  function widget(name, area, sig, draw) { const w = {name, area, rect: [0, 0, 0, 0], sig: null, want: sig, draw, shown: true, at: 0, every: 0}; widgets.push(w); place(w); return w }
  function place(w) { const [ax, ay, aw, ah] = w.area; const rw = aw * mm, rh = ah * mm; w.rect = [ax < 0 ? W + ax * mm - rw : ax * mm, ay < 0 ? H + ay * mm - rh : ay * mm, rw, rh] }
  const ui = {
    get mm() { return mm }, get minTextPx() { return minPx }, px, text, box, ctx: x,
    resize(w = width, h = height) {
      W = canvas.width = w; H = canvas.height = h; mm = pxPerMm(w, h); minPx = minTextPx(w, h)
      for (const wd of widgets) { place(wd); wd.sig = null }
      if (qa) qa.event('kit.ui.resize', {w, h, minPx})
    },
    /** speedo: dial and number, bottom right; needle redrawn at most 15 times a second */
    speedo({unit = 'KM/H', max = 240, size = 26} = {}) {
      let v = 0, gear = ''
      const wd = widget('speedo', [-3, -3, size, size], () => Math.round(v) + '|' + gear, () => {
        const [rx, ry, rw] = wd.rect, cx = rx + rw / 2, cy = ry + rw / 2, r = rw / 2
        x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fillStyle = 'rgba(12,13,18,.62)'; x.fill()
        x.lineWidth = Math.max(2, mm * 0.6); x.strokeStyle = '#f3f1ec'; x.beginPath(); x.arc(cx, cy, r * 0.86, Math.PI * 0.75, Math.PI * 2.25); x.stroke()
        const a = Math.PI * 0.75 + Math.min(1, v / max) * Math.PI * 1.5
        x.strokeStyle = '#ff5a3c'; x.lineWidth = Math.max(3, mm * 0.8); x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8); x.stroke()
        text(String(Math.round(v)), cx, cy + r * 0.38, Math.max(4, size * 0.2)); text(unit + (gear ? '  ' + gear : ''), cx, cy + r * 0.72, UI_BUDGET.minTextMm + 0.1, '#c9d2e0', 'center')
      })
      wd.every = 1000 / 15
      return {set(speed, g = '') { v = speed; gear = String(g) }, widget: wd}
    },
    /** minimap: the path drawn once into its own canvas, then dots; north up or heading up */
    minimap({path, size = 24, makeCanvas, closed = true} = {}) {
      if (!Array.isArray(path) || path.length < 2 || typeof makeCanvas !== 'function') throw new RangeError('minimap needs path [[x, z], ...] and makeCanvas(w, h)')
      let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9
      for (const [px_, pz] of path) { minX = Math.min(minX, px_); maxX = Math.max(maxX, px_); minZ = Math.min(minZ, pz); maxZ = Math.max(maxZ, pz) }
      const span = Math.max(maxX - minX, maxZ - minZ) || 1, dots = []
      let base = null, baseFor = 0
      const wd = widget('minimap', [3, -3, size, size], () => dots.map(d => Math.round(d.x / span * 60) + ',' + Math.round(d.z / span * 60)).join(';'), () => {
        const [rx, ry, rw] = wd.rect, pad = rw * 0.08, k = (rw - 2 * pad) / span
        if (!base || baseFor !== rw) {
          base = makeCanvas(Math.ceil(rw), Math.ceil(rw)); baseFor = rw; const b = base.getContext('2d')
          b.fillStyle = 'rgba(12,13,18,.62)'; b.fillRect(0, 0, rw, rw); b.strokeStyle = '#d8dde8'; b.lineWidth = Math.max(2, mm * 0.7); b.beginPath()
          path.forEach(([a, c], i) => { const X = pad + (a - minX) * k, Y = pad + (c - minZ) * k; i ? b.lineTo(X, Y) : b.moveTo(X, Y) }); if (closed) b.closePath(); b.stroke()
        }
        x.drawImage(base, rx, ry)
        for (const d of dots) { x.fillStyle = d.color; x.beginPath(); x.arc(rx + pad + (d.x - minX) * k, ry + pad + (d.z - minZ) * k, Math.max(3, mm * (d.big ? 1.3 : 0.9)), 0, Math.PI * 2); x.fill() }
      })
      return {dot(i, px_, pz, color = '#ffce41', big = false) { const d = dots[i] || (dots[i] = {}); d.x = px_; d.z = pz; d.color = color; d.big = big }, widget: wd}
    },
    /** objective markers: a world point projected by the game (sx, sy in px, behind true when behind the camera);
     *  on screen a ring and the distance, off screen an arrow on the edge pointing at it */
    markers({max = 4} = {}) {
      if (max < 1 || max > 8) throw new RangeError('markers: 1 to 8')
      const list = []
      const wd = widget('markers', [0, 0, 0, 0], () => list.map(m => m.on ? Math.round(m.sx / 4) + ',' + Math.round(m.sy / 4) + ',' + Math.round(m.dist / 5) + ',' + (m.behind ? 1 : 0) : '').join(';'), () => {
        for (const m of list) {
          if (!m.on) continue
          const edge = mm * 6; let sx = m.sx, sy = m.sy, off = m.behind || sx < edge || sy < edge || sx > W - edge || sy > H - edge
          if (m.behind) { sx = W - sx; sy = H - edge }
          if (off) {
            const cx = W / 2, cy = H / 2, dx = sx - cx, dy = sy - cy, s = Math.min((W / 2 - edge) / Math.abs(dx || 1e-3), (H / 2 - edge) / Math.abs(dy || 1e-3))
            const ex = cx + dx * s, ey = cy + dy * s, a = Math.atan2(dy, dx), L = mm * 4
            x.fillStyle = m.color; x.beginPath(); x.moveTo(ex + Math.cos(a) * L, ey + Math.sin(a) * L); x.lineTo(ex + Math.cos(a + 2.5) * L, ey + Math.sin(a + 2.5) * L); x.lineTo(ex + Math.cos(a - 2.5) * L, ey + Math.sin(a - 2.5) * L); x.fill()
            text(Math.round(m.dist) + ' m', ex - Math.cos(a) * L * 1.6, ey - Math.sin(a) * L * 1.6, UI_BUDGET.minTextMm + 0.1, m.color, 'center')
          } else {
            x.strokeStyle = m.color; x.lineWidth = Math.max(3, mm * 0.7); x.beginPath(); x.arc(sx, sy, mm * 3, 0, Math.PI * 2); x.stroke()
            text(Math.round(m.dist) + ' m', sx, sy - mm * 5.5, UI_BUDGET.minTextMm + 0.1, m.color, 'center')
          }
        }
      })
      wd.full = true
      return {set(i, sx, sy, dist, behind = false, color = '#ffce41') { if (i >= max) throw new RangeError('marker index over max'); const m = list[i] || (list[i] = {}); m.on = true; m.sx = sx; m.sy = sy; m.dist = dist; m.behind = behind; m.color = color },
        clear(i) { if (list[i]) list[i].on = false }, widget: wd}
    },
    /** dialogue: a speaker and lines, typed out at `cps`, wrapped to the box; next() shows the rest or moves on */
    dialogue({cps = 40, sizeMm = 3.2} = {}) {
      if (sizeMm < UI_BUDGET.minTextMm) throw new RangeError(`dialogue text ${sizeMm} mm, under ${UI_BUDGET.minTextMm} mm`)
      let who = '', lines = [], at = 0, shown = 0, open = false
      const wd = widget('dialogue', [3, -3, 0, 30], () => open ? who + '|' + at + '|' + Math.floor(shown) : '', () => {
        if (!open) return
        const rx = 3 * mm, rw = W - 6 * mm, rh = wd.rect[3], ry = H - 3 * mm - rh, pad = mm * 2.5
        box(rx, ry, rw, rh, 0.78); text(who, rx + pad, ry + pad + sizeMm * mm * 0.5, sizeMm, '#ffce41')
        x.font = px(sizeMm, 500); const words = lines[at].slice(0, Math.floor(shown)).split(' '); let line = '', ly = ry + pad + sizeMm * mm * 1.9
        for (const w of words) { const tryL = line ? line + ' ' + w : w; if (x.measureText(tryL).width > rw - 2 * pad && line) { text(line, rx + pad, ly, sizeMm, '#f3f1ec'); ly += sizeMm * mm * 1.35; line = w } else line = tryL }
        if (line) text(line, rx + pad, ly, sizeMm, '#f3f1ec')
        if (shown >= lines[at].length) text(((globalThis.__r36hand || {}).face || String)('A') + '  >', rx + rw - pad, ry + rh - pad, UI_BUDGET.minTextMm + 0.2, '#c9d2e0', 'right')
      })
      wd.area = [3, -3, 0, 30]; wd.dlg = true
      return {
        say(name, text_) { who = name; lines = [].concat(text_); at = 0; shown = 0; open = true; if (qa) qa.event('kit.ui.dialogue', {who: name, lines: lines.length}) },
        next() { if (!open) return false; if (shown < lines[at].length) { shown = lines[at].length; return true } if (at + 1 < lines.length) { at++; shown = 0; return true } open = false; return false },
        update(dt) { if (open && shown < lines[at].length) shown = Math.min(lines[at].length, shown + cps * dt) },
        get open() { return open }, widget: wd,
      }
    },
    /** per frame: redraws only the widgets whose signature changed (the whole layer, once, when any did) */
    update() {
      const c0 = now(); t.frames++
      if (c0 - lastDraw < 1000 / UI_BUDGET.redrawsPerSecond - 1) { const c = now() - c0; t.costMs += c; return false }   /* at most 20 layer uploads a second */
      let dirty = false
      for (const w of widgets) { if (w.every && c0 - w.at < w.every) continue; const s = w.want(); if (s !== w.sig) { w.next = s; dirty = true } }
      if (dirty) {
        x.clearRect(0, 0, W, H)
        for (const w of widgets) { if (w.dlg) { w.rect = [3 * mm, H - 33 * mm, W - 6 * mm, 30 * mm] } if (w.next !== undefined) { w.sig = w.next; w.next = undefined; w.at = c0 } w.draw() }
        t.draws++; t.secondDraws++; lastDraw = c0
      }
      if (c0 - t.secondAt >= 1000) { if (t.secondDraws > t.peakPerSecond) t.peakPerSecond = t.secondDraws; t.secondDraws = 0; t.secondAt = c0 }
      const c = now() - c0; t.costMs += c; if (c > t.costMax) t.costMax = c
      return dirty
    },
    /** UI rects for behaviour QA (overlap, off screen) */
    rects() { return widgets.filter(w => !w.full).map(w => ({name: w.name, r: w.rect.map(Math.round)})) },
    timing() { return {module: 'ui', frames: t.frames, redraws: t.draws, redrawsPeakPerSecond: t.peakPerSecond, minTextPx: minPx, screen: W + 'x' + H,
      msPerFrame: t.frames ? +(t.costMs / t.frames).toFixed(4) : 0, msMax: +t.costMax.toFixed(3), budgetMs: UI_BUDGET.msPerFrame} },
    checkBudget() {
      const r = ui.timing()
      if (r.frames >= 600 && r.msPerFrame > UI_BUDGET.msPerFrame) throw new RangeError(`ui costs ${r.msPerFrame} ms a frame, budget ${UI_BUDGET.msPerFrame}`)
      if (r.redrawsPeakPerSecond > UI_BUDGET.redrawsPerSecond) throw new RangeError(`ui redrew ${r.redrawsPeakPerSecond} times in a second, budget ${UI_BUDGET.redrawsPerSecond}`)
      return r
    },
  }
  ui.resize(width || canvas.width || 720, height || canvas.height || 720)
  return ui
}
