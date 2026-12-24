# Lit material with contact shadows (Mali-G31)

Import `createLighting` from `./kit/material/index.mjs` (pass your `THREE`). Why and the maths:
`docs/engine-techniques/lighting-normal-mapping-shadows.md`.

```js
const rig = createLighting(THREE, {sun: {dir: [0.4, 1, 0.3], color: 0xfff0d8, intensity: 1.2}, sky: 0xbcd4ee, ground: 0x4b4538,
  fog: {color: 0x9cc4e4, near: 40, far: 140}})
const floor = rig.material({map: floorTex, normalMap: floorNormal, specular: 0.1, shininess: 16, caustics: water.caustics})
const paint = rig.material({color: 0xd03020, specular: 0.5, shininess: 32})       // hero: add tangents: true if the mesh has them
const lamp = rig.addLight({x: 4, y: 2.5, z: 0, color: 0xffc080, intensity: 1.4, radius: 7})
rig.addCaster(player, {radius: 0.45}); rig.addCaster(car, {radius: 1.1, strength: 0.8})
rig.scale(1 - gov.share('shadows'))                // a governor step named 'shadows'
rig.update(player.position)                        // once a frame, before render
```

One pass per surface. Sun: Lambert plus Blinn-Phong. Ambient: sky/ground hemisphere, or a six-colour ambient cube
(`setAmbient([+X, -X, +Y, -Y, +Z, -Z])`, bake it per room). Point lights: any number added, the 2 strongest at the focus
used, `att = max(0, 1 - d^2/r^2)`. Normal maps: derivative frame (no tangents needed) or `tangents: true`. Shadows:
**contact spheres** for the 8 casters nearest the focus, leaned away from the sun; no shadow pass, no render-target
switch. Caustics: pass a kit/water's `water.caustics`; surfaces under its water line get them. Fog: linear.
`makeNormalTexture(THREE, {kind: 'tiles'|'bumps'})` makes a normal map in code for tests and blockout only.

Not for skinned meshes (use three's own material there and add the casters anyway: they shadow every lit surface).

Hooks: `qa` gets `kit.material` at creation; `timing()` reports materials, lights, casters and the own cost.

## Budget

**0 draws, 0 triangles of its own; at most 0.3 ms a frame on the console for the CPU side (ranking 16 lights and 40
casters), checked as 0.02 ms on the build computer (0.013 ms measured on a laptop, kit-budget.mjs); at most 24 lit materials a rig, 2 lights a pass, 8 contact spheres.** GPU cost
per pixel: about 60 ALU ops plus 1-3 texture fetches (diffuse, normal, caustic); keep normal maps to heroes and the
ground near the camera. Shaders stay highp in both stages (METHODS.md M13); `checkPrecision()` throws on a mismatch.
Tests: `node --test --test-concurrency=1 kit/material/material.test.mjs`.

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
