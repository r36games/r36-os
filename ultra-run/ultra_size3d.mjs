// Checked-against: ultra_gpucounters.mjs (dots and triangles, not the size they were drawn at), ultra_sharpness.mjs (chooses a size, does not see a game's own). 23 Dec 2026.
// THE SIZE A GAME'S 3D IS REALLY DRAWN AT. DUSTLINE 1.0 drew 432x432 on every Ultra and no log said so; BLACKLINE draws 504x504 into its own picture and enlarges it. The size of the canvas does not tell, so
// this adds up the corners drawn at each size: the size with the most is where the 3D is. A pass over the whole of it (six corners or fewer, one copy, at that size or larger) is counted apart. A few sums a draw.
export function size3d(w0 = 0, h0 = 0) {
  const N = 8, W = new Int32Array(N), H = new Int32Array(N), V = new Float64Array(N), P = new Int32Array(N); let n = 1, at = 0; W[0] = w0; H[0] = h0;
  return {
    view(w, h) { if (W[at] === w && H[at] === h) return; for (let i = 0; i < n; i++) if (W[i] === w && H[i] === h) { at = i; return; }
      if (n < N) at = n++; else { at = 0; for (let i = 1; i < N; i++) if (V[i] < V[at]) at = i; } W[at] = w; H[at] = h; V[at] = 0; P[at] = 0; },
    count(c, i) { V[at] += c * i; if (c <= 6 && i === 1) P[at]++; },
    /** {w, h, small} since the last ask, or null when nothing was drawn. small: draws of six corners or fewer at that size or larger (full passes, and flat signs) */
    take() { let b = -1, p = 0; for (let i = 0; i < n; i++) if (V[i] > 0 && (b < 0 || V[i] > V[b])) b = i; const w = b < 0 ? 0 : W[b], h = b < 0 ? 0 : H[b]; for (let i = 0; i < n; i++) if (W[i] * H[i] >= w * h) p += P[i];
      const kw = W[at], kh = H[at]; n = 1; at = 0; V.fill(0); P.fill(0); W[0] = kw; H[0] = kh; return b < 0 ? null : {w, h, small: p}; }};
}
