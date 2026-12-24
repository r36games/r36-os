// Checked-against: references/behaviour-qa.md (vehicle stuck under 0.5 m/s for 4 s while wanting to move, NPC stuck
// under 0.1 m in 3 s, crowd overlap, wall-hugging; uqa.track(id, kind, () => state) with p, v, yaw, want), the feel bible
// (traffic keeps lanes, yields, is never stuck; crowds part), kit/track README (road as a centre line with width) and
// factory/qa/uqa.mjs, 12 Dec 2026.
// Simple AI for any engine, no allocation per frame:
//   createPath(points, {closed, speeds}) a polyline with arc length, nearest point and look-ahead;
//   createDrivers(path, {...}) traffic and opponents on it: lane offset, pure-pursuit steer, speed from the path and the
//     curvature ahead, gap keeping behind the car in front (IDM), rubber band for opponents, unstick by reversing;
//   createPeople({...}) walkers between waypoints with separation, plus chase(target) and flee(threat) with arrival.
// Each agent gives uqaState() so behaviour QA's stuck, overlap and moonwalk detectors read it.
export const AI_BUDGET = Object.freeze({draws: 0, triangles: 0, agents: 96, msPerFrame: 0.05, consoleMs: 1.0})
const TAU = Math.PI * 2

export function createPath(points, {closed = true, speeds = null} = {}) {
  if (!Array.isArray(points) || points.length < 2) throw new RangeError('path: at least 2 points [[x, z], ...]')
  const n = points.length, X = new Float64Array(n), Z = new Float64Array(n), S = new Float64Array(n + 1), V = new Float32Array(n)
  for (let i = 0; i < n; i++) { X[i] = points[i][0]; Z[i] = points[i][1]; V[i] = speeds ? speeds[i] : 30 }
  const segs = closed ? n : n - 1
  for (let i = 0; i < segs; i++) { const j = (i + 1) % n; S[i + 1] = S[i] + Math.hypot(X[j] - X[i], Z[j] - Z[i]) }
  const length = S[segs], out = {x: 0, z: 0, hx: 0, hz: 0, speed: 0}, BA = {x: 0, z: 0, hx: 0, hz: 0, speed: 0}, BB = {x: 0, z: 0, hx: 0, hz: 0, speed: 0}
  const wrap = s => closed ? ((s % length) + length) % length : Math.max(0, Math.min(length, s))
  function seg(s) { let lo = 0, hi = segs - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (S[m] <= s) lo = m; else hi = m - 1 } return lo }
  const p = {
    closed, length, count: n, X, Z,
    /** point at arc length s: out.x, out.z, heading hx, hz (unit), the path's speed there */
    at(s, o = out) {
      s = wrap(s); const i = seg(s), j = (i + 1) % n, L = S[i + 1] - S[i] || 1, f = (s - S[i]) / L
      o.hx = (X[j] - X[i]) / L; o.hz = (Z[j] - Z[i]) / L; o.x = X[i] + (X[j] - X[i]) * f; o.z = Z[i] + (Z[j] - Z[i]) * f; o.speed = V[i] + (V[j] - V[i]) * f
      return o
    },
    /** nearest arc length to (x, z); hint: the last answer, searched +-window metres (cheap per frame) */
    nearest(x, z, hint = -1, window = 40) {
      let best = 0, bd = 1e18, i0 = 0, i1 = segs - 1
      if (hint >= 0) { const k = seg(wrap(hint)); const span = Math.max(2, Math.ceil(window / Math.max(1, length / segs))); i0 = k - span; i1 = k + span }
      for (let ii = i0; ii <= i1; ii++) {
        const i = closed ? ((ii % segs) + segs) % segs : Math.max(0, Math.min(segs - 1, ii)), j = (i + 1) % n
        const dx = X[j] - X[i], dz = Z[j] - Z[i], L2 = dx * dx + dz * dz || 1
        let u = ((x - X[i]) * dx + (z - Z[i]) * dz) / L2; u = u < 0 ? 0 : u > 1 ? 1 : u
        const ex = X[i] + dx * u - x, ez = Z[i] + dz * u - z, d = ex * ex + ez * ez
        if (d < bd) { bd = d; best = S[i] + u * (S[i + 1] - S[i]) }
      }
      return best
    },
    /** heading change (radians) over the next `ahead` metres: how hard the bend is */
    bend(s, ahead) { const a = p.at(s, BA), b = p.at(s + ahead, BB); let d = Math.atan2(b.hx, b.hz) - Math.atan2(a.hx, a.hz); while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return Math.abs(d) },
    wrap,
  }
  return p
}

/** Cars on a path. Each driver: {x, z, yaw, speed, s, lane, want}. step(dt) moves them kinematically, or call
 *  control(i) to get {steer, throttle, brake} for a physics car (kit/vehicle) and give its pose back with sync(i, x, z, yaw, speed). */
export function createDrivers(path, {count = 8, lanes = [0], laneWidth = 3.5, gap = 8, headway = 1.2, accel = 4, decel = 8, lateralG = 6,
  topSpeed = 40, spread = true, kind = 'traffic', rubber = 0, qa = null} = {}) {
  if (!Number.isInteger(count) || count < 1 || count > AI_BUDGET.agents) throw new RangeError(`drivers 1 to ${AI_BUDGET.agents}`)
  if (!(gap >= 2 && headway >= 0.3 && accel > 0 && decel > 0 && lateralG > 0)) throw new RangeError('drivers: gap >= 2 m, headway >= 0.3 s, accel, decel, lateralG > 0')
  const D = []
  for (let i = 0; i < count; i++) {
    const s = spread ? path.length * i / count : i * (gap + 5)
    const d = {i, s, lane: lanes[i % lanes.length], speed: 0, want: topSpeed, x: 0, z: 0, yaw: 0, skill: 1, stuck: 0, reverse: 0, ahead: -1, gapTo: 1e9, external: false}
    place(d); D.push(d)
  }
  const tmp = {x: 0, z: 0, hx: 0, hz: 0, speed: 0}, t = {frames: 0, costMs: 0, costMax: 0, unstuck: 0}
  const now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now()
  function place(d) { const p = path.at(d.s); d.x = p.x + p.hz * d.lane * laneWidth; d.z = p.z - p.hx * d.lane * laneWidth; d.yaw = Math.atan2(p.hx, p.hz) }
  // drivers kept in order of s (insertion sort: nearly sorted from frame to frame), so the leader is the next one in its lane
  const order = D.map(d => d.i), rank = new Int32Array(count)
  function sortOrder() {
    for (let a = 1; a < count; a++) { const k = order[a]; let b = a - 1; while (b >= 0 && D[order[b]].s > D[k].s) { order[b + 1] = order[b]; b-- } order[b + 1] = k }
    for (let a = 0; a < count; a++) rank[order[a]] = a
  }
  sortOrder()
  function leader(d) {
    let best = -1
    for (let m = 1; m < count; m++) { let r = rank[d.i] + m; if (r >= count) { if (!path.closed) break; r -= count } const o = D[order[r]]; if (o.lane === d.lane) { best = o.i; break } }
    let ds = best < 0 ? 1e9 : D[best].s - d.s; if (best >= 0 && path.closed) ds = ((ds % path.length) + path.length) % path.length
    d.ahead = best; d.gapTo = best < 0 ? 1e9 : ds - 5; return best
  }
  function target(d, player) {
    // path speed, slowed for the bend ahead (v = sqrt(g_lat / curvature))
    const look = Math.max(12, d.speed * 2), bend = path.bend(d.s, look), curv = bend / look
    let v = Math.min(path.at(d.s, tmp).speed, topSpeed) * d.skill
    if (curv > 1e-4) v = Math.min(v, Math.sqrt(lateralG / curv))
    if (rubber && player) { const lag = player.s - d.s; v *= 1 + Math.max(-0.15, Math.min(0.15, rubber * lag / 200)) }
    // IDM gap keeping behind the leader
    if (leader(d) >= 0) { const o = D[d.ahead], dv = d.speed - o.speed, sStar = gap + d.speed * headway + d.speed * dv / (2 * Math.sqrt(accel * decel)); const free = 1 - Math.pow(d.speed / Math.max(1, v), 4) - Math.pow(Math.max(0, sStar) / Math.max(0.5, d.gapTo), 2); return {v, a: accel * free} }
    return {v, a: accel * (1 - Math.pow(d.speed / Math.max(1, v), 4))}
  }
  const ctl = {steer: 0, throttle: 0, brake: 0}
  const dr = {
    list: D, path,
    /** kinematic step for every driver not driven by physics */
    step(dt, player = null) {
      const c0 = now(); t.frames++; sortOrder()
      for (const d of D) {
        if (d.external) continue
        const {a} = target(d, player)
        d.speed = Math.max(0, Math.min(topSpeed * 1.2, d.speed + Math.max(-decel, Math.min(accel, a)) * dt))
        d.s = path.wrap(d.s + d.speed * dt); place(d)
        d.want = d.ahead >= 0 && d.gapTo < gap * 1.5 ? 0 : 1   /* waiting behind a car is not stuck */
      }
      const c = now() - c0; t.costMs += c; if (c > t.costMax) t.costMax = c
    },
    /** for a physics car: steer (pure pursuit to a point `look` m ahead on its lane), throttle, brake */
    control(i, player = null) {
      const d = D[i]; d.external = true
      d.s = path.nearest(d.x, d.z, d.s); if (i === 0) sortOrder()
      const {v, a} = target(d, player), look = Math.max(8, d.speed * 0.9), p = path.at(d.s + look, tmp)
      const tx = p.x + p.hz * d.lane * laneWidth - d.x, tz = p.z - p.hx * d.lane * laneWidth - d.z
      let ang = Math.atan2(tx, tz) - d.yaw; while (ang > Math.PI) ang -= TAU; while (ang < -Math.PI) ang += TAU
      if (d.reverse > 0) { ctl.steer = -Math.sign(ang); ctl.throttle = 0; ctl.brake = 1; return ctl }
      ctl.steer = Math.max(-1, Math.min(1, ang * 2)); ctl.throttle = a > 0 && d.speed < v ? Math.min(1, a / accel + 0.2) : 0; ctl.brake = a < -1 || d.speed > v + 2 ? Math.min(1, -a / decel + 0.3) : 0
      return ctl
    },
    /** physics cars report their pose; a car wanting to move but under 0.5 m/s for 2 s reverses 1 s to unstick */
    sync(i, x, z, yaw, speed, dt) {
      const d = D[i]; d.x = x; d.z = z; d.yaw = yaw; d.speed = speed
      d.want = d.ahead >= 0 && d.gapTo < gap * 1.5 ? 0 : 1
      if (d.reverse > 0) { d.reverse -= dt; return }
      if (d.want && Math.abs(speed) < 0.5) { d.stuck += dt; if (d.stuck > 2) { d.stuck = 0; d.reverse = 1; t.unstuck++; if (qa) qa.event('kit.ai.unstick', {id: kind + i}) } } else d.stuck = 0
    },
    uqaState(i) { const d = D[i]; return {p: [d.x, 0, d.z], v: [Math.sin(d.yaw) * d.speed, 0, Math.cos(d.yaw) * d.speed], yaw: d.yaw, want: d.want ? Math.max(1, d.speed) : 0} },
    track(uqa) { for (const d of D) uqa.track(kind + d.i, 'car', () => dr.uqaState(d.i)) },
    timing() { return {module: 'ai', part: kind, agents: D.length, frames: t.frames, unstuck: t.unstuck, msPerFrame: t.frames ? +(t.costMs / t.frames).toFixed(4) : 0, msMax: +t.costMax.toFixed(3), budgetMs: AI_BUDGET.msPerFrame} },
    checkBudget() { const r = dr.timing(); if (r.frames >= 600 && r.msPerFrame > AI_BUDGET.msPerFrame) throw new RangeError(`ai ${kind} costs ${r.msPerFrame} ms a frame, budget ${AI_BUDGET.msPerFrame}`); return r },
  }
  return dr
}

/** People: walk between waypoints, keep apart, chase or flee. walkable(x, z) -> false blocks a step (they slide along). */
export function createPeople({count = 20, waypoints, walk = 1.4, run = 4.2, radius = 0.35, walkable = null, seed = 7, qa = null} = {}) {
  if (!Number.isInteger(count) || count < 1 || count > AI_BUDGET.agents) throw new RangeError(`people 1 to ${AI_BUDGET.agents}`)
  if (!Array.isArray(waypoints) || waypoints.length < 2) throw new RangeError('people need at least 2 waypoints [[x, z], ...]')
  let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647
  const P = []
  for (let i = 0; i < count; i++) {
    const w = waypoints[(rnd() * waypoints.length) | 0]
    P.push({i, x: w[0] + (rnd() - 0.5) * 4, z: w[1] + (rnd() - 0.5) * 4, vx: 0, vz: 0, yaw: 0, goal: (rnd() * waypoints.length) | 0, mode: 'walk', target: null, speed: 0, want: walk, moved: 0, stuckT: 0, lastX: 0, lastZ: 0})
  }
  const t = {frames: 0, costMs: 0, costMax: 0, overlaps: 0, repicks: 0}
  const now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now()
  const pp = {
    list: P,
    chase(i, target) { P[i].mode = 'chase'; P[i].target = target; if (qa) qa.event('kit.ai.chase', {id: 'npc' + i}) },
    flee(i, threat) { P[i].mode = 'flee'; P[i].target = threat; if (qa) qa.event('kit.ai.flee', {id: 'npc' + i}) },
    calm(i) { P[i].mode = 'walk'; P[i].target = null },
    /** every person near a threat (within r metres) flees it: crowds part */
    scatter(threat, rr = 8) { for (const p of P) if (p.mode === 'walk' && Math.hypot(p.x - threat.x, p.z - threat.z) < rr) { p.mode = 'flee'; p.target = threat } },
    step(dt) {
      const c0 = now(); t.frames++
      for (const p of P) {
        let tx, tz, sp
        if (p.mode === 'chase') { tx = p.target.x - p.x; tz = p.target.z - p.z; const d = Math.hypot(tx, tz); sp = d < 1.2 ? 0 : d < 4 ? run * d / 4 : run }
        else if (p.mode === 'flee') { tx = p.x - p.target.x; tz = p.z - p.target.z; const d = Math.hypot(tx, tz); sp = d > 18 ? 0 : run; if (d > 18) { p.mode = 'walk' } }
        else { const w = waypoints[p.goal]; tx = w[0] - p.x; tz = w[1] - p.z; const d = Math.hypot(tx, tz); if (d < 1.5) { p.goal = (p.goal + 1 + ((rnd() * (waypoints.length - 1)) | 0)) % waypoints.length } sp = walk }
        let l = Math.hypot(tx, tz) || 1, dx = tx / l, dz = tz / l
        // separation from the others (people are few: a plain scan)
        for (const o of P) { if (o === p) continue; const ox = p.x - o.x, oz = p.z - o.z, d2 = ox * ox + oz * oz, R = radius * 3; if (d2 < R * R && d2 > 1e-6) { const d = Math.sqrt(d2), k = (R - d) / R * 4; dx += ox / d * k; dz += oz / d * k; if (d < radius * 2) t.overlaps++ } }
        l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l
        p.speed += (sp - p.speed) * Math.min(1, dt * 4); p.want = sp
        let nx = p.x + dx * p.speed * dt, nz = p.z + dz * p.speed * dt
        if (walkable && !walkable(nx, nz)) { if (walkable(nx, p.z)) nz = p.z; else if (walkable(p.x, nz)) nx = p.x; else { nx = p.x; nz = p.z } }
        p.vx = (nx - p.x) / dt; p.vz = (nz - p.z) / dt; p.x = nx; p.z = nz
        if (p.speed > 0.05) p.yaw = Math.atan2(p.vx, p.vz)    /* face the way they move: no moonwalk */
        p.stuckT += dt; if (p.stuckT > 3) { if (p.want > 0.2 && Math.hypot(p.x - p.lastX, p.z - p.lastZ) < 0.1) { p.goal = (rnd() * waypoints.length) | 0; t.repicks++ } p.stuckT = 0; p.lastX = p.x; p.lastZ = p.z }
      }
      const c = now() - c0; t.costMs += c; if (c > t.costMax) t.costMax = c
    },
    uqaState(i) { const p = P[i]; return {p: [p.x, 0, p.z], v: [p.vx, 0, p.vz], yaw: p.yaw, anim: p.speed > 2.5 ? 'run' : p.speed > 0.2 ? 'walk' : 'idle', animSpeed: p.speed, want: p.want} },
    track(uqa) { for (const p of P) uqa.track('npc' + p.i, 'npc', () => pp.uqaState(p.i)) },
    timing() { return {module: 'ai', part: 'people', agents: P.length, frames: t.frames, overlaps: t.overlaps, repicks: t.repicks, msPerFrame: t.frames ? +(t.costMs / t.frames).toFixed(4) : 0, msMax: +t.costMax.toFixed(3), budgetMs: AI_BUDGET.msPerFrame} },
    checkBudget() { const r = pp.timing(); if (r.frames >= 600 && r.msPerFrame > AI_BUDGET.msPerFrame) throw new RangeError(`ai people cost ${r.msPerFrame} ms a frame, budget ${AI_BUDGET.msPerFrame}`); return r },
  }
  return pp
}
