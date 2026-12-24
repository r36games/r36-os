// Checked-against: shared-work.test.mjs beside it, which runs these. 20 Dec 2026.
export const jobs = {
  move(m, from, to, a) { for (let i = from; i < to; i++) { m.pos[i] += Math.sin(m.pos[i] + a[1]) * a[0]; m.hits[i]++; } },
  wave(m, from, to, a) { for (let i = from; i < to; i++) m.out[i] = Math.cos(i * .01 + a[0]) * m.pos[i]; },
  count(m, from, to) { for (let i = from; i < to; i++) Atomics.add(m.hits, i, 1); },   // (many jobs over the same items at once: only safe because each add is whole)
  breaks(m, from) { if (from === 50) throw new Error('on purpose'); },
  stuck(m, from, to, a) { if (a[0]) for (;;) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); }};
