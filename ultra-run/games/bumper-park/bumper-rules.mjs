// Checked-against: bumper-park.mjs (where these rules lived until 13 Dec 2026). BUMPER PARK's rules, shared by the game,
// its online module (bumper-net.mjs) and its two-client test (mp.test.mjs): fixed 60 Hz step on every device.
export const AW = 36, AH = 22, R = 1.1;
export const newCar = i => ({x: -12 + i * 8, z: (i % 2 ? 5 : -5), yaw: 0, vx: 0, vz: 0, flags: 0});
export function stepCar(c, steer, throttle, dt) {
  c.yaw -= steer * 3.2 * dt; const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
  c.vx += fx * throttle * 26 * dt; c.vz += fz * throttle * 26 * dt; const drag = Math.pow(0.35, dt); c.vx *= drag; c.vz *= drag;
  c.x += c.vx * dt; c.z += c.vz * dt;
  if (Math.abs(c.x) > AW / 2 - R) { c.x = Math.sign(c.x) * (AW / 2 - R); c.vx *= -0.6; } if (Math.abs(c.z) > AH / 2 - R) { c.z = Math.sign(c.z) * (AH / 2 - R); c.vz *= -0.6; } }
export function bump(a, b, moveB) {   // push a (and b when it is ours to move) apart; a fast hit counts
  const dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz); if (d >= 2 * R || d < 1e-6) return false;
  const nx = dx / d, nz = dz / d, push = (2 * R - d) / (moveB ? 2 : 1); a.x += nx * push; a.z += nz * push; if (moveB) { b.x -= nx * push; b.z -= nz * push; }
  const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz; if (rel < 0) { a.vx -= rel * nx * 1.6; a.vz -= rel * nz * 1.6; if (moveB) { b.vx += rel * nx * 0.6; b.vz += rel * nz * 0.6; } }
  return -rel > 4; }
export const botInput = (b, cars) => { let t = cars[0], best = 1e9; for (const c of cars) { const d = Math.hypot(c.x - b.x, c.z - b.z); if (c !== b && d < best) { best = d; t = c; } }
  const want = Math.atan2(-(t.x - b.x), -(t.z - b.z)); let d = want - b.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); return {steer: -Math.sign(d) * Math.min(1, Math.abs(d) * 2), throttle: 0.7}; };
// SOLO PLAY (19 Dec 2026): all three bots steered straight at the player and passed through each other, so within half a minute they sat in one
// spot and the bumps stopped. Now they bump each other too, and one that has just hit turns away for a moment before it comes again.
const aim = (c, x, z) => { let d = Math.atan2(-(x - c.x), -(z - c.z)) - c.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); return -Math.sign(d) * Math.min(1, Math.abs(d) * 2); };
export function stepBots(me, bots, dt) {
  bots.forEach((b, k) => { b.away = Math.max(0, (b.away || 0) - dt);
    if (b.away > 0) stepCar(b, aim(b, b.to[0], b.to[1]), 0.7, dt); else stepCar(b, aim(b, me.x, me.z), 0.7, dt);
    if (!(b.away > 0) && Math.hypot(b.x - me.x, b.z - me.z) < 2.6) { b.away = 1.6 + k * 0.5; b.to = [me.x > 0 ? -11 + k * 3 : 11 - k * 3, me.z > 0 ? -6 + k * 5 : 6 - k * 5]; } });
  for (let p = 0; p < bots.length; p++) for (let q = p + 1; q < bots.length; q++) bump(bots[p], bots[q], true); }
