# Water: ripples, Fresnel, glint, caustics (Mali-G31)

Import `createWater` from `./kit/water/index.mjs` (pass your `THREE`). Why and the maths:
`docs/engine-techniques/water-caustics-refraction.md`.

```js
const water = createWater(THREE, scene, {x: 0, z: 0, y: 0.8, sizeX: 14, sizeZ: 10, cells: 48, segments: 32,
  sun: {dir: [0.4, 1, 0.3]}, fog: {color: 0x9cc4e4, near: 40, far: 140}})
const poolFloor = rig.material({map: tiles, caustics: water.caustics})   // kit/material floors show the caustics
water.drop(player.x, player.z, 0.6, 0.15)                               // a splash; call every few steps for a wake
water.scale(1 - gov.share('water'))                                     // a governor step named 'water'
water.update(dt, camera)                                                // once a frame
if (water.isUnder(camera)) { /* under-water tint and fog */ }
```

A CPU heightfield (32 to 96 cells a side) steps at a fixed 40 Hz (at most 3 steps a frame): `v = (v + (avg - h) * 1.4) *
0.995; h += v` with a still shore ring. After each step one RGBA8 texture is written (slope x, slope z, caustic, height)
and uploaded. The surface is one draw: a grid displaced by the height, Schlick Fresnel (f0 0.12) between a depth tint and
an analytic sky gradient, a pow-64 sun glint, and alpha so the real floor drawn first shows through. No reflection or
refraction render pass. Caustics come from the heightfield's Laplacian (light converges under crests). The simulation
pauses after 5 s out of view (outside the frustum, or `mesh.visible` false: set it from kit/portals) and restarts on a drop.

Hooks: `qa` gets `kit.water` at creation; `heightAt(x, z)` for floating things; `timing()` reports cells, steps, drops,
paused and the own cost.

## Budget

**1 draw and at most 4,608 triangles (segments 48); at most 1.2 ms a frame on the console with 48 cells, checked as
0.08 ms on the build computer.** Measured on a laptop: 0.033 ms a frame (48 cells, 60 fps, drops every 20 frames, kit-budget.mjs). Cells over 96,
under 32, or segments over 48 throw RangeError; `checkBudget()` throws when cost, draws or triangles go over. Fill: the
surface is one transparent layer; keep it to the water's own area. Tests:
`node --test --test-concurrency=1 kit/water/water.test.mjs`.

## Licence of the adapted parts (OpenLara, BSD-2-Clause)

The techniques named in the header of `index.mjs` are adapted from OpenLara (https://github.com/XProger/OpenLara).
Our code is new; the adapted ideas carry this notice:

    BSD 2-Clause License

    Copyright (c) 2018, Timur "XProger" Gagiev
    All rights reserved.

    Redistribution and use in source and binary forms, with or without modification, are permitted provided that the
    following conditions are met:

    1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following
       disclaimer.
    2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the
       following disclaimer in the documentation and/or other materials provided with the distribution.

    THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
    INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
    DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
    SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
    SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
    WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
    OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

A game that ships this module adds one line to its `credits/CREDITS.md`: "Lighting, water or portal techniques adapted
from OpenLara by Timur Gagiev (BSD-2-Clause)".
