# Cells and portals: visibility culling for rooms, interiors and corridors

Import `createPortals` from `./kit/portals/index.mjs` (no THREE needed). Why and the maths:
`docs/engine-techniques/lightmaps-and-visibility.md`.

```js
const vis = createPortals({
  cells: [{name: 'hall', min: [0, 0, 0], max: [10, 3, 6], group: hallMesh}, {name: 'shop', min: [10, 0, 0], max: [20, 3, 6], group: shopGroup}],
  portals: [{a: 0, b: 1, verts: [[10, 0, 2], [10, 0, 4], [10, 2.2, 4], [10, 2.2, 2]]}]})   // 4 corners, any winding
vis.place(npc)                  // moving objects: hidden when their cell is unseen
vis.setOpen(0, false)           // a closed door cuts everything behind it
vis.bakePVS()                   // optional, at load or build time: cell-to-cell bit table
vis.update(camera)              // once a frame, after the camera moved; or vis.update(camera, {pvs: true})
```

Each frame: the camera's cell (last cell and its neighbours first), then a flood through open portals that face the
camera, each narrowing a screen rectangle (corners behind the camera widen it to the screen edge; empty means stop),
at most 16 deep and 128 cell visits. Cell groups, `add(cell, obj)` objects and `place(obj)` objects in unseen cells get
`visible = false`, so three.js skips their draws. `scissor(cell, w, h)` gives each seen cell's pixel box for
`gl.scissor` if the game draws per cell. `bakePVS()` floods from 3 x 3 points in each cell in 6 directions (doors open)
and stores one bit row per cell; `update(camera, {pvs: true})` then uses the row, open-door reachability and the frustum.

Hooks: `qa` gets `kit.portals`, `kit.portals.door` and `kit.portals.pvs`; `timing()` reports seen cells, visits, PVS bytes
and the own cost.

## Budget

**0 draws, 0 triangles; at most 0.5 ms a frame on the console (a 12 x 12 grid of rooms, 264 portals), checked as
0.03 ms on the build computer; at most 256 cells, 512 portals, 16 deep, 128 visits a frame.** Measured on a laptop: 0.008 ms
a frame for the 144-room grid (21 cells seen at most, kit-budget.mjs). Over the limits throws RangeError; `checkBudget()` throws when the cost goes over. Merge
each cell's static meshes into one draw per material (kit/lod) so a seen cell costs 1-3 draws. Tests:
`node --test --test-concurrency=1 kit/portals/portals.test.mjs`.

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
