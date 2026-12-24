// Checked-against: docs/engine-techniques/lightmaps-and-visibility.md; OpenLara src/level.h checkPortal and getVisibleRooms
// (BSD-2-Clause, Copyright (c) 2018 Timur "XProger" Gagiev: the portal's projected screen rectangle narrowed by the
// current one, the widening to the screen edge for corners behind the camera, the 16-deep and per-frame cell limits are
// adapted from it, with attribution; licence in kit/portals/README.md); the PVS bit row test vis[c >> 3] & (1 << (c & 7))
// and "skip when the camera's cell did not change" are the idTech 3 ideas described in that guide (no code taken);
// kit/particles and kit/governor (budget shape), 12 Dec 2026.
// Cells and portals for three.js. Cells are boxes (rooms, corridors, interiors); portals are 4-corner openings joining
// two cells; doors close portals. Each frame: find the camera's cell (last cell and its neighbours first), flood through
// open portals that face the camera, narrowing a screen rectangle at each (empty = stop), up to 16 deep. Cell groups
// and placed objects in unseen cells are hidden (object.visible = false), so three.js draws nothing for them. Each seen
// cell gets its screen rectangle (rects) for an optional gl.scissor. bakePVS() adds a cell-to-cell bit table from
// floods at sample points in 6 directions; update(camera, {pvs: true}) then uses the bit row, open doors and the frustum.
export const PORTALS_BUDGET = Object.freeze({draws: 0, triangles: 0, msPerFrame: 0.03, consoleMs: 0.5, cells: 256, portals: 512, depth: 16, visits: 128})

export function createPortals({cells = [], portals = [], qa = null} = {}) {
  const NC = cells.length, NP = portals.length
  if (NC < 1 || NC > PORTALS_BUDGET.cells) throw new RangeError(`portals: 1 to ${PORTALS_BUDGET.cells} cells`)
  if (NP > PORTALS_BUDGET.portals) throw new RangeError(`portals: at most ${PORTALS_BUDGET.portals} portals`)
  const C = cells.map((c, i) => {
    if (!c.min || !c.max || c.min.some((v, k) => !(v < c.max[k]))) throw new RangeError(`portals: cell ${i} needs min < max`)
    return {i, name: c.name ?? String(i), min: c.min, max: c.max, group: c.group || null, objects: [], ports: [], seen: false, frame: -1,
      rect: new Float32Array([1, 1, -1, -1])}
  })
  const P = portals.map((p, k) => {
    if (!(p.a >= 0 && p.a < NC && p.b >= 0 && p.b < NC && p.a !== p.b)) throw new RangeError(`portals: portal ${k} must join two different cells`)
    if (!Array.isArray(p.verts) || p.verts.length !== 4) throw new RangeError(`portals: portal ${k} needs 4 corners`)
    const v = p.verts, ex = [v[1][0] - v[0][0], v[1][1] - v[0][1], v[1][2] - v[0][2]], ey = [v[3][0] - v[0][0], v[3][1] - v[0][1], v[3][2] - v[0][2]]
    let n = [ex[1] * ey[2] - ex[2] * ey[1], ex[2] * ey[0] - ex[0] * ey[2], ex[0] * ey[1] - ex[1] * ey[0]]; const l = Math.hypot(...n) || 1; n = n.map(x => x / l)
    const d = n[0] * v[0][0] + n[1] * v[0][1] + n[2] * v[0][2]
    const ca = C[p.a], cen = [0, 1, 2].map(k => (ca.min[k] + ca.max[k]) / 2), sa = n[0] * cen[0] + n[1] * cen[1] + n[2] * cen[2] - d
    const P_ = {k, a: p.a, b: p.b, verts: v.map(q => q.slice()), n, d, sideA: sa >= 0 ? 1 : -1, open: p.open !== false,
      lo: [0, 1, 2].map(k => Math.min(...v.map(q => q[k]))), hi: [0, 1, 2].map(k => Math.max(...v.map(q => q[k])))}
    C[p.a].ports.push(P_); C[p.b].ports.push(P_); return P_
  })
  const m = new Float64Array(16)                         // view-projection, column-major like three.js
  const ex = new Float64Array(3)                         // eye
  const path = new Int32Array(PORTALS_BUDGET.depth + 1)
  const pr = new Float64Array(16)                        // projected corners x, y, w per corner
  const dyn = []                                         // placed objects {obj, cell}
  const okBuf = new Uint8Array(NC), qBuf = new Int32Array(NC)
  let frame = 0, camCell = -1, visits = 0, seenCount = 0, pvs = null, rowBytes = Math.ceil(NC / 8)
  const t = {frames: 0, costMs: 0, costMax: 0, seenMax: 0, visitsMax: 0}
  const now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now()

  const inside = (c, x, y, z, e = 0) => x >= c.min[0] - e && x <= c.max[0] + e && y >= c.min[1] - e && y <= c.max[1] + e && z >= c.min[2] - e && z <= c.max[2] + e
  function cellAt(x, y, z, hint = camCell) {
    if (hint >= 0) {
      const h = C[hint]; if (inside(h, x, y, z)) return hint
      for (const p of h.ports) { const o = p.a === hint ? p.b : p.a; if (inside(C[o], x, y, z)) return o }
    }
    let best = -1, bd = 1e30
    for (const c of C) {
      if (inside(c, x, y, z)) return c.i
      const dx = Math.max(c.min[0] - x, 0, x - c.max[0]), dy = Math.max(c.min[1] - y, 0, y - c.max[1]), dz = Math.max(c.min[2] - z, 0, z - c.max[2]), d = dx * dx + dy * dy + dz * dz
      if (d < bd) { bd = d; best = c.i }
    }
    return best                                         // outside every cell: the nearest (a camera clipping a wall)
  }
  function setView(vp, eye) { for (let i = 0; i < 16; i++) m[i] = vp[i]; ex[0] = eye.x; ex[1] = eye.y; ex[2] = eye.z }
  // the portal's screen rectangle inside rect r; false when empty (OpenLara's checkPortal, in our own code)
  function portalRect(p, r, out) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, behind = 0
    for (let i = 0; i < 4; i++) {
      const v = p.verts[i], X = m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], Y = m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], W = m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15]
      pr[i * 3] = X; pr[i * 3 + 1] = Y; pr[i * 3 + 2] = W
      if (W > 1e-5) { const sx = X / W, sy = Y / W; if (sx < x0) x0 = sx; if (sx > x1) x1 = sx; if (sy < y0) y0 = sy; if (sy > y1) y1 = sy } else behind++
    }
    if (behind === 4) return false
    if (behind) for (let i = 0; i < 4; i++) {          // an edge crossing the camera plane: widen to the screen edge its way
      const j = (i + 1) & 3, wa = pr[i * 3 + 2] > 1e-5, wb = pr[j * 3 + 2] > 1e-5
      if (wa === wb) continue
      const ax = pr[i * 3], bx = pr[j * 3], ay = pr[i * 3 + 1], by = pr[j * 3 + 1]
      if (ax < 0 && bx < 0) x0 = -1; else if (ax > 0 && bx > 0) x1 = 1; else { x0 = -1; x1 = 1 }
      if (ay < 0 && by < 0) y0 = -1; else if (ay > 0 && by > 0) y1 = 1; else { y0 = -1; y1 = 1 }
    }
    if (x0 > r[2] || y0 > r[3] || x1 < r[0] || y1 < r[1]) return false
    out[0] = Math.max(x0, r[0]); out[1] = Math.max(y0, r[1]); out[2] = Math.min(x1, r[2]); out[3] = Math.min(y1, r[3])
    return out[0] < out[2] && out[1] < out[3]
  }
  const rects = Array.from({length: PORTALS_BUDGET.depth + 2}, () => new Float64Array(4))
  function mark(ci, r) {
    const c = C[ci]
    if (c.frame !== frame) { c.frame = frame; c.seen = true; seenCount++; c.rect[0] = r[0]; c.rect[1] = r[1]; c.rect[2] = r[2]; c.rect[3] = r[3] }
    else { if (r[0] < c.rect[0]) c.rect[0] = r[0]; if (r[1] < c.rect[1]) c.rect[1] = r[1]; if (r[2] > c.rect[2]) c.rect[2] = r[2]; if (r[3] > c.rect[3]) c.rect[3] = r[3] }
  }
  function flood(ci, depth, from, onlyOpen) {
    if (++visits > PORTALS_BUDGET.visits || depth > PORTALS_BUDGET.depth) return
    const r = rects[depth]; mark(ci, r)
    for (const p of C[ci].ports) {
      if (p.k === from || (onlyOpen && !p.open)) continue
      let onPath = false; for (let i = 0; i < depth; i++) if (path[i] === p.k) { onPath = true; break }
      if (onPath) continue
      const to = p.a === ci ? p.b : p.a, side = (p.n[0] * ex[0] + p.n[1] * ex[1] + p.n[2] * ex[2] - p.d) * (p.a === ci ? p.sideA : -p.sideA)
      if (side < 0) continue                            // faces away: the eye is not on this cell's side
      const nr = rects[depth + 1]
      const close = side < 0.05 && ex[0] >= p.lo[0] - 0.05 && ex[0] <= p.hi[0] + 0.05 && ex[1] >= p.lo[1] - 0.05 && ex[1] <= p.hi[1] + 0.05 && ex[2] >= p.lo[2] - 0.05 && ex[2] <= p.hi[2] + 0.05
      if (close) { nr[0] = r[0]; nr[1] = r[1]; nr[2] = r[2]; nr[3] = r[3] }   // standing in the doorway: pass straight through
      else if (!portalRect(p, r, nr)) continue
      path[depth] = p.k
      flood(to, depth + 1, p.k, onlyOpen)
    }
  }
  function begin() { frame++; visits = 0; seenCount = 0; for (const c of C) c.seen = false }
  function floodFrom(ci) { const r = rects[0]; r[0] = -1; r[1] = -1; r[2] = 1; r[3] = 1; flood(ci, 0, -1, true) }
  // cell box against the frustum, in clip space: out when all 8 corners are past one plane
  function boxInView(c) {
    let o0 = 0, o1 = 0, o2 = 0, o3 = 0, o4 = 0, o5 = 0
    for (let k = 0; k < 8; k++) {
      const x = k & 1 ? c.max[0] : c.min[0], y = k & 2 ? c.max[1] : c.min[1], z = k & 4 ? c.max[2] : c.min[2]
      const X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], Z = m[2] * x + m[6] * y + m[10] * z + m[14], W = m[3] * x + m[7] * y + m[11] * z + m[15]
      if (X < -W) o0++; if (X > W) o1++; if (Y < -W) o2++; if (Y > W) o3++; if (Z < -W) o4++; if (Z > W) o5++
    }
    return o0 < 8 && o1 < 8 && o2 < 8 && o3 < 8 && o4 < 8 && o5 < 8
  }
  function apply() {
    for (const c of C) { if (c.group) c.group.visible = c.seen; for (const o of c.objects) o.visible = c.seen; if (!c.seen) { c.rect[0] = c.rect[1] = 1; c.rect[2] = c.rect[3] = -1 } }
    for (const d of dyn) { const p = d.obj.position; d.cell = cellAt(p.x, p.y, p.z, d.cell); d.obj.visible = d.cell >= 0 && C[d.cell].seen }
  }

  const s = {
    cells: C, portals: P,
    get cameraCell() { return camCell }, get seen() { return seenCount }, get pvs() { return pvs },
    cellAt: (x, y, z) => cellAt(x, y, z, -1),
    /** open or close a door (a portal), by index */
    setOpen(k, open) { if (!P[k]) throw new RangeError(`portals: no portal ${k}`); P[k].open = !!open; if (qa) qa.event('kit.portals.door', {portal: k, open: !!open}) },
    /** add a static object to a cell (its visibility follows the cell); a cell's group is set at creation */
    add(ci, obj) { if (!C[ci]) throw new RangeError(`portals: no cell ${ci}`); C[ci].objects.push(obj); return obj },
    /** a moving object: its cell is found from its position each update */
    place(obj) { const p = obj.position, d = {obj, cell: cellAt(p.x, p.y, p.z, -1)}; dyn.push(d); return d },
    /** once a frame, after the camera moved. {pvs: true} uses the baked table instead of the flood */
    update(camera, {pvs: usePvs = false} = {}) {
      const c0 = now(); t.frames++
      camera.updateMatrixWorld()
      const e = camera.projectionMatrix.elements, w = camera.matrixWorldInverse.elements
      // m = P * Vinv (column-major), no allocation
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) m[c * 4 + r] = e[r] * w[c * 4] + e[4 + r] * w[c * 4 + 1] + e[8 + r] * w[c * 4 + 2] + e[12 + r] * w[c * 4 + 3]
      const cp = camera.matrixWorld.elements; ex[0] = cp[12]; ex[1] = cp[13]; ex[2] = cp[14]
      camCell = cellAt(ex[0], ex[1], ex[2], camCell)
      begin()
      if (usePvs && pvs) {
        // PVS row, then reachability through open doors among those cells, then the frustum (no screen rectangles)
        const row = camCell * rowBytes; okBuf.fill(0); okBuf[camCell] = 1; let qn = 0; qBuf[qn++] = camCell
        while (qn) { const ci = qBuf[--qn]; for (const p of C[ci].ports) { if (!p.open) continue; const o = p.a === ci ? p.b : p.a; if (!okBuf[o] && (pvs[row + (o >> 3)] & (1 << (o & 7)))) { okBuf[o] = 1; qBuf[qn++] = o } } }
        const ok = okBuf
        const full = rects[0]; full[0] = full[1] = -1; full[2] = full[3] = 1
        for (const c of C) if (ok[c.i] && (c.i === camCell || boxInView(c))) mark(c.i, full)
      } else floodFrom(camCell)
      apply()
      if (seenCount > t.seenMax) t.seenMax = seenCount; if (visits > t.visitsMax) t.visitsMax = visits
      const c = now() - c0; t.costMs += c; if (c > t.costMax) t.costMax = c
      return seenCount
    },
    /** cells-squared bit table: for every cell, the union of floods from samples^2 points at mid height in 6 directions,
     *  all doors open. Conservative for those samples; build-time work (about cells x samples^2 x 6 floods). */
    bakePVS({samples = 3, height = null} = {}) {
      rowBytes = Math.ceil(NC / 8); pvs = new Uint8Array(NC * rowBytes)
      const dirs = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]]
      const save = Float64Array.from(m), saveE = Float64Array.from(ex), saveOpen = P.map(p => p.open); for (const p of P) p.open = true
      for (const c of C) {
        for (let a = 0; a < samples; a++) for (let b = 0; b < samples; b++) {
          const px = c.min[0] + (a + 0.5) / samples * (c.max[0] - c.min[0]), pz = c.min[2] + (b + 0.5) / samples * (c.max[2] - c.min[2])
          const py = height ?? (c.min[1] + Math.min(1.6, (c.max[1] - c.min[1]) / 2))
          for (const dv of dirs) {
            lookMatrix(m, px, py, pz, dv); ex[0] = px; ex[1] = py; ex[2] = pz
            begin(); floodFrom(c.i)
            for (const o of C) if (o.seen) pvs[c.i * rowBytes + (o.i >> 3)] |= 1 << (o.i & 7)
          }
        }
        pvs[c.i * rowBytes + (c.i >> 3)] |= 1 << (c.i & 7)
      }
      m.set(save); ex.set(saveE); P.forEach((p, k) => { p.open = saveOpen[k] }); for (const c of C) c.seen = false
      if (qa) qa.event('kit.portals.pvs', {cells: NC, bytes: pvs.length})
      return pvs
    },
    /** can cell a possibly see cell b (needs bakePVS) */
    potentiallyVisible(a, b) { return !pvs || !!(pvs[a * rowBytes + (b >> 3)] & (1 << (b & 7))) },
    /** the scissor box in pixels for a seen cell: [x, y, w, h] (WebGL's origin is the bottom left) */
    scissor(ci, width, height, out = [0, 0, 0, 0]) {
      const r = C[ci].rect; out[0] = Math.floor((r[0] + 1) / 2 * width); out[1] = Math.floor((r[1] + 1) / 2 * height)
      out[2] = Math.max(0, Math.ceil((r[2] + 1) / 2 * width) - out[0]); out[3] = Math.max(0, Math.ceil((r[3] + 1) / 2 * height) - out[1]); return out
    },
    timing() {
      return {module: 'portals', frames: t.frames, cells: NC, portals: NP, seen: seenCount, seenMax: t.seenMax, visitsMax: t.visitsMax, pvsBytes: pvs ? pvs.length : 0,
        draws: 0, triangles: 0, msPerFrame: t.frames ? +(t.costMs / t.frames).toFixed(4) : 0, msMax: +t.costMax.toFixed(3), budgetMs: PORTALS_BUDGET.msPerFrame}
    },
    checkBudget() {
      const r = s.timing()
      if (r.frames >= 600 && r.msPerFrame > PORTALS_BUDGET.msPerFrame) throw new RangeError(`portals cost ${r.msPerFrame} ms a frame, budget ${PORTALS_BUDGET.msPerFrame}`)
      return r
    },
  }
  if (qa) qa.event('kit.portals', {cells: NC, portals: NP})
  return s
}

// a 90-degree square view from (x, y, z) along d, as a column-major view-projection into m (for bakePVS)
function lookMatrix(m, x, y, z, d) {
  const f = d, up = Math.abs(f[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0]
  let r = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]]; const rl = Math.hypot(...r); r = r.map(v => v / rl)
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]
  // view rows: r, u, -f ; projection: fov 90, aspect 1, near 0.05, far 1000
  const n = 0.05, fa = 1000, A = -(fa + n) / (fa - n), B = -2 * fa * n / (fa - n)
  const V = [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0,
    -(r[0] * x + r[1] * y + r[2] * z), -(u[0] * x + u[1] * y + u[2] * z), f[0] * x + f[1] * y + f[2] * z, 1]
  // P = diag(1, 1, A, 0) with P[11] = -1, P[14] = B; m = P * V
  for (let c = 0; c < 4; c++) {
    m[c * 4] = V[c * 4]; m[c * 4 + 1] = V[c * 4 + 1]
    m[c * 4 + 2] = A * V[c * 4 + 2] + B * V[c * 4 + 3]; m[c * 4 + 3] = -V[c * 4 + 2]
  }
}
