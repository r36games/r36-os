// Neither
// holds a level. This is the demo game's world as pure data and rules: the canyon's height, the course of rings and
// rock spires, and every mesh as plain arrays. No page and no WebGL here, so the same file runs in node for tests.
// Everything is made from a seed when the game loads. Nothing is made while flying: on the console, building scenery
// during play cost 190 to 300 ms a piece in an earlier game (measured), which is a visible jolt.

export const L = 1260;            // the course is a loop this long; every function below repeats every L along z
export const CELL = 3, ROWS = L / CELL, COLS = 52, X0 = -78;
export const VERTS_PER_ROW = COLS * 6;
export const RINGS = 42, RING_GAP = L / RINGS, RING_R = 5.2;
// (typed arrays: a plain array handed to a uniform call is copied into a new typed array every time, which is
// memory for the collector to clean up on every frame)
export const SUN = new Float32Array(norm3([0.22, 0.3, -1]));     // the direction to the sun: low, ahead of the flight
export const FOG = new Float32Array([0.98, 0.52, 0.34]);         // the haze colour; the sky's horizon is the same, so land melts into it

const K = Math.PI * 2 / L;
function norm3(v) { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function rng(seed) {      // mulberry32: the same seed gives the same world on every device
  let a = seed >>> 0;
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// The middle of the canyon wanders left and right along the course.
export const centre = z => 20 * Math.sin(K * 2 * z) + 9 * Math.sin(K * 5 * z + 1.3);

// Height of the land at x, z (z is negative ahead; the flight goes toward -z).
export function height(x, z) {
  const d = Math.abs(x - centre(z)), wall = smooth(12, 46, d);
  const ridge = Math.sin(x * 0.21 + 3 * Math.sin(K * 3 * z)) * Math.sin(K * 14 * z + x * 0.05)
    + 0.5 * Math.sin(x * 0.53 + K * 31 * z) + 0.35 * Math.sin(K * 47 * z - x * 0.37);
  const h = wall * wall * 52 + ridge * (1.2 + wall * 7) + smooth(0, 12, d) * 1.5;
  return h < 0.2 ? 0.2 : h;       /* the low middle is flat water */
}

// ---- the land: one static buffer, 16 bytes a vertex (position 3 floats, colour 4 bytes), lit once here ----
export function buildLand(seed = 7) {
  const rand = rng(seed), hs = new Float32Array((ROWS + 1) * (COLS + 1));
  for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) hs[r * (COLS + 1) + c] = height(X0 + c * CELL, -(r % ROWS) * CELL);
  const buf = new ArrayBuffer(ROWS * VERTS_PER_ROW * 16), f = new Float32Array(buf), b = new Uint8Array(buf);
  let v = 0;
  const tri = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
    let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay), ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az), nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const l = 1 / Math.hypot(nx, ny, nz); nx *= l; ny *= l; nz *= l;
    const sun = Math.max(0, nx * SUN[0] + ny * SUN[1] + nz * SUN[2]), sky = Math.max(0, ny), top = (ay + by + cy) / 3, tint = 0.92 + rand() * 0.16;
    let R, G, B;
    if (top < 0.25) { R = 0.20 + 0.5 * tint * 0.3; G = 0.42 * tint; B = 0.50 * tint; }       /* water: holds the sky's glow */
    else {
      const k = smooth(2, 40, top), ar = 0.52 + 0.14 * k, ag = 0.34 - 0.02 * k, ab = 0.30 - 0.05 * k;   /* sand low, rock high */
      R = ar * (0.20 + 1.35 * sun + 0.30 * sky) * tint; G = ag * (0.16 + 0.95 * sun + 0.24 * sky) * tint; B = ab * (0.36 + 0.45 * sun + 0.50 * sky) * tint;
    }
    for (const p of [[ax, ay, az], [bx, by, bz], [cx, cy, cz]]) {
      f[v * 4] = p[0]; f[v * 4 + 1] = p[1]; f[v * 4 + 2] = p[2];
      b[v * 16 + 12] = Math.min(255, R * 255); b[v * 16 + 13] = Math.min(255, G * 255); b[v * 16 + 14] = Math.min(255, B * 255); b[v * 16 + 15] = 255;
      v++;
    }
  };
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const x0 = X0 + c * CELL, x1 = x0 + CELL, z0 = -r * CELL, z1 = z0 - CELL, i = r * (COLS + 1) + c;
    const h00 = hs[i], h10 = hs[i + 1], h01 = hs[i + COLS + 1], h11 = hs[i + COLS + 2];
    tri(x0, h00, z0, x1, h10, z0, x1, h11, z1);
    tri(x0, h00, z0, x1, h11, z1, x0, h01, z1);
  }
  return new Uint8Array(buf);
}

// ---- the course: rings to fly through and rock spires to miss ----
export function buildCourse(seed = 11) {
  const rand = rng(seed), rings = new Float32Array(RINGS * 4), spires = [];
  for (let i = 0; i < RINGS; i++) {
    const z = -(i * RING_GAP + RING_GAP / 2), x = centre(z) + 7.5 * Math.sin(i * 1.7) + (rand() - 0.5) * 3;
    rings.set([x, height(x, z) + 6 + 4.5 * (Math.sin(i * 0.9) + 1), z, -1], i * 4);    /* w: -1 waiting, -2 missed, else the time it was taken */
  }
  for (let j = 0; j < RINGS; j++) {
    if (rand() < 0.3) { spires.push(null); continue; }
    const z = -j * RING_GAP, side = rand() < 0.5 ? -1 : 1, x = centre(z) + side * (4 + rand() * 9), h = 15 + rand() * 12;
    spires.push({x, z, base: height(x, z) - 1.5, h, r: h * 0.14});
  }
  const data = new Float32Array(spires.filter(Boolean).length * 4);
  spires.filter(Boolean).forEach((s, k) => data.set([s.x, s.base, s.z, s.h], k * 4));
  return {rings, spires, spireData: data};
}

// ---- small meshes: position 3 floats + normal 3 floats (+ colour 3 floats for the craft) ----
const flat = (tris, colours) => {
  const stride = colours ? 9 : 6, out = new Float32Array(tris.length * 3 * stride);
  tris.forEach((t, k) => {
    const [a, b, c] = t, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = norm3([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]);
    t.forEach((p, j) => { const o = (k * 3 + j) * stride; out.set(p, o); out.set(n, o + 3); if (colours) out.set(colours[k], o + 6); });
  });
  return out;
};

export function buildRing(segments = 16, sides = 6, minor = 0.085) {     // a ring of radius 1 in the x,y plane
  const at = (i, j) => { const a = i / segments * Math.PI * 2, b = j / sides * Math.PI * 2, r = 1 + minor * Math.cos(b); return [r * Math.cos(a), r * Math.sin(a), minor * Math.sin(b)]; };
  const tris = [];
  for (let i = 0; i < segments; i++) for (let j = 0; j < sides; j++) { tris.push([at(i, j), at(i + 1, j), at(i + 1, j + 1)], [at(i, j), at(i + 1, j + 1), at(i, j + 1)]); }
  return flat(tris);
}

export function buildSpire() {      // a six-sided rock spire: base radius 1 on the ground, a bent tip at height 1
  const tip = [0.16, 1, 0.1], tris = [];
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, b = (i + 1) / 6 * Math.PI * 2, wob = i % 2 ? 1 : 0.82; tris.push([[Math.cos(a) * wob, 0, Math.sin(a) * wob], tip, [Math.cos(b) * (i % 2 ? 0.82 : 1), 0, Math.sin(b) * (i % 2 ? 0.82 : 1)]]); }
  return flat(tris);
}

export function buildCraft() {      // a paper glider, nose toward -z
  const N = [0, 0, -1.6], T = [0, 0.06, 1], ML = [-1.05, 0.1, 0.95], MR = [1.05, 0.1, 0.95], WL = [-1.75, 0.2, 1.05], WR = [1.75, 0.2, 1.05], Kl = [0, -0.36, 0.55], F = [0, 0.6, 1.05], Fb = [0, 0.06, 0.15];
  const paper = [0.96, 0.94, 0.88], flame = [1.0, 0.46, 0.18], dark = [0.3, 0.24, 0.36];
  return flat([[N, T, ML], [N, ML, WL], [N, MR, T], [N, WR, MR], [N, Kl, T], [Fb, F, T]], [paper, flame, paper, flame, dark, flame]);
}
