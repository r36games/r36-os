// Checked-against: an earlier game's world/stream.js (b7d86db: ring round the player, drop two rings out, arrivals
// wait in a parse queue drained about 2 ms a frame, chunks straight ahead fetched before the player enters them),
// ultra-run.mjs's first-picture and new-scene holds (files named .glb .gltf .bin .png .jpg .webp .ktx .ktx2 .basis .hdr
// .exr .dds hold the picture while in flight, at most 4 s), kit/lod README (69,000 triangles a frame) and
// factory/qa/uqa.mjs (uqa.event), 12 Dec 2026.
// Chunked world streaming for any engine. The game gives a grid and three callbacks: load(i, j) -> Promise of bytes,
// parse(i, j, bytes) -> handle (makes the meshes; timed), drop(i, j, handle). Per frame update(x, z, vx, vz):
//   * wants the ring round the player AND the ring round where the player will be in `ahead` seconds (prefetch);
//   * starts at most `inFlight` loads, nearest first; arrivals wait in a queue that parses for at most parseMs a frame;
//   * drops chunks past keepRing; counts a miss whenever the player stands in a chunk that is not parsed yet.
// start(x, z) loads and parses the first ring at once, behind the runtime's new-scene hold or the game's loading screen.
// In play the hold must not freeze the picture, so streamed files must not carry a held picture or model name: give
// them a data name (.chunk, .dat, .json). name(i, j) is checked once per chunk and a held name throws.
export const STREAM_BUDGET = Object.freeze({draws: 0, triangles: 0, msPerFrame: 0.01, consoleMs: 0.2, parseMsMax: 4, ringMax: 2, residentMax: 49})
const HELD = /\.(jpe?g|png|webp|gif|ktx2?|basis|glb|gltf|bin|hdr|exr|dds)(\?|$)/i

export function createStream({nx, nz, size, x0 = 0, z0 = 0, ring = 1, keepRing = ring + 1, ahead = 1.5, parseMs = 2, inFlight = 2,
  load, parse, drop = null, name = null, tris = null, triCap = 0, qa = null} = {}) {
  if (!(Number.isInteger(nx) && Number.isInteger(nz) && nx > 0 && nz > 0 && nx * nz <= 65536) || !(size > 0)) throw new RangeError('stream grid: nx, nz whole numbers (up to 65536 chunks), size > 0')
  if (!Number.isInteger(ring) || ring < 0 || ring > STREAM_BUDGET.ringMax) throw new RangeError(`stream ring 0 to ${STREAM_BUDGET.ringMax}`)
  if (!Number.isInteger(keepRing) || keepRing < ring || keepRing > ring + 2) throw new RangeError('stream keepRing ring to ring + 2')
  if (!(parseMs > 0 && parseMs <= STREAM_BUDGET.parseMsMax)) throw new RangeError(`stream parseMs must be over 0 and at most ${STREAM_BUDGET.parseMsMax}`)
  if (!(ahead >= 0 && ahead <= 5) || !Number.isInteger(inFlight) || inFlight < 1 || inFlight > 4) throw new RangeError('stream ahead 0 to 5 s, inFlight 1 to 4')
  if (!(triCap >= 0 && triCap <= 69000)) throw new RangeError('stream triCap at most 69000 (the whole frame)')
  if (typeof load !== 'function' || typeof parse !== 'function') throw new RangeError('stream needs load and parse')
  const side = 2 * keepRing + 1, held = 2 * (side * side)   /* keep ring round now and round ahead */
  const maxResident = Math.min(STREAM_BUDGET.residentMax, held)
  const N = nx * nz, st = new Uint8Array(N), tok = new Uint32Array(N), cost = new Uint32Array(N)
  const hand = new Array(N).fill(null), bytes = new Array(N).fill(null), checked = new Uint8Array(N)
  // st: 0 none, 1 loading, 2 queued (bytes here), 3 shown
  const QN = 2 * N, queue = new Int32Array(QN), live = new Int32Array(N), at = new Int32Array(N).fill(-1)   /* live: every chunk not at st 0 */
  let nlive = 0
  const join = k => { if (at[k] < 0) { at[k] = nlive; live[nlive++] = k } }
  const leave = k => { const p = at[k]; if (p < 0) return; const last = live[--nlive]; live[p] = last; at[last] = p; at[k] = -1 }
  let qh = 0, qn = 0, flying = 0, resident = 0, residentTris = 0, ci = -1, cj = -1, scene = false
  const t = {frames: 0, loads: 0, parses: 0, drops: 0, misses: 0, missFrames: 0, parseMs: 0, parseMax: 0, overruns: 0, queueMax: 0,
    costMs: 0, costMax: 0, failed: 0, residentMax: 0, parked: 0}
  const now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now()
  const cellX = x => Math.floor((x - x0) / size), cellZ = z => Math.floor((z - z0) / size)
  const ok = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz
  function check(k, i, j) {
    if (checked[k] || !name) return; checked[k] = 1
    const n = String(name(i, j)); if (!scene && HELD.test(n)) throw new RangeError(`streamed file ${n} has a held picture/model name: the runtime would freeze the picture while it loads; use .chunk/.dat`)
  }
  function fetchOne(k) {
    const i = k % nx, j = (k / nx) | 0, my = ++tok[k]; check(k, i, j)
    st[k] = 1; join(k); flying++; t.loads++
    Promise.resolve().then(() => load(i, j)).then(b => {
      flying--; if (tok[k] !== my) return
      bytes[k] = b; st[k] = 2; if (qn < QN) { queue[(qh + qn) % QN] = k; qn++ }; if (qn > t.queueMax) t.queueMax = qn
    }, err => { flying--; if (tok[k] !== my) return; st[k] = 0; leave(k); t.failed++; if (qa) qa.event('kit.stream.fail', {i, j, why: String(err).slice(0, 80)}) })
  }
  function show(k) {
    const i = k % nx, j = (k / nx) | 0, b = bytes[k]; bytes[k] = null
    const c = tris ? tris(i, j) : 0
    if (triCap && residentTris + c > triCap) { st[k] = 0; leave(k); t.parked++; return 0 }   /* over the cap: not shown, asked for again later */
    const p0 = now(); hand[k] = parse(i, j, b); const ms = now() - p0
    st[k] = 3; resident++; cost[k] = c; residentTris += c; t.parses++; t.parseMs += ms
    if (ms > t.parseMax) t.parseMax = ms
    if (resident > t.residentMax) t.residentMax = resident
    return ms
  }
  function dropOne(k) {
    const i = k % nx, j = (k / nx) | 0; tok[k]++
    if (st[k] === 3) { resident--; residentTris -= cost[k]; cost[k] = 0; if (drop) drop(i, j, hand[k]); hand[k] = null; t.drops++ }
    bytes[k] = null; st[k] = 0; leave(k)
  }
  const cheb = (k, x, z) => Math.max(Math.abs(k % nx - x), Math.abs(((k / nx) | 0) - z))
  // load order: nearest to the path from the player's cell to the cell it will be in, then nearest to the player
  function rank(k, cx, cz, ax, az) {
    const px = k % nx - cx, pz = ((k / nx) | 0) - cz, sx = ax - cx, sz = az - cz, L = sx * sx + sz * sz
    let u = L ? (px * sx + pz * sz) / L : 0; u = u < 0 ? 0 : u > 1 ? 1 : u
    const ex = px - u * sx, ez = pz - u * sz; return (ex * ex + ez * ez) * 64 + px * px + pz * pz
  }
  const s = {
    st, get resident() { return resident }, get residentTris() { return residentTris }, get queued() { return qn },
    handle(i, j) { return ok(i, j) ? hand[j * nx + i] : null },
    ready(x, z) { const i = cellX(x), j = cellZ(z); return !ok(i, j) || st[j * nx + i] === 3 },
    /** scene start: the first ring loaded and parsed with no frame budget (behind the hold or a loading screen) */
    async start(x, z) {
      scene = true; const cx = cellX(x), cz = cellZ(z), ks = []
      for (let j = cz - ring; j <= cz + ring; j++) for (let i = cx - ring; i <= cx + ring; i++) if (ok(i, j)) ks.push(j * nx + i)
      try {
        await Promise.all(ks.map(async k => { const i = k % nx, j = (k / nx) | 0; check(k, i, j); tok[k]++; st[k] = 1; join(k); bytes[k] = await load(i, j); st[k] = 2; t.loads++ }))
        for (const k of ks) if (st[k] === 2) show(k)
      } finally { scene = false }
      ci = cx; cj = cz; return resident
    },
    /** per frame: x, z the player, vx, vz its velocity (m/s) for the prefetch */
    update(x, z, vx = 0, vz = 0) {
      const c0 = now(); t.frames++
      const cx = cellX(x), cz = cellZ(z), ax = cellX(x + vx * ahead), az = cellZ(z + vz * ahead)
      // parse what has arrived, nearest first is the load order; the queue keeps arrival order
      let spent = 0
      while (qn > 0 && spent < parseMs) {
        const k = queue[qh]; qh = (qh + 1) % QN; qn--
        if (st[k] !== 2) continue
        const ms = show(k); spent += ms; if (ms > parseMs) t.overruns++
      }
      // drop: outside keepRing of both now and ahead (only the live chunks are looked at)
      for (let n = nlive - 1; n >= 0; n--) { const k = live[n]; if (cheb(k, cx, cz) > keepRing && cheb(k, ax, az) > keepRing) dropOne(k) }
      // load: the wanted chunks not here, nearest to the player first, while fewer than inFlight are on the way
      while (flying < inFlight && resident + flying + qn < maxResident) {
        let best = -1, bd = 1e9
        for (let j = Math.min(cz, az) - ring; j <= Math.max(cz, az) + ring; j++) for (let i = Math.min(cx, ax) - ring; i <= Math.max(cx, ax) + ring; i++) {
          if (!ok(i, j)) continue; const k = j * nx + i; if (st[k] !== 0 || (cheb(k, cx, cz) > ring && cheb(k, ax, az) > ring)) continue
          const d = rank(k, cx, cz, ax, az); if (d < bd) { bd = d; best = k }
        }
        if (best < 0) break; fetchOne(best)
      }
      if (ok(cx, cz) && st[cz * nx + cx] !== 3) {
        t.missFrames++; if (cx !== ci || cz !== cj) { t.misses++; if (qa) qa.event('kit.stream.miss', {i: cx, j: cz}) }
      }
      ci = cx; cj = cz
      const c = now() - c0 - spent; t.costMs += c; if (c > t.costMax) t.costMax = c
    },
    timing() {
      return {module: 'stream', frames: t.frames, loads: t.loads, parses: t.parses, drops: t.drops, failed: t.failed, misses: t.misses,
        missFrames: t.missFrames, parseMsAvg: t.parses ? +(t.parseMs / t.parses).toFixed(2) : 0, parseMax: +t.parseMax.toFixed(2),
        overruns: t.overruns, queueMax: t.queueMax, resident, residentMax: t.residentMax, residentTris, parked: t.parked,
        msPerFrame: t.frames ? +(t.costMs / t.frames).toFixed(4) : 0, budgetMs: STREAM_BUDGET.msPerFrame, parseBudgetMs: parseMs}
    },
    checkBudget() {
      const r = s.timing()
      if (r.frames >= 600 && r.msPerFrame > STREAM_BUDGET.msPerFrame) throw new RangeError(`stream costs ${r.msPerFrame} ms a frame (parse aside), budget ${STREAM_BUDGET.msPerFrame}`)
      if (r.residentMax > maxResident) throw new RangeError(`stream held ${r.residentMax} chunks, budget ${maxResident}`)
      if (triCap && residentTris > triCap) throw new RangeError(`stream shows ${residentTris} triangles, cap ${triCap}`)
      return r
    },
    dispose() { while (nlive) dropOne(live[nlive - 1]) },
  }
  return s
}
