# Pooled particles: dust, smoke, sparks, weather

Import `createParticles` from `./kit/particles/index.mjs` (pass your `THREE`). Modelled on Grandstand Burnout's smoke
(one instanced quad pool, oldest steal when full), made general.

```js
const fx = createParticles(THREE, scene, {pools: {smoke: {max: 400}, dust: {max: 200}, spark: {max: 120}, rain: {max: 600}}, qa: uqa})
fx.emit('smoke', x, 0.3, z, vx, 0.8, vz, life, size0, size1, alpha)   // Grandstand's emitSmoke() arguments, plus the pool
fx.weather('rain', 0.8)                                                // or a 'snow' pool; a field round the camera
fx.scale(1 - gov.share('effects') * 0.75)                              // the governor's effects step
fx.update(dt, camera)                                                   // once a frame
```

Each pool is one draw: an instanced camera-facing quad, 2 triangles a particle, its arrays made at load. Kinds: `smoke`
(soft, grows, rises, drag), `dust` (soft, settles), `spark` (additive, falls, stretched along its speed), `rain` and
`snow` (a fixed field round the camera, wrapped as it moves: no emits, no allocation). A full pool steals the oldest of
8 random live particles. `scale(share)` cuts every pool's live cap and emit rate.

Hooks: `qa` gets `kit.particles.weather`; `cost()` gives draws and triangles this frame; `timing()` reports live,
emitted and stolen per pool, the peak and the own cost.

## Budget

**At most 4 pools (4 draws), 2,000 particles (4,000 triangles) in all; at most 1.0 ms a frame on the console for 2,000
live particles, checked as 0.055 ms on the build box.** Measured on this PC: 1,480 live particles in 0.047 ms a frame (node).
Fill rate is the real cost on the Mali-G31: keep smoke sizes modest and pools under 500 near the camera. More pools,
more than 1,000 in a pool or 2,000 in all throw RangeError; `checkBudget()` throws when cost, draws or triangles go over.
Tests: `node --test --test-concurrency=1 kit/particles/particles.test.mjs`.
